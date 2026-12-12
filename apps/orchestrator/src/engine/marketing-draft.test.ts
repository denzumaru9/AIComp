import { describe, expect, it } from 'vitest';
import { assembleMarketingDraft } from './marketing-draft.js';

const base = {
  blueprint: {
    id: 'blueprint-1',
    status: 'APPROVED_FOR_PLANNING' as const,
    title: 'Layanan perawatan terjadwal',
    kind: 'SERVICE' as const,
    customerSegment: 'Pemilik hewan peliharaan',
    problemStatement: 'Membutuhkan informasi alur perawatan.',
    desiredOutcome: 'Memahami rancangan layanan.',
    evidenceSnapshot: [{ id: 'ev-1', excerpt: 'Catatan kebutuhan yang disetujui.' }],
  },
  channel: 'SOCIAL_POST' as const,
  audienceHypothesis: 'Pemilik hewan yang mencari informasi layanan perawatan.',
  contentGoal: 'Menjelaskan konsep layanan dengan bahasa yang mudah dipahami.',
  creatorAssumptions: ['Sebagian calon pelanggan ingin mengetahui alur sebelum bertanya.'],
};

describe('marketing draft assembler', () => {
  it('is deterministic and preserves evidence verbatim', () => {
    const first = assembleMarketingDraft(base);
    expect(assembleMarketingDraft(base)).toEqual(first);
    expect(first.evidence).toEqual(base.blueprint.evidenceSnapshot);
    expect(first.reviewStatus).toBe('NEEDS_REVIEW');
    expect(first.draftOutline).toHaveLength(5);
    expect(first.limitations.join(' ')).toMatch(/tidak mengirim pesan/i);
  });

  it('requires an approved-for-planning blueprint', () => {
    expect(() => assembleMarketingDraft({
      ...base, blueprint: { ...base.blueprint, status: 'NEEDS_REVIEW' },
    })).toThrow(/APPROVED_FOR_PLANNING/);
  });

  it('rejects sensitive-attribute targeting', () => {
    expect(() => assembleMarketingDraft({
      ...base, audienceHypothesis: 'Target pelanggan berdasarkan agama tertentu',
    })).toThrow(/sensitive or protected traits/);
    expect(() => assembleMarketingDraft({
      ...base, contentGoal: 'Menyasar orang dengan diagnosis tertentu',
    })).toThrow(/sensitive or protected traits/);
  });

  it('rejects common Indonesian and English sensitive-attribute variants', () => {
    for (const phrase of [
      'Target berdasarkan etnis tertentu',
      'Target berdasarkan politik tertentu',
      'Target berdasarkan jenis kelamin',
      'Target berdasarkan kondisi medis',
      'Target berdasarkan status hamil',
      'Target berdasarkan biometrik',
      'Target berdasarkan gender identity',
    ]) {
      expect(() => assembleMarketingDraft({
        ...base, audienceHypothesis: phrase,
      })).toThrow(/sensitive or protected traits/);
    }
  });

  it('rejects additional English and Indonesian health-status targeting variants', () => {
    for (const phrase of [
      'Target based on health status',
      'Target based on medical status',
      'Target berdasarkan status kesehatan',
      'Target berdasarkan status medis',
    ]) {
      expect(() => assembleMarketingDraft({
        ...base, audienceHypothesis: phrase,
      })).toThrow(/sensitive or protected traits/);
    }
  });

  it('rejects sensitive targeting when common separators split protected traits', () => {
    for (const phrase of [
      'Target berdasarkan status-kesehatan',
      'Target berdasarkan status_kesehatan',
      'Target based on medical-status',
      'Target based on medical_status',
    ]) {
      expect(() => assembleMarketingDraft({
        ...base, audienceHypothesis: phrase,
      })).toThrow(/sensitive or protected traits/);
    }
  });

  it('rejects sensitive-trait targeting hidden in Creator assumptions', () => {
    expect(() => assembleMarketingDraft({
      ...base, creatorAssumptions: ['Exclude customers based on medical condition'],
    })).toThrow(/sensitive or protected-trait targeting/);
  });

  it('rejects empty, duplicate, or oversized evidence snapshots', () => {
    expect(() => assembleMarketingDraft({
      ...base, blueprint: { ...base.blueprint, evidenceSnapshot: [] },
    })).toThrow(/at least one evidence/);
    expect(() => assembleMarketingDraft({
      ...base, blueprint: { ...base.blueprint, evidenceSnapshot: [
        { id: 'same', excerpt: 'One' }, { id: 'same', excerpt: 'Two' },
      ] },
    })).toThrow(/unique/);
    expect(() => assembleMarketingDraft({
      ...base, blueprint: { ...base.blueprint, evidenceSnapshot: Array.from({ length: 51 }, (_, i) => ({ id: `e-${i}`, excerpt: 'Evidence' })) },
    })).toThrow(/at most 50/);
  });

  it('rejects additional English sensitive-trait variants including pregnancy and gender identity terms', () => {
    for (const phrase of [
      'Target based on pregnant status',
      'Target based on pregnancy status',
      'Target based on transgender identity',
      'Target based on cisgender identity',
      'Target based on medical conditions',
      'Target based on health conditions',
      'Target based on disabilities',
      'Target based on national origin',
      'Target berdasarkan asal kebangsaan',
    ]) {
      expect(() => assembleMarketingDraft({
        ...base, audienceHypothesis: phrase,
      })).toThrow(/sensitive or protected traits/);
    }
  });

});
