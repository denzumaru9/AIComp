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
- Atomic Redis-backed login/register/MFA throttling shared across Orchestrator instances; in-memory fallback is limited to isolated unit tests.
- Creator permissions with default-deny checks for ungranted permissions.
- Creator security audit records that deliberately omit passwords and tokens.
- Creator emergency-stop state; active sessions owned by the creator are stopped when the control is activated. Emergency Stop bypasses provider-send queues, persists STOPPED before shutdown, and bounds provider close attempts to five seconds.
- Creator-facing permission controls and active-session revocation.
- Optional TOTP MFA with encrypted authenticator secrets, replay-resistant time-step validation, one-time MFA backup codes, and password re-verification to disable MFA.
- Ten one-time account recovery codes at registration, hashed at rest, with authenticated rotation and password recovery that revokes every existing session.
- Creator ownership fields and indexes for Project, Task, and ActivityLog records.
- Socket authentication on connection and on each incoming packet.
- Session ownership filters for list/read/write/stop operations.
- No global agent activity snapshot or session-less event broadcast to authenticated creator sockets.
- Browser access token held in memory, not localStorage or a NEXT_PUBLIC environment variable.

## Required configuration

Set AICOMP_AUTH_SECRET to a unique random value of at least 32 characters. Keep it server-side only; never prefix it with NEXT_PUBLIC_ or commit it. Generate it with openssl rand -hex 32. The first creator account also requires AICOMP_CREATOR_BOOTSTRAP_TOKEN, a separate random server-side secret of at least 32 characters. Registration is closed after the first owner account unless AICOMP_ALLOW_PUBLIC_REGISTRATION=true; do not enable public registration until verified-email delivery is implemented. Existing deployments must apply the new Prisma migration before starting this version.

## HTTP endpoints

| Method | Path | Purpose |
|---|---|---|
| POST | /auth/register | Create creator account |
| POST | /auth/login | Authenticate creator |
| POST | /auth/refresh | Rotate refresh token and issue access token |
| POST | /auth/mfa/verify | Complete a TOTP or one-time MFA backup challenge |
| POST | /auth/recover | Reset password using a one-time account recovery code |
| POST | /auth/logout | Revoke current refresh/access session |
| GET | /auth/me | Return creator profile, granted permissions, and emergency state |
| POST | /security/mfa/setup | Prepare TOTP setup after password re-verification |
| POST | /security/mfa/enable | Enable TOTP and issue one-time backup codes |
| POST | /security/mfa/disable | Disable TOTP after password and fresh-code verification |
| POST | /security/recovery-codes/regenerate | Rotate account recovery codes after password verification |
| GET | /security/sessions | List active creator login sessions |
| POST | /security/sessions/revoke | Revoke a creator-owned login session |
| POST | /security/permissions | Update an allowlisted creator permission |
| POST | /security/emergency-stop | Stop creator-owned active sessions |
| POST | /security/resume | Resume after password re-verification |

Passwords must be 12–128 characters. The refresh cookie is HttpOnly and is never readable by browser JavaScript.

## Important migration behavior

Existing Session rows receive a nullable creatorId during migration. They are intentionally not assigned to a new creator automatically. A creator cannot access a legacy session unless it is explicitly migrated/assigned through a trusted administrative process. This prevents accidental cross-account exposure.

## Remaining production release gates

The Creator Identity & Critical Security implementation is complete for the current private-workspace scope. The first owner must bootstrap with the server-side token; subsequent public registration is closed by default. Before public self-registration or multi-instance production deployment, these additional gates remain:

1. Add verified-email delivery and ownership verification. Email currently functions as the login identifier only; account recovery relies on one-time offline recovery codes.
2. Every future Project/Task API must validate matching creator ownership for both the resource and its linked records. Database owner fields alone are not sufficient.
3. Extend automated security coverage to full browser CSRF scenarios and restore/restart recovery with real Redis and multiple clients. Provider-hang Emergency Stop regression coverage is now included; verify it again in CI.
4. Complete an independent security review and production configuration review.

Authentication and MFA throttling use an atomic Redis counter shared across Orchestrator instances and fail closed when Redis is unavailable. Keep Redis private and add edge-level abuse protection. The app must run behind HTTPS in production.