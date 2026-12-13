import { Prisma, type PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';
import { assessOpportunity, type OpportunityCandidate } from '../engine/opportunity-intelligence.js';

function requestObject(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AuthError('Request body must be a JSON object', 400);
  return input as Record<string, unknown>;
}
function rejectUnknown(body: Record<string, unknown>, allowed: readonly string[]) {
  for (const key of Object.keys(body)) if (!allowed.includes(key)) throw new AuthError(`Unknown opportunity field: ${key}`, 400);
}
function requiredText(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new AuthError(`${field} is invalid`, 400);
  return value.trim();
}


async function assertNotEmergencyStopped(tx: Prisma.TransactionClient, creatorId: string): Promise<void> {
  const state = await tx.creatorSafetyState.findUnique({
    where: { creatorId },
    select: { emergencyStopped: true },
  });
  if (state?.emergencyStopped) {
    throw new AuthError('JARVIS is stopped by the creator emergency control', 423);
  }
}

export class OpportunityService {
  constructor(private readonly db: PrismaClient) {}

  async create(creatorId: string, input: unknown) {
    const body = requestObject(input);
    rejectUnknown(body, ['id', 'category', 'demandEvidenceCount', 'evidenceReferenceIds', 'customerFit', 'deliveryReadiness', 'revenuePotential', 'capturedAt']);
    if (!Array.isArray(body.evidenceReferenceIds) || body.evidenceReferenceIds.length > 50 ||
        body.evidenceReferenceIds.some((id) => typeof id !== 'string' || !id.trim() || id.length > 100) ||
        new Set(body.evidenceReferenceIds).size !== body.evidenceReferenceIds.length) {
      throw new AuthError('evidenceReferenceIds must contain up to 50 unique evidence IDs', 400);
    }
    const evidenceReferenceIds = body.evidenceReferenceIds as string[];
    const candidate: OpportunityCandidate = {
      id: requiredText(body.id, 'id', 100),
      category: requiredText(body.category, 'category', 80),
      demandEvidenceCount: body.demandEvidenceCount as number,
      evidenceRefs: evidenceReferenceIds,
      customerFit: body.customerFit as number,
      deliveryReadiness: body.deliveryReadiness as number,
      revenuePotential: body.revenuePotential as OpportunityCandidate['revenuePotential'],
      capturedAt: requiredText(body.capturedAt, 'capturedAt', 40),
    };
    let assessment;
    try { assessment = assessOpportunity(candidate); }
    catch (error) {
      if (error instanceof TypeError || error instanceof RangeError) throw new AuthError(error.message, 400);
      throw error;
    }
    const components: Prisma.InputJsonValue | typeof Prisma.JsonNull = assessment.components
      ? assessment.components as Prisma.InputJsonValue : Prisma.JsonNull;
    return this.db.$transaction(async (tx) => {
      await assertNotEmergencyStopped(tx, creatorId);
      const verifiedEvidence = await tx.evidenceReference.findMany({
        where: {
          creatorId,
          id: { in: evidenceReferenceIds },
          record: {
            is: {
              creatorId,
              freshnessState: 'CURRENT',
              source: { is: { creatorId, policyState: 'APPROVED' } },
            },
          },
        },
        select: { id: true },
        take: 50,
      });
      if (verifiedEvidence.length !== evidenceReferenceIds.length) {
        throw new AuthError('One or more evidence references are unavailable, stale, or not owned by this Creator', 400);
      }
      const record = await tx.opportunityRecord.create({
        data: {
          creatorId,
          category: candidate.category,
          demandEvidenceCount: candidate.demandEvidenceCount,
          evidenceRefs: candidate.evidenceRefs,
          customerFit: candidate.customerFit,
          deliveryReadiness: candidate.deliveryReadiness,
          revenuePotential: candidate.revenuePotential,
          capturedAt: new Date(candidate.capturedAt),
          status: assessment.status,
          score: assessment.score,
          confidence: assessment.confidence,
          components,
          limitations: assessment.limitations,
          evidenceReferences: {
            create: evidenceReferenceIds.map((evidenceReferenceId) => ({
              creator: { connect: { id: creatorId } },
              evidenceReference: { connect: { id_creatorId: { id: evidenceReferenceId, creatorId } } },
            })),
          },
        },
      });
      await tx.securityAuditLog.create({
        data: { creatorId, action: 'opportunity.create', outcome: 'success', metadata: { opportunityId: record.id, assessmentStatus: assessment.status, evidenceReferenceIds } },
      });
      return record;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async list(creatorId: string, limit = 20) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new AuthError('limit must be an integer from 1 to 50', 400);
    return this.db.opportunityRecord.findMany({
      where: { creatorId },
      orderBy: [{ updatedAt: 'desc' }],
      take: limit,
    });
  }

  async compare(creatorId: string, ids: string[]) {
    if (!Array.isArray(ids) || ids.length < 2 || ids.length > 10 ||
        ids.some((id) => typeof id !== 'string' || !id.trim() || id.length > 100) ||
        new Set(ids).size !== ids.length) {
      throw new AuthError('Comparison requires 2 to 10 unique opportunity IDs', 400);
    }
    return this.db.$transaction(async (tx) => {
      const records = await tx.opportunityRecord.findMany({
        where: { creatorId, id: { in: ids } },
        take: 10,
      });
      if (records.length !== ids.length) throw new AuthError('One or more opportunities were not found', 404);
      const ranked = [...records].sort((a, b) =>
        (b.score ?? -1) - (a.score ?? -1) ||
        new Date(b.capturedAt).getTime() - new Date(a.capturedAt).getTime() ||
        a.id.localeCompare(b.id),
      );
      await tx.securityAuditLog.create({
        data: {
          creatorId,
          action: 'opportunity.compare',
          outcome: 'success',
          metadata: { opportunityIds: [...ids], resultCount: ranked.length },
        },
      });
      return ranked;
    });
  }


  async review(creatorId: string, id: string, input: unknown) {
    const body = requestObject(input);
    rejectUnknown(body, ['status', 'note', 'evidenceQuality']);
    const statuses = ['REVIEWED', 'NEEDS_MORE_EVIDENCE', 'REJECTED'] as const;
    if (!statuses.includes(body.status as typeof statuses[number])) {
      throw new AuthError('status must be REVIEWED, NEEDS_MORE_EVIDENCE, or REJECTED', 400);
    }
    const note = body.note === undefined || body.note === null ? null : requiredText(body.note, 'note', 2000);
    const labels = body.evidenceQuality ?? [];
    if (!Array.isArray(labels) || labels.length > 50) throw new AuthError('evidenceQuality must be an array of at most 50 labels', 400);
    const allowedQuality = ['WEAK', 'MODERATE', 'STRONG'] as const;
    const seen = new Set<string>();
    const normalized = labels.map((entry) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new AuthError('Each evidence quality label must be an object', 400);
      const item = entry as Record<string, unknown>;
      rejectUnknown(item, ['evidenceReferenceId', 'quality', 'note']);
      const evidenceReferenceId = requiredText(item.evidenceReferenceId, 'evidenceReferenceId', 100);
      if (seen.has(evidenceReferenceId)) throw new AuthError('Evidence quality labels must use unique evidence IDs', 400);
      seen.add(evidenceReferenceId);
      if (!allowedQuality.includes(item.quality as typeof allowedQuality[number])) throw new AuthError('quality must be WEAK, MODERATE, or STRONG', 400);
      const qualityNote = item.note === undefined || item.note === null ? null : requiredText(item.note, 'quality note', 1000);
      return { evidenceReferenceId, quality: item.quality as typeof allowedQuality[number], qualityNote };
    });
    return this.db.$transaction(async (tx) => {
      await assertNotEmergencyStopped(tx, creatorId);
      const updated = await tx.opportunityRecord.updateMany({
        where: { id, creatorId },
        data: { reviewStatus: body.status as typeof statuses[number], reviewNote: note, reviewedAt: new Date() },
      });
      if (updated.count !== 1) throw new AuthError('Opportunity not found', 404);
      for (const label of normalized) {
        const result = await tx.opportunityEvidenceReference.updateMany({
          where: { creatorId, opportunityId: id, evidenceReferenceId: label.evidenceReferenceId },
          data: { qualityLabel: label.quality, qualityNote: label.qualityNote },
        });
        if (result.count !== 1) throw new AuthError('Evidence reference is not linked to this opportunity', 400);
      }
      await tx.securityAuditLog.create({
        data: {
          creatorId, action: 'opportunity.review', outcome: 'success',
          metadata: { opportunityId: id, reviewStatus: body.status as typeof statuses[number], evidenceQualityCount: normalized.length },
        },
      });
      return tx.opportunityRecord.findFirst({ where: { id, creatorId }, include: { evidenceReferences: true } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async get(creatorId: string, id: string) {
    const record = await this.db.opportunityRecord.findFirst({
      where: { id, creatorId },
      include: {
        evidenceReferences: {
          include: {
            evidenceReference: {
              select: {
                id: true,
                recordId: true,
                locator: true,
                contentHash: true,
                trustClass: true,
                retrievedAt: true,
                record: {
                  select: {
                    freshnessState: true,
                    retrievedAt: true,
                    version: true,
                    source: { select: { policyState: true, lastCheckedAt: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!record) throw new AuthError('Opportunity not found', 404);
    return {
      ...record,
      evidenceReferences: record.evidenceReferences.map((link) => ({
        ...link,
        evidenceStatus: link.evidenceReference.record.source.policyState === 'APPROVED'
          ? link.evidenceReference.record.freshnessState
          : 'SOURCE_NOT_APPROVED',
      })),
    };
  }

  async delete(creatorId: string, id: string) {
    await this.db.$transaction(async (tx) => {
      await assertNotEmergencyStopped(tx, creatorId);
      const deleted = await tx.opportunityRecord.deleteMany({ where: { id, creatorId } });
      if (deleted.count !== 1) throw new AuthError('Opportunity not found', 404);
      await tx.securityAuditLog.create({
        data: { creatorId, action: 'opportunity.delete', outcome: 'success', metadata: { opportunityId: id } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
