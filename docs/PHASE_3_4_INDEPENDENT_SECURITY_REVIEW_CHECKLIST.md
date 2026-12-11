# Independent Security Review Checklist — Phase 3 and Phase 4

## Reviewer independence

- Reviewer must be a repository collaborator authorized by the repository owner.
- Reviewer must not be the author of the changes being reviewed.
- Record reviewer GitHub identity, review date, exact commit SHA, environment, and test evidence.
- Use a dedicated test environment and synthetic Creator accounts only.
- Do not approve based only on green CI or this checklist.

## Phase 3 — Creator Identity & Critical Security

### Authentication and sessions
- [ ] Verify password hashing parameters and password verification behavior.
- [ ] Verify access-token signature, issuer/audience/expiry handling, and secret rotation assumptions.
- [ ] Verify refresh tokens are stored only as hashes and rotation is atomic under concurrent replay.
- [ ] Verify logout, session revocation, disabled-account handling, and stale access-token rejection.
- [ ] Verify MFA enrollment, TOTP replay protection, backup-code one-time use, and recovery flows.
- [ ] Verify bootstrap registration cannot be reused and public registration remains disabled until verified-email ownership is implemented.
- [ ] Verify authentication and MFA rate limits across multiple Orchestrator instances and after restart.

### Authorization and browser boundaries
- [ ] Verify every protected HTTP route derives Creator identity from the authenticated session, never request-body Creator IDs.
- [ ] Verify Origin allowlisting for all browser state-changing routes and cookie-backed refresh/logout routes.
- [ ] Verify cookie attributes on the production HTTPS hostname and reverse-proxy topology.
- [ ] Verify WebSocket authentication, Origin checks, Creator ownership, and session switching.
- [ ] Verify Project, Task, ActivityLog, session, and conversation access cannot cross Creator boundaries.

### Emergency Stop and recovery
- [ ] Verify Emergency Stop rejects new protected actions across all sessions.
- [ ] Verify a provider that never resolves can be interrupted within a bounded time.
- [ ] Verify shutdown failures are visible and do not falsely report a clean stop.
- [ ] Verify concurrent clients cannot race a stop with a new command or resume.
- [ ] Verify resume requires re-authentication and is audited.

## Phase 4 — Creator Intelligence & Goal Engine

### Ownership and validation
- [ ] Verify profile, goal, constraint, preference, memory, and context endpoints with two separate Creator accounts.
- [ ] Verify guessed IDs cannot read, update, archive, or delete another Creator's records.
- [ ] Verify request field allowlists reject Creator ID injection and unknown fields.
- [ ] Verify body-size, string-length, date, enum, JSON-depth/size, and malformed-input boundaries.

### Sensitive data and context assembly
- [ ] Verify credential-like values are rejected in every text and JSON field that can enter Creator Context.
- [ ] Verify secrets do not appear in API responses, audit metadata, logs, or generated context.
- [ ] Verify context size is bounded and deterministic.
- [ ] Verify explicit Creator instructions outrank inferred context and conflicts are surfaced rather than silently resolved.
- [ ] Verify provenance and confidence cannot be forged to bypass policy.

### Audit integrity
- [ ] Verify every successful mutation has an audit record.
- [ ] Verify audit records omit secret values and unnecessary sensitive payloads.
- [ ] Verify mutation and audit persistence remain consistent when the audit write fails.
- [ ] Verify audit records are Creator-scoped and cannot be modified by Creator APIs.

## Production architecture and operational controls

- [ ] Dashboard is served over HTTPS.
- [ ] Security Gateway authenticates, authorizes, rate-limits, and records audit events.
- [ ] Orchestrator is not directly exposed to the public internet.
- [ ] PostgreSQL and Redis are private to trusted services.
- [ ] Production CORS/Origin allowlists are explicit and do not include broad wildcard domains.
- [ ] Production registration remains closed until verified-email ownership and recovery controls are complete.
- [ ] Secrets are supplied by a secret manager/environment injection and are never committed.
- [ ] Logs, traces, error responses, and support artifacts are checked for token or credential leakage.

## Review outcome

- [ ] No blocking findings.
- [ ] Findings recorded with severity, affected commit, reproduction steps, impact, and remediation owner.
- [ ] Required fixes verified on a new commit.
- [ ] Reviewer submits a GitHub review on the exact reviewed commit.

A completed checklist is not itself evidence of a passed review. The reviewer must execute the checks and submit their own findings and review.
