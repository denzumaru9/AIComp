import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { BackgroundTaskWorker } from './background-task-worker.js';

// CI supplies a migrated PostgreSQL service. Local runs without DATABASE_URL skip
// these tests rather than silently substituting mocks.
const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)('BackgroundTaskWorker PostgreSQL integration', () => {
  const db = new PrismaClient();
  const creatorIds: string[] = [];

  async function createCreator() {
    const suffix = randomUUID();
    const creator = await db.creator.create({
      data: {
        email: `phase11-worker-${suffix}@integration.invalid`,
        displayName: 'Phase 11 PostgreSQL integration',
        passwordHash: 'integration-only-not-a-real-password',
        permissions: {
          create: { resource: 'background_task', action: 'manage', granted: true },
        },
      },
    });
    creatorIds.push(creator.id);
    return creator;
  }

  async function createTask(
    creatorId: string,
    overrides: Partial<{
      status: 'QUEUED' | 'RUNNING' | 'RETRY_WAIT';
      attempts: number;
      maxAttempts: number;
      leaseOwner: string | null;
      leaseExpiresAt: Date | null;
      leaseVersion: number;
      nextRunAt: Date;
    }> = {},
  ) {
    return db.backgroundTask.create({
      data: {
        creatorId,
        type: 'SYSTEM_HEALTH_CHECK',
        title: 'PostgreSQL worker integration',
        payload: {},
        idempotencyKey: randomUUID(),
        ...overrides,
      },
    });
  }

  beforeAll(async () => {
    await db.$connect();
  });

  afterEach(async () => {
    for (const creatorId of creatorIds.splice(0)) {
      await db.securityAuditLog.deleteMany({ where: { creatorId } });
      await db.creator.delete({ where: { id: creatorId } });
    }
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it('recovers an expired lease in PostgreSQL and fences the stale owner', async () => {
    const creator = await createCreator();
    const now = new Date();
    const expiredAt = new Date(now.getTime() - 1_000);
    const task = await createTask(creator.id, {
      status: 'RUNNING',
      attempts: 1,
      maxAttempts: 3,
      leaseOwner: 'worker-that-crashed',
      leaseExpiresAt: expiredAt,
      leaseVersion: 7,
    });

    const worker = new BackgroundTaskWorker(db, 'replacement-worker');
    await expect(worker.runOnce(now)).resolves.toBe(false);

    const recovered = await db.backgroundTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(recovered.status).toBe('RETRY_WAIT');
    expect(recovered.attempts).toBe(1);
    expect(recovered.leaseOwner).toBeNull();
    expect(recovered.leaseExpiresAt).toBeNull();
    expect(recovered.heartbeatAt).toBeNull();
    expect(recovered.leaseVersion).toBe(7);
    expect(recovered.errorCode).toBe('WORKER_LEASE_EXPIRED');
    expect(recovered.nextRunAt.getTime()).toBe(now.getTime() + 2_000);

    const staleCompletion = await db.backgroundTask.updateMany({
      where: {
        id: task.id,
        creatorId: creator.id,
        status: 'RUNNING',
        leaseOwner: 'worker-that-crashed',
        leaseVersion: 7,
        leaseExpiresAt: { gt: new Date() },
      },
      data: { status: 'SUCCEEDED' },
    });
    expect(staleCompletion.count).toBe(0);

    const audit = await db.securityAuditLog.findMany({
      where: { creatorId: creator.id, action: 'background_task.lease_expired' },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]?.outcome).toBe('retry_scheduled');
    expect(audit[0]?.metadata).toMatchObject({
      taskId: task.id,
      leaseVersion: 7,
      attempt: 1,
      maxAttempts: 3,
    });
  });

  it('renews a live PostgreSQL lease and records its heartbeat atomically', async () => {
    const creator = await createCreator();
    const previousExpiry = new Date(Date.now() + 5_000);
    const task = await createTask(creator.id, {
      status: 'RUNNING',
      attempts: 1,
      maxAttempts: 3,
      leaseOwner: 'heartbeat-worker',
      leaseExpiresAt: previousExpiry,
      leaseVersion: 3,
    });

    const worker = new BackgroundTaskWorker(db, 'heartbeat-worker');
    const renewLease = (worker as unknown as {
      renewLease: (lease: {
        id: string;
        creatorId: string;
        leaseOwner: string;
        leaseVersion: number;
        attempts: number;
        maxAttempts: number;
      }) => Promise<boolean>;
    }).renewLease;

    await expect(renewLease.call(worker, {
      id: task.id,
      creatorId: creator.id,
      leaseOwner: 'heartbeat-worker',
      leaseVersion: 3,
      attempts: 1,
      maxAttempts: 3,
    })).resolves.toBe(true);

    const renewed = await db.backgroundTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(renewed.heartbeatAt).toBeInstanceOf(Date);
    expect(renewed.leaseExpiresAt?.getTime()).toBeGreaterThan(previousExpiry.getTime());

    const audit = await db.securityAuditLog.findMany({
      where: { creatorId: creator.id, action: 'background_task.heartbeat' },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]?.outcome).toBe('success');
    expect(audit[0]?.metadata).toMatchObject({ taskId: task.id, leaseVersion: 3 });
  });

  it('allows only one PostgreSQL worker to claim and complete a due task', async () => {
    const creator = await createCreator();
    const task = await createTask(creator.id);

    const first = new BackgroundTaskWorker(db, 'postgres-worker-a');
    const second = new BackgroundTaskWorker(db, 'postgres-worker-b');
    const outcomes = await Promise.allSettled([first.runOnce(), second.runOnce()]);

    // A serializable transaction may make the losing contender retry on its next
    // poll; regardless, the persisted state must show exactly one claim/attempt.
    const persisted = await db.backgroundTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(persisted.status).toBe('SUCCEEDED');
    expect(persisted.attempts).toBe(1);
    expect(persisted.leaseVersion).toBe(1);
    expect(persisted.leaseOwner).toBeNull();

    const claimed = await db.securityAuditLog.count({
      where: { creatorId: creator.id, action: 'background_task.claimed' },
    });
    const succeeded = await db.securityAuditLog.count({
      where: { creatorId: creator.id, action: 'background_task.succeeded' },
    });
    expect(claimed).toBe(1);
    expect(succeeded).toBe(1);
    expect(outcomes.some((outcome) => outcome.status === 'fulfilled')).toBe(true);
    const rejected = outcomes.filter((outcome) => outcome.status === 'rejected');
    expect(rejected.every((outcome) => (outcome as PromiseRejectedResult).reason?.code === 'P2034')).toBe(true);
  });

  it('rejects stale fencing tokens and expired leases in PostgreSQL without heartbeat audit', async () => {
    const creator = await createCreator();
    const liveExpiry = new Date(Date.now() + 20_000);
    const staleTask = await createTask(creator.id, {
      status: 'RUNNING',
      attempts: 1,
      maxAttempts: 3,
      leaseOwner: 'current-worker',
      leaseExpiresAt: liveExpiry,
      leaseVersion: 9,
    });
    const expiredAt = new Date(Date.now() - 1_000);
    const expiredTask = await createTask(creator.id, {
      status: 'RUNNING',
      attempts: 1,
      maxAttempts: 3,
      leaseOwner: 'expired-worker',
      leaseExpiresAt: expiredAt,
      leaseVersion: 4,
    });

    const worker = new BackgroundTaskWorker(db, 'current-worker');
    const renewLease = (worker as unknown as {
      renewLease: (lease: {
        id: string;
        creatorId: string;
        leaseOwner: string;
        leaseVersion: number;
        attempts: number;
        maxAttempts: number;
      }) => Promise<boolean>;
    }).renewLease;

    await expect(renewLease.call(worker, {
      id: staleTask.id,
      creatorId: creator.id,
      leaseOwner: 'current-worker',
      leaseVersion: 8,
      attempts: 1,
      maxAttempts: 3,
    })).resolves.toBe(false);

    await expect(renewLease.call(worker, {
      id: expiredTask.id,
      creatorId: creator.id,
      leaseOwner: 'expired-worker',
      leaseVersion: 4,
      attempts: 1,
      maxAttempts: 3,
    })).resolves.toBe(false);

    const [stalePersisted, expiredPersisted] = await Promise.all([
      db.backgroundTask.findUniqueOrThrow({ where: { id: staleTask.id } }),
      db.backgroundTask.findUniqueOrThrow({ where: { id: expiredTask.id } }),
    ]);
    expect(stalePersisted.heartbeatAt).toBeNull();
    expect(stalePersisted.leaseExpiresAt?.getTime()).toBe(liveExpiry.getTime());
    expect(expiredPersisted.heartbeatAt).toBeNull();
    expect(expiredPersisted.leaseExpiresAt?.getTime()).toBe(expiredAt.getTime());

    const heartbeatAudits = await db.securityAuditLog.count({
      where: { creatorId: creator.id, action: 'background_task.heartbeat' },
    });
    expect(heartbeatAudits).toBe(0);
  });

  it('reconnects after PostgreSQL terminates the worker session', async () => {
    // Use a dedicated Prisma pool so the admin connection can terminate exactly
    // the worker backend without interrupting the shared integration-test client.
    const workerUrl = new URL(databaseUrl!);
    workerUrl.searchParams.set('application_name', `phase11-reconnect-${randomUUID()}`);
    const workerDb = new PrismaClient({ datasources: { db: { url: workerUrl.toString() } } });

    try {
      await workerDb.$connect();
      const before = await workerDb.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid()::int AS pid`;
      const terminated = await db.$queryRaw<Array<{ terminated: boolean }>>`
        SELECT pg_terminate_backend(${before[0]!.pid}::int) AS terminated
      `;
      expect(terminated[0]?.terminated).toBe(true);

      // Prisma may surface one stale-socket error before its pool reconnects.
      // Retry a bounded number of times; never silently treat a failed query as recovery.
      let recoveredPid: number | undefined;
      let lastError: unknown;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        try {
          const recovered = await workerDb.$queryRaw<Array<{ pid: number; ok: number }>>`
            SELECT pg_backend_pid()::int AS pid, 1::int AS ok
          `;
          if (recovered[0]?.ok === 1) {
            recoveredPid = recovered[0].pid;
            break;
          }
        } catch (error) {
          lastError = error;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      }

      expect(recoveredPid, `worker did not reconnect: ${String(lastError)}`).toBeDefined();
      expect(recoveredPid).not.toBe(before[0]!.pid);
    } finally {
      await workerDb.$disconnect();
    }
  });

});
