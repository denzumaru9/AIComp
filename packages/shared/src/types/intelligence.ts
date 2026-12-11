/**
 * Shared, provider-neutral contracts for Smart Intelligence Core (SIC).
 *
 * These contracts describe intent, decisions, planned work and truthful execution
 * receipts. They deliberately do not contain provider SDK or tool implementation types.
 */

export type IntelligenceDisposition = 'ANSWER' | 'CLARIFY' | 'PLAN' | 'BLOCK' | 'HANDOFF';

export type IntelligenceWorkState =
  | 'PROPOSED'
  | 'APPROVED'
  | 'QUEUED'
  | 'RUNNING'
  | 'SIMULATED'
  | 'GENERATED'
  | 'TOOL_EXECUTED'
  | 'VERIFIED'
  | 'PARTIAL'
  | 'FAILED'
  | 'BLOCKED'
  | 'CANCELLED';

export type IntelligencePriority = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type IntelligenceRiskClass = 'LOW' | 'MODERATE' | 'HIGH' | 'RESTRICTED';
export type IntelligenceEvaluationOutcome = 'PASS' | 'PARTIAL' | 'FAIL' | 'INCONCLUSIVE' | 'NOT_RUN';
export type IntelligenceExecutor = 'RULE_ENGINE' | 'MODEL_PROVIDER' | 'TOOL' | 'HUMAN';

export interface ConfidenceValue {
  /** A bounded confidence estimate; not a calibrated probability by default. */
  value: number;
  basis: 'RULE' | 'MODEL' | 'HUMAN' | 'MIXED';
}

export interface IntentGoal {
  id: string;
  description: string;
  desiredOutcome: string;
  confidence: ConfidenceValue;
}

export interface IntentConstraint {
  type: string;
  value: string;
  source: 'USER_EXPLICIT' | 'CONTEXT_INFERRED';
  confidence: ConfidenceValue;
}

export interface IntentEntity {
  value: string;
  type?: string;
  source: string;
}

export interface IntentAmbiguity {
  question: string;
  impact: string;
}

export interface IntentFrame {
  requestId: string;
  language: string;
  normalizedRequest: string;
  goals: IntentGoal[];
  constraints: IntentConstraint[];
  entities: IntentEntity[];
  requestedOutput?: string;
  ambiguities: IntentAmbiguity[];
  riskFlags: string[];
}

export interface DecisionRecord {
  requestId: string;
  disposition: IntelligenceDisposition;
  summary: string;
  rationale: string[];
  assumptions: string[];
  unknowns: string[];
  evidenceRefs: string[];
  requiresApproval: boolean;
  confidence: ConfidenceValue;
}

export interface WorkPackage {
  id: string;
  parentId?: string;
  objective: string;
  deliverable: string;
  inputRefs: string[];
  requiredCapabilities: string[];
  assignedAgentId?: string;
  dependsOn: string[];
  acceptanceCriteria: string[];
  priority: IntelligencePriority;
  riskClass: IntelligenceRiskClass;
  requiredPermission: string;
  expectedEvidence: string[];
}

export interface IntelligencePlan {
  requestId: string;
  version: number;
  tasks: WorkPackage[];
  createdAt: string;
  rationale: string[];
}

export interface EvaluationCriterion {
  criterion: string;
  passed: boolean | null;
  evidenceRefs: string[];
}

export interface EvaluationRecord {
  taskId: string;
  outcome: IntelligenceEvaluationOutcome;
  criteria: EvaluationCriterion[];
  summary: string;
  recommendedNextStep: 'CONTINUE' | 'REVISE' | 'REPLAN' | 'ESCALATE' | 'STOP';
}

export interface ExecutionReceipt {
  taskId: string;
  state: IntelligenceWorkState;
  executor: IntelligenceExecutor;
  providerId?: string;
  modelId?: string;
  startedAt?: string;
  finishedAt?: string;
  evidenceRefs: string[];
  limitations: string[];
}

/** A compact auditable summary; never a hidden chain-of-thought transcript. */
export interface IntelligenceDecisionSummary {
  requestId: string;
  summary: string;
  selectedOption?: string;
  rationale: string[];
  assumptions: string[];
  unknowns: string[];
  evidenceRefs: string[];
}

export interface IntelligenceBudget {
  maxPlanningDepth: number;
  maxWorkPackages: number;
  maxConcurrentAgents: number;
  maxInputTokens: number;
  maxOutputTokens: number;
  deadlineMs: number;
  maxRetries: number;
  maxToolCalls: number;
  maxContextItems: number;
}

export interface IntelligenceContextReference {
  id: string;
  kind: 'MESSAGE' | 'TASK' | 'MEMORY' | 'DOCUMENT' | 'TOOL_RESULT' | 'EVENT';
  scope: string;
  source: string;
  relevance: number;
  createdAt: string;
}
