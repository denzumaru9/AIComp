import type { IntentFrame, IntentGoal, IntentConstraint } from '@aicomp/shared';
import { IntentParser } from './intent-parser.js';
import type { SessionContext } from './context-manager.js';

const confidence = (value: number) => ({ value: Math.max(0, Math.min(1, value)), basis: 'RULE' as const });

const GOAL_PATTERNS: Array<{ pattern: RegExp; id: string; description: string; outcome: string }> = [
  { pattern: /audit|periksa|cek|review|analisis|analyse|analyze|evaluasi/i, id: 'inspect', description: 'Memeriksa atau menganalisis', outcome: 'Temuan dan risiko terdokumentasi' },
  { pattern: /buat|bangun|build|develop|kembangkan|create|implement|rancang|design/i, id: 'create', description: 'Membuat atau mengembangkan', outcome: 'Rancangan atau hasil kerja yang diminta tersedia' },
  { pattern: /perbaiki|fix|resolve|atasi|pulihkan/i, id: 'improve', description: 'Memperbaiki masalah', outcome: 'Masalah dan kriteria perbaikannya teridentifikasi' },
  { pattern: /jelaskan|uraikan|explain|rangk(u|umkan)|summari[sz]e/i, id: 'explain', description: 'Menjelaskan atau merangkum', outcome: 'Penjelasan sesuai permintaan tersedia' },
  { pattern: /bandingkan|compare|pilih|rekomendasikan|recommend/i, id: 'compare', description: 'Membandingkan pilihan', outcome: 'Pilihan dan dasar pertimbangannya terdokumentasi' },
  { pattern: /uji|test|testing|verifikasi|verify/i, id: 'test', description: 'Menguji atau memverifikasi', outcome: 'Kriteria pengujian dan hasilnya terdokumentasi' },
];

export interface IntentAnalysisOptions {
  requestId: string;
  priorContext?: SessionContext;
}

export class IntentIntelligence {
  private readonly fallback = new IntentParser();

  analyze(input: string, options: IntentAnalysisOptions): IntentFrame {
    const original = input.trim();
    const normalizedRequest = original.replace(/\s+/g, ' ');
    const parsed = this.fallback.parse(original);
    const goals: IntentGoal[] = [];
    for (const item of GOAL_PATTERNS) {
      if (item.pattern.test(original)) {
        goals.push({
          id: `${item.id}-${goals.length + 1}`,
          description: item.description,
          desiredOutcome: item.outcome,
          confidence: confidence(0.78),
        });
      }
    }
    if (goals.length === 0 && original.length > 0) {
      goals.push({
        id: 'respond-1',
        description: 'Menanggapi permintaan pengguna',
        desiredOutcome: 'Respons yang relevan terhadap permintaan',
        confidence: confidence(0.55),
      });
    }

    const constraints: IntentConstraint[] = [];
    const addConstraint = (type: string, value: string) => {
      if (!constraints.some((item) => item.type === type && item.value === value)) {
        constraints.push({ type, value, source: 'USER_EXPLICIT', confidence: confidence(0.9) });
      }
    };
    if (/gratis|free|tanpa biaya|low[ -]cost|hemat/i.test(original)) addConstraint('cost', 'free_or_low_cost');
    if (/cepat|segera|urgent|hari ini|deadline/i.test(original)) addConstraint('time', 'time_sensitive');
    if (/jangan.{0,20}(ubah|hapus|sentuh)|do not.{0,20}(change|delete|modify)/i.test(original)) addConstraint('scope', 'preserve_existing');
    if (/android|ponsel|hp|mobile/i.test(original)) addConstraint('platform', 'mobile');
    if (/tanpa internet|offline|lokal|local only/i.test(original)) addConstraint('runtime', 'offline_or_local');

    const ambiguities: IntentFrame['ambiguities'] = [];
    if (original.length < 4) {
      ambiguities.push({ question: 'Apa hasil yang ingin dicapai?', impact: 'Tujuan belum cukup jelas untuk memilih tindakan.' });
    }
    if (/\b(itu|tersebut|yang tadi|it|that|those)\b/i.test(original) && !/^apa itu\b/i.test(original) && !(options.priorContext?.turns.length)) {
      ambiguities.push({ question: 'Hal atau objek mana yang dimaksud?', impact: 'Rujukan konteks tidak tersedia pada sesi ini.' });
    }
    if (/(hapus|delete|transfer|kirim uang|format|reset|publish|deploy|kirim ke)/i.test(original) &&
        !/(hanya|sekadar|simulasi|rencana|jangan|do not|tanpa menjalankan)/i.test(original)) {
      ambiguities.push({ question: 'Apakah kamu meminta rencana saja atau tindakan nyata?', impact: 'Tindakan eksternal atau berdampak besar tidak boleh diasumsikan telah disetujui.' });
    }

    const riskFlags: string[] = [];
    if (/(hapus|delete|format|factory reset|transfer|kirim uang|publish|deploy|akses akun)/i.test(original)) riskFlags.push('potentially_high_impact');
    if (/(password|kata sandi|token|secret|credential|rahasia)/i.test(original)) riskFlags.push('sensitive_information');
    if (parsed.category === 'security') riskFlags.push('security_sensitive');

    const requestedOutput = /laporan|report/i.test(original) ? 'report'
      : /kode|code|implementasi|implementation/i.test(original) ? 'code'
      : /rencana|plan|roadmap/i.test(original) ? 'plan'
      : /tabel|table/i.test(original) ? 'table'
      : undefined;

    const language = /[\u0600-\u06ff]/.test(original) ? 'ar'
      : /\b(the|and|please|build|create|fix|review|explain|compare)\b/i.test(original) ? 'en'
      : 'id';

    return {
      requestId: options.requestId,
      language,
      normalizedRequest,
      goals,
      constraints,
      entities: parsed.tokens.slice(0, 20).map((value) => ({ value, source: 'request_tokens' })),
      ...(requestedOutput ? { requestedOutput } : {}),
      ambiguities,
      riskFlags,
    };
  }
}
