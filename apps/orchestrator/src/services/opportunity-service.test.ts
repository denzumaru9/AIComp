import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';
import { OpportunityService } from './opportunity-service.js';

function database() {
  const db: any = {
    opportunityRecord: {
      create: vi.fn().mockResolvedValue({ id: 'record-a', creatorId: 'creator-a', score: 75 }),
      findMany: vi.fn().mockResolvedValue([{ id: 'record-a' }]),
      findFirst: vi.fn().mockResolvedValue(null),
      opportunityEvidenceReference: { createMany: vi.fn().mockResolvedValue({ count: 3 }) },
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    opportunityEvidenceReference: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    evidenceReference: { findMany: vi.fn().mockResolvedValue([{ id: 'evidence-a' }, { id: 'evidence-b' }, { id: 'evidence-c' }]) },
    securityAuditLog: { create: vi.fn().mockResolvedValue({}) },
    creatorSafetyState: { findUnique: vi.fn().mockResolvedValue({ emergencyStopped: false }) },
  };
  db.$transaction = vi.fn(async (callback: (tx: any) => Promise<unknown>) => callback(db));
  return db;
}
const input = {
  id: 'opp-001', category: 'service', demandEvidenceCount: 4,
  evidenceReferenceIds: ['evidence-a', 'evidence-b', 'evidence-c'],
  customerFit: 0.8, deliveryReadiness: 0.7,
  revenuePotential: 'medium', capturedAt: '2026-12-11T00:00:00.000Z',
};

describe('OpportunityService', () => {
  it('persists a creator-owned, explainable assessment and audit entry', async () => {
    const db = database();
    const service = new OpportunityService(db as unknown as PrismaClient);
    const result = await service.create('creator-a', input);
    expect(result.id).toBe('record-a');
    expect(db.opportunityRecord.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ creatorId: 'creator-a', category: 'service', score: 75, evidenceReferences: expect.objectContaining({ create: expect.any(Array) }) }),
    }));
    expect(db.securityAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ creatorId: 'creator-a', action: 'opportunity.create', outcome: 'success' }),
    }));
  });

  it('rejects evidence references not owned by the Creator or not current and approved', async () => {
    const db = database();
    db.evidenceReference.findMany.mockResolvedValue([{ id: 'evidence-a' }]);
    const service = new OpportunityService(db as unknown as PrismaClient);
    await expect(service.create('creator-a', input)).rejects.toMatchObject({ statusCode: 400 });
    expect(db.opportunityRecord.create).not.toHaveBeenCalled();
  });

  it('rejects client-supplied ownership and unknown fields', async () => {
    const db = database();
    const service = new OpportunityService(db as unknown as PrismaClient);
    await expect(service.create('creator-a', { ...input, creatorId: 'creator-b' })).rejects.toBeInstanceOf(AuthError);
    expect(db.opportunityRecord.create).not.toHaveBeenCalled();
  });

  it('lists only records for the authenticated creator with a bounded limit', async () => {
    const db = database();
    const service = new OpportunityService(db as unknown as PrismaClient);
    await service.list('creator-a', 10);
    expect(db.opportunityRecord.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { creatorId: 'creator-a' }, take: 10 }));
    await expect(service.list('creator-a', 1000)).rejects.toBeInstanceOf(AuthError);
  });

  it('compares only requested opportunities owned by the authenticated Creator and ranks deterministically', async () => {
    const db = database();
    db.opportunityRecord.findMany.mockResolvedValue([
      { id: 'record-low', score: 42, capturedAt: new Date('2026-12-10T00:00:00Z') },
      { id: 'record-high', score: 88, capturedAt: new Date('2026-12-09T00:00:00Z') },
    ]);
    const service = new OpportunityService(db as unknown as PrismaClient);
    const result = await service.compare('creator-a', ['record-low', 'record-high']);
    expect(result.map((record: { id: string }) => record.id)).toEqual(['record-high', 'record-low']);
    expect(db.opportunityRecord.findMany).toHaveBeenCalledWith({
      where: { creatorId: 'creator-a', id: { in: ['record-low', 'record-high'] } },
      take: 10,
    });
    expect(db.securityAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ creatorId: 'creator-a', action: 'opportunity.compare' }),
    }));
  });

  it('rejects incomplete, oversized, or duplicate comparisons and hides cross-Creator records', async () => {
    const db = database();
    const service = new OpportunityService(db as unknown as PrismaClient);
    await expect(service.compare('creator-a', ['only-one'])).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.compare('creator-a', ['a', 'a'])).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.compare('creator-a', Array.from({ length: 11 }, (_, i) => String(i)))).rejects.toMatchObject({ statusCode: 400 });
    db.opportunityRecord.findMany.mockResolvedValue([{ id: 'owned-by-a' }]);
    await expect(service.compare('creator-a', ['owned-by-a', 'owned-by-b'])).rejects.toMatchObject({ statusCode: 404 });
    expect(db.securityAuditLog.create).not.toHaveBeenCalled();
  });


  it('records human review and evidence quality without changing the deterministic score', async () => {
    const db = database();
    const service = new OpportunityService(db as unknown as PrismaClient);
    await service.review('creator-a', 'record-a', {
      status: 'REVIEWED',
      note: 'Validated the supporting material manually.',
      evidenceQuality: [{ evidenceReferenceId: 'evidence-a', quality: 'STRONG', note: 'Directly relevant' }],
    });
    expect(db.opportunityRecord.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'record-a', creatorId: 'creator-a' },
      data: expect.objectContaining({ reviewStatus: 'REVIEWED', reviewNote: 'Validated the supporting material manually.' }),
    }));
    expect(db.opportunityEvidenceReference.updateMany).toHaveBeenCalledWith({
      where: { creatorId: 'creator-a', opportunityId: 'record-a', evidenceReferenceId: 'evidence-a' },
      data: { qualityLabel: 'STRONG', qualityNote: 'Directly relevant' },
    });
    expect(db.securityAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ creatorId: 'creator-a', action: 'opportunity.review', outcome: 'success' }),
    }));
  });

  it('rejects unlinked evidence labels and invalid review fields', async () => {
    const db = database();
    db.opportunityEvidenceReference.updateMany.mockResolvedValue({ count: 0 });
    const service = new OpportunityService(db as unknown as PrismaClient);
    await expect(service.review('creator-a', 'record-a', {
      status: 'REVIEWED', evidenceQuality: [{ evidenceReferenceId: 'foreign-evidence', quality: 'STRONG' }],
    })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.review('creator-a', 'record-a', { status: 'APPROVED_BY_AI' })).rejects.toBeInstanceOf(AuthError);
    expect(db.securityAuditLog.create).not.toHaveBeenCalled();
  });

  it('does not reveal a record owned by another creator', async () => {
    const db = database();
    const service = new OpportunityService(db as unknown as PrismaClient);
    await expect(service.get('creator-a', 'record-owned-by-b')).rejects.toMatchObject({ statusCode: 404 });
    expect(db.opportunityRecord.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'record-owned-by-b', creatorId: 'creator-a' },
    }));
  });

  it('exposes persisted evidence freshness and source policy without changing assessment data', async () => {
    const db = database();
    const record = {
      id: 'record-a', creatorId: 'creator-a', score: 75, confidence: 'MEDIUM',
      evidenceReferences: [{
        id: 'link-a', qualityLabel: 'STRONG', qualityNote: 'Reviewed',
        evidenceReference: {
          id: 'evidence-a', recordId: 'knowledge-a', locator: 'text:0',
          contentHash: 'hash-a', trustClass: 'USER_SUPPLIED',
          retrievedAt: new Date('2026-12-10T00:00:00Z'),
          record: {
            freshnessState: 'STALE', retrievedAt: new Date('2026-12-10T00:00:00Z'),
            version: 2, source: { policyState: 'APPROVED', lastCheckedAt: null },
          },
        },
      }],
    };
    db.opportunityRecord.findFirst.mockResolvedValue(record);
    const service = new OpportunityService(db as unknown as PrismaClient);
    const result = await service.get('creator-a', 'record-a');
    expect(result.evidenceReferences[0]).toMatchObject({
      qualityLabel: 'STRONG', evidenceStatus: 'STALE',
      evidenceReference: { record: { freshnessState: 'STALE', source: { policyState: 'APPROVED' } } },
    });
    expect(result.score).toBe(75);
    expect(result.confidence).toBe('MEDIUM');
    expect(db.opportunityRecord.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'record-a', creatorId: 'creator-a' },
      include: expect.objectContaining({ evidenceReferences: expect.any(Object) }),
    }));
  });

  it('marks evidence unavailable when its source is no longer approved', async () => {
    const db = database();
    db.opportunityRecord.findFirst.mockResolvedValue({
      id: 'record-a', creatorId: 'creator-a', score: 75,
      evidenceReferences: [{
        id: 'link-a',
        evidenceReference: {
          record: {
            freshnessState: 'CURRENT',
            source: { policyState: 'REVOKED', lastCheckedAt: null },
          },
        },
      }],
    });
    const service = new OpportunityService(db as unknown as PrismaClient);
    const result = await service.get('creator-a', 'record-a');
    expect(result.evidenceReferences[0].evidenceStatus).toBe('SOURCE_NOT_APPROVED');
  });

  it('requires an owned record before deletion and audits successful deletion', async () => {
    const db = database();
    const service = new OpportunityService(db as unknown as PrismaClient);
    await expect(service.delete('creator-a', 'record-owned-by-b')).rejects.toMatchObject({ statusCode: 404 });
    expect(db.securityAuditLog.create).not.toHaveBeenCalled();
    db.opportunityRecord.deleteMany.mockResolvedValue({ count: 1 });
    await service.delete('creator-a', 'record-a');
    expect(db.securityAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ creatorId: 'creator-a', action: 'opportunity.delete' }),
    }));
  });

  it('blocks opportunity creation inside the transaction when emergency stop is active', async () => {
    const db = database();
    db.creatorSafetyState.findUnique.mockResolvedValueOnce({ emergencyStopped: true });
    const service = new OpportunityService(db as unknown as PrismaClient);
    await expect(service.create('creator-a', input)).rejects.toMatchObject({ statusCode: 423 });
    expect(db.evidenceReference.findMany).not.toHaveBeenCalled();
    expect(db.opportunityRecord.create).not.toHaveBeenCalled();
    expect(db.securityAuditLog.create).not.toHaveBeenCalled();
  });

  it('blocks opportunity review inside the transaction when emergency stop is active', async () => {
    const db = database();
    db.creatorSafetyState.findUnique.mockResolvedValueOnce({ emergencyStopped: true });
    const service = new OpportunityService(db as unknown as PrismaClient);
    await expect(service.review('creator-a', 'record-a', { status: 'REVIEWED' }))
      .rejects.toMatchObject({ statusCode: 423 });
    expect(db.opportunityRecord.updateMany).not.toHaveBeenCalled();
    expect(db.securityAuditLog.create).not.toHaveBeenCalled();
  });

  it('blocks opportunity deletion inside the transaction when emergency stop is active', async () => {
    const db = database();
    db.creatorSafetyState.findUnique.mockResolvedValueOnce({ emergencyStopped: true });
    const service = new OpportunityService(db as unknown as PrismaClient);
    await expect(service.delete('creator-a', 'record-a')).rejects.toMatchObject({ statusCode: 423 });
    expect(db.opportunityRecord.deleteMany).not.toHaveBeenCalled();
    expect(db.securityAuditLog.create).not.toHaveBeenCalled();
  });

});
