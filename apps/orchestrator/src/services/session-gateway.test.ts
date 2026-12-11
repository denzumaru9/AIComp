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
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
    },
    creatorSafetyState: {
      findUnique: vi.fn().mockResolvedValue({ emergencyStopped: false }),
    },
    agent: {
      update: vi.fn().mockResolvedValue({}),
    },
    conversation: {
      upsert: vi.fn().mockResolvedValue({ id: 'conversation-1' }),
      findUnique: vi.fn().mockResolvedValue({ id: 'conversation-1', messages: [] }),
    },
    message: {
      create: vi.fn().mockResolvedValue({}),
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
    expect(db.conversation.upsert).toHaveBeenCalledWith({
      where: { sessionId },
      update: { title: 'phase-zero-test' },
      create: { sessionId, title: 'phase-zero-test', participants: [] },
    });
    expect(db.message.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        conversationId: 'conversation-1',
        senderType: 'USER',
        content: 'Buat rencana pengujian',
        messageType: 'CHAT',
      }),
    });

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


  it('keeps the provider session open when transcript persistence fails', async () => {
    const db = createDatabase();
    db.conversation.findUnique.mockRejectedValueOnce(new Error('transcript database unavailable'));
    const close = vi.fn().mockResolvedValue(undefined);
    const handle = {
      sessionId: 'transcript-failure-session',
      configId: 'cea',
      send: vi.fn().mockResolvedValue(undefined),
      close,
    };
    const adapter = {
      createSession: vi.fn().mockResolvedValue(handle),
      listSessions: vi.fn().mockResolvedValue([]),
      stop: vi.fn(),
      stopAll: vi.fn().mockResolvedValue(undefined),
    };
    const eventBus = {
      publish: vi.fn().mockResolvedValue(undefined),
      publishStatus: vi.fn().mockResolvedValue(undefined),
    };
    const gateway = new SessionGateway(
      adapter as unknown as import('../adapters/adapter.js').GatewayAdapter,
      eventBus as unknown as EventBus,
      db as unknown as PrismaClient,
      60_000,
    );

    await gateway.createSession('transcript-failure', 'Start');
    await expect(gateway.sendMessage('transcript-failure-session', 'Follow up'))
      .rejects.toThrow('transcript database unavailable');

    expect(gateway.hasSession('transcript-failure-session')).toBe(true);
    expect(close).not.toHaveBeenCalled();
    expect(handle.send).not.toHaveBeenCalled();
    await gateway.stopAll();
  });

  it('marks a session IDLE and releases its handle when provider send fails', async () => {
    const db = createDatabase();
    const close = vi.fn().mockResolvedValue(undefined);
    const handle = {
      sessionId: 'send-failure-session',
      configId: 'cea',
      send: vi.fn().mockRejectedValue(new Error('provider process exited')),
      close,
    };
    const adapter = {
      createSession: vi.fn().mockResolvedValue(handle),
      listSessions: vi.fn().mockResolvedValue([]),
      stop: vi.fn(),
      stopAll: vi.fn().mockResolvedValue(undefined),
    };
    const eventBus = {
      publish: vi.fn().mockResolvedValue(undefined),
      publishStatus: vi.fn().mockResolvedValue(undefined),
    };
    const gateway = new SessionGateway(
      adapter as unknown as import('../adapters/adapter.js').GatewayAdapter,
      eventBus as unknown as EventBus,
      db as unknown as PrismaClient,
      60_000,
    );

    await gateway.createSession('send-failure', 'Start');
    await expect(gateway.sendMessage('send-failure-session', 'Follow up'))
      .rejects.toThrow('provider process exited');

    expect(gateway.hasSession('send-failure-session')).toBe(false);
    expect(close).toHaveBeenCalledTimes(1);
    expect(db.session.updateMany).toHaveBeenCalledWith({
      where: { sessionId: 'send-failure-session', status: 'ACTIVE' },
      data: { status: 'IDLE' },
    });
    await gateway.stopAll();
  });

  it('persists STOPPED and removes the session even when adapter close fails', async () => {
    const db = createDatabase();
    const close = vi.fn().mockRejectedValue(new Error('provider close failed'));
    const handle = { sessionId: 'close-failure-session', configId: 'cea', send: vi.fn(), close };
    const adapter = {
      createSession: vi.fn().mockResolvedValue(handle),
      listSessions: vi.fn().mockResolvedValue([]),
      stop: vi.fn(),
      stopAll: vi.fn().mockResolvedValue(undefined),
    };
    const eventBus = {
      publish: vi.fn().mockResolvedValue(undefined),
      publishStatus: vi.fn().mockResolvedValue(undefined),
    };
    const gateway = new SessionGateway(
      adapter as unknown as import('../adapters/adapter.js').GatewayAdapter,
      eventBus as unknown as EventBus,
      db as unknown as PrismaClient,
      60_000,
    );

    await gateway.createSession('close-failure', 'Start');
    await expect(gateway.stopSession('close-failure-session'))
      .rejects.toThrow('marked STOPPED');

    expect(gateway.hasSession('close-failure-session')).toBe(false);
    expect(db.session.updateMany).toHaveBeenCalledWith({
      where: { sessionId: 'close-failure-session' },
      data: { status: 'STOPPED' },
    });
  });

  it('keeps a session active and retries hibernation after adapter close fails', async () => {
    vi.useFakeTimers();
    const db = createDatabase();
    const close = vi.fn()
      .mockRejectedValueOnce(new Error('temporary close failure'))
      .mockResolvedValue(undefined);
    const handle = { sessionId: 'hibernate-session', configId: 'cea', send: vi.fn(), close };
    const adapter = {
      createSession: vi.fn().mockResolvedValue(handle),
      listSessions: vi.fn().mockResolvedValue([]),
      stop: vi.fn(),
      stopAll: vi.fn().mockResolvedValue(undefined),
    };
    const eventBus = {
      publish: vi.fn().mockResolvedValue(undefined),
      publishStatus: vi.fn().mockResolvedValue(undefined),
    };
    const gateway = new SessionGateway(
      adapter as unknown as import('../adapters/adapter.js').GatewayAdapter,
      eventBus as unknown as EventBus,
      db as unknown as PrismaClient,
      10,
    );
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await gateway.createSession('hibernate', 'Start');
    await vi.advanceTimersByTimeAsync(10);
    expect(gateway.hasSession('hibernate-session')).toBe(true);
    expect(db.session.updateMany).not.toHaveBeenCalledWith({
      where: { sessionId: 'hibernate-session' },
      data: { status: 'IDLE' },
    });

    await vi.advanceTimersByTimeAsync(10);
    expect(gateway.hasSession('hibernate-session')).toBe(false);
    expect(db.session.updateMany).toHaveBeenCalledWith({
      where: { sessionId: 'hibernate-session' },
      data: { status: 'IDLE' },
    });
    expect(close).toHaveBeenCalledTimes(2);
    log.mockRestore();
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
  it('enforces creator ownership when checking and listing sessions', async () => {
    const db = createDatabase();
    db.session.findFirst.mockResolvedValueOnce({ status: 'ACTIVE' }).mockResolvedValueOnce(null);
    const gateway = new SessionGateway(new MockAdapter(), { publish: vi.fn(), publishStatus: vi.fn() } as unknown as EventBus, db as unknown as PrismaClient, 60_000);
    expect(await gateway.hasStoredSession('owned-session', 'creator-a')).toBe(true);
    expect(db.session.findFirst).toHaveBeenCalledWith({ where: { sessionId: 'owned-session', creatorId: 'creator-a' }, select: { status: true } });
    expect(await gateway.hasStoredSession('other-session', 'creator-a')).toBe(false);
    await gateway.listSessions('creator-a');
    expect(db.session.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { status: { not: 'STOPPED' }, creatorId: 'creator-a' } }));
    await gateway.stopAll();
  });
  it('rejects new creator sessions while emergency stop is active', async () => {
    const db = createDatabase();
    db.creatorSafetyState.findUnique.mockResolvedValueOnce({ emergencyStopped: true });
    const adapter = new MockAdapter();
    const create = vi.spyOn(adapter, 'createSession');
    const gateway = new SessionGateway(
      adapter,
      { publish: vi.fn(), publishStatus: vi.fn() } as unknown as EventBus,
      db as unknown as PrismaClient,
      60_000,
    );

    await expect(gateway.createSession('blocked', 'Must not run', undefined, 'creator-a'))
      .rejects.toThrow('emergency control');
    expect(create).not.toHaveBeenCalled();
    await gateway.stopAll();
  });

  it('keeps Emergency Stop independent of an in-flight provider send and blocks later messages', async () => {
    const db = createDatabase();
    db.session.findFirst.mockResolvedValue({ sessionId: 'owned-session' });
    db.session.findMany.mockResolvedValue([{ sessionId: 'owned-session' }]);
    let finishSend!: () => void;
    const sendGate = new Promise<void>((resolve) => { finishSend = resolve; });
    const close = vi.fn().mockResolvedValue(undefined);
    const handle = {
      sessionId: 'owned-session',
      configId: 'cea',
      send: vi.fn(() => sendGate),
      close,
    };
    const adapter = {
      createSession: vi.fn().mockResolvedValue(handle),
      listSessions: vi.fn().mockResolvedValue([]),
      stop: vi.fn(),
      stopAll: vi.fn().mockResolvedValue(undefined),
    };
    const gateway = new SessionGateway(
      adapter as unknown as import('../adapters/adapter.js').GatewayAdapter,
      { publish: vi.fn(), publishStatus: vi.fn() } as unknown as EventBus,
      db as unknown as PrismaClient,
      60_000,
    );

    await gateway.createSession('owned', 'Start', undefined, 'creator-a');
    const sending = gateway.sendMessage('owned-session', 'In flight', undefined, 'creator-a');
    await Promise.resolve();
    await Promise.resolve();
    const stopping = gateway.stopCreatorSessions('creator-a');

    // Stop must close the provider even though send() has not settled.
    await stopping;
    expect(close).toHaveBeenCalledTimes(1);
    expect(db.session.updateMany).toHaveBeenCalledWith({
      where: { sessionId: 'owned-session' },
      data: { status: 'STOPPED' },
    });

    finishSend();
    await sending;
    db.creatorSafetyState.findUnique.mockResolvedValueOnce({ emergencyStopped: true });
    await expect(gateway.sendMessage('owned-session', 'After stop', undefined, 'creator-a'))
      .rejects.toThrow('emergency control');
    expect(handle.send).toHaveBeenCalledTimes(1);
    await gateway.stopAll();
  });

  it('bounds provider close during Emergency Stop and persists STOPPED first', async () => {
    vi.useFakeTimers();
    const db = createDatabase();
    const close = vi.fn(() => new Promise<void>(() => undefined));
    const handle = { sessionId: 'hung-close-session', configId: 'cea', send: vi.fn(), close };
    const adapter = {
      createSession: vi.fn().mockResolvedValue(handle),
      listSessions: vi.fn().mockResolvedValue([]),
      stop: vi.fn(),
      stopAll: vi.fn().mockResolvedValue(undefined),
    };
    const gateway = new SessionGateway(
      adapter as unknown as import('../adapters/adapter.js').GatewayAdapter,
      { publish: vi.fn(), publishStatus: vi.fn() } as unknown as EventBus,
      db as unknown as PrismaClient,
      60_000,
    );
    await gateway.createSession('hung-close', 'Start');
    const stopping = gateway.stopSession('hung-close-session');
    await Promise.resolve();
    expect(db.session.updateMany).toHaveBeenCalledWith({
      where: { sessionId: 'hung-close-session' },
      data: { status: 'STOPPED' },
    });
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(stopping).rejects.toThrow('did not close cleanly');
    expect(gateway.hasSession('hung-close-session')).toBe(false);
    await gateway.stopAll();
  });

});
