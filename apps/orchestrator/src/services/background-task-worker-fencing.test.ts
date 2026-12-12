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
});
