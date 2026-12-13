import type { DecisionRecord, IntentFrame } from '@aicomp/shared';

export class ReasoningEngine {
  decide(intent: IntentFrame): DecisionRecord {
    const hasHighImpact = intent.riskFlags.includes('potentially_high_impact');
    const hasSensitiveData = intent.riskFlags.includes('sensitive_information');
    const hasNoRequest = intent.normalizedRequest.trim().length === 0;
    let disposition: DecisionRecord['disposition'] = 'PLAN';
    let summary = 'Permintaan dapat dipecah menjadi pekerjaan yang terstruktur.';
    let confidence = 0.76;
    const rationale: string[] = ['Keputusan dibuat dari sinyal intent dan aturan deterministik yang dapat diaudit.'];
    const assumptions: string[] = [];
    const unknowns = intent.ambiguities.map((item) => item.question);

    if (hasNoRequest) {
      disposition = 'BLOCK';
      summary = 'Permintaan kosong tidak dapat diproses.';
      confidence = 1;
      rationale.push('Tidak ada instruksi yang dapat dianalisis.');
    } else if (intent.ambiguities.length > 0) {
      disposition = 'CLARIFY';
      summary = 'Informasi tambahan diperlukan sebelum rencana dapat dipilih dengan aman.';
      confidence = 0.45;
      rationale.push('Ada ambiguitas yang dapat mengubah hasil atau dampak tindakan.');
    } else if (/^(apa|siapa|kapan|di mana|dimana|mengapa|kenapa|how|what|who|when|where|why)\b/i.test(intent.normalizedRequest)) {
      disposition = 'ANSWER';
      summary = 'Permintaan tampak berupa pertanyaan informasional.';
      confidence = 0.7;
      rationale.push('Bentuk permintaan mengarah pada jawaban informasional, bukan delegasi pekerjaan.');
    } else {
      rationale.push(`${intent.goals.length} tujuan teridentifikasi untuk perencanaan.`);
    }

    if (hasHighImpact || hasSensitiveData) {
      rationale.push('Permintaan memiliki indikator dampak tinggi atau informasi sensitif; persetujuan dan pemeriksaan kebijakan tetap diperlukan sebelum eksekusi.');
      assumptions.push('Tidak ada tindakan eksternal atau perubahan sistem yang diizinkan hanya berdasarkan tahap perencanaan.');
    }
    if (intent.goals.length > 1) rationale.push('Beberapa tujuan dipertahankan sebagai deliverable terpisah.');
    if (intent.goals.length === 1 && intent.goals[0].id === 'respond-1') {
      assumptions.push('Tujuan diperlakukan sebagai permintaan umum karena kata kerja spesifik tidak terdeteksi.');
    }

    return {
      requestId: intent.requestId,
      disposition,
      summary,
      rationale,
      assumptions,
      unknowns,
      evidenceRefs: [`request:${intent.requestId}`],
      requiresApproval: hasHighImpact || hasSensitiveData,
      confidence: { value: confidence, basis: 'RULE' },
    };
  }
}
