import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';
import { ProductServiceBlueprintService } from './product-service-blueprint-service.js';

function database() {
  const tx = {
    productServiceBlueprint: {
      create: vi.fn().mockResolvedValue({ id: 'blueprint-1', status: 'NEEDS_REVIEW' }),
      findFirst: vi.fn().mockResolvedValue({ id: 'blueprint-1', status: 'NEEDS_REVIEW' }),
      update: vi.fn().mockResolvedValue({ id: 'blueprint-1', status: 'APPROVED_FOR_PLANNING' }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    securityAuditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  const db = {
    opportunityRecord: { findFirst: vi.fn() },
    productServiceBlueprint: tx.productServiceBlueprint,
    $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
  };
  return { db, tx };
}

const input = {
  kind: 'SERVICE',
  title: 'Service draft',
  customerSegment: 'Local customers',
  problemStatement: 'A documented customer problem.',
  desiredOutcome: 'A clearly described outcome.',
  creatorAssumptions: ['Scheduling preference is not yet verified.'],
};

describe('ProductServiceBlueprintService', () => {
  it('creates a review-only blueprint from approved current evidence and audits it', async () => {
    const { db, tx } = database();
    db.opportunityRecord.findFirst.mockResolvedValue({
      id: 'opp-1',
      evidenceReferences: [{
        evidenceReference: {
          id: 'evidence-current', excerpt: 'A source-backed excerpt.',
          record: { freshnessState: 'CURRENT', source: { policyState: 'APPROVED' } },
        },
      }, {
        evidenceReference: {
          id: 'evidence-stale', excerpt: 'Old excerpt.',
          record: { freshnessState: 'STALE', source: { policyState: 'APPROVED' } },
        },
      }],
    });
    const service = new ProductServiceBlueprintService(db as unknown as PrismaClient);
    await service.create('creator-a', 'opp-1', input);
    expect(db.opportunityRecord.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'opp-1', creatorId: 'creator-a' },
    }));
    const data = tx.productServiceBlueprint.create.mock.calls[0]![0].data;
    expect(data.creatorId).toBe('creator-a');
    expect(data.opportunityId).toBe('opp-1');
    expect(data.status).toBe('NEEDS_REVIEW');
    expect(data.evidenceSnapshot).toEqual([{ id: 'evidence-current', excerpt: 'A source-backed excerpt.' }]);
    expect(tx.securityAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ creatorId: 'creator-a', action: 'product_service_blueprint.create' }),
    }));
  });

  it('does not reveal opportunities owned by another Creator', async () => {
    const { db } = database();
    db.opportunityRecord.findFirst.mockResolvedValue(null);
    const service = new ProductServiceBlueprintService(db as unknown as PrismaClient);
    await expect(service.create('creator-a', 'foreign-opportunity', input))
      .rejects.toMatchObject({ statusCode: 404 });
  });

  it('requires an existing Creator-owned blueprint and prevents reviewing incomplete drafts', async () => {
    const { db, tx } = database();
    tx.productServiceBlueprint.findFirst.mockResolvedValue({ id: 'blueprint-1', status: 'INCOMPLETE' });
    const service = new ProductServiceBlueprintService(db as unknown as PrismaClient);
    await expect(service.review('creator-a', 'blueprint-1', { status: 'APPROVED_FOR_PLANNING' }))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(tx.productServiceBlueprint.update).not.toHaveBeenCalled();
  });

  it('rejects unknown fields and invalid review states', async () => {
    const { db } = database();
    const service = new ProductServiceBlueprintService(db as unknown as PrismaClient);
    await expect(service.create('creator-a', 'opp-1', { ...input, creatorId: 'attacker' }))
      .rejects.toMatchObject({ statusCode: 400 });
    await expect(service.review('creator-a', 'blueprint-1', { status: 'PUBLISHED' }))
      .rejects.toMatchObject({ statusCode: 400 });
  });
});
