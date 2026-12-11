import { generateRunId, validateDecisionRecord, validateIntelligenceBudget, validateIntelligencePlan, validateIntentFrame } from '@aicomp/shared';
import type { DecisionRecord, IntelligenceBudget, IntelligencePlan, IntentFrame } from '@aicomp/shared';
import { ContextManager } from './context-manager.js';
import { IntentIntelligence } from './intent-intelligence.js';
import { ReasoningEngine } from './reasoning-engine.js';
import { AdaptivePlanner, DEFAULT_INTELLIGENCE_BUDGET } from './adaptive-planner.js';
import { KnowledgeRegistry } from './knowledge-registry.js';
import { MultidisciplinaryReasoner } from './multidisciplinary-reasoner.js';
import { validateMultidisciplinaryAssessment } from './multidisciplinary-reasoner.js';
import type { MultidisciplinaryAssessment } from './multidisciplinary-reasoner.js';

export interface IntelligenceRequest {
  input: string;
  sessionId: string;
  targetAgent?: string;
  budget?: Partial<IntelligenceBudget>;
}

export interface IntelligenceResponse {
  requestId: string;
  sessionId: string;
  intent: IntentFrame;
  decision: DecisionRecord;
  plan?: IntelligencePlan;
  selectedAgents: string[];
  multidisciplinaryAssessment: MultidisciplinaryAssessment;
  contextSummary: { recentTurnCount: number; previousCategory?: string };
  validationIssues: string[];
  mode: 'DETERMINISTIC_RULES';
  limitations: string[];
}

export interface IntelligenceCoreDependencies {
  context?: ContextManager;
  intent?: IntentIntelligence;
  reasoning?: ReasoningEngine;
  planner?: AdaptivePlanner;
  knowledge?: KnowledgeRegistry;
  multidisciplinaryReasoner?: MultidisciplinaryReasoner;
}

/**
 * Provider-neutral request facade. This implementation uses deterministic rules only;
 * provider inference and durable memory are injected in later phases, not faked here.
 */
export class SmartIntelligenceCore {
  private readonly context: ContextManager;
  private readonly intent: IntentIntelligence;
  private readonly reasoning: ReasoningEngine;
  private readonly planner: AdaptivePlanner;
  private readonly knowledge: KnowledgeRegistry;
  private readonly multidisciplinaryReasoner: MultidisciplinaryReasoner;

  constructor(dependencies: IntelligenceCoreDependencies = {}) {
    this.context = dependencies.context ?? new ContextManager();
    this.intent = dependencies.intent ?? new IntentIntelligence();
    this.reasoning = dependencies.reasoning ?? new ReasoningEngine();
    this.knowledge = dependencies.knowledge ?? new KnowledgeRegistry();
    this.multidisciplinaryReasoner = dependencies.multidisciplinaryReasoner ?? new MultidisciplinaryReasoner(this.knowledge);
    this.planner = dependencies.planner ?? new AdaptivePlanner(this.knowledge);
  }

  analyze(request: IntelligenceRequest): IntelligenceResponse {
    const requestId = generateRunId();
    const prior = this.context.get(request.sessionId);
    const intent = this.intent.analyze(request.input, { requestId, priorContext: prior });
    const decision = this.reasoning.decide(intent);
    const budget = { ...DEFAULT_INTELLIGENCE_BUDGET, ...request.budget };
    const validationIssues = [
      ...validateIntelligenceBudget(budget).map((issue) => `budget.${issue.path}: ${issue.message}`),
      ...validateIntentFrame(intent).map((issue) => `intent.${issue.path}: ${issue.message}`),
      ...validateDecisionRecord(decision).map((issue) => `decision.${issue.path}: ${issue.message}`),
    ];
    let plan: IntelligencePlan | undefined;
    if (decision.disposition === 'PLAN') {
      plan = this.planner.create(intent, { budget, targetAgent: request.targetAgent });
      validationIssues.push(...validateIntelligencePlan(plan).map((issue) => `plan.${issue.path}: ${issue.message}`));
      if (plan.tasks.length > budget.maxWorkPackages) {
        validationIssues.push('plan.tasks: Work package budget exceeded.');
      }
    }
    const multidisciplinaryAssessment = this.multidisciplinaryReasoner.analyze(request.input, {
      maxSpecialists: Math.min(4, budget.maxConcurrentAgents + 1),
    });
    validationIssues.push(...validateMultidisciplinaryAssessment(multidisciplinaryAssessment, this.knowledge.list())
      .map((issue) => `multidisciplinaryAssessment: ${issue}`));
    const selectedAgents = [...new Set((plan?.tasks ?? [])
      .map((task) => task.assignedAgentId)
      .filter((id): id is string => typeof id === 'string' && this.knowledge.has(id)))];
    const response: IntelligenceResponse = {
      requestId,
      sessionId: request.sessionId,
      intent,
      decision,
      ...(plan && validationIssues.length === 0 ? { plan } : {}),
      selectedAgents,
      multidisciplinaryAssessment,
      contextSummary: { recentTurnCount: prior.turns.length, previousCategory: prior.lastCategory },
      validationIssues,
      mode: 'DETERMINISTIC_RULES',
      limitations: [
        'Tidak ada model generatif atau provider AI yang dipanggil.',
        'Konteks yang tersedia hanya memori sementara per sesi; belum merupakan persistent memory.',
        'Rencana tidak memberikan izin untuk menjalankan tool atau tindakan eksternal.',
        'Confidence berbasis aturan bukan probabilitas yang telah dikalibrasi.',
      ],
    };
    return response;
  }

  recordOutcome(sessionId: string, input: string, category: string, selectedAgents: string[], outcome: string): void {
    this.context.addTurn(sessionId, {
      input, category: category as import('./intent-parser.js').IntentCategory,
      selectedAgents: [...selectedAgents], outcome, timestamp: Date.now(),
    });
  }

  clearSession(sessionId: string): void { this.context.clear(sessionId); }
}
