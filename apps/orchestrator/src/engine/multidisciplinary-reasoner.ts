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
    if (request.length > 0 && selectedSpecialists.length === 0 && this.knowledge.has('product-manager')) {
      selectedSpecialists.push('product-manager');
    }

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

export function isKnownSpecialistAssessment(
  assessment: MultidisciplinaryAssessment,
  knowledge: SpecialistKnowledge[],
): boolean {
  const known = new Set(knowledge.map((item) => item.id));
  return assessment.selectedSpecialists.every((id) => known.has(id)) &&
    assessment.perspectives.every((item) => item.specialistIds.every((id) => known.has(id)));
}
