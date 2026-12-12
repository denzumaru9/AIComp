import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash } from 'node:crypto';
import type Redis from 'ioredis';
import type { PrismaClient } from '@prisma/client';
import { AuthError, CreatorAuthService } from './creator-auth-service.js';
import type { AccessTokenClaims } from './crypto.js';
import { verifyAccessToken } from './crypto.js';

const MAX_BODY_BYTES = 16 * 1024;
const REFRESH_COOKIE = 'aicomp_refresh';
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT = 10;

function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index < 1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    try { result[key] = decodeURIComponent(value); } catch { /* Ignore malformed cookie. */ }
  }
  return result;
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new AuthError('Request body is too large', 413);
    chunks.push(buffer);
  }
  if (!chunks.length) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid body');
    return parsed as Record<string, unknown>;
  } catch {
    throw new AuthError('Request body must be valid JSON', 400);
  }
}

function setRefreshCookie(res: ServerResponse, token: string | null) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const sameSite = process.env.NODE_ENV === 'production' ? 'None' : 'Lax';
  const cookie = token
    ? `${REFRESH_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=${sameSite}; Path=/auth; Max-Age=2592000${secure}`
    : `${REFRESH_COOKIE}=; HttpOnly; SameSite=${sameSite}; Path=/auth; Max-Age=0${secure}`;
  res.setHeader('Set-Cookie', cookie);
}

function getBearer(req: IncomingMessage): string {
  const header = req.headers.authorization ?? '';
  return header.startsWith('Bearer ') ? header.slice(7) : '';
}

function createRateLimiter(redis?: Redis) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return async (key: string): Promise<boolean> => {
    if (redis) {
      const digest = createHash('sha256').update(key).digest('hex');
      const redisKey = `aicomp:auth-rate-limit:${digest}`;
      try {
        const count = Number(await redis.eval(
          "local count = redis.call('INCR', KEYS[1]); if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]); end; return count",
          1,
          redisKey,
          String(RATE_WINDOW_MS),
        ));
        if (!Number.isSafeInteger(count) || count < 1) throw new Error('Redis returned an invalid rate-limit count');
        return count <= RATE_LIMIT;
      } catch {
        // Fail closed: authentication must not silently lose abuse protection when Redis is unavailable.
        throw new AuthError('Authentication rate limiter is temporarily unavailable', 503);
      }
    }

    // In-memory fallback is for isolated unit tests only. Production wiring always supplies Redis.
    const now = Date.now();
    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
      if (buckets.size > 5000) {
        for (const [bucketKey, value] of buckets) if (value.resetAt <= now) buckets.delete(bucketKey);
      }
      return true;
    }
    current.count += 1;
    return current.count <= RATE_LIMIT;
  };
}

export function createCreatorAuthHandler(
  _db: PrismaClient,
  auth: CreatorAuthService,
  onEmergencyStop?: (creatorId: string) => Promise<void>,
  rateLimitRedis?: Redis,
) {
  const allowAttempt = createRateLimiter(rateLimitRedis);
  return async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/auth/') && !url.pathname.startsWith('/security/')) return false;

    const origin = req.headers.origin;
    const isProduction = process.env.NODE_ENV === 'production';
    const isLocalDevelopmentOrigin = !isProduction && (origin === 'http://localhost:3000' || origin === 'http://localhost:3001');
    const isCodespacesDevelopmentOrigin = !isProduction && Boolean(origin && /^https:\/\/[^/]+\.app\.github\.dev$/.test(origin));
    const configuredWebOrigin = process.env.AICOMP_WEB_ORIGIN ?? process.env.RENDER_EXTERNAL_URL;
    const allowedOrigin = !origin || origin === configuredWebOrigin || isLocalDevelopmentOrigin || isCodespacesDevelopmentOrigin;
    if (!allowedOrigin) { send(res, 403, { error: 'Origin is not allowed' }); return true; }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return true;
    }

    // All production mutations originate from the configured browser origin.
    // This also protects login and MFA endpoints from login-CSRF style requests.
    if (isProduction && req.method === 'POST' && !origin) {
      send(res, 403, { error: 'Origin header is required for production mutations' });
      return true;
    }

    try {
      if (req.method === 'GET' && url.pathname === '/auth/registration-status') {
        send(res, 200, { registrationOpen: await auth.isRegistrationOpen() });
        return true;
      }

      if (req.method === 'POST' && (url.pathname === '/auth/register' || url.pathname === '/auth/login')) {
        const body = await readBody(req);
        const email = typeof body.email === 'string' ? body.email : '';
        const ip = req.socket.remoteAddress ?? 'unknown';
        if (!(await allowAttempt(`ip:${ip}`)) || !(await allowAttempt(`email:${email.toLowerCase()}`))) throw new AuthError('Too many attempts. Try again later.', 429);
        const result = url.pathname === '/auth/register'
          ? await auth.register({
              email,
              displayName: typeof body.displayName === 'string' ? body.displayName : '',
              password: typeof body.password === 'string' ? body.password : '',
              bootstrapToken: typeof body.bootstrapToken === 'string' ? body.bootstrapToken : undefined,
            })
          : await auth.login(email, typeof body.password === 'string' ? body.password : '');
        if ('mfaRequired' in result) {
          setRefreshCookie(res, null);
          send(res, 200, result);
          return true;
        }
        setRefreshCookie(res, result.refreshToken);
        send(res, 200, {
          accessToken: result.accessToken,
          accessTokenExpiresAt: result.accessTokenExpiresAt,
          creator: result.creator,
          ...(result.recoveryCodes ? { recoveryCodes: result.recoveryCodes } : {}),
        });
        return true;
      }

      if (req.method === 'POST' && url.pathname === '/auth/mfa/verify') {
        const body = await readBody(req);
        const ip = req.socket.remoteAddress ?? 'unknown';
        if (!(await allowAttempt(`mfa-ip:${ip}`))) throw new AuthError('Too many MFA attempts. Try again later.', 429);
        if (typeof body.challengeToken !== 'string' || typeof body.code !== 'string') {
          throw new AuthError('MFA challenge token and code are required', 400);
        }
        const tokens = await auth.verifyMfaChallenge(body.challengeToken, body.code);
        setRefreshCookie(res, tokens.refreshToken);
        send(res, 200, {
          accessToken: tokens.accessToken,
          accessTokenExpiresAt: tokens.accessTokenExpiresAt,
          creator: tokens.creator,
        });
        return true;
      }

      if (req.method === 'POST' && url.pathname === '/auth/recover') {
        const body = await readBody(req);
        const email = typeof body.email === 'string' ? body.email : '';
        const ip = req.socket.remoteAddress ?? 'unknown';
        if (!allowAttempt(`recover-ip:${ip}`) || !allowAttempt(`recover-email:${email.toLowerCase()}`)) {
          throw new AuthError('Too many recovery attempts. Try again later.', 429);
        }
        if (typeof body.recoveryCode !== 'string' || typeof body.newPassword !== 'string') {
          throw new AuthError('Email, recovery code, and new password are required', 400);
        }
        await auth.recoverAccount(email, body.recoveryCode, body.newPassword);
        setRefreshCookie(res, null);
        send(res, 200, { ok: true });
        return true;
      }

      if (req.method === 'POST' && url.pathname === '/auth/refresh') {
        if (process.env.NODE_ENV === 'production' && !origin) throw new AuthError('Origin header is required for browser session refresh', 403);
        const refreshToken = parseCookies(req.headers.cookie)[REFRESH_COOKIE] ?? '';
        const tokens = await auth.refresh(refreshToken);
        setRefreshCookie(res, tokens.refreshToken);
        send(res, 200, {
          accessToken: tokens.accessToken,
          accessTokenExpiresAt: tokens.accessTokenExpiresAt,
          creator: tokens.creator,
        });
        return true;
      }

      if (req.method === 'POST' && url.pathname === '/auth/logout') {
        if (process.env.NODE_ENV === 'production' && !origin) throw new AuthError('Origin header is required for browser logout', 403);
        const claims = verifyAccessToken(getBearer(req), process.env.AICOMP_AUTH_SECRET ?? '');
        const refreshToken = parseCookies(req.headers.cookie)[REFRESH_COOKIE] ?? '';
        if (claims) await auth.logout(claims);
        await auth.logoutRefresh(refreshToken);
        setRefreshCookie(res, null);
        send(res, 200, { ok: true });
        return true;
      }

      const token = getBearer(req);
      const identity = await auth.authenticate(token);

      if (req.method === 'GET' && url.pathname === '/auth/me') {
        send(res, 200, await auth.getAccountState(identity.creatorId));
        return true;
      }

      if (req.method === 'POST' && url.pathname === '/security/recovery-codes/regenerate') {
        await auth.requirePermission(identity.creatorId, 'security', 'manage');
        const body = await readBody(req);
        if (typeof body.password !== 'string') throw new AuthError('Password is required', 400);
        const recoveryCodes = await auth.regenerateAccountRecoveryCodes(identity.creatorId, body.password);
        send(res, 200, { recoveryCodes });
        return true;
      }

      if (req.method === 'POST' && url.pathname === '/security/mfa/setup') {
        await auth.requirePermission(identity.creatorId, 'security', 'manage');
        const body = await readBody(req);
        if (typeof body.password !== 'string') throw new AuthError('Password is required', 400);
        send(res, 200, await auth.setupMfa(identity.creatorId, body.password));
        return true;
      }

      if (req.method === 'POST' && url.pathname === '/security/mfa/enable') {
        await auth.requirePermission(identity.creatorId, 'security', 'manage');
        const body = await readBody(req);
        if (typeof body.code !== 'string') throw new AuthError('Authenticator code is required', 400);
        const recoveryCodes = await auth.enableMfa(identity.creatorId, body.code);
        send(res, 200, { ok: true, recoveryCodes, account: await auth.getAccountState(identity.creatorId) });
        return true;
      }

      if (req.method === 'POST' && url.pathname === '/security/mfa/disable') {
        await auth.requirePermission(identity.creatorId, 'security', 'manage');
        const body = await readBody(req);
        if (typeof body.password !== 'string' || typeof body.code !== 'string') {
          throw new AuthError('Password and authenticator code are required', 400);
        }
        await auth.disableMfa(identity.creatorId, body.password, body.code);
        send(res, 200, await auth.getAccountState(identity.creatorId));
        return true;
      }

      if (req.method === 'GET' && url.pathname === '/security/sessions') {
        await auth.requirePermission(identity.creatorId, 'security', 'manage');
        send(res, 200, { sessions: await auth.listSessions(identity.creatorId, identity.sessionId) });
        return true;
      }

      if (req.method === 'POST' && url.pathname === '/security/sessions/revoke') {
        await auth.requirePermission(identity.creatorId, 'security', 'manage');
        const body = await readBody(req);
        if (typeof body.sessionId !== 'string' || !body.sessionId.trim()) throw new AuthError('Session ID is required', 400);
        await auth.revokeSession(identity.creatorId, body.sessionId);
        send(res, 200, { ok: true });
        return true;
      }

      if (req.method === 'POST' && url.pathname === '/security/permissions') {
        await auth.requirePermission(identity.creatorId, 'security', 'manage');
        const body = await readBody(req);
        if (typeof body.resource !== 'string' || typeof body.action !== 'string' || typeof body.granted !== 'boolean') {
          throw new AuthError('resource, action, and granted are required', 400);
        }
        await auth.updatePermission(identity.creatorId, body.resource, body.action, body.granted);
        send(res, 200, await auth.getAccountState(identity.creatorId));
        return true;
      }

      if (req.method === 'POST' && url.pathname === '/security/emergency-stop') {
        await auth.requirePermission(identity.creatorId, 'security', 'manage');
        const body = await readBody(req);
        await auth.emergencyStop(identity.creatorId, typeof body.reason === 'string' ? body.reason : undefined);
        await onEmergencyStop?.(identity.creatorId);
        send(res, 200, { ok: true, emergencyStopped: true });
        return true;
      }

      if (req.method === 'POST' && url.pathname === '/security/resume') {
        await auth.requirePermission(identity.creatorId, 'security', 'manage');
        const body = await readBody(req);
        if (typeof body.password !== 'string') throw new AuthError('Password is required to resume JARVIS', 400);
        await auth.resumeAfterEmergencyStop(identity.creatorId, body.password);
        send(res, 200, { ok: true, emergencyStopped: false });
        return true;
      }

      send(res, 404, { error: 'Route not found' });
      return true;
    } catch (error) {
      const status = error instanceof AuthError ? error.statusCode : 500;
      const message = error instanceof AuthError ? error.message : 'Authentication service unavailable';
      if (status >= 500) console.error('[Security] Auth request failed:', error);
      send(res, status, { error: message });
      return true;
    }
  };
}
