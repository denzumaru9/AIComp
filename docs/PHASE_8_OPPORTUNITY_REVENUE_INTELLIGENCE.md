# Phase 8 — Opportunity & Revenue Intelligence

## Objective
Provide a transparent, evidence-bounded way to triage business opportunity candidates before later product, marketing, automation, and finance phases consume them.

## Initial implementation
- Deterministic opportunity assessment with four explainable components: demand evidence, customer fit, delivery readiness, and qualitative revenue potential.
- Strict bounds on candidate identifiers, evidence references, factor ranges, evidence count, and capture timestamps.
- No score is produced when demand evidence is absent.
- Confidence is reduced when evidence is sparse or older than 90 days.
- Every assessment returns evidence references and explicit limitations.

## Acceptance evidence
- Unit coverage for score calculation, missing evidence, stale evidence, invalid bounds, duplicate evidence, and non-forecast limitations.
- GitHub Actions verification is required on the exact final Phase 8 branch head before this phase can be marked CI-passed.

## Deliberate limitations
- This is deterministic triage, not generative AI, market research, a revenue forecast, or a guarantee of income.
- No external market data ingestion, CRM integration, customer outreach, pricing recommendation, financial decision, or automated business action.
- No persistence or dashboard UI in this initial subphase.
- Human review must validate evidence quality and decide whether to pursue an opportunity.

## Next targets
1. Add scoped persistence and provenance for opportunity candidates.
2. Add creator-isolated evidence ingestion and deduplication.
3. Add read-only opportunity comparison and review endpoints.
4. Integrate external market/customer sources only behind Phase 7 authorization and explicit consent.
