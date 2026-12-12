import { Prisma, type PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AuthError('Request body must be an object', 400);
  return value as Record<string, unknown>;
}
function onlyKeys(body: Record<string, unknown>, allowed: string[]) {
  for (const key of Object.keys(body)) if (!allowed.includes(key)) throw new AuthError(`Unknown background task field: ${key}`, 400);
}
const TERMINAL = ['SUCCEEDED', 'FAILED', 'CANCELLED'] as const;

export class BackgroundTaskService {
  constructor(private readonly db: PrismaClient) {}

  async create(creatorId: string, input: unknown, idempotencyKey: string) {
    const body = object(input);
    onlyKeys(body, ['type', 'title', 'runAt']);
    if (body.type !== 'SYSTEM_HEALTH_CHECK') throw new AuthError('Unsupported background task type', 400);
    const title = body.title;
    if (typeof title !== 'string' || !title.trim() || title.trim().length > 120) {
      throw new AuthError('title must contain 1–120 characters', 400);
    }
    if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      throw new AuthError('A valid Idempotency-Key header is required', 400);
    }
    const now = new Date();
    const runAt = body.runAt === undefined ? now : new Date(String(body.runAt));
    if (!Number.isFinite(runAt.getTime()) || runAt.getTime() < now.getTime() - 30_000
      || runAt.getTime() > now.getTime() + 30 * 24 * 60 * 60 * 1000) {
      throw new AuthError('runAt must be now or within the next 30 days', 400);
    }
    const existing = await this.db.backgroundTask.findFirst({ where: { creatorId, idempotencyKey } });
    if (existing) return { task: existing, replayed: true };
    try {
      return await this.db.$transaction(async (tx) => {
        const task = await tx.backgroundTask.create({
          data: { creatorId, type: 'SYSTEM_HEALTH_CHECK', title: title.trim(), payload: {} as Prisma.InputJsonValue,
            idempotencyKey, runAt, nextRunAt: runAt, status: 'QUEUED', maxAttempts: 3 },
        });
        await tx.securityAuditLog.create({ data: { creatorId, action: 'background_task.create', outcome: 'success',
          metadata: { taskId: task.id, type: task.type, runAt: task.runAt instanceof Date ? task.runAt.toISOString() : null } } });
        return { task, replayed: false };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      // Two concurrent requests can both miss the initial lookup. If the unique
      // Creator/idempotency constraint wins the race, return the committed task.
      const code = error && typeof error === 'object' && 'code' in error
        ? (error as { code?: unknown }).code : undefined;
      if (code === 'P2002' || code === 'P2034') {
        const raced = await this.db.backgroundTask.findFirst({ where: { creatorId, idempotencyKey } });
        if (raced) return { task: raced, replayed: true };
      }
      throw error;
    }
  }

  async list(creatorId: string, limit = 20) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new AuthError('limit must be from 1 to 50', 400);
    return this.db.backgroundTask.findMany({ where: { creatorId }, orderBy: { createdAt: 'desc' }, take: limit });
  }

  async get(creatorId: string, id: string) {
    const task = await this.db.backgroundTask.findFirst({ where: { id, creatorId } });
    if (!task) throw new AuthError('Background task not found', 404);
    return task;
  }

  async pause(creatorId: string, id: string) {
    const changed = await this.db.backgroundTask.updateMany({
      where: { id, creatorId, status: { in: ['QUEUED', 'RETRY_WAIT', 'RUNNING'] } },
      data: { status: 'PAUSED', leaseOwner: null, leaseExpiresAt: null, heartbeatAt: null },
    });
    if (changed.count !== 1) throw new AuthError('Task cannot be paused in its current state', 409);
    await this.audit(creatorId, 'background_task.pause', id);
    return this.get(creatorId, id);
  }

  async resume(creatorId: string, id: string) {
    const changed = await this.db.backgroundTask.updateMany({
      where: { id, creatorId, status: 'PAUSED', attempts: { lt: 3 } },
      data: { status: 'QUEUED', nextRunAt: new Date(), errorCode: null },
    });
    if (changed.count !== 1) throw new AuthError('Task cannot be resumed; it may be terminal or out of retries', 409);
    await this.audit(creatorId, 'background_task.resume', id);
    return this.get(creatorId, id);
  }

  async cancel(creatorId: string, id: string) {
    const changed = await this.db.backgroundTask.updateMany({
      where: { id, creatorId, status: { notIn: [...TERMINAL] } },
      data: { status: 'CANCELLED', completedAt: new Date(), leaseOwner: null, leaseExpiresAt: null, heartbeatAt: null },
    });
    if (changed.count !== 1) throw new AuthError('Task not found or already terminal', 409);
    await this.audit(creatorId, 'background_task.cancel', id);
    return this.get(creatorId, id);
  }

  private async audit(creatorId: string, action: string, taskId: string) {
    await this.db.securityAuditLog.create({ data: { creatorId, action, outcome: 'success', metadata: { taskId } } });
  }
}
