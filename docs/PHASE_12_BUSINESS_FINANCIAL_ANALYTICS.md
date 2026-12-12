# Phase 12 — Business Financial Analytics

**Status:** Initial design proposal; not yet accepted as the canonical Phase 12 scope.  
**Branch:** `phase-12/business-financial-analytics`  
**Baseline:** Phase 10 branch. Phase 11 is intentionally not included in this branch.

## 1. Objective

Provide a Creator-controlled, evidence-aware view of a business's historical financial activity and basic operating health. The first slice should help a Creator record and understand business income, expenses, cash movement, and budget variance without making financial decisions or moving money.

This phase is business bookkeeping and analytics, not personal investing, securities analysis, brokerage activity, or automated financial management.

## 2. Proposed MVP scope

1. **Financial period and currency context**
   - Creator-scoped reporting periods and an explicit ISO currency code per record or ledger.
   - Store monetary values as integer minor units (for example, cents/rupiah) or a rigorously validated decimal representation; never use binary floating-point for money.
   - Define timezone and period-boundary behavior explicitly.

2. **Manual financial records**
   - Record income, expense, owner contribution, and owner withdrawal as distinct entry types.
   - Capture transaction date, amount, currency, category, optional note, and optional source/evidence reference.
   - Draft/posted/voided lifecycle with correction by reversal or replacement rather than destructive history edits.
   - No bank login, payment credentials, card data, or automatic bank scraping.

3. **Read-only analytics**
   - Period income and expense totals, net operating result, cash-in/cash-out summary, category breakdown, and comparisons between selected periods.
   - Clearly distinguish cash movement from revenue/expense recognition; do not imply formal accrual accounting unless a separately reviewed model is designed.
   - Show missing data, unclassified entries, and incomplete periods instead of filling gaps with estimates.

4. **Budget tracking**
   - Optional Creator-entered category budgets.
   - Actual-versus-budget variance with explicit period and currency.
   - Budget alerts are informational UI states only; no automatic spending restrictions or payments.

5. **Human review and audit**
   - Record creation, edits, posting, voiding/reversal, category changes, and budget changes in the audit trail.
   - Require authenticated Creator ownership and dedicated read/manage permissions.
   - Emergency Stop and disabled-account checks remain authoritative.

## 3. Proposed data model

Candidate models (names and fields are provisional):
- `FinancialAccount`: Creator owner, display name, currency, account type (cash/bank/manual clearing), active state. No credentials or provider tokens.
- `FinancialCategory`: Creator owner, income/expense classification, bounded name, active state.
- `FinancialEntry`: Creator owner, account, category, entry type, amount in minor units, currency, transaction date, lifecycle state, note, created/updated timestamps.
- `FinancialEntryReversal`: links an original entry to a correcting entry with reason and audit metadata.
- `FinancialBudget`: Creator owner, category, period, amount in minor units, currency, status.
- Optional evidence links must reference approved Creator-owned knowledge/evidence records and remain provenance metadata, not proof that a transaction is genuine.

Database relations should enforce Creator ownership across parent/child references where supported by the existing Prisma schema. Every service query must additionally scope by the authenticated Creator ID.

## 4. Calculation rules and limitations

- Monetary arithmetic must be deterministic and currency-safe. Never aggregate unlike currencies without an explicitly designed, timestamped conversion source; the MVP should instead group or reject mixed-currency totals.
- Define whether each entry affects cash flow, operating result, or both. Owner contributions/withdrawals must not be mislabeled as business revenue/expense.
- Voided/reversed entries must be excluded consistently, with an explainable audit trail.
- Period comparisons require equivalent currency and period definitions.
- Any break-even or scenario calculator should be deferred until fixed/variable cost semantics and user-input assumptions are explicitly defined and reviewed.
- Analytics describe entered records; they do not verify completeness, truth, tax treatment, profitability, or future outcomes.

## 5. Security, privacy, and safety boundaries

- Creator-scoped authentication, ownership checks, dedicated least-privilege permissions, bounded input validation, audit logging, and fail-closed behavior.
- No external bank integrations, payment initiation, transfers, purchases, payroll, tax filing, lending, credit decisions, or automated financial actions.
- No investment recommendations, live trading, brokerage connections, or claims about future returns.
- No sensitive personal financial profiling or use of another Creator's records.
- No production deployment, paid service provisioning, or secret-bearing configuration changes in this phase.

## 6. Proposed API surface

- `POST /creator/financial-accounts`
- `GET /creator/financial-accounts`
- `POST /creator/financial-categories`
- `GET /creator/financial-categories`
- `POST /creator/financial-entries`
- `GET /creator/financial-entries`
- `GET /creator/financial-entries/:id`
- `PATCH /creator/financial-entries/:id` (draft-only edits)
- `POST /creator/financial-entries/:id/post`
- `POST /creator/financial-entries/:id/void`
- `POST /creator/financial-budgets`
- `GET /creator/financial-analytics/summary`
- `GET /creator/financial-analytics/category-breakdown`

Exact routes should follow the repository's established route conventions after an implementation audit.

## 7. Proposed acceptance criteria

1. A Creator cannot read or mutate another Creator's accounts, categories, entries, budgets, or analytics.
2. Dedicated permissions are checked at both service and HTTP boundaries.
3. Money is stored and calculated without floating-point rounding errors.
4. Mixed currencies are never silently combined.
5. Owner contributions/withdrawals are not counted as operating revenue/expenses.
6. Posted financial history is corrected through auditable reversals, not silent destructive edits.
7. Analytics are deterministic and reconcile exactly to the included entries for a reporting period.
8. Incomplete data and unsupported accounting interpretations are visibly disclosed.
9. Tests cover authorization, currency boundaries, arithmetic, period boundaries, reversal behavior, audit atomicity, and database migration behavior.
10. Required CI passes on the exact PR head; independent security and data-integrity review is required before acceptance.

## 8. Delivery sequence

1. Audit existing schema, permissions, route conventions, and Phase 8–10 provenance models.
2. Confirm accounting semantics and MVP data model before migration.
3. Add schema/migration and data-bearing PostgreSQL tests.
4. Implement Creator-scoped services and read/write APIs.
5. Implement deterministic analytics and reconciliation tests.
6. Add dashboard views only after API and calculation contracts are stable.
7. Record exact-head CI evidence and review gates.

## 9. Dependency handling

This branch starts from `phase-10/marketing-customer-intelligence-v2`, deliberately excluding the unaccepted Phase 11 background runtime. The proposed MVP is synchronous and user-initiated; it must not depend on Phase 11 scheduling or worker execution. Any later recurring reports or scheduled aggregation must be separately designed and may require Phase 11.

The Phase 8–10 branches are themselves still subject to their existing acceptance and review gates. This isolated branch is for forward development only; it does not make earlier phases accepted, merge their PRs, or authorize integration into the default branch.

## 10. Open design questions

- Should the MVP model cash-basis records only, or include a carefully bounded accrual model?
- Should account balances be derived exclusively from ledger entries, or may users enter opening balances?
- What exact treatment should be used for taxes, refunds, discounts, and transfers between accounts? These should remain out of scope until explicitly specified.
- Which dashboard summaries are essential for the first delivery slice?

**Important:** This is a working proposal derived from the Phase 12 title and the existing Phase 8–10 architecture. It is not yet a canonical scope or a claim that Phase 12 has been implemented.
