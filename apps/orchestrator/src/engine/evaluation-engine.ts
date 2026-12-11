import type {
  EvaluationRecord,
  ExecutionReceipt,
  WorkPackage,
} from '@aicomp/shared';

export interface CriterionEvidence {
  criterion: string;
  passed: boolean | null;
  evidenceRefs: string[];
}

/**
 * Evidence-gated evaluator. A simulated or unverified receipt can never pass.
 * The evaluator stores concise criteria results, not hidden model reasoning.
 */
export class EvaluationEngine {
  evaluate(
    workPackage: WorkPackage,
    receipt: ExecutionReceipt,
    checks: CriterionEvidence[] = [],
  ): EvaluationRecord {
    if (receipt.taskId !== workPackage.id) {
      return {
        taskId: workPackage.id,
        outcome: 'INCONCLUSIVE',
        criteria: workPackage.acceptanceCriteria.map((criterion) => ({ criterion, passed: null, evidenceRefs: [] })),
        summary: 'Receipt tidak cocok dengan work package; evaluasi tidak dapat dipercaya.',
        recommendedNextStep: 'ESCALATE',
      };
    }

    const simulated = receipt.state === 'SIMULATED' || receipt.executor === 'RULE_ENGINE';
    const criteria = workPackage.acceptanceCriteria.map((criterion) => {
      const check = checks.find((item) => item.criterion === criterion);
      const supportedRefs = check?.evidenceRefs.filter((ref) => receipt.evidenceRefs.includes(ref)) ?? [];
      const passed = !simulated && receipt.state === 'VERIFIED' && supportedRefs.length > 0
        ? check?.passed ?? null
        : null;
      return { criterion, passed, evidenceRefs: supportedRefs };
    });

    const allPassed = criteria.length > 0 && criteria.every((item) => item.passed === true);
    const anyFailed = criteria.some((item) => item.passed === false);
    const anyPassed = criteria.some((item) => item.passed === true);
    const outcome: EvaluationRecord['outcome'] = allPassed ? 'PASS'
      : anyFailed && !anyPassed ? 'FAIL'
      : anyPassed || anyFailed ? 'PARTIAL'
      : receipt.state === 'FAILED' || receipt.state === 'BLOCKED' ? 'FAIL'
      : 'INCONCLUSIVE';

    const summary = simulated
      ? 'Pekerjaan hanya disimulasikan; tidak ada kriteria yang dapat dinyatakan lulus.'
      : allPassed
        ? 'Seluruh kriteria memiliki bukti terverifikasi.'
        : outcome === 'FAIL'
          ? 'Bukti menunjukkan setidaknya satu kriteria tidak terpenuhi.'
          : outcome === 'PARTIAL'
            ? 'Sebagian kriteria memiliki bukti; masih diperlukan revisi atau pemeriksaan.'
            : 'Bukti belum cukup untuk menyatakan hasil berhasil.';

    return {
      taskId: workPackage.id,
      outcome,
      criteria,
      summary,
      recommendedNextStep: outcome === 'PASS' ? 'CONTINUE'
        : outcome === 'FAIL' || outcome === 'PARTIAL' ? 'REVISE'
        : receipt.state === 'FAILED' || receipt.state === 'BLOCKED' ? 'STOP'
        : 'ESCALATE',
    };
  }
}
