import type { IntelligenceBudget, IntelligencePlan, IntentFrame, WorkPackage } from '@aicomp/shared';
import { KnowledgeRegistry } from './knowledge-registry.js';

export const DEFAULT_INTELLIGENCE_BUDGET: IntelligenceBudget = {
  maxPlanningDepth: 4,
  maxWorkPackages: 12,
  maxConcurrentAgents: 3,
  maxInputTokens: 8000,
  maxOutputTokens: 2000,
  deadlineMs: 60000,
  maxRetries: 1,
  maxToolCalls: 0,
  maxContextItems: 20,
};

const ROLE_MAP: Array<{ pattern: RegExp; agent: string; capability: string }> = [
  { pattern: /database|basis data|sql|postgres|query/i, agent: 'dba-engineer', capability: 'database' },
  { pattern: /keamanan|security|vulnerability/i, agent: 'security-engineer', capability: 'security' },
  { pattern: /audit|periksa|review|analisis|inspect/i, agent: 'code-review-engineer', capability: 'review' },
  { pattern: /buat|bangun|build|develop|implement|perbaiki|fix/i, agent: 'technical-architect', capability: 'architecture' },
  { pattern: /tampilan|desain|ui|ux|frontend/i, agent: 'frontend-engineer', capability: 'frontend' },
  { pattern: /uji|test|verifikasi|verify/i, agent: 'qa-tester', capability: 'quality_assurance' },
  { pattern: /jelaskan|uraikan|explain|rangkuman/i, agent: 'product-manager', capability: 'analysis_and_communication' },
  { pattern: /bandingkan|compare|rekomendasi/i, agent: 'business-analyst', capability: 'analysis' },
];

export interface PlannerOptions {
  budget?: Partial<IntelligenceBudget>;
  targetAgent?: string;
}

export class AdaptivePlanner {
  constructor(private readonly knowledge = new KnowledgeRegistry()) {}

  create(intent: IntentFrame, options: PlannerOptions = {}): IntelligencePlan {
    const budget = { ...DEFAULT_INTELLIGENCE_BUDGET, ...options.budget };
    const tasks: WorkPackage[] = [];
    const goals = intent.goals.slice(0, Math.max(1, budget.maxWorkPackages - 1));
    goals.forEach((goal, index) => {
      const source = `${goal.description} ${goal.desiredOutcome} ${intent.normalizedRequest}`;
      const role = ROLE_MAP.find((item) => item.pattern.test(source));
      const preferred = index === 0 && options.targetAgent && this.knowledge.has(options.targetAgent)
        ? options.targetAgent : role?.agent;
      const assignedAgentId = preferred && this.knowledge.has(preferred)
        ? preferred : this.fallbackAgent(source);
      const taskId = `wp-${index + 1}`;
      const dependencies = index > 0 && /setelah|sesudah|then|after|kemudian|lalu/i.test(intent.normalizedRequest)
        ? [`wp-${index}`] : [];
      tasks.push({
        id: taskId,
        objective: goal.description,
        deliverable: goal.desiredOutcome,
        inputRefs: [`request:${intent.requestId}`, `goal:${goal.id}`],
        requiredCapabilities: [role?.capability ?? 'general_analysis'],
        ...(assignedAgentId ? { assignedAgentId } : {}),
        dependsOn: dependencies,
        acceptanceCriteria: [
          `Deliverable memenuhi tujuan: ${goal.desiredOutcome}.`,
          'Batasan dan asumsi yang relevan dicatat.',
          'Status pekerjaan dan bukti yang tersedia dilaporkan secara jujur.',
        ],
        priority: index === 0 ? 'HIGH' : 'MEDIUM',
        riskClass: intent.riskFlags.includes('potentially_high_impact') ? 'HIGH'
          : intent.riskFlags.includes('sensitive_information') ? 'MODERATE' : 'LOW',
        requiredPermission: 'READ_ONLY',
        expectedEvidence: ['structured_summary', 'acceptance_criteria_review'],
      });
    });

    if (tasks.length > 1 && this.knowledge.has('qa-tester') && tasks.length < budget.maxWorkPackages) {
      tasks.push({
        id: `wp-${tasks.length + 1}`,
        objective: 'Memeriksa konsistensi seluruh deliverable',
        deliverable: 'Catatan QA atas kriteria penerimaan setiap tujuan',
        inputRefs: tasks.map((task) => `task:${task.id}`),
        requiredCapabilities: ['quality_assurance'],
        assignedAgentId: 'qa-tester',
        dependsOn: tasks.map((task) => task.id),
        acceptanceCriteria: ['Setiap deliverable ditinjau terhadap kriteria penerimaannya.', 'Kesenjangan bukti dan risiko dicatat.'],
        priority: 'MEDIUM',
        riskClass: 'LOW',
        requiredPermission: 'READ_ONLY',
        expectedEvidence: ['qa_review'],
      });
    }

    return {
      requestId: intent.requestId,
      version: 1,
      tasks,
      createdAt: new Date().toISOString(),
      rationale: [
        'Satu work package dibuat untuk setiap tujuan yang terdeteksi.',
        'Dependensi hanya ditambahkan bila urutan tersirat secara eksplisit.',
        `Batas maksimum work package: ${budget.maxWorkPackages}; batas kedalaman: ${budget.maxPlanningDepth}.`,
      ],
    };
  }

  private fallbackAgent(source: string): string | undefined {
    const candidates = this.knowledge.list().filter((item) => item.id !== 'cea');
    const normalized = source.toLowerCase();
    const match = candidates.find((agent) =>
      [...agent.domains, ...agent.responsibilities].some((value) => {
        const keyword = value.toLowerCase().split(/[\s,./-]+/).find((part) => part.length > 4);
        return keyword ? normalized.includes(keyword) : false;
      }),
    );
    return match?.id ?? (this.knowledge.has('product-manager') ? 'product-manager' : candidates[0]?.id);
  }
}
