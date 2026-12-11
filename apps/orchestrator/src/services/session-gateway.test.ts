import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import type { EventBus } from './event-bus.js';
import { MockAdapter } from '../adapters/mock-adapter.js';
import { SessionGateway } from './session-gateway.js';

function createDatabase() {
  return {
    session: {
      upsert: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findUnique: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
    },
    agent: {
      update: vi.fn().mockResolvedValue({}),
    },
  };
}

describe('SessionGateway', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('persists a created session, routes follow-up messages, and stops it', async () => {
    const db = createDatabase();
    const eventBus = {
      publish: vi.fn().mockResolvedValue(undefined),
      publishStatus: vi.fn().mockResolvedValue(undefined),
    };
    const adapter = new MockAdapter();
    const gateway = new SessionGateway(
      adapter,
      eventBus as unknown as EventBus,
      db as unknown as PrismaClient,
      60_000,
    );

    const sessionId = await gateway.createSession('phase-zero-test', 'Buat rencana pengujian');

    expect(gateway.hasSession(sessionId)).toBe(true);
    expect(db.session.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { sessionId },
      create: expect.objectContaining({ sessionId, projectName: 'phase-zero-test', status: 'ACTIVE' }),
    }));

    await gateway.sendMessage(sessionId, 'Lanjutkan pengujian', 'qa-tester');
    expect(db.session.update).toHaveBeenCalledWith({
      where: { sessionId },
      data: { status: 'ACTIVE' },
    });
    expect(eventBus.publish).toHaveBeenCalled();

    await gateway.stopSession(sessionId);
    expect(gateway.hasSession(sessionId)).toBe(false);
    expect(db.session.updateMany).toHaveBeenCalledWith({
      where: { sessionId },
      data: { status: 'STOPPED' },
    });
    await gateway.stopAll();
  });

  it('closes the adapter session when database persistence fails', async () => {
    const db = createDatabase();
    db.session.upsert.mockRejectedValueOnce(new Error('database unavailable'));
    const eventBus = {
      publish: vi.fn().mockResolvedValue(undefined),
      publishStatus: vi.fn().mockResolvedValue(undefined),
    };
    const adapter = new MockAdapter();
    const gateway = new SessionGateway(
      adapter,
      eventBus as unknown as EventBus,
      db as unknown as PrismaClient,
      60_000,
    );

    await expect(gateway.createSession('persistence-failure', 'Test persistence'))
      .rejects.toThrow('database unavailable');

    expect(await adapter.listSessions()).toHaveLength(0);
    await gateway.stopAll();
  });

  it('rejects messages for sessions that are missing or stopped', async () => {
    const db = createDatabase();
    db.session.findUnique.mockResolvedValueOnce(null);
    const eventBus = {
      publish: vi.fn().mockResolvedValue(undefined),
      publishStatus: vi.fn().mockResolvedValue(undefined),
    };
    const gateway = new SessionGateway(
      new MockAdapter(),
      eventBus as unknown as EventBus,
      db as unknown as PrismaClient,
      60_000,
    );

    await expect(gateway.sendMessage('missing-session', 'Hello'))
      .rejects.toThrow('Session is not available: missing-session');
    await gateway.stopAll();
  });
});
