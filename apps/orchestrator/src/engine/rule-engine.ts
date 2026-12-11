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
    const ids = new Set<string>();
    for (const task of plan.tasks) {
      if (ids.has(task.id)) return { allowed: false, plan, warnings, reason: `ID tugas duplikat: ${task.id}` };
      ids.add(task.id);
      if (!task.assignedAgentId || task.assignedAgentId === 'cea') {
        return { allowed: false, plan, warnings, reason: 'Tugas harus ditugaskan kepada spesialis yang valid.' };
      }
      if (task.dependsOn.includes(task.id)) {
        return { allowed: false, plan, warnings, reason: `Tugas tidak boleh bergantung pada dirinya sendiri: ${task.id}` };
      }
    }
    for (const task of plan.tasks) {
      for (const dependency of task.dependsOn) {
        if (!ids.has(dependency)) return { allowed: false, plan, warnings, reason: `Dependensi tidak ditemukan: ${dependency}` };
      }
    }
    if (/hapus semua|delete all|format disk|factory reset|kirim uang|transfer dana/i.test(plan.intent.normalized)) {
      warnings.push('Permintaan berpotensi berdampak besar; SmartMock hanya mensimulasikan dan tidak melakukan tindakan.');
    }
    return { allowed: true, plan, warnings };
  }
}
