export type OpportunityPotential = 'low' | 'medium' | 'high';
export type OpportunityAssessmentStatus = 'assessed' | 'insufficient_evidence';
export type OpportunityConfidence = 'low' | 'medium' | 'high';

export interface OpportunityCandidate {
  id: string;
  category: string;
  demandEvidenceCount: number;
  evidenceRefs: string[];
  customerFit: number;
  deliveryReadiness: number;
  revenuePotential: OpportunityPotential;
  capturedAt: string;
}

export interface OpportunityAssessment {
  opportunityId: string;
  status: OpportunityAssessmentStatus;
  score: number | null;
  confidence: OpportunityConfidence;
  components: {
    demand: number;
    customerFit: number;
    deliveryReadiness: number;
    revenuePotential: number;
  } | null;
  evidenceRefs: string[];
  limitations: string[];
}

/**
 * Deterministic, evidence-bounded opportunity triage.
 * This is a prioritization aid, not a revenue forecast or an automated business decision.
 * No external data is fetched and no customer/provider action is performed.
 */
export function assessOpportunity(
  candidate: OpportunityCandidate,
  now = new Date(),
): OpportunityAssessment {
  if (!candidate || typeof candidate !== 'object') {
    throw new TypeError('Opportunity candidate is required');
  }
  if (typeof candidate.id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/.test(candidate.id)) {
    throw new TypeError('Opportunity id is invalid');
  }
  if (typeof candidate.category !== 'string' || !candidate.category.trim() || candidate.category.length > 80) {
    throw new TypeError('Opportunity category is invalid');
  }
  if (!Number.isInteger(candidate.demandEvidenceCount) ||
      candidate.demandEvidenceCount < 0 || candidate.demandEvidenceCount > 50) {
    throw new RangeError('Demand evidence count must be an integer from 0 to 50');
  }
  for (const [name, value] of [
    ['customerFit', candidate.customerFit],
    ['deliveryReadiness', candidate.deliveryReadiness],
  ] as const) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new RangeError(`${name} must be between 0 and 1`);
    }
  }
  if (!['low', 'medium', 'high'].includes(candidate.revenuePotential)) {
    throw new TypeError('Revenue potential must be low, medium, or high');
  }
  if (!Array.isArray(candidate.evidenceRefs) || candidate.evidenceRefs.length > 50 ||
      candidate.evidenceRefs.some((ref) => typeof ref !== 'string' || !ref.trim() || ref.length > 200)) {
    throw new TypeError('Evidence references must be a bounded list of non-empty strings');
  }
  if (new Set(candidate.evidenceRefs).size !== candidate.evidenceRefs.length) {
    throw new TypeError('Evidence references must be unique');
  }
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new TypeError('Assessment time is invalid');
  }
  const capturedAt = new Date(candidate.capturedAt);
  if (!Number.isFinite(capturedAt.getTime()) || capturedAt.getTime() > now.getTime()) {
    throw new TypeError('Evidence capture timestamp is invalid');
  }

  const evidenceRefs = [...candidate.evidenceRefs];
  const ageDays = (now.getTime() - capturedAt.getTime()) / 86_400_000;
  const fresh = ageDays <= 90;
  const demand = Math.min(100, candidate.demandEvidenceCount * 20);
  const customerFit = Math.round(candidate.customerFit * 100);
  const deliveryReadiness = Math.round(candidate.deliveryReadiness * 100);
  const revenuePotential = ({ low: 35, medium: 65, high: 90 } as const)[candidate.revenuePotential];

  if (candidate.demandEvidenceCount === 0 || evidenceRefs.length === 0) {
    return {
      opportunityId: candidate.id,
      status: 'insufficient_evidence',
      score: null,
      confidence: 'low',
      components: null,
      evidenceRefs,
      limitations: [
        'Belum ada bukti permintaan yang dapat ditautkan; skor tidak diterbitkan.',
        'Potensi pendapatan adalah kategori kualitatif, bukan estimasi atau jaminan pendapatan.',
        'Tidak ada data pasar eksternal atau tindakan bisnis otomatis yang digunakan.',
      ],
    };
  }

  const score = Math.round(
    demand * 0.35 +
    customerFit * 0.25 +
    deliveryReadiness * 0.20 +
    revenuePotential * 0.20,
  );
  const confidence: OpportunityConfidence =
    candidate.demandEvidenceCount >= 4 && evidenceRefs.length >= 3 && fresh ? 'high'
      : candidate.demandEvidenceCount >= 2 && evidenceRefs.length >= 2 && fresh ? 'medium'
        : 'low';

  return {
    opportunityId: candidate.id,
    status: 'assessed',
    score,
    confidence: fresh ? confidence : 'low',
    components: { demand, customerFit, deliveryReadiness, revenuePotential },
    evidenceRefs,
    limitations: [
      'Skor adalah triase deterministik untuk membandingkan kandidat, bukan prediksi hasil.',
      'Kualitas bukti tetap harus diperiksa manusia; jumlah referensi tidak membuktikan kebenaran.',
      'Potensi pendapatan adalah kategori kualitatif, bukan estimasi atau jaminan pendapatan.',
      ...(!fresh ? ['Bukti berusia lebih dari 90 hari; keyakinan diturunkan dan data perlu diperbarui.'] : []),
      'Tidak ada data pasar eksternal, outreach pelanggan, atau tindakan bisnis otomatis yang dilakukan.',
    ],
  };
}
