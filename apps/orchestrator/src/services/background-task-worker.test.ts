import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { BackgroundTaskWorker } from './background-task-worker.js';

describe('BackgroundTaskWorker', () => {
  it('claims with a lease and completes only while its fencing token is current', async () => {
    const task = {
      id: 'task-a', creatorId: 'creator-a', type: 'SYSTEM_HEALTH_CHECK', status: 'RUNNING',
      attempts: 1, maxAttempts: 3, leaseVersion: 1,
    };
    const updateMany = vi.fn()
      .mockResolvedValueOnce({ count: 0 }) // expired leases at retry limit
      .mockResolvedValueOnce({ count: 0 }) // expired leases eligible for retry
      .mockResolvedValueOnce({ count: 1 }) // claim
      .mockResolvedValueOnce({ count: 1 }); // complete
    const db = {
      backgroundTask: { updateMany, findFirst: vi.fn().mockResolvedValueOnce({ id: 'task-candidate', status: 'QUEUED' }).mockResolvedValueOnce(task) },
      creatorPermission: { findUnique: vi.fn().mockResolvedValue({ granted: true }) },
      creatorSafetyState: { findUnique: vi.fn().mockResolvedValue({ emergencyStopped: false }) },
      creator: { findUnique: vi.fn().mockResolvedValue({ disabledAt: null }) },
      securityAuditLog: { create: vi.fn().mockResolvedValue({}) },
      $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'worker-test');
    await expect(worker.runOnce(new Date('2026-12-12T00:00:00.000Z'))).resolves.toBe(true);
    expect(updateMany).toHaveBeenNthCalledWith(3, expect.objectContaining({
      where: expect.objectContaining({ id: 'task-candidate', status: 'QUEUED' }),
      data: expect.objectContaining({ status: 'RUNNING', leaseOwner: 'worker-test' }),
    }));
    expect(updateMany).toHaveBeenNthCalledWith(4, expect.objectContaining({
      where: expect.objectContaining({ id: 'task-a', status: 'RUNNING', leaseOwner: 'worker-test', leaseVersion: 1 }),
      data: expect.objectContaining({ status: 'SUCCEEDED' }),
    }));
  });

  it('pauses rather than executing when the Creator permission has been revoked', async () => {
    const task = { id: 'task-a', creatorId: 'creator-a', type: 'SYSTEM_HEALTH_CHECK', attempts: 1, maxAttempts: 3, leaseVersion: 1 };
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const db = {
      backgroundTask: { updateMany, findFirst: vi.fn().mockResolvedValueOnce({ id: 'task-a', status: 'QUEUED' }).mockResolvedValueOnce(task) },
      creatorPermission: { findUnique: vi.fn().mockResolvedValue({ granted: false }) },
      creatorSafetyState: { findUnique: vi.fn().mockResolvedValue({ emergencyStopped: false }) },
      creator: { findUnique: vi.fn().mockResolvedValue({ disabledAt: null }) },
      securityAuditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const worker = new BackgroundTaskWorker(db as unknown as PrismaClient, 'worker-test');
    await worker.runOnce(new Date());
    expect(updateMany).toHaveBeenCalledTimes(4);
    expect(updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'task-a', leaseVersion: 1 }),
      data: expect.objectContaining({ status: 'PAUSED', errorCode: 'PERMISSION_REVOKED' }),
    }));
  });
});
