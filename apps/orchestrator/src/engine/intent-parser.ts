export type IntentCategory =
  | 'security' | 'performance' | 'database' | 'frontend' | 'backend'
  | 'mobile' | 'testing' | 'infrastructure' | 'product' | 'general';

export interface ParsedIntent {
  original: string;
  normalized: string;
  tokens: string[];
  category: IntentCategory;
  goals: string[];
  constraints: string[];
  needsClarification: boolean;
}

const STOP_WORDS = new Set([
  'yang','dan','atau','untuk','dengan','dari','pada','dalam','buat','tolong',
  'saya','kami','kita','ini','itu','apa','bagaimana','the','and','for','with',
  'from','this','that','your','you','please','a','an','to','of','is','are',
]);

const CATEGORY_RULES: Array<{ category: IntentCategory; pattern: RegExp }> = [
  { category: 'security', pattern: /keamanan|security|vulnerability|kerentanan|owasp|audit.*akses/i },
  { category: 'performance', pattern: /beban|load test|stress test|performa|performance|throughput|latency/i },
  { category: 'database', pattern: /database|basis data|postgres|mysql|sql|prisma|query|migrasi data/i },
  { category: 'frontend', pattern: /frontend|antarmuka|tampilan|ui|ux|desain|design|react|next\.js/i },
  { category: 'backend', pattern: /backend|api|server|endpoint|service|layanan/i },
  { category: 'mobile', pattern: /android|mobile|ios|aplikasi seluler/i },
  { category: 'testing', pattern: /otomatis|automation|e2e|end.to.end|pengujian|testing|test|qa/i },
  { category: 'infrastructure', pattern: /cloud|infrastruktur|infrastructure|deploy|deployment|ci\/cd|docker|redis/i },
  { category: 'product', pattern: /produk|product|fitur|feature|roadmap|prioritas|kebutuhan pengguna/i },
];

export class IntentParser {
  parse(input: string): ParsedIntent {
    const original = input.trim();
    const normalized = original.toLocaleLowerCase('id-ID').replace(/\\s+/g, ' ');
    const tokens = (normalized.match(/[a-z0-9+#.-]{2,}/g) ?? [])
      .filter((token) => !STOP_WORDS.has(token));
    const match = CATEGORY_RULES.find((rule) => rule.pattern.test(normalized));
    const goals: string[] = [];
    if (/buat|bangun|build|develop|kembangkan|create|implement/i.test(normalized)) goals.push('create_or_implement');
    if (/audit|periksa|cek|review|analisis|analyse|analyze/i.test(normalized)) goals.push('inspect_or_analyze');
    if (/perbaiki|fix|resolve|atasi/i.test(normalized)) goals.push('fix_or_improve');
    if (/jelaskan|uraikan|explain|rangk(u|umkan)|summari[sz]e/i.test(normalized)) goals.push('explain_or_summarize');
    if (goals.length === 0) goals.push('respond_to_request');

    const constraints: string[] = [];
    if (/gratis|free|tanpa biaya|low.cost/i.test(normalized)) constraints.push('cost_sensitive');
    if (/cepat|segera|urgent|prioritas tinggi/i.test(normalized)) constraints.push('time_sensitive');
    if (/jangan.*(ubah|hapus)|do not.*(change|delete)/i.test(normalized)) constraints.push('preserve_existing');
    return {
      original, normalized, tokens, category: match?.category ?? 'general', goals, constraints,
      needsClarification: original.length < 4,
    };
  }
}
