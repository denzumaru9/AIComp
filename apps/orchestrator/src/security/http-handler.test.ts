import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { PrismaClient } from '@prisma/client';
import { createCreatorAuthHandler } from './http-handler.js';
import type { CreatorAuthService } from './creator-auth-service.js';

describe('creator auth HTTP origin policy', () => {
  let server: ReturnType<typeof createServer> | undefined;

  afterEach(async () => {
    vi.unstubAllEnvs();
    if (server?.listening) {
      await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
    }
    server = undefined;
  });

  it('rejects an untrusted browser origin before invoking authentication', async () => {
    const auth = { register: vi.fn() } as unknown as CreatorAuthService;
    const handler = createCreatorAuthHandler({} as PrismaClient, auth);
    server = createServer((req, res) => {
      void handler(req, res).then((handled) => {
        if (!handled) { res.writeHead(404); res.end(); }
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/auth/register`, {
      method: 'POST',
      headers: { Origin: 'https://untrusted.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'creator@example.com', displayName: 'Creator', password: 'long-enough-password' }),
    });
    expect(response.status).toBe(403);
    expect(auth.register).not.toHaveBeenCalled();
  });
  it('rejects broad Codespaces origins in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('AICOMP_WEB_ORIGIN', 'https://dashboard.example.com');
    const auth = { register: vi.fn() } as unknown as CreatorAuthService;
    const handler = createCreatorAuthHandler({} as PrismaClient, auth);
    server = createServer((req, res) => {
      void handler(req, res).then((handled) => {
        if (!handled) { res.writeHead(404); res.end(); }
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/auth/register`, {
      method: 'POST',
      headers: { Origin: 'https://attacker.app.github.dev', 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'creator@example.com', displayName: 'Creator', password: 'long-enough-password' }),
    });
    expect(response.status).toBe(403);
    expect(auth.register).not.toHaveBeenCalled();
  });

  it('rejects production login mutations without an Origin header', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('AICOMP_WEB_ORIGIN', 'https://dashboard.example.com');
    const auth = { login: vi.fn() } as unknown as CreatorAuthService;
    const handler = createCreatorAuthHandler({} as PrismaClient, auth);
    server = createServer((req, res) => {
      void handler(req, res).then((handled) => {
        if (!handled) { res.writeHead(404); res.end(); }
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'creator@example.com', password: 'a-long-password' }),
    });
    expect(response.status).toBe(403);
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('requires an Origin header for production cookie refresh', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('AICOMP_WEB_ORIGIN', 'https://dashboard.example.com');
    const auth = { refresh: vi.fn() } as unknown as CreatorAuthService;
    const handler = createCreatorAuthHandler({} as PrismaClient, auth);
    server = createServer((req, res) => {
      void handler(req, res).then((handled) => {
        if (!handled) { res.writeHead(404); res.end(); }
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/auth/refresh`, { method: 'POST' });
    expect(response.status).toBe(403);
    expect(auth.refresh).not.toHaveBeenCalled();
  });

  it('uses the shared Redis counter for authentication throttling', async () => {
    const counts = new Map<string, number>();
    const redis = {
      eval: vi.fn(async (_script: string, _keys: number, key: string) => {
        const count = (counts.get(key) ?? 0) + 1;
        counts.set(key, count);
        return count;
      }),
    };
    const auth = {
      login: vi.fn().mockResolvedValue({
        accessToken: 'access',
        refreshToken: 'refresh',
        accessTokenExpiresAt: Date.now() + 60_000,
        creator: { id: 'creator-a', email: 'creator@example.com', displayName: 'Creator', createdAt: new Date() },
      }),
    } as unknown as CreatorAuthService;
    const handler = createCreatorAuthHandler({} as PrismaClient, auth, undefined, redis as never);
    server = createServer((req, res) => {
      void handler(req, res).then((handled) => {
        if (!handled) { res.writeHead(404); res.end(); }
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    const url = `http://127.0.0.1:${address.port}/auth/login`;
    const request = () => fetch(url, {
      method: 'POST',
      headers: { Origin: 'http://localhost:3000', 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'creator@example.com', password: 'long-enough-password' }),
    });
    for (let i = 0; i < 10; i += 1) expect((await request()).status).toBe(200);
    expect((await request()).status).toBe(429);
    expect(redis.eval).toHaveBeenCalled();
    expect(auth.login).toHaveBeenCalledTimes(10);
  });

  it('fails closed when the shared Redis rate limiter is unavailable', async () => {
    const redis = { eval: vi.fn().mockRejectedValue(new Error('Redis unavailable')) };
    const auth = { login: vi.fn() } as unknown as CreatorAuthService;
    const handler = createCreatorAuthHandler({} as PrismaClient, auth, undefined, redis as never);
    server = createServer((req, res) => {
      void handler(req, res).then((handled) => {
        if (!handled) { res.writeHead(404); res.end(); }
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/auth/login`, {
      method: 'POST',
      headers: { Origin: 'http://localhost:3000', 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'creator@example.com', password: 'long-enough-password' }),
    });
    expect(response.status).toBe(503);
    expect(auth.login).not.toHaveBeenCalled();
  });

});
