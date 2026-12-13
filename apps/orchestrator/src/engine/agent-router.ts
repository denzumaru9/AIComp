import type { ParsedIntent } from './intent-parser.js';
import type { KnowledgeRegistry } from './knowledge-registry.js';

const HINTS: Array<{ pattern: RegExp; ids: string[] }> = [
  { pattern: /keamanan|security|vulnerability|kerentanan|owasp/i, ids: ['security-engineer', 'code-review-engineer'] },
  { pattern: /beban|load test|stress test|performa|performance|throughput/i, ids: ['load-tester', 'sre-engineer'] },
  { pattern: /database|basis data|postgres|sql|prisma|query/i, ids: ['dba-engineer', 'backend-engineer'] },
  { pattern: /frontend|antarmuka|tampilan|ui|ux|desain|design/i, ids: ['frontend-engineer', 'ux-designer'] },
  { pattern: /backend|api|server|endpoint/i, ids: ['backend-engineer', 'infra-engineer'] },
  { pattern: /android|mobile|ios|aplikasi mobile/i, ids: ['app-developer', 'ux-designer'] },
  { pattern: /otomatis|automation|e2e|pengujian|testing|test/i, ids: ['automation-qa-tester', 'qa-tester'] },
  { pattern: /website|web app|toko online|e.commerce|platform/i, ids: ['technical-architect', 'frontend-engineer', 'backend-engineer'] },
  { pattern: /cloud|infrastruktur|infrastructure|deploy|deployment|ci.cd/i, ids: ['infra-engineer', 'devops-engineer', 'sre-engineer'] },
];

export interface RoutingDecision {
  agentIds: string[];
  scores: Record<string, number>;
  rationale: string[];
}

export class AgentRouter {
  constructor(private readonly knowledge: KnowledgeRegistry) {}

  route(intent: ParsedIntent, targetAgent?: string, limit = 4): RoutingDecision {
    const safeLimit = Math.max(1, Math.min(8, Math.floor(limit) || 4));
    if (targetAgent && this.knowledge.has(targetAgent)) {
      const ids = [targetAgent];
      if (targetAgent !== 'qa-tester' && this.knowledge.has('qa-tester')) ids.push('qa-tester');
      return { agentIds: ids.slice(0, safeLimit), scores: { [targetAgent]: 100 },
        rationale: ['Spesialis dipilih secara eksplisit oleh pemanggil.'] };
    }

    const promptWords = new Set(intent.tokens);
    const hints = HINTS.filter((hint) => hint.pattern.test(intent.normalized)).flatMap((hint) => hint.ids);
    const scored = this.knowledge.list().filter((agent) => agent.id !== 'cea').map((agent) => {
      const searchable = [...agent.domains, ...agent.languages, ...agent.frameworks,
        ...agent.responsibilities, agent.name, agent.role].join(' ').toLowerCase();
      const words = searchable.match(/[a-z0-9+#.-]{2,}/g) ?? [];
      const overlap = words.reduce((score, word) => score + (promptWords.has(word) ? 1 : 0), 0);
      const hintScore = hints.includes(agent.id) ? 10 : 0;
      const categoryScore = (intent.category === 'general' ? 0 :
        searchable.includes(intent.category) ? 4 : 0);
      return { id: agent.id, score: overlap + hintScore + categoryScore };
    }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));

    const selected: string[] = [];
    for (const id of hints) if (this.knowledge.has(id) && !selected.includes(id) && selected.length < safeLimit - 1) selected.push(id);
    for (const item of scored) if (item.score > 0 && !selected.includes(item.id) && selected.length < safeLimit - 1) selected.push(item.id);
    const broad = /website|web app|aplikasi|application|platform|sistem|system|project|proyek|build|buat|develop|kembangkan|audit|test|pengujian|server|database|api|code|kode/i.test(intent.normalized);
    if (broad && selected.length === 0) selected.push('technical-architect');
    if (selected.length === 0) selected.push('product-manager');
    if (this.knowledge.has('qa-tester') && !selected.includes('qa-tester') && selected.length < safeLimit) selected.push('qa-tester');

    const scores = Object.fromEntries(scored.map((item) => [item.id, item.score]));
    return { agentIds: selected.slice(0, safeLimit), scores,
      rationale: hints.length ? ['Kata kunci domain cocok dengan spesialisasi.'] :
        ['Pemilihan berdasarkan kecocokan kata kunci dengan profil dan tanggung jawab agent.'] };
  }
}
