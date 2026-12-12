export type MarketingChannel = 'SOCIAL_POST' | 'EMAIL_DRAFT' | 'LANDING_PAGE_OUTLINE';
export type BlueprintApproval = 'APPROVED_FOR_PLANNING' | 'NEEDS_REVIEW' | 'REJECTED' | 'INCOMPLETE' | 'ARCHIVED';

export interface MarketingEvidence { id: string; excerpt: string; }
export interface MarketingDraftInput {
  blueprint: { id: string; status: BlueprintApproval; title: string; kind: 'PRODUCT' | 'SERVICE'; customerSegment: string; problemStatement: string; desiredOutcome: string; evidenceSnapshot: unknown; };
  channel: MarketingChannel; audienceHypothesis: string; contentGoal: string; creatorAssumptions?: string[];
}
export interface MarketingDraft {
  blueprintId: string; channel: MarketingChannel; audienceHypothesis: string; contentGoal: string;
  evidence: MarketingEvidence[]; creatorAssumptions: string[]; factualClaimPolicy: string;
  draftOutline: string[]; reviewStatus: 'NEEDS_REVIEW'; missingInformation: string[];
  limitations: string[]; assemblerVersion: '1';
}

const SENSITIVE_TARGETING = /\b(religion|religious|religious affiliation|race|racial|ethnicity|ethnic|political|politics|sex|gender|gender identity|sexual orientation|transgender|cisgender|disability|disabilities|disabled|medical condition|medical conditions|medical status|health condition|health conditions|health status|health statuses|diagnosis|mental health|pregnant|pregnancy|biometric|genetic|national origin|agama|suku|ras|etnis|politik|jenis kelamin|identitas gender|orientasi seksual|transgender|disabilitas|cacat|kondisi medis|status medis|kondisi kesehatan|status kesehatan|penyakit|diagnosis|kesehatan mental|hamil|kehamilan|biometrik|genetik|asal kebangsaan)\b/i;

function containsSensitiveTargeting(value: string): boolean {
  // Treat common separators as spaces so punctuation cannot trivially split a protected trait.
  return SENSITIVE_TARGETING.test(value.replace(/[_-]+/g, ' '));
}

function bounded(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new TypeError(`${field} must be a non-empty string up to ${max} characters`);
  return value.trim();
}

/** Deterministic editorial draft assembler. It never invents proof or testimonials. */
export function assembleMarketingDraft(input: MarketingDraftInput): MarketingDraft {
  if (!input || typeof input !== 'object' || !input.blueprint || typeof input.blueprint !== 'object') throw new TypeError('blueprint is required');
  const blueprint = input.blueprint;
  const blueprintId = bounded(blueprint.id, 'blueprint.id', 100);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/.test(blueprintId)) throw new TypeError('blueprint.id is invalid');
  if (blueprint.status !== 'APPROVED_FOR_PLANNING') throw new TypeError('blueprint must be APPROVED_FOR_PLANNING');
  if (blueprint.kind !== 'PRODUCT' && blueprint.kind !== 'SERVICE') throw new TypeError('blueprint.kind is invalid');
  bounded(blueprint.title, 'blueprint.title', 120);
  bounded(blueprint.customerSegment, 'blueprint.customerSegment', 300);
  bounded(blueprint.problemStatement, 'blueprint.problemStatement', 2000);
  bounded(blueprint.desiredOutcome, 'blueprint.desiredOutcome', 2000);
  if (!['SOCIAL_POST', 'EMAIL_DRAFT', 'LANDING_PAGE_OUTLINE'].includes(input.channel)) throw new TypeError('channel is invalid');
  const audienceHypothesis = bounded(input.audienceHypothesis, 'audienceHypothesis', 300);
  if (containsSensitiveTargeting(audienceHypothesis)) throw new TypeError('audienceHypothesis must not target sensitive or protected traits');
  const contentGoal = bounded(input.contentGoal, 'contentGoal', 300);
  if (containsSensitiveTargeting(contentGoal)) throw new TypeError('contentGoal must not use sensitive or protected traits');
  if (!Array.isArray(blueprint.evidenceSnapshot) || blueprint.evidenceSnapshot.length > 50) throw new TypeError('blueprint evidenceSnapshot must be an array of at most 50 items');
  const seen = new Set<string>();
  const evidence = blueprint.evidenceSnapshot.map((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new TypeError('evidence snapshot item is invalid');
    const record = item as Record<string, unknown>;
    const id = bounded(record.id, 'evidence.id', 100);
    const excerpt = bounded(record.excerpt, 'evidence.excerpt', 4000);
    if (seen.has(id)) throw new TypeError('evidence IDs must be unique');
    seen.add(id);
    return { id, excerpt };
  });
  if (evidence.length === 0) throw new TypeError('approved blueprint must contain at least one evidence excerpt');
  const assumptions = input.creatorAssumptions ?? [];
  if (!Array.isArray(assumptions) || assumptions.length > 20) throw new TypeError('creatorAssumptions must contain at most 20 items');
  const creatorAssumptions = assumptions.map((item) => {
    const assumption = bounded(item, 'creatorAssumption', 500);
    if (containsSensitiveTargeting(assumption)) throw new TypeError('creatorAssumptions must not contain sensitive or protected-trait targeting');
    return assumption;
  });
  return {
    blueprintId, channel: input.channel, audienceHypothesis, contentGoal, evidence, creatorAssumptions,
    factualClaimPolicy: 'Gunakan hanya kutipan bukti di bagian referensi; jangan mengubahnya menjadi klaim yang lebih kuat. Klaim lain harus dihapus atau diverifikasi manusia.',
    draftOutline: [
      `Pembuka: perkenalkan konteks kebutuhan ${blueprint.kind === 'PRODUCT' ? 'produk' : 'layanan'} tanpa menjanjikan hasil.`,
      'Masalah: jelaskan konteks masalah sebagai hipotesis, bukan fakta universal.',
      'Informasi terverifikasi: pilih hanya kutipan bukti yang relevan dan pertahankan maknanya.',
      'Penjelasan konsep: uraikan rancangan secara netral tanpa menambah fitur atau hasil yang belum dibuktikan.',
      'Penutup: ajukan pertanyaan validasi yang wajar; jangan mengirim atau memublikasikan draft secara otomatis.',
    ],
    reviewStatus: 'NEEDS_REVIEW',
    missingInformation: creatorAssumptions.length ? [] : ['Catat asumsi Creator secara terpisah sebelum menyusun materi final.'],
    limitations: [
      'Draft ini bukan testimoni, studi kasus, jaminan hasil, atau bukti kelayakan komersial.',
      'Tidak menyimpulkan harga, diskon, pendapatan, sertifikasi, ketersediaan, atau perbandingan kompetitor.',
      'Segmen audiens adalah hipotesis umum, bukan profil individu atau targeting berbasis atribut sensitif.',
      'Status review hanya editorial; tidak mengirim pesan, memublikasikan konten, menjalankan iklan, atau membelanjakan dana.',
    ],
    assemblerVersion: '1',
  };
}
