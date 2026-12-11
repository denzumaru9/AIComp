# Phase 8 — Opportunity & Revenue Intelligence

## Objective
Provide a transparent, evidence-bounded way to triage business opportunity candidates before later product, marketing, automation, and finance phases consume them.

## Implemented scope
- Deterministic opportunity assessment with four explainable components: demand evidence, customer fit, delivery readiness, and qualitative revenue potential.
- PostgreSQL persistence through `OpportunityRecord`, with a Creator foreign key, scoped indexes, and a migration.
- Authenticated Creator-scoped create, list, read, and delete endpoints. Every record query includes the authenticated `creatorId`; cross-Creator lookups return the same not-found response.
- Mutations and comparisons are written to the security audit log.
- Read-only comparison endpoint accepts 2–10 unique record IDs, fetches only records owned by the authenticated Creator, and ranks them by score with deterministic tie-breakers.

## Initial assessment rules
- Deterministic opportunity assessment with four explainable components: demand evidence, customer fit, delivery readiness, and qualitative revenue potential.
- Strict bounds on candidate identifiers, evidence references, factor ranges, evidence count, and capture timestamps.
- No score is produced when demand evidence is absent.
- Confidence is reduced when evidence is sparse or older than 90 days.
- Every assessment returns evidence references and explicit limitations.

## Verification checkpoint
- GitHub Actions run `48843429542` passed on source commit `8ecb45e094297dbb557673b15f6218adfe84fe47`.
- That run completed Prisma generate/validate, workspace typecheck, database migrations, orchestrator tests (27 files / 216 tests), workspace build, and mock-mode health smoke test.
- This CI result predates the comparison endpoint changes; the current branch head must pass a new run before those changes are considered verified.

## Deliberate limitations
- This is deterministic triage, not generative AI, market research, a revenue forecast, or a guarantee of income.
- No external market data ingestion, CRM integration, customer outreach, pricing recommendation, financial decision, or automated business action.
- Evidence references are currently opaque, user-supplied identifiers. They are not yet verified or linked to KnowledgeRecord ownership/provenance. No automatic evidence ingestion or deduplication is implemented.
- No dashboard UI.
- Human review must validate evidence quality and decide whether to pursue an opportunity.

## Next targets
1. Link each evidence reference to a Creator-owned KnowledgeRecord and immutable source/version provenance.
2. Add creator-isolated evidence ingestion and deduplication.
3. Add review annotations and evidence-quality checks without changing the deterministic score silently.
4. Integrate external market/customer sources only behind Phase 7 authorization and explicit consent.
