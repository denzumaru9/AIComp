import type { AgentEvent } from '@aicomp/shared';
import type { AgentEventCallback } from '../adapters/adapter.js';
import { AGENT_ROLE_MAP, generateEventId, generateRunId } from '@aicomp/shared';
import { IntentParser } from './intent-parser.js';
import { ContextManager } from './context-manager.js';
import { KnowledgeRegistry } from './knowledge-registry.js';
import { AgentRouter } from './agent-router.js';
import { TaskPlanner } from './task-planner.js';
import { RuleEngine } from './rule-engine.js';
import { ResultAggregator } from './result-aggregator.js';

export interface MockExecutionSummary {
  runId: string;
  selectedAgents: string[];
  simulatedSteps: number;
  disclaimer: string;
  intentCategory?: string;
  plan?: Array<{ id: string; assignedAgentId: string; dependsOn: string[] }>;
  warnings?: string[];
}

export class SmartMockEngine {
  private readonly parser = new IntentParser();
  private readonly context = new ContextManager();
  private readonly knowledge = new KnowledgeRegistry();
  private readonly router = new AgentRouter(this.knowledge);
  private readonly planner = new TaskPlanner();
  private readonly rules = new RuleEngine();
  private readonly aggregator = new ResultAggregator();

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
    const intent: typeof parsedIntent = isFollowUp && parsedIntent.category === 'general' && priorContext.lastCategory
      ? { ...parsedIntent, category: priorContext.lastCategory }
      : parsedIntent;
    const previousAgents = priorContext.turns[priorContext.turns.length - 1]?.selectedAgents
      .filter((agentId) => this.knowledge.has(agentId)) ?? [];
    const routing = isFollowUp && !targetAgent && previousAgents.length > 0
      ? { agentIds: previousAgents.slice(0, 4), scores: {}, rationale: ['Melanjutkan spesialis dari konteks sesi sebelumnya.'] }
      : this.router.route(intent, targetAgent);
    const plan = this.planner.create(intent, routing);
    const validation = this.rules.validate(plan);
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
      text: `**[SIMULASI MOCK] Analisis CEA**\n\nKategori: ${intent.category}\nTujuan: ${intent.goals.join(', ')}\nKonteks sesi: ${priorContext.turns.length} instruksi sebelumnya.\n\n${validation.allowed
        ? `Rencana berisi ${plan.tasks.length} tugas untuk: ${routing.agentIds.join(', ')}.`
        : `Rencana dihentikan: ${validation.reason}`}\n\nTidak ada AI eksternal atau tool yang dijalankan.`,
    });

    if (!validation.allowed) {
      await emit('cea', 'error', { error: validation.reason ?? 'Rencana tidak valid.' });
      await emit('cea', 'lifecycle', { phase: 'end' });
      return { runId, selectedAgents: [], simulatedSteps: 0, disclaimer: 'Rencana ditolak oleh RuleEngine.',
        intentCategory: intent.category, plan: [], warnings: validation.warnings };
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
        text: `**${label} — simulasi tugas ${task.id}**\n\n${task.description}\n\nKriteria: ${task.acceptanceCriteria.join(' ')}`,
      });
      await emit(task.assignedAgentId, 'tool', { tool: 'mock.rule-evaluation', phase: 'start' });
      await emit(task.assignedAgentId, 'tool', { tool: 'mock.rule-evaluation', phase: 'end' });
      await emit(task.assignedAgentId, 'assistant', {
        text: `Hasil simulasi: ${task.title}. Belum ada implementasi atau pemeriksaan nyata.`,
      });
      await emit(task.assignedAgentId, 'lifecycle', { phase: 'end', taskId: task.id });
      await emit('cea', 'collaboration', { phase: 'end', collaborationId, participants: ['cea', task.assignedAgentId] });
    }

    const aggregated = this.aggregator.aggregate(plan.tasks, validation.warnings);
    await emit('cea', 'assistant', {
      text: `## Laporan CEA — Simulasi\n\n- **Status:** ${aggregated.status}\n- **Kategori:** ${intent.category}\n- **Spesialis:** ${aggregated.selectedAgents.join(', ')}\n- **Tugas disimulasikan:** ${aggregated.results.length}\n- **Hasil:** ${aggregated.summary}\n- **Peringatan:** ${aggregated.warnings.join(' ') || 'Tidak ada.'}\n\n**Batasan:** ${aggregated.disclaimer}`,
    });
    await emit('cea', 'lifecycle', { phase: 'end' });
    this.context.addTurn(sessionId, {
      input: intent.original, category: intent.category,
      selectedAgents: aggregated.selectedAgents, outcome: aggregated.status, timestamp: Date.now(),
    });

    return {
      runId, selectedAgents: aggregated.selectedAgents, simulatedSteps: plan.tasks.length,
      disclaimer: aggregated.disclaimer, intentCategory: intent.category,
      plan: plan.tasks.map(({ id, assignedAgentId, dependsOn }) => ({ id, assignedAgentId, dependsOn })),
      warnings: aggregated.warnings,
    };
  }

  clearSessionContext(sessionId: string): void { this.context.clear(sessionId); }
}
