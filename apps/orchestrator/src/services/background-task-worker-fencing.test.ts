import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { BackgroundTaskWorker } from './background-task-worker.js';

describe('BackgroundTaskWorker fencing under lease takeover', () => {
  it('does not complete or audit work after another worker has taken the lease', async () => {
    const candidate = {
      id: 'task-takeover',
      creatorId: 'creator-a',
      type: 'SYSTEM_HEALTH_CHECK',
      status: 'QUEUED',
      startedAt: null,
      nextRunAt: new Date('2026-12-12T00:00:00.000Z'),
      leaseVersion: 6,
    };
    const leasedTask = {
      id: candidate.id,
      creatorId: candidate.creatorId,
      type: candidate.type,
      status: 'RUNNING',
      attempts: 1,
      maxAttempts: 3,
      leaseVersion: 7,
      leaseOwner: 'worker-old',
    };
    const updateMany = vi.fn()
      .mockResolvedValueOnce({ count: 1 }) // Atomic claim by worker-old.
      .mockResolvedValueOnce({ count: 0 }); // Fencing rejects completion after takeover.
    const auditCreate = vi.fn().mockResolvedValue({});
    const tx = {
      backgroundTask: { updateMany },
      securityAuditLog: { create: auditCreate },
      creatorPermission: { findUnique: vi.fn().mockResolvedValue({ granted: true }) },
      creatorSafetyState: { findUnique: vi.fn().mockResolvedValue({ emergencyStopped: false }) },
      creator: { findUnique: vi.fn().mockResolvedValue({ disabledAt: null }) },
    };
    const db = {
      backgroundTask: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn()
          .mockResolvedValueOnce(candidate)
          .mockResolvedValueOnce(leasedTask),
      },
      creatorPermission: tx.creatorPermission,
      creatorSafetyState: tx.creatorSafetyState,
      creator: tx.creator,
      $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'worker-old');

    await expect(worker.runOnce(new Date('2026-12-12T00:00:00.000Z'))).resolves.toBe(true);

    expect(updateMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({
        id: 'task-takeover',
        status: 'RUNNING',
        leaseOwner: 'worker-old',
        leaseVersion: 7,
      }),
      data: expect.objectContaining({ status: 'SUCCEEDED' }),
    }));
    // Only the initial claim is audited. The stale completion is rejected and has no audit.
    expect(auditCreate).toHaveBeenCalledTimes(1);
    expect(auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'background_task.claimed' }),
    }));
  });

  it('does not read a replacement lease when two processes share the same worker identity', async () => {
    const candidate = {
      id: 'task-shared-worker-id', creatorId: 'creator-a', type: 'SYSTEM_HEALTH_CHECK',
      status: 'QUEUED', startedAt: null, nextRunAt: new Date('2026-12-12T00:00:00.000Z'),
      leaseVersion: 4,
    };
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const auditCreate = vi.fn().mockResolvedValue({});
    const tx = { backgroundTask: { updateMany }, securityAuditLog: { create: auditCreate } };
    const findFirst = vi.fn().mockResolvedValueOnce(candidate).mockResolvedValueOnce(null);
    const db = {
      backgroundTask: { findMany: vi.fn().mockResolvedValue([]), findFirst },
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
      $queryRaw: vi.fn(),
      creatorPermission: { findUnique: vi.fn() },
      creatorSafetyState: { findUnique: vi.fn() },
      creator: { findUnique: vi.fn() },
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'worker-shared');

    await expect(worker.runOnce(new Date('2026-12-12T00:00:00.000Z'))).resolves.toBe(false);

    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: candidate.id, leaseVersion: 4 }),
      data: expect.objectContaining({ leaseVersion: { increment: 1 } }),
    }));
    expect(findFirst).toHaveBeenNthCalledWith(2, {
      where: { id: candidate.id, leaseOwner: 'worker-shared', leaseVersion: 5 },
    });
    expect(auditCreate).toHaveBeenCalledTimes(1);
    expect(db.$queryRaw).not.toHaveBeenCalled();
    expect(db.creatorPermission.findUnique).not.toHaveBeenCalled();
  });

});
