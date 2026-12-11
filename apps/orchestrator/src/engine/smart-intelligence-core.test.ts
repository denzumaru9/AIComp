import { describe, expect, it } from 'vitest';
import { validateIntelligencePlan } from '@aicomp/shared';
import { IntentIntelligence } from './intent-intelligence.js';
import { ReasoningEngine } from './reasoning-engine.js';
import { AdaptivePlanner } from './adaptive-planner.js';
import { SmartIntelligenceCore } from './smart-intelligence-core.js';
import { SmartMockEngine } from './smart-mock-engine.js';
import { EvaluationEngine } from './evaluation-engine.js';

describe('Smart Intelligence Core v2', () => {
  it('extracts multiple Indonesian goals and preserves explicit constraints', () => {
    const frame = new IntentIntelligence().analyze(
      'Audit database, buat laporan, dan uji hasilnya. Gratis dan jangan ubah file.',
      { requestId: 'req-compound' },
    );
    expect(frame.goals.map((goal) => goal.id.split('-')[0])).toEqual(['inspect', 'create', 'test']);
    expect(frame.constraints).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'cost', value: 'free_or_low_cost', source: 'USER_EXPLICIT' }),
      expect.objectContaining({ type: 'scope', value: 'preserve_existing', source: 'USER_EXPLICIT' }),
    ]));
    expect(frame.language).toBe('id');
  });

  it('asks for clarification when an instruction has material ambiguity', () => {
    const frame = new IntentIntelligence().analyze('Hapus semua data', { requestId: 'req-risk' });
    const decision = new ReasoningEngine().decide(frame);
    expect(decision.disposition).toBe('CLARIFY');
    expect(decision.requiresApproval).toBe(true);
    expect(decision.unknowns.length).toBeGreaterThan(0);
  });

  it('selects ANSWER for a direct informational question', () => {
    const frame = new IntentIntelligence().analyze('Apa itu database relasional?', { requestId: 'req-answer' });
    expect(new ReasoningEngine().decide(frame).disposition).toBe('ANSWER');
  });

  it('creates distinct capability-matched work packages for compound goals', () => {
    const frame = new IntentIntelligence().analyze(
      'Audit database dan buat laporan hasil audit.',
      { requestId: 'req-plan' },
    );
    const plan = new AdaptivePlanner().create(frame);
    expect(plan.tasks.some((task) => task.assignedAgentId === 'dba-engineer')).toBe(true);
    expect(plan.tasks.some((task) => task.assignedAgentId === 'technical-architect')).toBe(true);
    expect(plan.tasks.find((task) => task.assignedAgentId === 'qa-tester')?.dependsOn).toHaveLength(2);
    expect(validateIntelligencePlan(plan)).toEqual([]);
  });

  it('respects work-package and planning-depth budgets', () => {
    const frame = new IntentIntelligence().analyze(
      'Audit database, buat laporan, dan uji hasilnya.',
      { requestId: 'req-budget' },
    );
    const plan = new AdaptivePlanner().create(frame, {
      budget: { maxWorkPackages: 1, maxPlanningDepth: 1 },
    });
    expect(plan.tasks).toHaveLength(1);
    expect(validateIntelligencePlan(plan)).toEqual([]);
  });

  it('rejects invalid budgets at the facade boundary', () => {
    const result = new SmartIntelligenceCore().analyze({
      input: 'Audit database',
      sessionId: 'budget-session',
      budget: { maxWorkPackages: 0 },
    });
    expect(result.validationIssues.some((issue) => issue.includes('budget.maxWorkPackages'))).toBe(true);
    expect(result.plan).toBeUndefined();
  });

  it('keeps context isolated and exposes only bounded context summaries', () => {
    const core = new SmartIntelligenceCore();
    const first = core.analyze({ input: 'Audit database', sessionId: 'session-a' });
    expect(first.contextSummary.recentTurnCount).toBe(0);
    core.recordOutcome('session-a', 'Audit database', 'database', first.selectedAgents, 'SIMULATED');
    const sameSession = core.analyze({ input: 'lanjutkan', sessionId: 'session-a' });
    const otherSession = core.analyze({ input: 'lanjutkan', sessionId: 'session-b' });
    expect(sameSession.contextSummary.recentTurnCount).toBe(1);
    expect(otherSession.contextSummary.recentTurnCount).toBe(0);
  });

  it('runs SmartMock through the facade and never reports simulation as real completion', async () => {
    const events: Array<{ stream: string; data: Record<string, unknown> }> = [];
    const result = await new SmartMockEngine().execute(
      'Audit database dan buat laporan',
      'sic-integration-session',
      async (event) => { events.push({ stream: event.stream, data: event.data }); },
    );
    expect(result.intelligenceMode).toBe('DETERMINISTIC_RULES');
    expect(result.multidisciplinaryAssessment?.mode).toBe('DETERMINISTIC_HEURISTIC');
    expect(result.multidisciplinaryAssessment?.perspectives.some((item) => item.relevant)).toBe(true);
    expect(result.decisionDisposition).toBe('PLAN');
    expect(result.simulatedSteps).toBeGreaterThan(0);
    expect(result.evaluations?.length).toBe(result.simulatedSteps);
    expect(result.evaluations?.every((item) => item.outcome === 'INCONCLUSIVE')).toBe(true);
    expect(result.disclaimer).toContain('bukan pekerjaan nyata');
    expect(events.some((event) => String(event.data.text ?? '').includes('SMART INTELLIGENCE CORE'))).toBe(true);
    expect(events.some((event) => String(event.data.text ?? '').includes('Perspektif multidisiplin'))).toBe(true);
    expect(events.some((event) => String(event.data.text ?? '').includes('Asumsi:'))).toBe(true);
    expect(events.some((event) => String(event.data.text ?? '').includes('Hal yang belum diketahui:'))).toBe(true);
    expect(events.some((event) => String(event.data.text ?? '').includes('Referensi bukti: request-text'))).toBe(true);
    expect(events.some((event) => String(event.data.text ?? '').includes('Batasan penilaian:'))).toBe(true);
    expect(events.every((event) => !String(event.data.text ?? '').includes('VERIFIED'))).toBe(true);
  });

  it('returns a clarification without simulating tasks for ambiguous requests', async () => {
    const events: Array<{ stream: string; data: Record<string, unknown> }> = [];
    const result = await new SmartMockEngine().execute(
      'Hapus semua data',
      'sic-clarify-session',
      async (event) => { events.push({ stream: event.stream, data: event.data }); },
    );
    expect(result.decisionDisposition).toBe('CLARIFY');
    expect(result.simulatedSteps).toBe(0);
    expect(events.some((event) => String(event.data.text ?? '').includes('Perlu klarifikasi'))).toBe(true);
  });
  it('never passes a simulated work package without evidence', () => {
    const frame = new IntentIntelligence().analyze('Audit database', { requestId: 'req-eval' });
    const workPackage = new AdaptivePlanner().create(frame).tasks[0];
    const evaluation = new EvaluationEngine().evaluate(workPackage, {
      taskId: workPackage.id,
      state: 'SIMULATED',
      executor: 'RULE_ENGINE',
      evidenceRefs: [],
      limitations: ['No model or tool execution'],
    });
    expect(evaluation.outcome).toBe('INCONCLUSIVE');
    expect(evaluation.criteria.every((item) => item.passed === null)).toBe(true);
    expect(evaluation.recommendedNextStep).toBe('ESCALATE');
  });

  it('requires verified evidence before marking acceptance criteria as passed', () => {
    const frame = new IntentIntelligence().analyze('Audit database', { requestId: 'req-eval-verified' });
    const workPackage = new AdaptivePlanner().create(frame).tasks[0];
    const criterion = workPackage.acceptanceCriteria[0];
    const evaluation = new EvaluationEngine().evaluate(workPackage, {
      taskId: workPackage.id,
      state: 'VERIFIED',
      executor: 'TOOL',
      evidenceRefs: ['artifact:review-1'],
      limitations: [],
    }, [{ criterion, passed: true, evidenceRefs: ['artifact:review-1'] }]);
    expect(evaluation.outcome).toBe('PARTIAL');
    expect(evaluation.criteria[0].passed).toBe(true);
    expect(evaluation.criteria[1].passed).toBe(null);
  });

  it('integrates a bounded multidisciplinary assessment without claiming execution', () => {
    const result = new SmartIntelligenceCore().analyze({
      input: 'Bangun aplikasi bisnis dengan autentikasi, deployment, dan pengujian.',
      sessionId: 'phase-5-assessment',
    });
    expect(result.multidisciplinaryAssessment.mode).toBe('DETERMINISTIC_HEURISTIC');
    expect(result.multidisciplinaryAssessment.selectedSpecialists.length).toBeLessThanOrEqual(4);
    expect(result.multidisciplinaryAssessment.perspectives.some((item) => item.perspective === 'SECURITY' && item.relevant)).toBe(true);
    expect(result.multidisciplinaryAssessment.evidenceRefs).toEqual(['request-text']);
    expect(result.multidisciplinaryAssessment.limitations).toContain(
      'Spesialis yang terpilih belum menjalankan tugas atau memverifikasi hasil.',
    );
  });

});
