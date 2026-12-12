# Phase 10 — Marketing & Customer Intelligence

## Objective
Create a Creator-controlled workspace for evidence-grounded customer-segment hypotheses and marketing-content drafts derived from approved Phase 9 product/service blueprints. Phase 10 helps organize thinking and prepare drafts; it does not contact customers or publish campaigns.

## Dependency and entry gate
- Stacked on `phase-9/product-service-factory`; Phase 9 and Phase 8 remain Draft/unaccepted until independent security and production-boundary reviews are complete.
- Only blueprints belonging to the authenticated Creator may be used.
- Source evidence must be present in the blueprint's stored snapshot and explicitly marked current/approved by the Phase 9 assembler.
- Never use sensitive personal attributes, inferred protected traits, private customer records, or cross-Creator data.
- Customer segments are hypotheses, not verified facts about identifiable people.

## Proposed implementation scope
1. **Segment hypothesis workspace**
   - Store a bounded segment label, problem context, needs hypothesis, and validation questions.
   - Tag hypotheses as Creator-authored or evidence-supported; keep explicit evidence references and confidence limitations.
   - No person-level profiles, identity resolution, sensitive-trait targeting, or automated customer-data collection.
2. **Marketing draft assembler**
   - Generate deterministic draft briefs and content variants from an approved-for-planning blueprint and explicitly selected approved/current evidence snapshot.
   - Separate factual claims from assumptions and creative suggestions.
   - Every factual product/service claim must trace to evidence or be omitted/flagged for review.
   - Avoid fabricated testimonials, endorsements, performance guarantees, scarcity, certifications, prices, discounts, customer outcomes, and comparative claims.
3. **Human review and audit**
   - Save drafts as NEEDS_REVIEW; human approval is an editorial state only.
   - Record review decision and audit event.
   - Approval never sends messages, publishes content, starts ads, spends money, or invokes providers.
4. **Creator-scoped API**
   - Derive Creator identity from authenticated session.
   - Use dedicated read/manage permissions in addition to existing Creator context permissions.
   - Bound request body, text sizes, arrays, and pagination; reject unknown fields.
5. **Tests and acceptance evidence**
   - Test Creator isolation, blueprint approval gate, evidence provenance, unsupported-claim rejection/flagging, sensitive-targeting rejection, deterministic output, review race handling, and audit behavior.
   - CI on exact PR head: Prisma generate/validate, typecheck, migrations, tests, build, and health smoke test.

## Explicit non-goals and safety boundaries
- No scraping or importing personal customer data.
- No sensitive-trait or person-level targeting/profiling.
- No email, SMS, DM, phone calls, or other customer outreach.
- No publishing, ad launch, ad spend, payments, purchases, or external writes.
- No fabricated testimonials, reviews, case studies, guarantees, or commercial claims.
- No autonomous pricing, revenue, legal, or financial decisions.
- No production deployment or secret-bearing configuration changes.

## Proposed API
- POST `/creator/product-service-blueprints/:blueprintId/marketing-drafts`
- GET `/creator/marketing-drafts`
- GET `/creator/marketing-drafts/:id`
- PATCH `/creator/marketing-drafts/:id/review`

## Acceptance criteria
- Only authenticated Creator-owned APPROVED_FOR_PLANNING blueprints can seed drafts.
- All factual claims are traceable to approved/current evidence snapshots or explicitly marked as unverified suggestions.
- No personal or sensitive customer attributes are stored or inferred.
- Drafts are deterministic for the same normalized input and assembler version.
- Human review is required; review does not trigger external actions.
- Creator isolation and permission denial are tested at service and HTTP boundaries.
- Audit writes are transactionally coupled to state changes.
- Exact-head CI passes, followed by independent security and production-boundary reviews.

## Delivery sequence
1. Finalize data model and additive migration.
2. Implement deterministic segment/content brief assembler.
3. Implement Creator-scoped persistence and API.
4. Add review lifecycle and audit trail.
5. Add adversarial tests, migration fixture if required, and exact-head CI evidence.

## Current status (2026-12-12)
Specification, deterministic engine, persistence, Creator-scoped service/API, dedicated permissions, and transactional audit writes are implemented on Draft PR #12. The engine accepts only APPROVED_FOR_PLANNING blueprints, preserves supplied evidence excerpts verbatim, rejects sensitive-trait audience targeting, bounds inputs, and always emits NEEDS_REVIEW editorial outlines. Tests cover deterministic output, evidence handling, approval gating, sensitive-targeting rejection, Creator scoping, review races, and HTTP permission enforcement.

Implementation exact-head CI passed on commit `d77ebcb3aef7fe1943dec33dfdfcb0a82b1eafc3` (run [48920770376](https://github.com/denzumaru9/AIComp/actions/runs/48920770376)); typecheck, Prisma validation/migrations, orchestrator tests, workspace build, and health smoke test all succeeded. A documentation-only follow-up commit records that result; its exact-head CI is running separately. Independent security review and production HTTPS/proxy-boundary review remain outstanding. The handler's Origin check is defense-in-depth only and does not replace authenticated gateway enforcement. This branch is stacked on Phase 9; Phase 8/9 acceptance is still a prerequisite for mainline integration.
