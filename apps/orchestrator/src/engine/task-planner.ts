import type { ParsedIntent } from './intent-parser.js';
import type { RoutingDecision } from './agent-router.js';

export interface PlannedTask {
  id: string;
  title: string;
  description: string;
  assignedAgentId: string;
  dependsOn: string[];
  priority: 'HIGH' | 'MEDIUM';
  acceptanceCriteria: string[];
}

export interface ExecutionPlan {
  intent: ParsedIntent;
  tasks: PlannedTask[];
  warnings: string[];
}

export class TaskPlanner {
  create(intent: ParsedIntent, routing: RoutingDecision): ExecutionPlan {
    const tasks: PlannedTask[] = routing.agentIds.map((agentId, index) => ({
      id: `task-${index + 1}`,
      title: `Tinjau ${intent.category === 'general' ? 'permintaan' : intent.category} — ${agentId}`,
      description: `Analisis simulasi untuk tujuan: ${intent.goals.join(', ')}. Permintaan: ${intent.original}`,
      assignedAgentId: agentId,
      dependsOn: index === 0 ? [] : ['task-1'],
      priority: index === 0 ? 'HIGH' : 'MEDIUM',
      acceptanceCriteria: [
        'Ruang lingkup tugas dirangkum.',
        'Risiko atau dependensi utama dicatat.',
        'Keterbatasan simulasi dinyatakan secara eksplisit.',
      ],
    }));
    const warnings = intent.needsClarification
      ? ['Instruksi terlalu singkat; hasil simulasi mungkin tidak tepat sasaran.']
      : [];
    return { intent, tasks, warnings };
  }
}
