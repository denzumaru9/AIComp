# Background Agent Runtime — Architecture and Acceptance Plan

## Status
Design only. This document does not claim that a scheduler, queue, worker, notification service, or persistent task runtime has been implemented.

## Goal
Allow Jarvis to continue explicitly authorized, bounded work when the dashboard or mobile app is closed. The user must be able to inspect, pause, resume, cancel, and revoke tasks independently of the dashboard session.

## Core architecture
1. **Task API** — authenticates the Creator, validates task type and payload, checks permissions, records explicit consent and limits, and creates a durable task.
2. **Persistent task store** — PostgreSQL is the source of truth for task state, schedule, attempts, lease, progress, result references, and audit events.
3. **Scheduler** — claims due scheduled tasks and enqueues eligible work. Scheduling is durable; it must not depend on a browser tab, WebSocket, mobile process, or in-memory timer.
4. **Queue** — transports task identifiers, not secrets or unrestricted executable payloads. Queue delivery is at-least-once; handlers must be idempotent.
5. **Worker pool** — separate service/process from the web dashboard and request handlers. Workers claim tasks with expiring leases, heartbeat while active, and persist checkpoints.
6. **Policy and tool gateway** — re-checks Creator identity, task permission, tool scope, data scope, budget, and confirmation requirements immediately before every side effect.
7. **Notification/outbox** — records completion, failure, approval-needed, and budget warnings durably; delivery can be retried without duplicating user-visible events.
8. **Task control API/UI** — lists task history and exposes pause, resume, cancel, and revoke operations with audit records.

## Task lifecycle
- `DRAFT`: not scheduled or executable.
- `QUEUED`: authorized and waiting.
- `RUNNING`: held by a worker lease.
- `WAITING_FOR_APPROVAL`: blocked pending explicit Creator confirmation.
- `RETRY_WAIT`: transient failure within retry policy.
- `SUCCEEDED`: completed with persisted result reference.
- `FAILED`: terminal failure with safe error summary.
- `CANCELLED`: Creator or policy cancelled the task.
- `PAUSED`: execution intentionally suspended.

Every transition must be validated and audited. Terminal tasks cannot silently restart. Resume creates a controlled transition and revalidates permissions and limits.

## Scheduling and reliability
- Support one-shot, delayed, and recurring schedules with an explicit timezone and visible next-run time.
- Persist schedule definitions and execution occurrences separately.
- Use database-backed leases with owner, expiry, heartbeat, and fencing/version token to prevent stale workers from committing after lease loss.
- Use bounded exponential backoff with jitter for retryable failures; classify permanent failures and never retry them automatically.
- Enforce maximum attempts, task runtime, queue age, concurrency per Creator, global concurrency, and maximum schedule horizon.
- Use idempotency keys and transactional outbox/inbox patterns for duplicate delivery protection.
- Persist checkpoints for long tasks; resume only from a verified checkpoint.
- Recover expired leases after worker crash; record recovery reason and attempt number.
- Provide graceful shutdown and worker drain behavior.
- Never promise continuous execution if the hosting platform is asleep, unavailable, or out of quota. Surface degraded runtime status and missed schedule events.

## Consent, permissions, and safety
- Background execution is opt-in per task or schedule. Show purpose, data access, tools, cadence, expected duration, resource budget, and possible side effects before enabling.
- Default to read-only tasks. Any write-capable operation requires a dedicated permission and an explicit approval step at the point of action.
- Require renewed approval when the task's scope, data source, destination, or material side effect changes.
- Do not allow workers to expand their own permissions, budgets, schedules, tool scopes, or retry limits.
- No brokerage connectivity, live order placement/amendment/cancellation, wallet access, fund transfers, or real-money financial execution. Market-related background tasks are limited to read-only observation, paper simulation, and offline evaluation.
- No covert recording, surveillance, credential harvesting, hidden device control, or unrestricted shell/OS access.
- Store secrets only in a dedicated secret manager; pass short-lived scoped references to workers. Never place secrets in queue messages, task payloads, logs, traces, or notifications.
- Enforce Creator-level data isolation and verify ownership on every read/write, including result retrieval and notification delivery.
- Add per-tool network egress allowlists, request timeouts, payload limits, and SSRF protections.
- High-impact or irreversible actions remain unavailable to unattended execution; require a fresh, explicit confirmation through an authenticated user session.
- Provide a global kill switch and per-Creator pause/revoke control.

## Observability and user control
- Show task name, purpose, owner, status, schedule/timezone, next run, last run, progress, attempts, budget consumed, and concise result/failure.
- Keep append-only audit events for creation, consent, schedule changes, claims, heartbeats, retries, approvals, cancellation, permission changes, and completion.
- Notifications must not disclose sensitive content; link to authenticated task details.
- Support pause all, cancel task, revoke schedule, export task history, and retention/deletion controls.
- Measure queue latency, schedule drift, worker availability, lease expiry, retry rate, task duration, failure rate, and notification delivery.

## Resource and cost controls
- Require per-task and per-Creator ceilings for runtime, tokens/provider usage, network requests, storage, retries, and concurrency.
- Enforce a global circuit breaker and provider spend ceiling.
- Stop safely at budget exhaustion and persist a resumable checkpoint where possible.
- Do not run an unbounded agent loop. Each task has a declared objective, step ceiling, deadline, and stop condition.

## Implementation sequence
1. Define task schema, lifecycle state machine, permission model, audit events, and migration.
2. Implement Creator-scoped task API and control operations; add authorization and isolation tests.
3. Implement durable queue/outbox and idempotent dispatcher.
4. Implement worker lease, heartbeat, checkpoint, crash recovery, retry classification, and graceful shutdown.
5. Implement scheduler for one-shot and recurring tasks with timezone/DST tests.
6. Implement notification outbox and authenticated task history UI.
7. Add quotas, circuit breakers, global/per-Creator pause, and operational metrics.
8. Run fault-injection tests: duplicate delivery, worker crash, lease expiry, DB outage, queue outage, scheduler restart, notification retry, permission revocation during execution, and budget exhaustion.
9. Conduct independent security review and production deployment review before enabling any production worker.

## Acceptance criteria
- A task survives dashboard closure, browser refresh, API process restart, scheduler restart, and worker restart.
- A task is never executed without recorded opt-in consent and current permission checks.
- Duplicate queue delivery cannot duplicate a protected side effect.
- A stale worker cannot commit after lease expiry/fencing-token change.
- Cancellation and permission revocation prevent subsequent steps; in-flight operations are stopped where safely possible and otherwise surfaced for review.
- Retries are bounded and distinguish transient from permanent failures.
- All state transitions and side effects have attributable audit records.
- Creator A cannot read, control, or receive notifications/results for Creator B tasks.
- Budget exhaustion, kill switch, and pause controls are verified by automated tests.
- Scheduled execution behavior across timezone and daylight-saving changes is tested.
- Operational dashboards expose worker health and schedule drift.
- No production-readiness claim until CI, fault-injection, security, and deployment reviews pass.

## Roadmap placement
This is a cross-cutting runtime capability. The first durable task/worker foundation belongs with Phase 11 Business Automation Engine; recurring personal-assistant workflows connect to Phase 21; user-facing controls and proactive notifications connect to Phases 29–30. Voice and device control must use the same policy gateway and are not implicitly authorized by background execution.

## Delivery boundary for the first Phase 11 slice

This document describes the target architecture and long-term acceptance plan, not a promise that every listed subsystem ships in the first runtime increment. The first implementation slice is tracked separately in PR #14 and is deliberately bounded to a durable task store, Creator-scoped control API, one allowlisted read-only `SYSTEM_HEALTH_CHECK` handler, worker leases/heartbeat/fencing, bounded retries, permission and Emergency Stop rechecks, audit records, and graceful shutdown.

Recurring schedules, notification delivery, quotas/billing, external metrics, arbitrary/additional handlers, checkpoints for long-running workflows, and production gateway/deployment work remain deferred until separately scoped and reviewed. Passing the first-slice CI does not satisfy the full target architecture acceptance criteria above. PR #14 must not be represented as delivering the complete architecture in this document.
