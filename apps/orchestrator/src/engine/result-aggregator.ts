import type { PlannedTask } from './task-planner.js';

export interface TaskSimulationResult {
  taskId: string;
  agentId: string;
  status: 'SIMULATED';
  summary: string;
  risks: string[];
}

export interface AggregatedResult {
  status: 'SIMULATION_COMPLETE' | 'BLOCKED';
  summary: string;
  completedTasks: number;
  selectedAgents: string[];
  results: TaskSimulationResult[];
  warnings: string[];
  disclaimer: string;
}

export class ResultAggregator {
  aggregate(tasks: PlannedTask[], warnings: string[] = []): AggregatedResult {
    const results = tasks.map((task) => ({
      taskId: task.id,
      agentId: task.assignedAgentId,
      status: 'SIMULATED' as const,
      summary: `Ruang lingkup ditinjau secara simulasi; kriteria penerimaan: ${task.acceptanceCriteria.length}.`,
      risks: ['Belum ada implementasi, akses tool, atau verifikasi eksternal yang dilakukan.'],
    }));
    return {
      status: 'SIMULATION_COMPLETE',
      summary: `Simulasi rencana selesai: ${tasks.length} tugas untuk ${new Set(tasks.map((task) => task.assignedAgentId)).size} spesialis.`,
      completedTasks: 0,
      selectedAgents: [...new Set(tasks.map((task) => task.assignedAgentId))],
      results,
      warnings,
      disclaimer: 'SmartMock adalah mesin aturan deterministik. Status SIMULATED bukan pekerjaan nyata atau hasil AI generatif.',
    };
  }
}
