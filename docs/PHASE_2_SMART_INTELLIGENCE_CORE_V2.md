# Phase 2 — Smart Intelligence Core v2

**Roadmap position:** Phase 2 of 31 (Phase 0–30).  
**Status:** Deterministic orchestration and evaluation baseline implemented; generative reasoning, durable memory, and real tool execution are not claimed.

## Goal

Establish one provider-neutral orchestration path for intent understanding, context assembly, uncertainty handling, task planning, specialist routing, evaluation, and truthful response composition. SmartMock remains a deterministic mode behind the shared contracts rather than a competing orchestration system.

## Implemented baseline

- Structured intent and goal understanding with explicit constraints and clarification signals.
- Bounded planning with task-count/depth limits and dependency validation.
- Deterministic capability/specialist routing using known shared definitions.
- Clarification and disposition handling for ambiguous or unsupported requests.
- Evidence-aware evaluation: simulated/rule-engine receipts remain INCONCLUSIVE; criteria cannot pass without matching evidence, and full PASS requires a verified receipt with evidence for every criterion.
- SmartMock integration through the SIC facade while preserving SIMULATED outcomes and zero real completed tasks.
- Tests for compound Indonesian goals, explicit constraints, clarification, direct-answer disposition, role-specific assignments, dependencies, budgets, invalid budgets, session isolation, and simulation honesty.

## Acceptance checklist

- [x] One shared orchestration facade is used by the Mock path.
- [x] Ambiguous requests can be held for clarification rather than silently planned.
- [x] Plans are bounded and dependency-validated.
- [x] Specialist routing uses known registry entries.
- [x] Simulated work cannot be upgraded to verified completion.
- [x] Evaluation requires matching evidence for a passing criterion.
- [x] Deterministic behavior and limits are covered by tests.
- [ ] LLM/provider-backed semantic reasoning; belongs to later provider infrastructure work.
- [ ] Durable persistent memory; belongs to the Persistent Memory phase.
- [ ] Real shell, filesystem, browser, or external tool execution; requires separate security and permission gates.
- [ ] Independent final design/security review.

## Exit boundary

The current implementation is a deterministic decision and planning baseline. Rule-based confidence is not a calibrated probability. Selecting a specialist does not mean that an independent AI specialist executed work. No model inference, durable memory, or real external tool execution is implied.

## Source of detail

See `docs/SMART_INTELLIGENCE_CORE_V2.md` for the technical architecture and implementation notes. This phase must preserve SmartMock's honest simulation semantics.

## Acceptance evidence

- Historical Phase 2 CI: [run 48744280314](https://github.com/denzumaru9/AIComp/actions/runs/48744280314), head `340ff7d33a742170bc0ebf7a4ddef135742a80ad`; all workflow steps completed successfully. The PR verification record reports 44 tests across 8 test files.

## Audit findings and remediation (2026-12-12)

- **Fixed:** `AdaptivePlanner` previously reserved one work-package slot for a QA package even when the plan was too small to create that QA package. With a budget of two, two detected goals could be silently reduced to one. The planner now allocates the full configured capacity to goals and adds QA only when an unused slot remains.
- **Regression test added:** a two-goal request with `maxWorkPackages: 2` must preserve both goals, omit the extra QA package, and pass plan validation.
- **Fixed:** CI push/PR branch filters now include `phase-**`, so direct pushes and stacked pull requests for phase branches are covered as well as `main` and `audit/**`.
- **Current verification:** run [48841396523](https://github.com/denzumaru9/AIComp/actions/runs/48841396523) is running against head `9e17f113fa052f28e87f431dcd715c1063bb4e3f`. Its result is pending; this document does not claim the new changes passed.

- **Latest verification: PASS.** [GitHub Actions run #48841487619](https://github.com/denzumaru9/AIComp/actions/runs/48841487619) completed successfully on exact audited head `584ad6295b2cf76967dde0a3bca0c6a51c58fbc2`.
- All workflow steps passed: dependency install, Prisma generation and validation, workspace typecheck, orchestrator tests (**45 tests across 8 files**), workspace build, database migrations, and orchestrator health smoke test.
- This verifies the cumulative Phase 0–2 branch state. It does not waive independent review or imply production readiness, generative AI, or real tool execution.
