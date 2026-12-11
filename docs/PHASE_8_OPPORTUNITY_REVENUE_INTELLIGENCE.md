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
- Opportunity detail reads expose the persisted record freshness state, source policy state, retrieval/version metadata, and a derived `evidenceStatus` (`CURRENT`, `STALE`, `UNKNOWN`, `SUPERSEDED`, or `SOURCE_NOT_APPROVED`). This is a read-only snapshot of stored metadata, not a live source refresh.
- Creation verifies each evidence ID belongs to the authenticated Creator and is attached to a current KnowledgeRecord from an approved KnowledgeSource. Missing, stale, paused/revoked, and cross-Creator references are rejected.

## Assessment rules
- Strict bounds on candidate identifiers, evidence references, factor ranges, evidence count, and capture timestamps.
- No score is produced when demand evidence or linked evidence references are absent.
- Confidence is reduced when evidence is sparse or older than 90 days.
- Every assessment returns its evidence references and explicit limitations.
- The supplied demand count, fit, readiness, and qualitative revenue potential remain inputs that require human substantiation; linked/current/approved provenance does not establish that a claim is true.

## Verification checkpoint
- CI run `48848467934` passed on exact PR head `428eb1f6451413871fd240e933dc54c0f2b53543`: Prisma generation and validation, workspace typecheck, integration migrations, Orchestrator tests, workspace build, and mock health smoke test all succeeded.
- This run verifies evidence deduplication and opportunity detail freshness visibility as implemented at that head. A subsequent migration refinement makes duplicate review metadata aggregation deterministic and requires a new CI run.

## Deliberate limitations
- This is deterministic triage, not generative AI, live market research, a revenue forecast, or a guarantee of income.
- No external market data ingestion, CRM integration, customer outreach, pricing recommendation, financial decision, or automated business action.
- Evidence references are deduplicated by Creator, knowledge record, content hash, and locator; repeated searches reuse the same reference. Existing duplicate rows are consolidated by the migration. Opportunity links are collapsed to one deterministic survivor per Creator/opportunity/canonical evidence reference, including when no canonical link existed, while preserving existing canonical review metadata and carrying forward the earliest non-default label/non-empty note where needed.
- Evidence-quality labels are manual judgments and do not independently verify truth or source reliability.
- No dashboard UI.
- Human review must validate the underlying evidence and all scoring inputs before acting on an opportunity.

## Next targets
1. Add a safe, explicit evidence refresh workflow only when a supported source revalidation mechanism exists; current detail reads intentionally do not claim to refresh external sources.
2. Integrate external market/customer sources only behind Phase 7 authorization and explicit consent.


## Latest verification status
- CI run `48848467934` passed on commit `428eb1f6451413871fd240e933dc54c0f2b53543`, before the migration refinements.
- Migration refinements are committed in `d5a1d0610524a76b9a85721339d271808432934e`; the earlier deterministic-metadata checkpoint is `58396bd779d81a7c229a4f6a62cd59104079d602`. Neither refinement is covered by CI run `48848467934`. A fresh CI run on the final PR head is required.
