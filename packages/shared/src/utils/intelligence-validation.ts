import type {
  DecisionRecord,
  ExecutionReceipt,
  IntelligenceBudget,
  IntelligencePlan,
  IntentFrame,
  EvaluationRecord,
  IntelligenceContextReference,
  WorkPackage,
} from '../types/intelligence.js';

export interface ContractIssue {
  path: string;
  message: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isNonEmptyString);

const isConfidence = (value: unknown): boolean =>
  isRecord(value) &&
  typeof value.value === 'number' &&
  Number.isFinite(value.value) &&
  value.value >= 0 &&
  value.value <= 1 &&
  ['RULE', 'MODEL', 'HUMAN', 'MIXED'].includes(String(value.basis));

export function validateIntentFrame(value: unknown): ContractIssue[] {
  const issues: ContractIssue[] = [];
  if (!isRecord(value)) return [{ path: '$', message: 'Expected an object.' }];
  for (const key of ['requestId', 'language', 'normalizedRequest'] as const) {
    if (!isNonEmptyString(value[key])) issues.push({ path: key, message: 'Expected a non-empty string.' });
  }
  if (!Array.isArray(value.goals) || value.goals.length === 0) {
    issues.push({ path: 'goals', message: 'Expected at least one goal.' });
  } else {
    value.goals.forEach((goal, index) => {
      const path = `goals[${index}]`;
      if (!isRecord(goal)) {
        issues.push({ path, message: 'Expected an object.' });
        return;
      }
      for (const key of ['id', 'description', 'desiredOutcome'] as const) {
        if (!isNonEmptyString(goal[key])) issues.push({ path: `${path}.${key}`, message: 'Expected a non-empty string.' });
      }
      if (!isConfidence(goal.confidence)) issues.push({ path: `${path}.confidence`, message: 'Expected confidence in [0, 1] with a valid basis.' });
    });
  }
  if (!Array.isArray(value.constraints)) issues.push({ path: 'constraints', message: 'Expected an array.' });
  if (!Array.isArray(value.entities)) issues.push({ path: 'entities', message: 'Expected an array.' });
  if (!Array.isArray(value.ambiguities)) issues.push({ path: 'ambiguities', message: 'Expected an array.' });
  if (!isStringArray(value.riskFlags)) issues.push({ path: 'riskFlags', message: 'Expected an array of non-empty strings.' });
  return issues;
}

export function validateDecisionRecord(value: unknown): ContractIssue[] {
  if (!isRecord(value)) return [{ path: '$', message: 'Expected an object.' }];
  const issues: ContractIssue[] = [];
  if (!isNonEmptyString(value.requestId)) issues.push({ path: 'requestId', message: 'Expected a non-empty string.' });
  if (!['ANSWER', 'CLARIFY', 'PLAN', 'BLOCK', 'HANDOFF'].includes(String(value.disposition))) {
    issues.push({ path: 'disposition', message: 'Unknown decision disposition.' });
  }
  if (!isNonEmptyString(value.summary)) issues.push({ path: 'summary', message: 'Expected a non-empty string.' });
  for (const key of ['rationale', 'assumptions', 'unknowns', 'evidenceRefs'] as const) {
    if (!isStringArray(value[key])) issues.push({ path: key, message: 'Expected an array of non-empty strings.' });
  }
  if (typeof value.requiresApproval !== 'boolean') issues.push({ path: 'requiresApproval', message: 'Expected a boolean.' });
  if (!isConfidence(value.confidence)) issues.push({ path: 'confidence', message: 'Expected confidence in [0, 1] with a valid basis.' });
  return issues;
}

export function validateWorkPackage(value: unknown): ContractIssue[] {
  if (!isRecord(value)) return [{ path: '$', message: 'Expected an object.' }];
  const issues: ContractIssue[] = [];
  for (const key of ['id', 'objective', 'deliverable', 'requiredPermission'] as const) {
    if (!isNonEmptyString(value[key])) issues.push({ path: key, message: 'Expected a non-empty string.' });
  }
  for (const key of ['inputRefs', 'requiredCapabilities', 'dependsOn', 'acceptanceCriteria', 'expectedEvidence'] as const) {
    if (!isStringArray(value[key])) issues.push({ path: key, message: 'Expected an array of non-empty strings.' });
  }
  if (value.parentId !== undefined && !isNonEmptyString(value.parentId)) issues.push({ path: 'parentId', message: 'Expected a non-empty string when provided.' });
  if (value.assignedAgentId !== undefined && !isNonEmptyString(value.assignedAgentId)) issues.push({ path: 'assignedAgentId', message: 'Expected a non-empty string when provided.' });
  if (!['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(String(value.priority))) issues.push({ path: 'priority', message: 'Unknown priority.' });
  if (!['LOW', 'MODERATE', 'HIGH', 'RESTRICTED'].includes(String(value.riskClass))) issues.push({ path: 'riskClass', message: 'Unknown risk class.' });
  return issues;
}

export function validateIntelligencePlan(value: unknown): ContractIssue[] {
  if (!isRecord(value)) return [{ path: '$', message: 'Expected an object.' }];
  const issues: ContractIssue[] = [];
  if (!isNonEmptyString(value.requestId)) issues.push({ path: 'requestId', message: 'Expected a non-empty string.' });
  if (!Number.isInteger(value.version) || Number(value.version) < 1) issues.push({ path: 'version', message: 'Expected a positive integer.' });
  if (!isNonEmptyString(value.createdAt) || Number.isNaN(Date.parse(String(value.createdAt)))) {
    issues.push({ path: 'createdAt', message: 'Expected a valid date-time string.' });
  }
  if (!isStringArray(value.rationale)) issues.push({ path: 'rationale', message: 'Expected an array of non-empty strings.' });
  if (!Array.isArray(value.tasks) || value.tasks.length === 0) {
    issues.push({ path: 'tasks', message: 'Expected at least one work package.' });
    return issues;
  }
  const tasks: unknown[] = value.tasks;
  const ids = new Set<string>();
  tasks.forEach((task, index) => {
    const taskIssues = validateWorkPackage(task);
    taskIssues.forEach((issue) => issues.push({ path: `tasks[${index}].${issue.path}`, message: issue.message }));
    if (isRecord(task) && isNonEmptyString(task.id)) {
      if (ids.has(task.id)) issues.push({ path: `tasks[${index}].id`, message: 'Duplicate task ID.' });
      ids.add(task.id);
    }
  });
  const graph = new Map<string, string[]>();
  tasks.forEach((task, index) => {
    if (!isRecord(task) || !isNonEmptyString(task.id) || !Array.isArray(task.dependsOn)) return;
    graph.set(task.id, task.dependsOn.filter((dependency): dependency is string => typeof dependency === 'string'));
    task.dependsOn.forEach((dependency, depIndex) => {
      if (typeof dependency === 'string' && !tasks.some((candidate: unknown) => isRecord(candidate) && candidate.id === dependency)) {
        issues.push({ path: `tasks[${index}].dependsOn[${depIndex}]`, message: 'Dependency does not exist in this plan.' });
      }
      if (dependency === task.id) {
        issues.push({ path: `tasks[${index}].dependsOn[${depIndex}]`, message: 'A task cannot depend on itself.' });
      }
    });
  });

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string): boolean => {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    for (const dependency of graph.get(id) ?? []) {
      if (graph.has(dependency) && visit(dependency)) return true;
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  };
  for (const id of graph.keys()) {
    if (visit(id)) {
      issues.push({ path: 'tasks', message: 'Dependency graph contains a cycle.' });
      break;
    }
  }
  return issues;
}

export function validateExecutionReceipt(value: unknown): ContractIssue[] {
  if (!isRecord(value)) return [{ path: '$', message: 'Expected an object.' }];
  const issues: ContractIssue[] = [];
  if (!isNonEmptyString(value.taskId)) issues.push({ path: 'taskId', message: 'Expected a non-empty string.' });
  if (!['PROPOSED', 'APPROVED', 'QUEUED', 'RUNNING', 'SIMULATED', 'GENERATED', 'TOOL_EXECUTED', 'VERIFIED', 'PARTIAL', 'FAILED', 'BLOCKED', 'CANCELLED'].includes(String(value.state))) {
    issues.push({ path: 'state', message: 'Unknown work state.' });
  }
  if (!['RULE_ENGINE', 'MODEL_PROVIDER', 'TOOL', 'HUMAN'].includes(String(value.executor))) issues.push({ path: 'executor', message: 'Unknown executor.' });
  for (const key of ['evidenceRefs', 'limitations'] as const) {
    if (!isStringArray(value[key])) issues.push({ path: key, message: 'Expected an array of non-empty strings.' });
  }
  if (value.state === 'SIMULATED' && value.executor !== 'RULE_ENGINE') {
    issues.push({ path: 'executor', message: 'Simulated work must identify the deterministic rule engine as executor.' });
  }
  if (value.state === 'VERIFIED' && (!Array.isArray(value.evidenceRefs) || value.evidenceRefs.length === 0)) {
    issues.push({ path: 'evidenceRefs', message: 'Verified work requires at least one evidence reference.' });
  }
  return issues;
}

export function validateIntelligenceBudget(value: unknown): ContractIssue[] {
  if (!isRecord(value)) return [{ path: '$', message: 'Expected an object.' }];
  const issues: ContractIssue[] = [];
  const keys: Array<keyof IntelligenceBudget> = [
    'maxPlanningDepth', 'maxWorkPackages', 'maxConcurrentAgents', 'maxInputTokens',
    'maxOutputTokens', 'deadlineMs', 'maxRetries', 'maxToolCalls', 'maxContextItems',
  ];
  for (const key of keys) {
    if (!Number.isInteger(value[key]) || Number(value[key]) < 0) {
      issues.push({ path: key, message: 'Expected a non-negative integer.' });
    }
  }
  for (const key of ['maxPlanningDepth', 'maxWorkPackages', 'maxConcurrentAgents', 'deadlineMs']) {
    if (Number(value[key]) === 0) issues.push({ path: key, message: 'This limit must be greater than zero.' });
  }
  return issues;
}


export function validateEvaluationRecord(value: unknown): ContractIssue[] {
  if (!isRecord(value)) return [{ path: '$', message: 'Expected an object.' }];
  const issues: ContractIssue[] = [];
  if (!isNonEmptyString(value.taskId)) issues.push({ path: 'taskId', message: 'Expected a non-empty string.' });
  if (!['PASS', 'PARTIAL', 'FAIL', 'INCONCLUSIVE', 'NOT_RUN'].includes(String(value.outcome))) {
    issues.push({ path: 'outcome', message: 'Unknown evaluation outcome.' });
  }
  if (!isNonEmptyString(value.summary)) issues.push({ path: 'summary', message: 'Expected a non-empty string.' });
  if (!['CONTINUE', 'REVISE', 'REPLAN', 'ESCALATE', 'STOP'].includes(String(value.recommendedNextStep))) {
    issues.push({ path: 'recommendedNextStep', message: 'Unknown next step.' });
  }
  if (!Array.isArray(value.criteria)) {
    issues.push({ path: 'criteria', message: 'Expected an array.' });
  } else {
    value.criteria.forEach((criterion, index) => {
      const path = `criteria[${index}]`;
      if (!isRecord(criterion)) {
        issues.push({ path, message: 'Expected an object.' });
        return;
      }
      if (!isNonEmptyString(criterion.criterion)) issues.push({ path: `${path}.criterion`, message: 'Expected a non-empty string.' });
      if (criterion.passed !== true && criterion.passed !== false && criterion.passed !== null) {
        issues.push({ path: `${path}.passed`, message: 'Expected true, false, or null.' });
      }
      if (!isStringArray(criterion.evidenceRefs)) issues.push({ path: `${path}.evidenceRefs`, message: 'Expected an array of non-empty strings.' });
    });
  }
  return issues;
}

export function validateIntelligenceContextReference(value: unknown): ContractIssue[] {
  if (!isRecord(value)) return [{ path: '$', message: 'Expected an object.' }];
  const issues: ContractIssue[] = [];
  for (const key of ['id', 'scope', 'source'] as const) {
    if (!isNonEmptyString(value[key])) issues.push({ path: key, message: 'Expected a non-empty string.' });
  }
  if (!['MESSAGE', 'TASK', 'MEMORY', 'DOCUMENT', 'TOOL_RESULT', 'EVENT'].includes(String(value.kind))) {
    issues.push({ path: 'kind', message: 'Unknown context reference kind.' });
  }
  if (typeof value.relevance !== 'number' || !Number.isFinite(value.relevance) || value.relevance < 0 || value.relevance > 1) {
    issues.push({ path: 'relevance', message: 'Expected relevance in [0, 1].' });
  }
  if (!isNonEmptyString(value.createdAt) || Number.isNaN(Date.parse(String(value.createdAt)))) {
    issues.push({ path: 'createdAt', message: 'Expected a valid date-time string.' });
  }
  return issues;
}

export type ValidatedEvaluationRecord = EvaluationRecord;
export type ValidatedIntelligenceContextReference = IntelligenceContextReference;
