# Phase 8 — Opportunity & Revenue Intelligence

## Objective
Provide a transparent, evidence-bounded way to triage business opportunity candidates before later product, marketing, automation, and finance phases consume them.

## Implemented scope
- Deterministic opportunity assessment with four explainable components: demand evidence, customer fit, delivery readiness, and qualitative revenue potential.
- PostgreSQL persistence through `OpportunityRecord`, with a Creator foreign key, scoped indexes, and migrations.
- Authenticated Creator-scoped create, list, read, delete, and comparison endpoints. Every record query includes the authenticated `creatorId`; cross-Creator lookups return the same not-found response.
- Mutations, comparisons, and human review annotations are written to the security audit log.
- Creator-scoped human review supports `REVIEWED`, `NEEDS_MORE_EVIDENCE`, and `REJECTED` states with a bounded review note.
- Each linked evidence reference can be labeled `WEAK`, `MODERATE`, or `STRONG`, with a bounded note; labels are metadata only and do not alter the deterministic score or confidence.
- Read-only comparison accepts 2–10 unique record IDs, fetches only records owned by the authenticated Creator, and ranks them by score with deterministic tie-breakers.
- Opportunity evidence is linked through `OpportunityEvidenceReference` to Creator-owned `EvidenceReference` rows, which point to `KnowledgeRecord` and `KnowledgeSource`.
- Creation verifies each evidence ID belongs to the authenticated Creator and is attached to a current KnowledgeRecord from an approved KnowledgeSource. Missing, stale, paused/revoked, and cross-Creator references are rejected.

## Assessment rules
- Strict bounds on candidate identifiers, evidence references, factor ranges, evidence count, and capture timestamps.
- No score is produced when demand evidence or linked evidence references are absent.
- Confidence is reduced when evidence is sparse or older than 90 days.
- Every assessment returns its evidence references and explicit limitations.
- The supplied demand count, fit, readiness, and qualitative revenue potential remain inputs that require human substantiation; linked/current/approved provenance does not establish that a claim is true.

## Verification checkpoint
- Earlier baseline run `48843429542` passed on source commit `8ecb45e094297dbb557673b15f6218adfe84fe47` (27 test files / 216 tests, Prisma validation, migrations, typecheck, build, and mock health smoke test). This predates evidence-provenance work.
- Run `48844291555` failed on commit `0a7796efe880c19a5f7ca2e4c0d829957d734d73`: Prisma generation/validation, typecheck, and migrations passed; orchestrator tests exposed a misplaced test mock.
- The mock was corrected in commit `9581a871e3b6db825601f7f4fcfa6173646c84d1`. Run `48844840788` is checking that exact commit; do not treat it as passed until all steps complete successfully.
- This documentation update will trigger another CI run.

## Deliberate limitations
- This is deterministic triage, not generative AI, live market research, a revenue forecast, or a guarantee of income.
- No external market data ingestion, CRM integration, customer outreach, pricing recommendation, financial decision, or automated business action.
- No automatic evidence ingestion, deduplication, or stale-reference refresh.
- Evidence-quality labels are manual judgments and do not independently verify truth or source reliability.
- No dashboard UI.
- Human review must validate the underlying evidence and all scoring inputs before acting on an opportunity.

## Next targets
1. Add evidence deduplication and stale-reference refresh handling.
2. Integrate external market/customer sources only behind Phase 7 authorization and explicit consent.
