import { Prisma, type PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';
import { assembleMarketingDraft, type MarketingChannel } from '../engine/marketing-draft.js';

function bodyObject(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AuthError('Request body must be a JSON object', 400);
  return input as Record<string, unknown>;
}
function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new AuthError(`${field} is invalid`, 400);
  return value.trim();
}
function onlyKeys(body: Record<string, unknown>, allowed: string[]) {
  for (const key of Object.keys(body)) if (!allowed.includes(key)) throw new AuthError(`Unknown marketing draft field: ${key}`, 400);
}

async function assertNotEmergencyStopped(tx: Prisma.TransactionClient, creatorId: string): Promise<void> {
  const state = await tx.creatorSafetyState.findUnique({
    where: { creatorId },
    select: { emergencyStopped: true },
  });
  if (state?.emergencyStopped) throw new AuthError('JARVIS is stopped by the creator emergency control', 423);
}

function assemble(input: Parameters<typeof assembleMarketingDraft>[0]) {
  try {
    return assembleMarketingDraft(input);
  } catch (error) {
    if (error instanceof TypeError) throw new AuthError(error.message, 400);
    throw error;
  }
}

export class MarketingDraftService {
  constructor(private readonly db: PrismaClient) {}

  async create(creatorId: string, blueprintId: string, input: unknown) {
    const body = bodyObject(input);
    onlyKeys(body, ['channel', 'audienceHypothesis', 'contentGoal', 'creatorAssumptions']);
    const blueprint = await this.db.productServiceBlueprint.findFirst({
      where: { id: blueprintId, creatorId },
    });
    if (!blueprint) throw new AuthError('Blueprint not found', 404);
    if (blueprint.status !== 'APPROVED_FOR_PLANNING') throw new AuthError('Blueprint must be approved for planning', 409);
    assemble({
      blueprint: {
        id: blueprint.id,
        status: blueprint.status,
        title: blueprint.title,
        kind: blueprint.kind,
        customerSegment: blueprint.customerSegment,
        problemStatement: blueprint.problemStatement,
        desiredOutcome: blueprint.desiredOutcome,
        evidenceSnapshot: blueprint.evidenceSnapshot,
      },
      channel: body.channel as MarketingChannel,
      audienceHypothesis: text(body.audienceHypothesis, 'audienceHypothesis', 300),
      contentGoal: text(body.contentGoal, 'contentGoal', 300),
      creatorAssumptions: body.creatorAssumptions as string[] | undefined,
    });
    return this.db.$transaction(async (tx) => {
      // Re-check the emergency stop inside the persistence transaction.
      await assertNotEmergencyStopped(tx, creatorId);
      // Re-check the approval gate inside the same transaction as persistence.
      const current = await tx.productServiceBlueprint.findFirst({ where: { id: blueprintId, creatorId } });
      if (!current) throw new AuthError('Blueprint not found', 404);
      if (current.status !== 'APPROVED_FOR_PLANNING') throw new AuthError('Blueprint approval changed; reload it before creating a draft', 409);
      const result = assemble({
        blueprint: {
          id: current.id, status: current.status, title: current.title, kind: current.kind,
          customerSegment: current.customerSegment, problemStatement: current.problemStatement,
          desiredOutcome: current.desiredOutcome, evidenceSnapshot: current.evidenceSnapshot,
        },
        channel: body.channel as MarketingChannel,
        audienceHypothesis: text(body.audienceHypothesis, 'audienceHypothesis', 300),
        contentGoal: text(body.contentGoal, 'contentGoal', 300),
        creatorAssumptions: body.creatorAssumptions as string[] | undefined,
      });
      const draft = await tx.marketingDraft.create({
        data: {
          creatorId, blueprintId, channel: result.channel,
          audienceHypothesis: result.audienceHypothesis, contentGoal: result.contentGoal,
          evidenceSnapshot: result.evidence as unknown as Prisma.InputJsonValue,
          creatorAssumptions: result.creatorAssumptions,
          draftOutline: result.draftOutline, factualClaimPolicy: result.factualClaimPolicy,
          assemblerVersion: result.assemblerVersion, status: 'NEEDS_REVIEW',
        },
      });
      await tx.securityAuditLog.create({
        data: { creatorId, action: 'marketing_draft.create', outcome: 'success',
          metadata: { draftId: draft.id, blueprintId, evidenceCount: result.evidence.length } },
      });
      return draft;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async list(creatorId: string, limit = 20) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new AuthError('limit must be from 1 to 50', 400);
    return this.db.marketingDraft.findMany({ where: { creatorId }, orderBy: { updatedAt: 'desc' }, take: limit });
  }

  async get(creatorId: string, id: string) {
    const draft = await this.db.marketingDraft.findFirst({ where: { id, creatorId } });
    if (!draft) throw new AuthError('Marketing draft not found', 404);
    return draft;
  }

  async review(creatorId: string, id: string, input: unknown) {
    const body = bodyObject(input);
    onlyKeys(body, ['status', 'note']);
    if (body.status !== 'APPROVED' && body.status !== 'REJECTED') {
      throw new AuthError('status must be APPROVED or REJECTED', 400);
    }
    const note = body.note === undefined || body.note === null ? null : text(body.note, 'note', 2000);
    const reviewedStatus = body.status as 'APPROVED' | 'REJECTED';
    return this.db.$transaction(async (tx) => {
      // A stop activated after the HTTP boundary check must still block this review.
      await assertNotEmergencyStopped(tx, creatorId);
      const changed = await tx.marketingDraft.updateMany({
        where: { id, creatorId, status: 'NEEDS_REVIEW' },
        data: { status: reviewedStatus, reviewNote: note, reviewedAt: new Date() },
      });
      if (changed.count !== 1) {
        const exists = await tx.marketingDraft.findFirst({ where: { id, creatorId }, select: { id: true } });
        if (!exists) throw new AuthError('Marketing draft not found', 404);
        throw new AuthError('Marketing draft is no longer awaiting review', 409);
      }
      const draft = await tx.marketingDraft.findFirst({ where: { id, creatorId } });
      if (!draft) throw new AuthError('Marketing draft not found', 404);
      await tx.securityAuditLog.create({
        data: { creatorId, action: 'marketing_draft.review', outcome: 'success',
          metadata: { draftId: id, status: reviewedStatus } },
      });
      return draft;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
