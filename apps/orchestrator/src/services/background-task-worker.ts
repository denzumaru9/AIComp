import { Prisma, type PrismaClient } from '@prisma/client';

const LEASE_MS = 30_000;
const POLL_MS = 2_000;

export class BackgroundTaskWorker {
  private running = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private wake: (() => void) | undefined;
  private loopPromise: Promise<void> | undefined;

  constructor(private readonly db: PrismaClient, private readonly workerId: string) {}

  start() {
    if (this.running) return;
    this.running = true;
    this.loopPromise = this.loop();
    console.log(`[AIComp] Background task worker started: ${this.workerId}`);
  }

  async stop() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.wake?.();
    await this.loopPromise;
    this.loopPromise = undefined;
  }

  private async loop() {
    while (this.running) {
      try { await this.runOnce(); }
      catch (error) { console.error('[AIComp] Background worker iteration failed:', error); }
      if (this.running) await new Promise<void>((resolve) => {
        this.wake = resolve;
        this.timer = setTimeout(() => { this.wake = undefined; resolve(); }, POLL_MS);
      });
    }
  }

  async runOnce(now = new Date()): Promise<boolean> {
    // Recover expired leases. The version counter fences off workers that wake up late.
    await this.db.backgroundTask.updateMany({
      where: { status: 'RUNNING', leaseExpiresAt: { lte: now }, attempts: { gte: 3 } },
      data: { status: 'FAILED', completedAt: now, leaseOwner: null, leaseExpiresAt: null, heartbeatAt: null,
        errorCode: 'WORKER_LEASE_EXPIRED_MAX_ATTEMPTS' },
    });
    await this.db.backgroundTask.updateMany({
      where: { status: 'RUNNING', leaseExpiresAt: { lte: now }, attempts: { lt: 3 } },
      data: { status: 'RETRY_WAIT', nextRunAt: now, leaseOwner: null, leaseExpiresAt: null, heartbeatAt: null,
        errorCode: 'WORKER_LEASE_EXPIRED' },
    });
    const candidate = await this.db.backgroundTask.findFirst({
      where: { status: { in: ['QUEUED', 'RETRY_WAIT'] }, nextRunAt: { lte: now } },
      orderBy: [{ nextRunAt: 'asc' }, { createdAt: 'asc' }],
    });
    if (!candidate) return false;
    const claimed = await this.db.backgroundTask.updateMany({
      where: { id: candidate.id, status: candidate.status, nextRunAt: { lte: now } },
      data: { status: 'RUNNING', attempts: { increment: 1 }, leaseVersion: { increment: 1 },
        leaseOwner: this.workerId, leaseExpiresAt: new Date(now.getTime() + LEASE_MS), heartbeatAt: now,
        startedAt: candidate.startedAt ?? now },
    });
    if (claimed.count !== 1) return false;
    const task = await this.db.backgroundTask.findFirst({ where: { id: candidate.id, leaseOwner: this.workerId } });
    if (!task) return false;

    const [permission, safety, creator] = await Promise.all([
      this.db.creatorPermission.findUnique({ where: { creatorId_resource_action: {
        creatorId: task.creatorId, resource: 'background_task', action: 'manage' } }, select: { granted: true } }),
      this.db.creatorSafetyState.findUnique({ where: { creatorId: task.creatorId }, select: { emergencyStopped: true } }),
      this.db.creator.findUnique({ where: { id: task.creatorId }, select: { disabledAt: true } }),
    ]);
    if (!permission?.granted || safety?.emergencyStopped || !creator || creator.disabledAt) {
      await this.db.backgroundTask.updateMany({
        where: { id: task.id, status: 'RUNNING', leaseOwner: this.workerId, leaseVersion: task.leaseVersion },
        data: { status: 'PAUSED', leaseOwner: null, leaseExpiresAt: null, heartbeatAt: null,
          errorCode: safety?.emergencyStopped ? 'CREATOR_EMERGENCY_STOP' : !creator || creator.disabledAt ? 'CREATOR_DISABLED' : 'PERMISSION_REVOKED' },
      });
      await this.db.securityAuditLog.create({ data: { creatorId: task.creatorId, action: 'background_task.execution_blocked',
        outcome: 'denied', metadata: { taskId: task.id } } });
      return true;
    }

    try {
      // Only an allowlisted, read-only diagnostic is executable in this first runtime slice.
      if (task.type !== 'SYSTEM_HEALTH_CHECK') throw new Error('UNSUPPORTED_TASK_TYPE');
      await this.db.$queryRaw`SELECT 1`;
      const result = { status: 'ok', database: 'connected', checkedAt: now.toISOString(), workerId: this.workerId };
      const completed = await this.db.backgroundTask.updateMany({
        where: { id: task.id, status: 'RUNNING', leaseOwner: this.workerId, leaseVersion: task.leaseVersion },
        data: { status: 'SUCCEEDED', result: result as unknown as Prisma.InputJsonValue,
          completedAt: new Date(), leaseOwner: null, leaseExpiresAt: null, heartbeatAt: null, errorCode: null },
      });
      if (completed.count === 1) {
        await this.db.securityAuditLog.create({ data: { creatorId: task.creatorId, action: 'background_task.succeeded',
          outcome: 'success', metadata: { taskId: task.id, leaseVersion: task.leaseVersion } } });
      }
    } catch {
      const retry = task.attempts < task.maxAttempts;
      const delayMs = Math.min(60_000, 2 ** task.attempts * 1_000);
      await this.db.backgroundTask.updateMany({
        where: { id: task.id, status: 'RUNNING', leaseOwner: this.workerId, leaseVersion: task.leaseVersion },
        data: { status: retry ? 'RETRY_WAIT' : 'FAILED', nextRunAt: new Date(now.getTime() + delayMs),
          completedAt: retry ? null : new Date(), errorCode: 'TASK_EXECUTION_FAILED',
          leaseOwner: null, leaseExpiresAt: null, heartbeatAt: null },
      });
      await this.db.securityAuditLog.create({ data: { creatorId: task.creatorId, action: 'background_task.failed',
        outcome: retry ? 'retry_scheduled' : 'failed', metadata: { taskId: task.id, attempt: task.attempts } } });
    }
    return true;
  }
}
