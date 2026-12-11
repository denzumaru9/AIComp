# Phase 3 — Creator Identity & Critical Security

## Security priority

Creator Security is the P0 system invariant. All creator-scoped work must authenticate an account, authorize the requested action, and verify resource ownership. Authentication or permission failures must fail closed.

## Implemented in this branch

- Creator account records with unique normalized email addresses.
- Password hashing with Node.js scrypt, per-password random salt, and constant-time hash comparison.
- Short-lived HMAC-SHA256 access tokens (10 minutes).
- Opaque 48-byte refresh tokens, stored only as SHA-256 hashes and rotated on refresh.
- HttpOnly, SameSite=Lax refresh cookie scoped to /auth.
- Registration, login, refresh, logout, and current-account endpoints.
- In-memory login/register attempt throttling.
- Creator permissions with default-deny checks for ungranted permissions.
- Creator security audit records that deliberately omit passwords and tokens.
- Creator emergency-stop state; active sessions owned by the creator are stopped when the control is activated.
- Socket authentication on connection and on each incoming packet.
- Session ownership filters for list/read/write/stop operations.
- No global agent activity snapshot or session-less event broadcast to authenticated creator sockets.
- Browser access token held in memory, not localStorage or a NEXT_PUBLIC environment variable.

## Required configuration

Set AICOMP_AUTH_SECRET to a unique random value of at least 32 characters. Keep it server-side only; never prefix it with NEXT_PUBLIC_, commit it, or reuse the example value. Existing deployments must apply the new Prisma migration before starting this version.

## HTTP endpoints

| Method | Path | Purpose |
|---|---|---|
| POST | /auth/register | Create creator account |
| POST | /auth/login | Authenticate creator |
| POST | /auth/refresh | Rotate refresh token and issue access token |
| POST | /auth/logout | Revoke current refresh/access session |
| GET | /auth/me | Return creator profile, granted permissions, and emergency state |
| POST | /security/emergency-stop | Stop creator-owned active sessions |
| POST | /security/resume | Resume after password re-verification |

Passwords must be 12–128 characters. The refresh cookie is HttpOnly and is never readable by browser JavaScript.

## Important migration behavior

Existing Session rows receive a nullable creatorId during migration. They are intentionally not assigned to a new creator automatically. A creator cannot access a legacy session unless it is explicitly migrated/assigned through a trusted administrative process. This prevents accidental cross-account exposure.

## Remaining release gates

Phase 3 is not production-complete until these items are implemented and tested:

1. MFA/TOTP setup, challenge, recovery codes, and revocation.
2. Verified-email workflow and safe account recovery/password reset.
3. Creator-facing permission management and session/device revocation UI.
4. Tenant isolation for all creator-owned Project, Task, and other mutable resources before those resources are exposed through APIs.
5. Security tests for two-account isolation, refresh-token replay, CSRF/origin rejection, brute-force throttling, emergency-stop races, and shutdown/restart recovery.
6. Independent security review and production configuration review.

The current rate limiter is process-local. Production multi-instance deployments must replace it with a shared store such as Redis and add edge-level abuse protection. The app must run behind HTTPS in production.

Verification branch note: CI is enabled for audit/* push events so this cumulative Phase 3 branch can be validated without changing main.
