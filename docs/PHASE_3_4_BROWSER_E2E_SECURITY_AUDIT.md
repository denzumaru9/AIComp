# Phase 3 & 4 Browser E2E Security Verification

## Purpose

This suite exercises Creator authentication and Creator Intelligence flows through a real Chromium browser against the CI-only PostgreSQL, Redis, Orchestrator, and Next.js dashboard services.

It is a regression suite, not an independent security review or penetration test.

## Covered browser and HTTP checks

- Creator login through the dashboard.
- Refresh cookie attributes: HttpOnly, Path=/auth, SameSite=Lax in local CI, and not readable through document.cookie.
- Refresh-token rotation and rejection of replay of the old token.
- Creator Profile update through the dashboard.
- Goal creation and persistence through the dashboard.
- Two-Creator isolation: Creator B cannot see Creator A profile data or update Creator A goal by guessed ID.
- Untrusted Origin rejection for Creator Intelligence mutations.
- Emergency Stop state is visible in a second authenticated browser session for the same Creator, followed by password-confirmed resume.

## CI-only fixture controls

The workflow enables public registration only inside its isolated, ephemeral CI job so it can create two synthetic test Creators. It uses a non-production bootstrap token and synthetic example.test email addresses. These settings must never be copied to Codespaces or production configuration.

## Explicit exclusions / remaining evidence

- This suite does not prove cookie behavior behind the final production HTTPS domain or reverse proxy.
- It does not prove provider-process cancellation under a deliberately hung provider, Redis restart recovery, or all concurrent WebSocket races.
- It does not replace an independent security reviewer, manual penetration testing, or production configuration review.
- It does not enable public registration in any deployment configuration.

A green run means only that the listed CI scenarios passed at the tested commit.
