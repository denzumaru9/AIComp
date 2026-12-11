import type { AgentEvent, EvaluationRecord, ExecutionReceipt } from '@aicomp/shared';
import { AGENT_ROLE_MAP, generateEventId, generateRunId } from '@aicomp/shared';
import type { AgentEventCallback } from '../adapters/adapter.js';
import { IntentParser } from './intent-parser.js';
import { ContextManager } from './context-manager.js';
import { KnowledgeRegistry } from './knowledge-registry.js';
import { AgentRouter } from './agent-router.js';
import { RuleEngine } from './rule-engine.js';
import { ResultAggregator } from './result-aggregator.js';
import { SmartIntelligenceCore } from './smart-intelligence-core.js';
import { EvaluationEngine } from './evaluation-engine.js';
import type { MultidisciplinaryAssessment } from './multidisciplinary-reasoner.js';

export interface MockExecutionSummary {
  runId: string;
  selectedAgents: string[];
  simulatedSteps: number;
  disclaimer: string;
  intentCategory?: string;
  plan?: Array<{ id: string; assignedAgentId: string; dependsOn: string[] }>;
  warnings?: string[];
  decisionDisposition?: string;
  decisionSummary?: string;
  intelligenceMode?: 'DETERMINISTIC_RULES';
  requestId?: string;
  evaluations?: EvaluationRecord[];
  multidisciplinaryAssessment?: MultidisciplinaryAssessment;
}

export class SmartMockEngine {
  private readonly parser = new IntentParser();
  private readonly context = new ContextManager();
  private readonly knowledge = new KnowledgeRegistry();
  private readonly router = new AgentRouter(this.knowledge);
  private readonly rules = new RuleEngine();
  private readonly aggregator = new ResultAggregator();
  private readonly intelligence = new SmartIntelligenceCore();
  private readonly evaluator = new EvaluationEngine();

  selectSpecialists(prompt: string, targetAgent?: string, limit = 4): string[] {
    const intent = this.parser.parse(prompt);
    return this.router.route(intent, targetAgent, limit).agentIds;
  }

  async execute(
    prompt: string,
    sessionId: string,
    onEvent: AgentEventCallback,
    targetAgent?: string,
  ): Promise<MockExecutionSummary> {
    const runId = generateRunId();
    const parsedIntent = this.parser.parse(prompt);
    const priorContext = this.context.get(sessionId);
    const isFollowUp = /^(lanjut|lanjutkan|teruskan|perbaiki itu|kembangkan itu|bagaimana dengan itu|buat lebih baik|continue|go on|improve it)\b/i.test(parsedIntent.normalized);
    const previousAgents = priorContext.turns[priorContext.turns.length - 1]?.selectedAgents
      .filter((agentId) => this.knowledge.has(agentId)) ?? [];
    const effectiveTarget = targetAgent ?? (isFollowUp ? previousAgents[0] : undefined);
    const intelligence = this.intelligence.analyze({ input: prompt, sessionId, targetAgent: effectiveTarget });
    const intent = isFollowUp && parsedIntent.category === 'general' && priorContext.lastCategory
      ? { ...parsedIntent, category: priorContext.lastCategory }
      : parsedIntent;

    let seq = 0;
    const emit = async (agentId: string, stream: AgentEvent['stream'], data: AgentEvent['data']) => {
      const event: AgentEvent = {
        id: generateEventId(), agentId, runId, seq: ++seq, stream,
        timestamp: Date.now(), data, sessionKey: sessionId,
      };
      await onEvent(event);
    };

    await emit('cea', 'lifecycle', { phase: 'thinking' });
    await emit('cea', 'assistant', {
      text: `**[SMART INTELLIGENCE CORE — DETERMINISTIC MODE]**\n\n` +
        `Keputusan: ${intelligence.decision.disposition}\n` +
        `Ringkasan: ${intelligence.decision.summary}\n` +
        `Kategori: ${intent.category}\n` +
        `Tujuan terdeteksi: ${intelligence.intent.goals.length}\n` +
        `Konteks sesi: ${intelligence.contextSummary.recentTurnCount} instruksi sebelumnya.\n` +
      `Spesialis terpilih: ${intelligence.selectedAgents.join(', ') || 'belum ada'}.\n` +
        `Perspektif multidisiplin: ${intelligence.multidisciplinaryAssessment.perspectives.filter((item) => item.relevant).map((item) => item.perspective).join(', ') || 'belum terdeteksi'}.\n` +
        `Blind spot: ${intelligence.multidisciplinaryAssessment.blindSpots.join(', ') || 'tidak terdeteksi oleh aturan saat ini'}.\n` +
        `Asumsi: ${intelligence.multidisciplinaryAssessment.assumptions.join(' ') || 'belum ada asumsi yang dapat dibuat'}.\n` +
        `Hal yang belum diketahui: ${intelligence.multidisciplinaryAssessment.unknowns.join(' ')}\n` +
        `Referensi bukti: ${intelligence.multidisciplinaryAssessment.evidenceRefs.join(', ') || 'tidak ada'}.\n` +
        `Batasan penilaian: ${intelligence.multidisciplinaryAssessment.limitations.join(' ')}\n\n` +
        `Alasan: ${intelligence.decision.rationale.join(' ')}\n\n` +
        `Mode ini memakai aturan deterministik; tidak ada model AI eksternal atau tool yang dijalankan.`,
    });

    if (intelligence.validationIssues.length > 0) {
      await emit('cea', 'error', { error: `Kontrak kecerdasan tidak valid: ${intelligence.validationIssues.join('; ')}` });
      await emit('cea', 'lifecycle', { phase: 'end' });
      return {
        runId, selectedAgents: [], simulatedSteps: 0,
        disclaimer: 'Permintaan dihentikan karena kontrak intent, keputusan, atau rencana tidak valid.',
        intentCategory: intent.category, plan: [], warnings: intelligence.validationIssues,
        decisionDisposition: intelligence.decision.disposition,
        decisionSummary: intelligence.decision.summary,
        intelligenceMode: intelligence.mode, requestId: intelligence.requestId,
        multidisciplinaryAssessment: intelligence.multidisciplinaryAssessment,
      };
    }

    if (intelligence.decision.disposition !== 'PLAN' || !intelligence.plan) {
      const clarification = intelligence.decision.disposition === 'CLARIFY'
        ? intelligence.intent.ambiguities.map((item) => item.question).join(' ')
        : '';
      await emit('cea', 'assistant', {
        text: `**${intelligence.decision.disposition === 'CLARIFY' ? 'Perlu klarifikasi' : 'Respons CEA'}**\n\n` +
          `${intelligence.decision.summary}\n${clarification}\n\n` +
          `Belum ada tugas yang dijalankan atau disimulasikan.`,
      });
      await emit('cea', 'lifecycle', { phase: 'end' });
      return {
        runId, selectedAgents: [], simulatedSteps: 0,
        disclaimer: 'Tidak ada eksekusi. Keputusan CEA: ' + intelligence.decision.disposition,
        intentCategory: intent.category, plan: [], warnings: intelligence.decision.unknowns,
        decisionDisposition: intelligence.decision.disposition,
        decisionSummary: intelligence.decision.summary,
        intelligenceMode: intelligence.mode, requestId: intelligence.requestId,
        multidisciplinaryAssessment: intelligence.multidisciplinaryAssessment,
      };
    }

    const plannedTasks = intelligence.plan.tasks.map((workPackage) => ({
      id: workPackage.id,
      title: workPackage.objective,
      description: `${workPackage.deliverable} Input: ${workPackage.inputRefs.join(', ')}. Kapabilitas: ${workPackage.requiredCapabilities.join(', ')}.`,
      assignedAgentId: workPackage.assignedAgentId ?? 'product-manager',
      dependsOn: [...workPackage.dependsOn],
      priority: workPackage.priority === 'CRITICAL' || workPackage.priority === 'HIGH' ? 'HIGH' as const : 'MEDIUM' as const,
      acceptanceCriteria: [...workPackage.acceptanceCriteria],
    }));
    const plan = { intent, tasks: plannedTasks, warnings: intelligence.decision.requiresApproval
      ? ['Rencana memerlukan pemeriksaan izin dan persetujuan sebelum tindakan nyata.']
      : [] };
    const validation = this.rules.validate(plan);
    if (!validation.allowed) {
      await emit('cea', 'error', { error: validation.reason ?? 'Rencana tidak valid.' });
      await emit('cea', 'lifecycle', { phase: 'end' });
      return {
        runId, selectedAgents: [], simulatedSteps: 0,
        disclaimer: 'Rencana ditolak oleh pemeriksaan struktur SmartMock.',
        intentCategory: intent.category, plan: [], warnings: validation.warnings,
        decisionDisposition: intelligence.decision.disposition,
        decisionSummary: intelligence.decision.summary,
        intelligenceMode: intelligence.mode, requestId: intelligence.requestId,
        multidisciplinaryAssessment: intelligence.multidisciplinaryAssessment,
      };
    }

    for (const task of plan.tasks) {
      const meta = AGENT_ROLE_MAP.get(task.assignedAgentId);
      const label = meta?.name ?? task.assignedAgentId;
      const collaborationId = `mock-${runId}-${task.assignedAgentId}`;
      await emit(task.assignedAgentId, 'lifecycle', { phase: 'start', taskId: task.id });
      await emit('cea', 'collaboration', {
        phase: 'start', collaborationId, type: 'sequential',
        topic: task.title, participants: ['cea', task.assignedAgentId],
      });
      await emit(task.assignedAgentId, 'assistant', {
        text: `**${label} — simulasi work package ${task.id}**\n\n${task.description}\n\nKriteria: ${task.acceptanceCriteria.join(' ')}`,
      });
      await emit(task.assignedAgentId, 'tool', { tool: 'mock.rule-evaluation', phase: 'start' });
      await emit(task.assignedAgentId, 'tool', { tool: 'mock.rule-evaluation', phase: 'end' });
      await emit(task.assignedAgentId, 'assistant', {
        text: `Hasil simulasi: ${task.title}. Belum ada implementasi, model generatif, atau pemeriksaan nyata.`,
      });
      await emit(task.assignedAgentId, 'lifecycle', { phase: 'end', taskId: task.id });
      await emit('cea', 'collaboration', { phase: 'end', collaborationId, participants: ['cea', task.assignedAgentId] });
    }

    const aggregated = this.aggregator.aggregate(plan.tasks, validation.warnings);
    const evaluations = intelligence.plan.tasks.map((workPackage): EvaluationRecord => {
      const receipt: ExecutionReceipt = {
        taskId: workPackage.id,
        state: 'SIMULATED',
        executor: 'RULE_ENGINE',
        evidenceRefs: [],
        limitations: ['SmartMock tidak menjalankan model atau tool eksternal.'],
      };
      return this.evaluator.evaluate(workPackage, receipt);
    });
    await emit('cea', 'assistant', {
      text: `## Laporan CEA — Simulasi\n\n- **Status:** ${aggregated.status}\n- **Kategori:** ${intent.category}\n- **Spesialis:** ${aggregated.selectedAgents.join(', ')}\n- **Work package disimulasikan:** ${aggregated.results.length}\n- **Keputusan:** ${intelligence.decision.summary}\n- **Evaluasi:** ${evaluations.filter((item) => item.outcome === 'INCONCLUSIVE').length} hasil belum dapat diverifikasi.\n- **Hasil:** ${aggregated.summary}\n- **Peringatan:** ${aggregated.warnings.join(' ') || 'Tidak ada.'}\n\n**Batasan:** ${aggregated.disclaimer}`,
    });
    await emit('cea', 'lifecycle', { phase: 'end' });

    this.context.addTurn(sessionId, {
      input: intent.original, category: intent.category,
      selectedAgents: aggregated.selectedAgents, outcome: aggregated.status, timestamp: Date.now(),
    });
    this.intelligence.recordOutcome(sessionId, prompt, intent.category, aggregated.selectedAgents, aggregated.status);

    return {
      runId, selectedAgents: aggregated.selectedAgents, simulatedSteps: plan.tasks.length,
      disclaimer: aggregated.disclaimer, intentCategory: intent.category,
      plan: plan.tasks.map(({ id, assignedAgentId, dependsOn }) => ({ id, assignedAgentId, dependsOn })),
      warnings: aggregated.warnings,
      decisionDisposition: intelligence.decision.disposition,
      decisionSummary: intelligence.decision.summary,
      intelligenceMode: intelligence.mode, requestId: intelligence.requestId, evaluations,
      multidisciplinaryAssessment: intelligence.multidisciplinaryAssessment,
    };
  }

  clearSessionContext(sessionId: string): void {
    this.context.clear(sessionId);
    this.intelligence.clearSession(sessionId);
  }
}
