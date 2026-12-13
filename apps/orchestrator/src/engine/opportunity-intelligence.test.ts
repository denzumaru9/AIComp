import { describe, expect, it } from 'vitest';
import { assessOpportunity, type OpportunityCandidate } from './opportunity-intelligence.js';

const now = new Date('2026-12-12T00:00:00.000Z');
const candidate: OpportunityCandidate = {
  id: 'opp-001',
  category: 'service',
  demandEvidenceCount: 4,
  evidenceRefs: ['survey:1', 'customer:2', 'market-note:3'],
  customerFit: 0.8,
  deliveryReadiness: 0.7,
  revenuePotential: 'medium',
  capturedAt: '2026-12-01T00:00:00.000Z',
};

describe('assessOpportunity', () => {
  it('produces an explainable score from bounded evidence and factors', () => {
    const result = assessOpportunity(candidate, now);
    expect(result).toMatchObject({
      opportunityId: 'opp-001',
      status: 'assessed',
      score: 75,
      confidence: 'high',
      components: { demand: 80, customerFit: 80, deliveryReadiness: 70, revenuePotential: 65 },
    });
    expect(result.evidenceRefs).toEqual(candidate.evidenceRefs);
  });

  it('withholds a score when demand evidence is absent', () => {
    const result = assessOpportunity({
      ...candidate,
      demandEvidenceCount: 0,
      evidenceRefs: [],
    }, now);
    expect(result.status).toBe('insufficient_evidence');
    expect(result.score).toBeNull();
    expect(result.confidence).toBe('low');
  });

  it('reduces confidence when evidence is stale', () => {
    const result = assessOpportunity({
      ...candidate,
      capturedAt: '2026-01-01T00:00:00.000Z',
    }, now);
    expect(result.status).toBe('assessed');
    expect(result.confidence).toBe('low');
    expect(result.limitations.some((item) => item.includes('90 hari'))).toBe(true);
  });

  it('rejects out-of-range factors and invalid timestamps', () => {
    expect(() => assessOpportunity({ ...candidate, customerFit: 1.2 }, now)).toThrow(/customerFit/);
    expect(() => assessOpportunity({ ...candidate, deliveryReadiness: -0.1 }, now)).toThrow(/deliveryReadiness/);
    expect(() => assessOpportunity({ ...candidate, capturedAt: 'not-a-date' }, now)).toThrow(/timestamp/);
    expect(() => assessOpportunity({ ...candidate, capturedAt: '2027-01-01T00:00:00.000Z' }, now)).toThrow(/timestamp/);
  });

  it('rejects duplicate evidence refs and malformed evidence counts', () => {
    expect(() => assessOpportunity({ ...candidate, evidenceRefs: ['same', 'same'] }, now)).toThrow(/unique/);
    expect(() => assessOpportunity({ ...candidate, demandEvidenceCount: 51 }, now)).toThrow(/0 to 50/);
  });

  it('does not claim a revenue forecast or execute external actions', () => {
    const result = assessOpportunity(candidate, now);
    expect(result.limitations.join(' ')).toContain('bukan prediksi hasil');
    expect(result.limitations.join(' ')).toContain('Tidak ada data pasar eksternal');
  });
});
