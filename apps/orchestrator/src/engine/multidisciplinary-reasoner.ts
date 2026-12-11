import type { SpecialistKnowledge } from './knowledge-registry.js';
import { KnowledgeRegistry } from './knowledge-registry.js';

export type ReasoningPerspective =
  | 'PRODUCT'
  | 'ENGINEERING'
  | 'SECURITY'
  | 'OPERATIONS'
  | 'QUALITY';

export interface PerspectiveAssessment {
  perspective: ReasoningPerspective;
  relevant: boolean;
  specialistIds: string[];
  rationale: string;
}

export interface MultidisciplinaryAssessment {
  mode: 'DETERMINISTIC_HEURISTIC';
  selectedSpecialists: string[];
  perspectives: PerspectiveAssessment[];
  blindSpots: ReasoningPerspective[];
  assumptions: string[];
  unknowns: string[];
  evidenceRefs: string[];
  limitations: string[];
}

interface PerspectiveRule {
  perspective: ReasoningPerspective;
  pattern: RegExp;
  preferredSpecialists: string[];
  rationale: string;
}

const RULES: PerspectiveRule[] = [
  {
    perspective: 'PRODUCT',
    pattern: /produk|product|bisnis|business|pelanggan|customer|pengguna|user|pasar|market|fitur|feature|tujuan|goal|prioritas|strategy|strategi/i,
    preferredSpecialists: ['product-manager', 'business-analyst', 'projects-manager'],
    rationale: 'Permintaan memuat sinyal tujuan, produk, pengguna, pasar, atau prioritas.',
  },
  {
    perspective: 'ENGINEERING',
    pattern: /kode|code|aplikasi|application|software|sistem|system|api|database|basis data|server|website|web|mobile|android|integrasi|integration|arsitektur|architecture|build|implementasi/i,
    preferredSpecialists: ['technical-architect', 'backend-engineer', 'frontend-engineer', 'app-developer', 'platform-engineer'],
    rationale: 'Permintaan memuat sinyal pembangunan atau perubahan teknis.',
  },
  {
    perspective: 'SECURITY',
    pattern: /keamanan|security|privasi|privacy|auth|autentikasi|authorization|otorisasi|token|credential|secret|vulnerability|kerentanan|akses|permission|izin|risiko|risk/i,
    preferredSpecialists: ['security-engineer', 'code-review-engineer'],
    rationale: 'Permintaan memuat sinyal keamanan, privasi, akses, atau risiko.',
  },
  {
    perspective: 'OPERATIONS',
    pattern: /operasional|operations|deployment|deploy|infrastruktur|infrastructure|cloud|monitoring|reliability|reliabilitas|performa|performance|biaya|cost|anggaran|budget|workflow|proses/i,
    preferredSpecialists: ['operations-engineer', 'devops-engineer', 'sre-engineer', 'infra-engineer', 'dba-engineer'],
    rationale: 'Permintaan memuat sinyal operasi, infrastruktur, performa, atau biaya.',
  },
  {
    perspective: 'QUALITY',
    pattern: /uji|test|testing|qa|kualitas|quality|verifikasi|verify|validasi|validation|audit|review|regresi|regression|acceptance/i,
    preferredSpecialists: ['qa-tester', 'automation-qa-tester', 'code-review-engineer'],
    rationale: 'Permintaan memuat sinyal pengujian, audit, verifikasi, atau kualitas.',
  },
];

const unique = (values: string[]): string[] => [...new Set(values)];

export interface MultidisciplinaryOptions {
  maxSpecialists?: number;
}

export class MultidisciplinaryReasoner {
  constructor(private readonly knowledge = new KnowledgeRegistry()) {}

  analyze(input: string, options: MultidisciplinaryOptions = {}): MultidisciplinaryAssessment {
    const request = input.trim();
    const maxSpecialists = Number.isFinite(options.maxSpecialists)
      ? Math.max(1, Math.min(8, Math.floor(options.maxSpecialists!)))
      : 4;
    const perspectives: PerspectiveAssessment[] = RULES.map((rule) => {
      const relevant = request.length > 0 && rule.pattern.test(request);
      const specialistIds = relevant
        ? rule.preferredSpecialists.filter((id) => this.knowledge.has(id)).slice(0, 2)
        : [];
      return {
        perspective: rule.perspective,
        relevant,
        specialistIds,
        rationale: relevant ? rule.rationale : 'Tidak ada sinyal relevansi yang cukup dari teks permintaan.',
      };
    });

    const primaryByPerspective = perspectives.flatMap((item) => item.relevant ? item.specialistIds.slice(0, 1) : []);
    const secondaryByPerspective = perspectives.flatMap((item) => item.relevant ? item.specialistIds.slice(1) : []);
    const selectedSpecialists = unique([...primaryByPerspective, ...secondaryByPerspective]).slice(0, maxSpecialists);
    const selected = new Set(selectedSpecialists);
    const boundedPerspectives = perspectives.map((item) => ({
      ...item,
      specialistIds: item.specialistIds.filter((id) => selected.has(id)),
      relevant: item.relevant,
    }));

    return {
      mode: 'DETERMINISTIC_HEURISTIC',
      selectedSpecialists,
      perspectives: boundedPerspectives,
      blindSpots: boundedPerspectives.filter((item) => item.relevant && item.specialistIds.length === 0)
        .map((item) => item.perspective),
      assumptions: request.length > 0 ? [
        'Kata kunci hanya petunjuk awal; konteks lengkap dan bukti belum diperiksa.',
        'Profil spesialis menunjukkan area tanggung jawab, bukan bukti bahwa pekerjaan telah dilakukan.',
      ] : [],
      unknowns: request.length > 0 ? [
        'Kriteria keberhasilan dan batasan yang belum disebutkan dalam permintaan.',
        'Kebenaran fakta eksternal yang memerlukan sumber atau verifikasi.',
      ] : ['Permintaan kosong; tujuan dan konteks belum diketahui.'],
      evidenceRefs: request.length > 0 ? ['request-text'] : [],
      limitations: [
        'Penilaian menggunakan aturan dan kata kunci deterministik, bukan model AI generatif.',
        'Spesialis yang terpilih belum menjalankan tugas atau memverifikasi hasil.',
        'Tidak ada sumber eksternal, tool, atau artefak yang diperiksa oleh komponen ini.',
      ],
    };
  }
}

export function validateMultidisciplinaryAssessment(
  assessment: MultidisciplinaryAssessment,
  knowledge: SpecialistKnowledge[],
): string[] {
  const issues: string[] = [];
  if (!assessment || typeof assessment !== 'object' ||
      !Array.isArray(assessment.selectedSpecialists) ||
      !Array.isArray(assessment.perspectives) ||
      !Array.isArray(assessment.blindSpots) ||
      !Array.isArray(assessment.assumptions) ||
      !Array.isArray(assessment.unknowns) ||
      !Array.isArray(assessment.evidenceRefs) ||
      !Array.isArray(assessment.limitations)) {
    return ['assessment must contain all required array fields.'];
  }
  const stringArrays: Array<[string, unknown[]]> = [
    ['selectedSpecialists', assessment.selectedSpecialists],
    ['blindSpots', assessment.blindSpots],
    ['assumptions', assessment.assumptions],
    ['unknowns', assessment.unknowns],
    ['evidenceRefs', assessment.evidenceRefs],
    ['limitations', assessment.limitations],
  ];
  for (const [field, values] of stringArrays) {
    if (values.some((value) => typeof value !== 'string' || value.trim().length === 0)) {
      issues.push(`${field} must contain only non-empty strings.`);
    }
  }
  if (assessment.unknowns.length === 0) issues.push('unknowns must explicitly report at least one uncertainty.');
  if (assessment.limitations.length === 0) issues.push('limitations must explicitly report the heuristic boundary.');
  const allowed = new Set<ReasoningPerspective>(['PRODUCT', 'ENGINEERING', 'SECURITY', 'OPERATIONS', 'QUALITY']);
  if (assessment.perspectives.some((item) =>
    !item || typeof item !== 'object' ||
    !allowed.has(item.perspective) ||
    typeof item.relevant !== 'boolean' ||
    !Array.isArray(item.specialistIds) ||
    item.specialistIds.some((id) => typeof id !== 'string' || id.trim().length === 0) ||
    typeof item.rationale !== 'string' || item.rationale.trim().length === 0
  )) {
    issues.push('perspectives must contain well-formed perspective assessments.');
  }
  if (issues.length > 0) return issues;
  const known = new Set(knowledge.map((item) => item.id));
  const perspectiveIds = assessment.perspectives.map((item) => item.perspective);
  if (assessment.mode !== 'DETERMINISTIC_HEURISTIC') issues.push('mode must identify deterministic heuristic output.');
  if (assessment.selectedSpecialists.length > 8) issues.push('selectedSpecialists exceeds the hard limit of 8.');
  if (new Set(assessment.selectedSpecialists).size !== assessment.selectedSpecialists.length) issues.push('selectedSpecialists contains duplicates.');
  if (assessment.selectedSpecialists.some((id) => !known.has(id) || id === 'cea')) issues.push('selectedSpecialists contains an unknown or non-specialist ID.');
  if (perspectiveIds.length !== allowed.size || new Set(perspectiveIds).size !== allowed.size ||
      perspectiveIds.some((id) => !allowed.has(id))) {
    issues.push('perspectives must contain each supported perspective exactly once.');
  }
  const selected = new Set(assessment.selectedSpecialists);
  const assigned = new Set<string>();
  for (const item of assessment.perspectives) {
    if (new Set(item.specialistIds).size !== item.specialistIds.length) {
      issues.push(`perspective ${item.perspective} contains duplicate specialist IDs.`);
    }
    if (item.specialistIds.some((id) => !known.has(id) || id === 'cea')) {
      issues.push(`perspective ${item.perspective} contains an unknown or non-specialist ID.`);
    }
    if (item.specialistIds.some((id) => !selected.has(id))) {
      issues.push(`perspective ${item.perspective} references a specialist not in selectedSpecialists.`);
    }
    if (!item.relevant && item.specialistIds.length > 0) {
      issues.push(`irrelevant perspective ${item.perspective} cannot assign specialists.`);
    }
    if (item.relevant) item.specialistIds.forEach((id) => assigned.add(id));
    if (typeof item.rationale !== 'string' || item.rationale.trim().length === 0) {
      issues.push(`perspective ${item.perspective} must include a rationale.`);
    }
  }
  if (assessment.selectedSpecialists.some((id) => !assigned.has(id))) {
    issues.push('selectedSpecialists contains an ID not assigned to a relevant perspective.');
  }
  const expectedBlindSpots = assessment.perspectives
    .filter((item) => item.relevant && item.specialistIds.length === 0)
    .map((item) => item.perspective);
  if (JSON.stringify(assessment.blindSpots) !== JSON.stringify(expectedBlindSpots)) {
    issues.push('blindSpots does not match relevant perspectives without selected specialists.');
  }
  if (new Set(assessment.evidenceRefs).size !== assessment.evidenceRefs.length) issues.push('evidenceRefs contains duplicates.');
  return issues;
}

export function isKnownSpecialistAssessment(
  assessment: MultidisciplinaryAssessment,
  knowledge: SpecialistKnowledge[],
): boolean {
  return validateMultidisciplinaryAssessment(assessment, knowledge).length === 0;
}
