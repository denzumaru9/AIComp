import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { AuthError } from '../security/creator-auth-service.js';
import { MarketingDraftService } from './marketing-draft-service.js';

const blueprint = {
  id: 'blueprint-a', creatorId: 'creator-a', status: 'APPROVED_FOR_PLANNING',
  title: 'Rancangan layanan', kind: 'SERVICE', customerSegment: 'Pemilik hewan',
  problemStatement: 'Mencari informasi alur layanan.', desiredOutcome: 'Memahami rancangan.',
  evidenceSnapshot: [{ id: 'evidence-a', excerpt: 'Catatan kebutuhan yang disetujui.' }],
};

describe('MarketingDraftService', () => {
  it('creates a Creator-scoped NEEDS_REVIEW draft and audit record in a serializable transaction', async () => {
    const created = { id: 'draft-a', creatorId: 'creator-a', status: 'NEEDS_REVIEW' };
    const tx = {
      creatorSafetyState: { findUnique: vi.fn().mockResolvedValue(null) },
      productServiceBlueprint: { findFirst: vi.fn().mockResolvedValue(blueprint) },
      marketingDraft: { create: vi.fn().mockResolvedValue(created) },
      securityAuditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const db = {
      productServiceBlueprint: { findFirst: vi.fn().mockResolvedValue(blueprint) },
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>, options: unknown) => {
        expect(options).toEqual({ isolationLevel: 'Serializable' });
        return callback(tx);
      }),
    };
    const service = new MarketingDraftService(db as unknown as PrismaClient);
    const result = await service.create('creator-a', 'blueprint-a', {
      channel: 'SOCIAL_POST',
      audienceHypothesis: 'Pemilik hewan yang mencari informasi layanan.',
      contentGoal: 'Menjelaskan konsep layanan.',
      creatorAssumptions: ['Calon pelanggan ingin mengetahui alur.'],
    });
    expect(result).toEqual(created);
    expect(db.productServiceBlueprint.findFirst).toHaveBeenCalledWith({ where: { id: 'blueprint-a', creatorId: 'creator-a' } });
    expect(tx.productServiceBlueprint.findFirst).toHaveBeenCalledWith({ where: { id: 'blueprint-a', creatorId: 'creator-a' } });
    expect(tx.marketingDraft.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ creatorId: 'creator-a', blueprintId: 'blueprint-a', status: 'NEEDS_REVIEW' }),
    }));
    expect(tx.securityAuditLog.create).toHaveBeenCalled();
  });

  it('does not create a draft from a blueprint outside the authenticated Creator scope', async () => {
    const db = { productServiceBlueprint: { findFirst: vi.fn().mockResolvedValue(null) } };
    const service = new MarketingDraftService(db as unknown as PrismaClient);
    await expect(service.create('creator-a', 'blueprint-other', {
      channel: 'SOCIAL_POST', audienceHypothesis: 'Pemilik hewan', contentGoal: 'Jelaskan layanan',
    })).rejects.toMatchObject({ statusCode: 404 });
  });

  it('blocks a blueprint that is not approved for planning', async () => {
    const db = { productServiceBlueprint: { findFirst: vi.fn().mockResolvedValue({ ...blueprint, status: 'NEEDS_REVIEW' }) } };
    const service = new MarketingDraftService(db as unknown as PrismaClient);
    await expect(service.create('creator-a', 'blueprint-a', {
      channel: 'SOCIAL_POST', audienceHypothesis: 'Pemilik hewan', contentGoal: 'Jelaskan layanan',
    })).rejects.toBeInstanceOf(AuthError);
  });

  it('returns a client validation error for invalid channel and assumptions', async () => {
    const db = {
      productServiceBlueprint: { findFirst: vi.fn().mockResolvedValue(blueprint) },
      $transaction: vi.fn(),
    };
    const service = new MarketingDraftService(db as unknown as PrismaClient);
    await expect(service.create('creator-a', 'blueprint-a', {
      channel: 'UNSUPPORTED', audienceHypothesis: 'Pemilik hewan', contentGoal: 'Jelaskan layanan',
    })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.create('creator-a', 'blueprint-a', {
      channel: 'SOCIAL_POST', audienceHypothesis: 'Pemilik hewan', contentGoal: 'Jelaskan layanan',
      creatorAssumptions: 'bukan-array',
    })).rejects.toMatchObject({ statusCode: 400 });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('uses a conditional state transition and refuses a concurrent review', async () => {
    const tx = {
      creatorSafetyState: { findUnique: vi.fn().mockResolvedValue(null) },
      marketingDraft: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        findFirst: vi.fn().mockResolvedValue({ id: 'draft-a' }),
      },
      securityAuditLog: { create: vi.fn() },
    };
    const db = { $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>, options: unknown) => { expect(options).toEqual({ isolationLevel: 'Serializable' }); return callback(tx); }) };
    const service = new MarketingDraftService(db as unknown as PrismaClient);
    await expect(service.review('creator-a', 'draft-a', { status: 'APPROVED' })).rejects.toMatchObject({ statusCode: 409 });
    expect(tx.marketingDraft.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'draft-a', creatorId: 'creator-a', status: 'NEEDS_REVIEW' },
    }));
    expect(tx.securityAuditLog.create).not.toHaveBeenCalled();
  });

  it('blocks draft creation when emergency stop becomes active before the transaction', async () => {
    const tx = {
      creatorSafetyState: { findUnique: vi.fn().mockResolvedValue({ emergencyStopped: true }) },
      productServiceBlueprint: { findFirst: vi.fn().mockResolvedValue(blueprint) },
      marketingDraft: { create: vi.fn() },
      securityAuditLog: { create: vi.fn() },
    };
    const db = {
      productServiceBlueprint: { findFirst: vi.fn().mockResolvedValue(blueprint) },
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const service = new MarketingDraftService(db as unknown as PrismaClient);
    await expect(service.create('creator-a', 'blueprint-a', {
      channel: 'SOCIAL_POST', audienceHypothesis: 'Pemilik hewan', contentGoal: 'Jelaskan layanan',
    })).rejects.toMatchObject({ statusCode: 423 });
    expect(tx.marketingDraft.create).not.toHaveBeenCalled();
    expect(tx.securityAuditLog.create).not.toHaveBeenCalled();
  });

  it('blocks draft review when emergency stop becomes active before the transaction', async () => {
    const tx = {
      creatorSafetyState: { findUnique: vi.fn().mockResolvedValue({ emergencyStopped: true }) },
      marketingDraft: { updateMany: vi.fn(), findFirst: vi.fn() },
      securityAuditLog: { create: vi.fn() },
    };
    const db = { $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>, options: unknown) => { expect(options).toEqual({ isolationLevel: 'Serializable' }); return callback(tx); }) };
    const service = new MarketingDraftService(db as unknown as PrismaClient);
    await expect(service.review('creator-a', 'draft-a', { status: 'APPROVED' })).rejects.toMatchObject({ statusCode: 423 });
    expect(tx.marketingDraft.updateMany).not.toHaveBeenCalled();
    expect(tx.securityAuditLog.create).not.toHaveBeenCalled();
  });


  it('scopes marketing-draft list and get queries to the authenticated Creator', async () => {
    const db = {
      marketingDraft: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn().mockResolvedValue(null),
      },
    };
    const service = new MarketingDraftService(db as unknown as PrismaClient);
    await expect(service.list('creator-a')).resolves.toEqual([]);
    expect(db.marketingDraft.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { creatorId: 'creator-a' },
    }));
    await expect(service.get('creator-a', 'draft-owned-by-another-creator'))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(db.marketingDraft.findFirst).toHaveBeenCalledWith({
      where: { id: 'draft-owned-by-another-creator', creatorId: 'creator-a' },
    });
  });

});
