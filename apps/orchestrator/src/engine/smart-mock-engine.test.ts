import { describe, expect, it } from 'vitest';
import { SmartMockEngine } from './smart-mock-engine.js';
import { IntentParser } from './intent-parser.js';
import { ContextManager } from './context-manager.js';
import { KnowledgeRegistry } from './knowledge-registry.js';
import { AgentRouter } from './agent-router.js';
import { TaskPlanner } from './task-planner.js';
import { RuleEngine } from './rule-engine.js';
import { ResultAggregator } from './result-aggregator.js';

describe('SmartMock Engine components', () => {
  it('parses Indonesian intent, goals and constraints deterministically', () => {
    const parsed = new IntentParser().parse('Tolong audit keamanan server dan jangan ubah file');
    expect(parsed.category).toBe('security');
    expect(new IntentParser().parse('  audit   keamanan  ').normalized).toBe('audit keamanan');
    expect(parsed.goals).toContain('inspect_or_analyze');
    expect(parsed.constraints).toContain('preserve_existing');
  });

  it('keeps context isolated between sessions and bounded by max turns', () => {
    const manager = new ContextManager(2, 3);
    manager.addTurn('session-a', { input: 'a1', category: 'general', selectedAgents: [], outcome: 'SIMULATED', timestamp: 1 });
    manager.addTurn('session-a', { input: 'a2', category: 'general', selectedAgents: [], outcome: 'SIMULATED', timestamp: 2 });
    manager.addTurn('session-a', { input: 'a3', category: 'general', selectedAgents: [], outcome: 'SIMULATED', timestamp: 3 });
    manager.addTurn('session-b', { input: 'b1', category: 'database', selectedAgents: [], outcome: 'SIMULATED', timestamp: 4 });
    expect(manager.get('session-a').turns.map((turn) => turn.input)).toEqual(['a2', 'a3']);
    expect(manager.get('session-b').turns).toHaveLength(1);
    const snapshot = manager.get('session-a');
    snapshot.turns[0].selectedAgents.push('tampered');
    expect(manager.get('session-a').turns[0].selectedAgents).not.toContain('tampered');
    manager.clear('session-a');
    expect(manager.get('session-a').turns).toHaveLength(0);
  });

  it('indexes the specialist catalogue and routes explicit targets', () => {
    const knowledge = new KnowledgeRegistry();
    const route = new AgentRouter(knowledge).route(new IntentParser().parse('apa saja'), 'dba-engineer');
    expect(route.agentIds[0]).toBe('dba-engineer');
    expect(route.agentIds).toContain('qa-tester');
    expect(knowledge.has('cea')).toBe(false);
  });

  it('creates a dependency-aware plan and validates it', () => {
    const parser = new IntentParser();
    const knowledge = new KnowledgeRegistry();
    const routing = new AgentRouter(knowledge).route(parser.parse('Buat website aplikasi'));
    const plan = new TaskPlanner().create(parser.parse('Buat website aplikasi'), routing);
    expect(plan.tasks.length).toBeGreaterThan(0);
    expect(plan.tasks[0].dependsOn).toEqual([]);
    expect(new RuleEngine().validate(plan).allowed).toBe(true);
    expect(new ResultAggregator().aggregate(plan.tasks).completedTasks).toBe(0);
  });

  it('rejects missing and cyclic task dependencies', () => {
    const intent = new IntentParser().parse('Buat sistem');
    const invalidDependency = {
      intent, warnings: [],
      tasks: [{ id: 'task-1', title: 'A', description: 'A', assignedAgentId: 'backend-engineer',
        dependsOn: ['missing'], priority: 'HIGH' as const, acceptanceCriteria: [] }],
    };
    const cyclic = {
      intent, warnings: [],
      tasks: [
        { id: 'task-1', title: 'A', description: 'A', assignedAgentId: 'backend-engineer',
          dependsOn: ['task-2'], priority: 'HIGH' as const, acceptanceCriteria: [] },
        { id: 'task-2', title: 'B', description: 'B', assignedAgentId: 'qa-tester',
          dependsOn: ['task-1'], priority: 'MEDIUM' as const, acceptanceCriteria: [] },
      ],
    };
    expect(new RuleEngine().validate(invalidDependency).allowed).toBe(false);
    const unknownAgent = {
      intent, warnings: [],
      tasks: [{ id: 'task-1', title: 'A', description: 'A', assignedAgentId: 'unknown-agent',
        dependsOn: [], priority: 'HIGH' as const, acceptanceCriteria: [] }],
    };
    expect(new RuleEngine().validate(unknownAgent).reason).toContain('tidak dikenal');
    expect(new RuleEngine().validate(cyclic).reason).toContain('siklus');
  });

  it('selects relevant specialists for an Indonesian security request', () => {
    const selected = new SmartMockEngine().selectSpecialists('Lakukan audit keamanan server');
    expect(selected).toContain('security-engineer');
    expect(selected).toContain('qa-tester');
  });

  it('routes a request to the selected specialist and QA', () => {
    const selected = new SmartMockEngine().selectSpecialists('Apa pun tugasnya', 'dba-engineer');
    expect(selected[0]).toBe('dba-engineer');
    expect(selected).toContain('qa-tester');
  });

  it('emits a clearly labelled simulated workflow without claiming real execution', async () => {
    const events: Array<{ agentId: string; stream: string; data: Record<string, unknown> }> = [];
    const summary = await new SmartMockEngine().execute(
      'Buat website toko online', 'mock-session-test',
      async (event) => { events.push(event); },
    );
    expect(summary.disclaimer).toContain('bukan pekerjaan nyata');
    expect(summary.selectedAgents.length).toBeGreaterThan(0);
    expect(events.some((event) => String(event.data.text ?? '').includes('SMART INTELLIGENCE CORE'))).toBe(true);
    expect(events.every((event) => event.stream !== 'error')).toBe(true);
    expect(summary.plan?.length).toBe(summary.simulatedSteps);
  });

  it('does not expose one session context in another session output', async () => {
    const engine = new SmartMockEngine();
    const first: string[] = [];
    const second: string[] = [];
    await engine.execute('Audit database', 'context-one', async (event) => { if (event.data.text) first.push(event.data.text); });
    await engine.execute('Buat desain UI', 'context-two', async (event) => { if (event.data.text) second.push(event.data.text); });
    expect(first.join(' ')).toContain('Konteks sesi: 0');
    expect(second.join(' ')).toContain('Konteks sesi: 0');
    const followUp: string[] = [];
    await engine.execute('Audit database', 'context-follow-up', async () => undefined);
    await engine.execute('lanjutkan', 'context-follow-up', async (event) => { if (event.data.text) followUp.push(event.data.text); });
    expect(followUp.join(' ')).toContain('Kategori: database');
    expect(followUp.join(' ')).toContain('dba-engineer');
  });
});
