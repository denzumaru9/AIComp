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

const ROLE_MAP: Record<string, { pattern: RegExp; agent: string; capability: string }> = {
  inspect: { pattern: /database|basis data|sql|postgres|query/i, agent: 'dba-engineer', capability: 'database' },
  inspectDefault: { pattern: /./, agent: 'code-review-engineer', capability: 'review' },
  security: { pattern: /./, agent: 'security-engineer', capability: 'security' },
  create: { pattern: /tampilan|desain|ui|ux|frontend/i, agent: 'frontend-engineer', capability: 'frontend' },
  createDefault: { pattern: /./, agent: 'technical-architect', capability: 'architecture' },
  improve: { pattern: /database|basis data|sql|postgres/i, agent: 'dba-engineer', capability: 'database' },
  explain: { pattern: /./, agent: 'product-manager', capability: 'analysis_and_communication' },
  compare: { pattern: /./, agent: 'business-analyst', capability: 'analysis' },
  test: { pattern: /./, agent: 'qa-tester', capability: 'quality_assurance' },
};

export interface PlannerOptions {
  budget?: Partial<IntelligenceBudget>;
  targetAgent?: string;
}

export class AdaptivePlanner {
  constructor(private readonly knowledge = new KnowledgeRegistry()) {}

  create(intent: IntentFrame, options: PlannerOptions = {}): IntelligencePlan {
    const budget = { ...DEFAULT_INTELLIGENCE_BUDGET, ...options.budget };
    const tasks: WorkPackage[] = [];
    const goalCapacity = Math.max(1, budget.maxWorkPackages);
    const goals = intent.goals.slice(0, goalCapacity);
    goals.forEach((goal, index) => {
      const source = `${goal.description} ${goal.desiredOutcome} ${intent.normalizedRequest}`;
      const goalType = goal.id.split('-')[0];
      const role = goalType === 'inspect'
        ? (ROLE_MAP.inspect.pattern.test(source) ? ROLE_MAP.inspect : ROLE_MAP.inspectDefault)
        : goalType === 'create'
          ? (ROLE_MAP.create.pattern.test(source) ? ROLE_MAP.create : ROLE_MAP.createDefault)
          : goalType === 'improve'
            ? (ROLE_MAP.improve.pattern.test(source) ? ROLE_MAP.improve : ROLE_MAP.createDefault)
            : ROLE_MAP[goalType] ?? ROLE_MAP.inspectDefault;
      const securityRole = /keamanan|security|vulnerability/i.test(source) ? ROLE_MAP.security : undefined;
      const selectedRole = securityRole ?? role;
      const preferred = index === 0 && options.targetAgent && this.knowledge.has(options.targetAgent)
        ? options.targetAgent : selectedRole.agent;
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
        requiredCapabilities: [selectedRole.capability],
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

    if (tasks.length > 1 && budget.maxPlanningDepth >= 2 && this.knowledge.has('qa-tester') && tasks.length < budget.maxWorkPackages) {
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
        `Work package dibuat untuk ${tasks.length} dari ${intent.goals.length} tujuan terdeteksi; QA ditambahkan hanya jika masih ada slot budget.`,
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
