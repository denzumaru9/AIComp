import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { PrismaClient } from '@prisma/client';
import { createCreatorAuthHandler } from './http-handler.js';
import type { CreatorAuthService } from './creator-auth-service.js';

describe('creator auth HTTP origin policy', () => {
  let server: ReturnType<typeof createServer> | undefined;

  afterEach(async () => {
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
});
