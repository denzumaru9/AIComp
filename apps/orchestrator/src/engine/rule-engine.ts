import { AGENT_CONFIGS } from '@aicomp/shared';
import type { ExecutionPlan } from './task-planner.js';

export interface RuleResult {
  allowed: boolean;
  plan: ExecutionPlan;
  warnings: string[];
  reason?: string;
}

export class RuleEngine {
  validate(plan: ExecutionPlan): RuleResult {
    const warnings = [...plan.warnings];
    if (!plan.intent.original) return { allowed: false, plan, warnings, reason: 'Instruksi kosong.' };
    if (plan.tasks.length === 0) return { allowed: false, plan, warnings, reason: 'Tidak ada spesialis yang dapat ditugaskan.' };

    const byId = new Map<string, (typeof plan.tasks)[number]>();
    for (const task of plan.tasks) {
      if (byId.has(task.id)) return { allowed: false, plan, warnings, reason: `ID tugas duplikat: ${task.id}` };
      byId.set(task.id, task);
      if (!AGENT_CONFIGS.some((agent) => agent.id === task.assignedAgentId && agent.id !== 'cea')) {
        return { allowed: false, plan, warnings, reason: `Spesialis tidak dikenal: ${task.assignedAgentId || '(kosong)'}` };
      }
      if (task.dependsOn.includes(task.id)) {
        return { allowed: false, plan, warnings, reason: `Tugas tidak boleh bergantung pada dirinya sendiri: ${task.id}` };
      }
    }

    for (const task of plan.tasks) {
      for (const dependency of task.dependsOn) {
        if (!byId.has(dependency)) return { allowed: false, plan, warnings, reason: `Dependensi tidak ditemukan: ${dependency}` };
      }
    }

    const visiting = new Set<string>();
    const visited = new Set<string>();
    const hasCycle = (taskId: string): boolean => {
      if (visiting.has(taskId)) return true;
      if (visited.has(taskId)) return false;
      visiting.add(taskId);
      for (const dependency of byId.get(taskId)?.dependsOn ?? []) {
        if (hasCycle(dependency)) return true;
      }
      visiting.delete(taskId);
      visited.add(taskId);
      return false;
    };
    for (const task of plan.tasks) {
      if (hasCycle(task.id)) return { allowed: false, plan, warnings, reason: 'Dependensi tugas membentuk siklus.' };
    }

    if (/hapus semua|delete all|format disk|factory reset|kirim uang|transfer dana/i.test(plan.intent.normalized)) {
      warnings.push('Permintaan berpotensi berdampak besar; SmartMock hanya mensimulasikan dan tidak melakukan tindakan.');
    }
    return { allowed: true, plan, warnings };
  }
}
