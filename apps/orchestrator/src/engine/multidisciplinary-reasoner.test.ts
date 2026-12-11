import { describe, expect, it } from 'vitest';
import { KnowledgeRegistry } from './knowledge-registry.js';
import { MultidisciplinaryReasoner, isKnownSpecialistAssessment } from './multidisciplinary-reasoner.js';

describe('MultidisciplinaryReasoner', () => {
  const knowledge = new KnowledgeRegistry();
  const reasoner = new MultidisciplinaryReasoner(knowledge);

  it('identifies multiple relevant perspectives for a cross-disciplinary request', () => {
    const result = reasoner.analyze('Bangun aplikasi bisnis dengan autentikasi, deployment, dan pengujian kualitas.');
    expect(result.perspectives.filter((item) => item.relevant).map((item) => item.perspective)).toEqual([
      'PRODUCT', 'ENGINEERING', 'SECURITY', 'OPERATIONS', 'QUALITY',
    ]);
    expect(result.selectedSpecialists).toContain('security-engineer');
    expect(result.selectedSpecialists).toContain('technical-architect');
    expect(result.selectedSpecialists.length).toBeLessThanOrEqual(4);
    expect(isKnownSpecialistAssessment(result, knowledge.list())).toBe(true);
  });

  it('is deterministic for the same input', () => {
    expect(reasoner.analyze('Audit API dan database')).toEqual(reasoner.analyze('Audit API dan database'));
  });

  it('respects specialist limits and keeps only covered perspective assignments', () => {
    const result = reasoner.analyze('Aplikasi bisnis dengan keamanan dan testing', { maxSpecialists: 1 });
    expect(result.selectedSpecialists).toHaveLength(1);
    expect(result.perspectives.every((item) =>
      item.specialistIds.every((id) => result.selectedSpecialists.includes(id)),
    )).toBe(true);
  });

  it('returns explicit unknowns and no evidence references for empty input', () => {
    const result = reasoner.analyze('   ');
    expect(result.selectedSpecialists).toEqual([]);
    expect(result.evidenceRefs).toEqual([]);
    expect(result.unknowns).toContain('Permintaan kosong; tujuan dan konteks belum diketahui.');
  });

  it('does not invent a product specialist for vague or unmatched requests', () => {
    const result = reasoner.analyze('Tolong bantu saya dengan sesuatu.');
    expect(result.perspectives.every((item) => !item.relevant)).toBe(true);
    expect(result.selectedSpecialists).toEqual([]);
    expect(result.blindSpots).toEqual([]);
    expect(isKnownSpecialistAssessment(result, knowledge.list())).toBe(true);
  });

  it('reports blind spots when a relevant perspective has no selected specialist within the bound', () => {
    const result = reasoner.analyze('Bangun aplikasi bisnis dengan keamanan, deployment, dan pengujian kualitas.', { maxSpecialists: 1 });
    expect(result.selectedSpecialists).toHaveLength(1);
    expect(result.blindSpots.length).toBeGreaterThan(0);
    expect(result.blindSpots.every((perspective) => {
      const item = result.perspectives.find((entry) => entry.perspective === perspective);
      return item?.relevant === true && item.specialistIds.length === 0;
    })).toBe(true);
  });

  it('rejects malformed assessments with duplicate, unknown, or inconsistent specialist assignments', () => {
    const result = reasoner.analyze('Audit keamanan aplikasi');
    const malformed = {
      ...result,
      selectedSpecialists: [...result.selectedSpecialists, 'unknown-specialist'],
      blindSpots: [],
    };
    expect(isKnownSpecialistAssessment(malformed, knowledge.list())).toBe(false);
  });

  it('rejects selected specialists that are not assigned to a relevant perspective', () => {
    const result = reasoner.analyze('Audit keamanan aplikasi');
    const malformed = {
      ...result,
      selectedSpecialists: [...result.selectedSpecialists, 'product-manager'],
    };
    expect(isKnownSpecialistAssessment(malformed, knowledge.list())).toBe(false);
  });

  it('rejects malformed runtime payloads without required contract arrays', () => {
    const result = reasoner.analyze('Audit keamanan aplikasi');
    const malformed = { ...result, evidenceRefs: undefined } as unknown as typeof result;
    expect(isKnownSpecialistAssessment(malformed, knowledge.list())).toBe(false);
  });

  it('requires explicit unknowns and heuristic limitations', () => {
    const result = reasoner.analyze('Audit keamanan aplikasi');
    const malformed = { ...result, unknowns: [], limitations: [] };
    expect(isKnownSpecialistAssessment(malformed, knowledge.list())).toBe(false);
  });

  it('rejects malformed nested perspective payloads without throwing', () => {
    const result = reasoner.analyze('Audit keamanan aplikasi');
    const malformedCases = [
      { ...result, perspectives: [null, ...result.perspectives.slice(1)] },
      { ...result, perspectives: [{ ...result.perspectives[0], specialistIds: null }, ...result.perspectives.slice(1)] },
      { ...result, perspectives: [{ ...result.perspectives[0], specialistIds: ['  '] }, ...result.perspectives.slice(1)] },
      { ...result, perspectives: [{ ...result.perspectives[0], relevant: 'yes' }, ...result.perspectives.slice(1)] },
    ];
    for (const malformed of malformedCases) {
      expect(() => isKnownSpecialistAssessment(malformed as never, knowledge.list())).not.toThrow();
      expect(isKnownSpecialistAssessment(malformed as never, knowledge.list())).toBe(false);
    }
  });

  it('caps requested specialist selection at the hard limit of eight', () => {
    const result = reasoner.analyze(
      'Produk aplikasi bisnis API database keamanan deployment monitoring testing audit',
      { maxSpecialists: 100 },
    );
    expect(result.selectedSpecialists.length).toBeLessThanOrEqual(8);
    expect(isKnownSpecialistAssessment(result, knowledge.list())).toBe(true);
  });

  it('rejects invalid mode, duplicate perspectives, and inconsistent blind spots', () => {
    const result = reasoner.analyze('Audit keamanan aplikasi');
    const invalidMode = { ...result, mode: 'GENERATIVE_AI' };
    const duplicatePerspective = {
      ...result,
      perspectives: [...result.perspectives.slice(0, -1), result.perspectives[0]],
    };
    const inconsistentBlindSpots = { ...result, blindSpots: ['ENGINEERING' as const] };
    expect(isKnownSpecialistAssessment(invalidMode as never, knowledge.list())).toBe(false);
    expect(isKnownSpecialistAssessment(duplicatePerspective as never, knowledge.list())).toBe(false);
    expect(isKnownSpecialistAssessment(inconsistentBlindSpots, knowledge.list())).toBe(false);
  });

  it('rejects duplicate evidence references and specialist lists above the hard limit', () => {
    const result = reasoner.analyze('Audit keamanan aplikasi');
    const duplicateEvidence = { ...result, evidenceRefs: ['request-text', 'request-text'] };
    const excessiveSpecialists = {
      ...result,
      selectedSpecialists: Array.from({ length: 9 }, (_, index) => `specialist-${index}`),
    };
    expect(isKnownSpecialistAssessment(duplicateEvidence, knowledge.list())).toBe(false);
    expect(isKnownSpecialistAssessment(excessiveSpecialists, knowledge.list())).toBe(false);
  });

  it('does not claim that selected specialists performed work or verified results', () => {
    const result = reasoner.analyze('Buat website dan lakukan audit keamanan');
    expect(result.limitations).toContain('Spesialis yang terpilih belum menjalankan tugas atau memverifikasi hasil.');
    expect(result.mode).toBe('DETERMINISTIC_HEURISTIC');
  });
});
