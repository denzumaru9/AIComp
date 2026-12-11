import type { PrismaClient } from '@prisma/client';
import {
  hashOpaqueToken,
  hashPassword,
  randomOpaqueToken,
  signAccessToken,
  verifyAccessToken,
  verifyPassword,
  type AccessTokenClaims,
} from './crypto.js';

const ACCESS_TTL_SECONDS = 10 * 60;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DEFAULT_PERMISSIONS = [
  ['assistant', 'chat'],
  ['session', 'create'],
  ['session', 'read'],
  ['session', 'write'],
  ['session', 'stop'],
  ['security', 'manage'],
] as const;

export interface SafeCreator {
  id: string;
  email: string;
  displayName: string;
  createdAt: Date;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: number;
  creator: SafeCreator;
}

export class AuthError extends Error {
  constructor(message: string, readonly statusCode = 401) {
    super(message);
    this.name = 'AuthError';
  }
}

export class CreatorAuthService {
  constructor(
    private readonly db: PrismaClient,
    private readonly secret: string,
  ) {
    if (secret.length < 32) throw new Error('AICOMP_AUTH_SECRET must contain at least 32 characters');
  }

  async register(input: { email: string; displayName: string; password: string }): Promise<AuthTokens> {
    const email = input.email.trim().toLowerCase();
    const displayName = input.displayName.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      throw new AuthError('Email address is invalid', 400);
    }
    if (displayName.length < 2 || displayName.length > 80) {
      throw new AuthError('Display name must contain 2–80 characters', 400);
    }
    if (input.password.length < 12 || input.password.length > 128) {
      throw new AuthError('Password must contain 12–128 characters', 400);
    }
    const existing = await this.db.creator.findUnique({ where: { email }, select: { id: true } });
    if (existing) throw new AuthError('Unable to create account with these details', 409);

    const passwordHash = await hashPassword(input.password);
    try {
      const creator = await this.db.$transaction(async (tx) => {
        const created = await tx.creator.create({
          data: { email, displayName, passwordHash },
          select: { id: true, email: true, displayName: true, createdAt: true },
        });
        await tx.creatorPermission.createMany({
          data: DEFAULT_PERMISSIONS.map(([resource, action]) => ({
            creatorId: created.id, resource, action, granted: true,
          })),
        });
        await tx.creatorSafetyState.create({ data: { creatorId: created.id } });
        await tx.securityAuditLog.create({
          data: { creatorId: created.id, action: 'creator.register', outcome: 'success' },
        });
        return created;
      });
      return this.issueSession(creator);
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new AuthError('Unable to create account with these details', 409);
      }
      throw error;
    }
  }

  async login(emailInput: string, password: string): Promise<AuthTokens> {
    const email = emailInput.trim().toLowerCase();
    const creator = await this.db.creator.findUnique({ where: { email } });
    if (!creator || creator.disabledAt || !(await verifyPassword(password, creator.passwordHash))) {
      await this.db.securityAuditLog.create({
        data: { action: 'creator.login', outcome: 'denied', metadata: { emailDomain: email.split('@')[1]?.slice(0, 100) ?? '' } },
      });
      throw new AuthError('Email or password is incorrect');
    }
    await this.db.securityAuditLog.create({
      data: { creatorId: creator.id, action: 'creator.login', outcome: 'success' },
    });
    return this.issueSession(creator);
  }

  async refresh(refreshToken: string): Promise<AuthTokens> {
    if (!refreshToken || refreshToken.length > 256) throw new AuthError('Refresh session is invalid');
    const existing = await this.db.creatorAuthSession.findUnique({
      where: { refreshTokenHash: hashOpaqueToken(refreshToken) },
      include: { creator: true },
    });
    if (!existing || existing.revokedAt || existing.expiresAt <= new Date() || existing.creator.disabledAt) {
      throw new AuthError('Refresh session has expired. Please sign in again.');
    }
    const rotation = await this.db.creatorAuthSession.updateMany({
      where: { id: existing.id, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { revokedAt: new Date(), lastUsedAt: new Date() },
    });
    if (rotation.count !== 1) throw new AuthError('Refresh session has already been used. Please sign in again.');
    await this.db.securityAuditLog.create({
      data: { creatorId: existing.creatorId, action: 'creator.session.refresh', outcome: 'success' },
    });
    return this.issueSession(existing.creator);
  }

  async logout(claims: AccessTokenClaims): Promise<void> {
    await this.db.creatorAuthSession.updateMany({
      where: { id: claims.sid, creatorId: claims.sub, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.db.securityAuditLog.create({
      data: { creatorId: claims.sub, action: 'creator.logout', outcome: 'success' },
    });
  }

  async logoutRefresh(refreshToken: string): Promise<void> {
    if (!refreshToken || refreshToken.length > 256) return;
    await this.db.creatorAuthSession.updateMany({
      where: { refreshTokenHash: hashOpaqueToken(refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async authenticate(token: string): Promise<{ creatorId: string; sessionId: string }> {
    const claims = verifyAccessToken(token, this.secret);
    if (!claims) throw new AuthError('Authentication required');
    const session = await this.db.creatorAuthSession.findFirst({
      where: {
        id: claims.sid,
        creatorId: claims.sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        creator: { disabledAt: null },
      },
      select: { id: true, creatorId: true },
    });
    if (!session) throw new AuthError('Authentication session is no longer valid');
    return { creatorId: session.creatorId, sessionId: session.id };
  }

  async listSessions(creatorId: string, currentSessionId: string) {
    const sessions = await this.db.creatorAuthSession.findMany({
      where: { creatorId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: 'desc' },
      select: { id: true, createdAt: true, lastUsedAt: true, expiresAt: true },
    });
    return sessions.map((session) => ({ ...session, current: session.id === currentSessionId }));
  }

  async revokeSession(creatorId: string, sessionId: string): Promise<void> {
    const result = await this.db.creatorAuthSession.updateMany({
      where: { id: sessionId, creatorId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (result.count !== 1) throw new AuthError('Session not found or already revoked', 404);
    await this.db.securityAuditLog.create({
      data: { creatorId, action: 'creator.session.revoke', outcome: 'success' },
    });
  }

  async updatePermission(creatorId: string, resource: string, action: string, granted: boolean): Promise<void> {
    const allowed = new Set([
      'assistant:chat', 'session:create', 'session:read', 'session:write', 'session:stop', 'security:manage',
    ]);
    const key = `${resource}:${action}`;
    if (!allowed.has(key)) throw new AuthError('Unknown permission', 400);
    if (key === 'security:manage' && !granted) {
      throw new AuthError('The account owner cannot revoke their own emergency security control', 400);
    }
    await this.db.creatorPermission.upsert({
      where: { creatorId_resource_action: { creatorId, resource, action } },
      create: { creatorId, resource, action, granted },
      update: { granted },
    });
    await this.db.securityAuditLog.create({
      data: { creatorId, action: 'creator.permission.update', outcome: 'success', metadata: { resource, action, granted } },
    });
  }

  async getCreator(creatorId: string): Promise<SafeCreator | null> {
    return this.db.creator.findUnique({
      where: { id: creatorId, disabledAt: null },
      select: { id: true, email: true, displayName: true, createdAt: true },
    });
  }

  async getAccountState(creatorId: string) {
    const [creator, permissions, safetyState] = await Promise.all([
      this.getCreator(creatorId),
      this.db.creatorPermission.findMany({
        where: { creatorId, granted: true },
        select: { resource: true, action: true },
      }),
      this.db.creatorSafetyState.findUnique({
        where: { creatorId },
        select: { emergencyStopped: true, reason: true, stoppedAt: true },
      }),
    ]);
    if (!creator) throw new AuthError('Creator account is unavailable');
    return {
      creator,
      permissions: permissions.map((item) => `${item.resource}:${item.action}`),
      emergencyStopped: safetyState?.emergencyStopped ?? false,
      emergencyStopReason: safetyState?.reason ?? null,
    };
  }

  async requirePermission(creatorId: string, resource: string, action: string): Promise<void> {
    const permission = await this.db.creatorPermission.findUnique({
      where: { creatorId_resource_action: { creatorId, resource, action } },
      select: { granted: true },
    });
    if (!permission?.granted) throw new AuthError('This action is not permitted for this creator account', 403);
  }

  async assertNotEmergencyStopped(creatorId: string): Promise<void> {
    const state = await this.db.creatorSafetyState.findUnique({
      where: { creatorId },
      select: { emergencyStopped: true },
    });
    if (state?.emergencyStopped) throw new AuthError('JARVIS is stopped by the creator emergency control', 423);
  }

  async emergencyStop(creatorId: string, reason?: string): Promise<void> {
    const safeReason = reason?.trim().slice(0, 240) || 'Creator emergency stop';
    await this.db.$transaction([
      this.db.creatorSafetyState.upsert({
        where: { creatorId },
        create: { creatorId, emergencyStopped: true, reason: safeReason, stoppedAt: new Date() },
        update: { emergencyStopped: true, reason: safeReason, stoppedAt: new Date() },
      }),
      this.db.securityAuditLog.create({
        data: { creatorId, action: 'security.emergency_stop', outcome: 'success', metadata: { reason: safeReason } },
      }),
    ]);
  }

  async resumeAfterEmergencyStop(creatorId: string, password: string): Promise<void> {
    const creator = await this.db.creator.findUnique({ where: { id: creatorId } });
    if (!creator || !(await verifyPassword(password, creator.passwordHash))) {
      throw new AuthError('Password verification failed', 403);
    }
    await this.db.$transaction([
      this.db.creatorSafetyState.upsert({
        where: { creatorId },
        create: { creatorId, emergencyStopped: false },
        update: { emergencyStopped: false, reason: null, stoppedAt: null },
      }),
      this.db.securityAuditLog.create({
        data: { creatorId, action: 'security.emergency_resume', outcome: 'success' },
      }),
    ]);
  }

  private async issueSession(creator: SafeCreator): Promise<AuthTokens> {
    const refreshToken = randomOpaqueToken(48);
    const expiresAt = new Date(Date.now() + REFRESH_TTL_MS);
    const session = await this.db.creatorAuthSession.create({
      data: { creatorId: creator.id, refreshTokenHash: hashOpaqueToken(refreshToken), expiresAt },
      select: { id: true },
    });
    const now = Math.floor(Date.now() / 1000);
    const accessTokenExpiresAt = now + ACCESS_TTL_SECONDS;
    const accessToken = signAccessToken({
      sub: creator.id,
      sid: session.id,
      iat: now,
      exp: accessTokenExpiresAt,
    }, this.secret);
    return { accessToken, refreshToken, accessTokenExpiresAt, creator };
  }
}
