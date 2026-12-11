import { describe, expect, it } from 'vitest';
import {
  validateDecisionRecord,
  validateEvaluationRecord,
  validateIntelligenceContextReference,
  validateExecutionReceipt,
  validateIntelligenceBudget,
  validateIntelligencePlan,
  validateIntentFrame,
} from '@aicomp/shared';

const confidence = { value: 0.82, basis: 'RULE' as const };

const validWorkPackage = {
  id: 'task-a',
  objective: 'Review current API contracts',
  deliverable: 'A concise API review',
  inputRefs: ['request:1'],
  requiredCapabilities: ['backend'],
  assignedAgentId: 'backend-engineer',
  dependsOn: [],
  acceptanceCriteria: ['All public endpoints are listed'],
  priority: 'HIGH' as const,
  riskClass: 'LOW' as const,
  requiredPermission: 'READ_ONLY',
  expectedEvidence: ['review-report'],
};

describe('Smart Intelligence Core shared contracts', () => {
  it('accepts a valid multi-goal intent frame', () => {
    const issues = validateIntentFrame({
      requestId: 'request-1',
      language: 'id',
      normalizedRequest: 'Audit API dan buat laporan',
      goals: [
        { id: 'goal-1', description: 'Audit API', desiredOutcome: 'API findings', confidence },
        { id: 'goal-2', description: 'Create report', desiredOutcome: 'Review report', confidence },
      ],
      constraints: [],
      entities: [],
      requestedOutput: 'report',
      ambiguities: [],
      riskFlags: [],
    });
    expect(issues).toEqual([]);
  });

  it('rejects invalid confidence and missing goals', () => {
    const issues = validateIntentFrame({
      requestId: 'request-1',
      language: 'id',
      normalizedRequest: 'test',
      goals: [{ id: 'g1', description: 'x', desiredOutcome: 'y', confidence: { value: 1.5, basis: 'RULE' } }],
      constraints: [],
      entities: [],
      ambiguities: [],
      riskFlags: [],
    });
    expect(issues.some((issue) => issue.path === 'goals[0].confidence')).toBe(true);
  });

  it('validates decision disposition and confidence', () => {
    const valid = {
      requestId: 'request-1',
      disposition: 'PLAN',
      summary: 'Create a bounded plan',
      rationale: ['Two independent deliverables'],
      assumptions: [],
      unknowns: [],
      evidenceRefs: ['message:1'],
      requiresApproval: false,
      confidence,
    };
    expect(validateDecisionRecord(valid)).toEqual([]);
    expect(validateDecisionRecord({ ...valid, disposition: 'MAGIC', confidence: { value: -1, basis: 'MODEL' } }).length).toBeGreaterThan(0);
  });

  it('accepts a valid dependency-aware plan', () => {
    const second = { ...validWorkPackage, id: 'task-b', dependsOn: ['task-a'] };
    const plan = {
      requestId: 'request-1',
      version: 1,
      tasks: [validWorkPackage, second],
      createdAt: '2026-12-11T08:00:00.000Z',
      rationale: ['Review before reporting'],
    };
    expect(validateIntelligencePlan(plan)).toEqual([]);
  });

  it('rejects missing, self, duplicate and cyclic dependencies', () => {
    const base = {
      requestId: 'request-1',
      version: 1,
      createdAt: '2026-12-11T08:00:00.000Z',
      rationale: ['test'],
    };
    const duplicate = { ...validWorkPackage, id: 'task-a' };
    expect(validateIntelligencePlan({ ...base, tasks: [validWorkPackage, duplicate] }).some((issue) => issue.message.includes('Duplicate'))).toBe(true);
    expect(validateIntelligencePlan({ ...base, tasks: [{ ...validWorkPackage, dependsOn: ['missing'] }] }).some((issue) => issue.message.includes('does not exist'))).toBe(true);
    expect(validateIntelligencePlan({ ...base, tasks: [{ ...validWorkPackage, dependsOn: ['task-a'] }] }).some((issue) => issue.message.includes('itself'))).toBe(true);
    const cycle = [
      { ...validWorkPackage, id: 'task-a', dependsOn: ['task-b'] },
      { ...validWorkPackage, id: 'task-b', dependsOn: ['task-a'] },
    ];
    expect(validateIntelligencePlan({ ...base, tasks: cycle }).some((issue) => issue.message.includes('cycle'))).toBe(true);
  });

  it('does not allow simulated work to masquerade as model or verified execution', () => {
    const simulated = {
      taskId: 'task-a',
      state: 'SIMULATED',
      executor: 'RULE_ENGINE',
      evidenceRefs: [],
      limitations: ['No model or external tool was used'],
    };
    expect(validateExecutionReceipt(simulated)).toEqual([]);
    expect(validateExecutionReceipt({ ...simulated, executor: 'MODEL_PROVIDER' }).some((issue) => issue.path === 'executor')).toBe(true);
    expect(validateExecutionReceipt({ ...simulated, state: 'VERIFIED' }).some((issue) => issue.path === 'evidenceRefs')).toBe(true);
  });



  it('validates evaluation criteria and requires evidence to be represented explicitly', () => {
    const evaluation = {
      taskId: 'task-a',
      outcome: 'PASS',
      criteria: [{ criterion: 'API endpoints documented', passed: true, evidenceRefs: ['artifact:api-review'] }],
      summary: 'All acceptance criteria passed',
      recommendedNextStep: 'CONTINUE',
    };
    expect(validateEvaluationRecord(evaluation)).toEqual([]);
    expect(validateEvaluationRecord({ ...evaluation, outcome: 'UNKNOWN', criteria: [{ criterion: '', passed: 'yes', evidenceRefs: [] }] }).length).toBeGreaterThan(0);
  });

  it('validates scoped context references and relevance bounds', () => {
    const reference = {
      id: 'context-1',
      kind: 'DOCUMENT',
      scope: 'project:aicomp',
      source: 'docs/architecture.md',
      relevance: 0.7,
      createdAt: '2026-12-11T08:00:00.000Z',
    };
    expect(validateIntelligenceContextReference(reference)).toEqual([]);
    expect(validateIntelligenceContextReference({ ...reference, relevance: 2, kind: 'UNKNOWN' }).length).toBeGreaterThan(0);
  });

  it('requires positive operational limits and non-negative retry/token budgets', () => {
    const valid = {
      maxPlanningDepth: 4,
      maxWorkPackages: 12,
      maxConcurrentAgents: 3,
      maxInputTokens: 8000,
      maxOutputTokens: 2000,
      deadlineMs: 60000,
      maxRetries: 2,
      maxToolCalls: 8,
      maxContextItems: 20,
    };
    expect(validateIntelligenceBudget(valid)).toEqual([]);
    expect(validateIntelligenceBudget({ ...valid, maxRetries: -1, maxWorkPackages: 0 }).length).toBeGreaterThan(0);
  });
});
