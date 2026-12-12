# Phase 10 Addendum: Creator-Authorized Market Simulation

## Status and scope

This addendum extends Phase 10 with a market-observation and paper-trading capability for Jarvis. It is a simulation and learning workflow only. It MUST NOT connect to a brokerage account, submit, amend, or cancel live orders, move funds, or represent simulated performance as real returns.

The feature is not enabled merely because a Creator grants a general Jarvis permission. Each simulation profile requires a separate, explicit configuration and must remain disabled until its settings are reviewed and saved.

## Goals

- Observe supported public market data on a Creator-configured schedule.
- Evaluate transparent, versioned strategy rules against timestamped market data.
- Simulate portfolio changes and transaction costs without using real money.
- Report performance, drawdown, exposure, assumptions, data quality, and limitations.
- Let the Creator pause, resume, or permanently stop a simulation.
- Preserve a complete, Creator-scoped audit trail.

## Non-goals

- Live stock-market transactions or brokerage connectivity.
- Personalized investment recommendations or guarantees of profit.
- Autonomous selection of a real-money risk level or allocation.
- Margin, leverage, short selling, derivatives, options, or borrowing.
- Trading based on private, sensitive, or unlawfully obtained information.
- Circumventing exchange, broker, platform, age, identity, or jurisdiction restrictions.

## Creator authorization model

A simulation profile is opt-in and Creator-scoped. The Creator must explicitly set:

- Profile name and permitted market/data universe.
- Simulation-only starting balance and currency.
- Allowed instrument identifiers.
- Strategy identifier and immutable strategy version.
- Observation cadence and permitted operating window.
- Maximum simulated position size and total exposure.
- Maximum simulated daily loss and maximum drawdown stop.
- Maximum number of simulated order intents per interval.
- Whether scheduled reports are enabled and their destination inside AIComp.

Missing, invalid, contradictory, or expired settings fail closed. A broad permission such as `creator_context` or a generic Jarvis permission is not sufficient authorization. Revoking or pausing the profile prevents future simulation cycles.

## Scheduling and execution lifecycle

1. Scheduler loads only an enabled profile belonging to the authenticated Creator.
2. Authorization and profile limits are revalidated on every cycle.
3. Market data is fetched through an approved read-only data adapter.
4. Data is checked for source, timestamp, market session, completeness, and staleness.
5. A deterministic, versioned strategy produces a proposed simulated intent or HOLD.
6. A risk gate checks every profile limit before simulation.
7. The paper ledger applies the simulated fill model and explicit fees/slippage assumptions.
8. The cycle, source-data references, strategy version, risk checks, simulated fills, and outcome are written to an append-only audit record.
9. A scheduled report summarizes what happened and why; failures and skipped cycles are reported rather than silently retried without bounds.

The scheduler must be idempotent. Use a unique cycle key per profile and scheduled interval, bounded retries, lease/lock protection, and safe recovery after restart. A failed data or risk check results in HOLD/SKIP, never a guessed price or fallback trade.

## Data quality and simulation accounting

- Store provider, instrument, currency, observed-at timestamp, received-at timestamp, and source reference for each quote/bar.
- Reject stale, incomplete, out-of-order, or unsupported data.
- Never silently mix adjusted and unadjusted prices.
- Make spread, fees, slippage, fill assumptions, market-hours behavior, and rounding explicit and configurable within safe bounds.
- Distinguish proposed intents from simulated fills.
- Track cash, positions, realized/unrealized P&L, fees, exposure, drawdown, and benchmark results.
- Clearly label all balances, fills, charts, and reports as SIMULATED.
- Historical/backtest results must not be presented as forecasts or evidence of future profitability.

## Risk controls

The simulator stops producing new intents when any configured loss, drawdown, exposure, order-count, data-quality, or schedule limit is reached. It also stops on permission revocation, profile disablement, missing market data, scheduler uncertainty, or audit-write failure.

Risk limits are enforced server-side and cannot be overridden by strategy output. The strategy cannot edit its own permissions or limits. A stop event is persisted and surfaced to the Creator. Resume requires a fresh explicit Creator action and a recorded reason.

## Security and privacy

- Enforce Creator ownership on every read and write, including nested records and scheduled jobs.
- Use dedicated least-privilege permissions for simulation profile read/manage.
- No broker credentials, exchange trading keys, wallet secrets, or payment credentials are accepted or stored.
- Market-data adapters are read-only.
- Scheduled jobs use server-side service identity and re-check Creator authorization at execution time.
- Record authorization changes, profile changes, cycles, risk stops, and report delivery in audit logs.
- Never expose secrets in browser bundles, URLs, logs, or client-visible errors.

## Suggested domain model

- `MarketSimulationProfile`: Creator owner, enabled state, configuration, strategy/version, schedule, risk limits, timestamps.
- `MarketDataObservation`: provider, instrument, observed/received timestamps, price fields, currency, quality state, source reference.
- `SimulationCycle`: profile, idempotency key, status, strategy version, data references, risk-check result, start/end timestamps.
- `SimulatedOrderIntent`: cycle, instrument, side, quantity, decision reason, status.
- `SimulatedFill`: intent, simulated price, quantity, fee, slippage assumption, timestamp.
- `SimulationPosition` and `SimulationLedgerEntry`: cash/position accounting and immutable ledger movements.
- `SimulationAuditEvent`: Creator-scoped event history including pause, resume, stop, configuration change, and cycle outcome.

All relations must include Creator ownership constraints where supported by the existing schema. Ledger history is append-only; corrections are compensating entries, not destructive edits.

## API surface (proposal)

- `POST /creator/market-simulations` — create a disabled simulation profile.
- `GET /creator/market-simulations` — list Creator-owned profiles.
- `GET /creator/market-simulations/:id` — inspect profile and latest status.
- `PATCH /creator/market-simulations/:id` — update bounded configuration; changes are audited.
- `POST /creator/market-simulations/:id/enable` — explicit enable after validation.
- `POST /creator/market-simulations/:id/pause` — pause future cycles.
- `POST /creator/market-simulations/:id/resume` — explicit resume with fresh validation.
- `POST /creator/market-simulations/:id/stop` — stop future cycles.
- `GET /creator/market-simulations/:id/cycles` — paginated cycle history.
- `GET /creator/market-simulations/:id/report` — performance and risk report.

All routes require dedicated `market_simulation:read` or `market_simulation:manage` permission in addition to the existing Creator context checks. The scheduler must not call public HTTP routes with a bypass token; it must use an internal service boundary that performs equivalent ownership and permission checks.

## Acceptance criteria

1. A Creator cannot read, change, enable, pause, resume, or stop another Creator's profile.
2. A profile is disabled by default and cannot run without explicit valid settings.
3. A generic permission does not authorize simulation scheduling.
4. Every cycle is idempotent and has a durable audit record.
5. Stale or invalid data produces HOLD/SKIP and no simulated fill.
6. Every simulated intent is checked against server-side risk limits.
7. Loss, drawdown, exposure, order-count, or audit failures stop subsequent intents.
8. Pause, stop, and permission revocation prevent future cycles, including after restart.
9. Reports visibly identify simulation assumptions and simulated results.
10. Tests cover Creator isolation, permission denial, scheduler races, duplicate cycles, stale data, risk stops, audit failure, and restart recovery.
11. No brokerage, order-placement, fund-transfer, or live trading adapter exists in this phase.

## Delivery sequence

- Phase 10: specification, data contracts, permission model, deterministic simulation engine, paper ledger, tests, and reviewable reports.
- Later market-data phases: approved read-only data providers and data-quality monitoring.
- Later risk/backtesting phases: broader historical validation and risk analytics.
- Any future live-market capability would require a separate project decision, legal and jurisdictional review, age/eligibility checks, independent security review, broker-specific authorization, strong authentication, explicit per-order confirmation, and a separately reviewed implementation. It is outside this addendum and must not be inferred from Creator authorization for paper trading.

## Current implementation status

This document is a design addendum only. It does not mean the scheduler, data adapters, simulator, ledger, or reports have been implemented or tested.
