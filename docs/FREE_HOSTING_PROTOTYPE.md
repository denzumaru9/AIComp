# AIComp Free Hosting Prototype

Status: deployment preparation only. This Blueprint does not create accounts or services. Do not use it for real Creator, customer, or business data.

## Decision

Prototype target:
- Render Free Docker Web Service: one public HTTPS entry point and Caddy gateway.
- Next.js dashboard and Orchestrator run in the same container, each bound to loopback.
- Supabase Free: PostgreSQL only.
- Upstash Redis Free: Redis-compatible pub/sub and event history.

This is a **test environment**, not production. Render Free has 512 MB RAM, sleeps after 15 minutes without inbound traffic, may restart at any time, and has ephemeral local storage. It has 750 free instance hours per workspace per month; one continuously active service uses essentially all of them. Render says Free instances are not for production. See https://render.com/docs/free and https://render.com/hosting/docker.

Supabase Free currently includes a 500 MB database and can pause projects after a week of low activity. It does not include the production backup guarantees of paid plans. See https://supabase.com/pricing and https://supabase.com/docs/guides/platform/free-project-pausing.

Upstash Redis Free currently includes 250 MB data, 10 GB monthly bandwidth, and 500,000 commands/month. See https://upstash.com/pricing/redis.

## Request topology

```text
Browser
  |
  | HTTPS / WSS (same origin)
  v
Render TLS edge
  |
  v
Caddy :$PORT  [only public listener]
  |-- /socket.io/*, /auth/*, /security/*, /creator/*, /health
  |      -> Orchestrator 127.0.0.1:4000
  |
  |-- everything else (dashboard, Next assets, /api/voice/*)
         -> Next.js 127.0.0.1:3000

Orchestrator -> Supabase PostgreSQL (DATABASE_URL, TLS)
Orchestrator -> Upstash Redis (REDIS_URL, TLS)
```

The Orchestrator does not bind to a public interface. Caddy does not expose the hook receiver route. Socket.IO and browser auth use the dashboard's same HTTPS origin by default.

## Repository files

- `Dockerfile`: builds the workspace and packages Caddy, Next.js, and Orchestrator.
- `deploy/Caddyfile`: same-origin reverse proxy; WebSocket upgrades are handled by Caddy's reverse proxy.
- `deploy/start.sh`: applies Prisma migrations and starts the three processes.
- `render.yaml`: free Render Blueprint; database and Redis URLs are intentionally manual secrets.
- `.dockerignore`: excludes local environment files and build artifacts.

## Required provider setup

1. Create a Supabase Free project and copy its PostgreSQL **session pooler** connection string. Use TLS and ensure it targets the project's database. Supabase Free projects can pause after inactivity.
2. Create an Upstash Redis database and copy its TLS connection URL (usually starts with `rediss://`).
3. In Render, create a Blueprint from this repository and select the free plan.
4. Add the two secret values as `DATABASE_URL` and `REDIS_URL`. Never commit them to GitHub or paste them into chat.
5. Wait for the first deployment and check the Render logs. The service applies existing Prisma migrations before starting.
6. Keep `AICOMP_ADAPTER=mock`. Do not add paid AI provider credentials.
7. The generated `AICOMP_CREATOR_BOOTSTRAP_TOKEN` is a sensitive one-time setup secret. Do not share it or place it in source control.

No account, service, database, or deployment is created by this repository change.

## Important compatibility and safety gates

- **Memory risk:** the Render free service has only 512 MB for Caddy, Next.js, and the Orchestrator together. The combined workload may exceed this. A successful Docker build does not prove the runtime fits. Verify startup, memory, and sustained Socket.IO use before proceeding.
- **No durable local files:** uploads and local filesystem changes disappear on restart, spin-down, or redeploy. Store no user uploads locally.
- **No always-on behavior:** cold starts can take about a minute; existing WebSocket sessions will be interrupted when the service sleeps or restarts.
- **No background worker:** Render Free does not support separate background workers. Do not assume Phase 11 jobs will run continuously in this prototype.
- **External service limits:** Supabase may pause; Upstash has command, storage, and bandwidth quotas. Monitor usage and do not assume overages are free.
- **Network boundary:** the free Render web service is public and cannot receive private-network traffic. The managed data providers are external TLS connections. Database credentials must be least-privilege and must never be exposed to browser code.
- **No production data:** no real Creator accounts, secrets, customer records, business records, or financial data.
- **No production approval:** the existing production security audit remains deferred. This prototype does not replace that review, penetration testing, backup/restore validation, or deployment approval.
- **APK:** do not set `AICOMP_APP_URL` or build a release APK until the same-origin HTTPS deployment has passed its checks.

## Verification required before any deployment

1. CI must pass, including Prisma validation, tests, and workspace build.
2. Build the Docker image and verify all three processes start in a local container with PostgreSQL and Redis-compatible test services.
3. Verify `/health` returns only the minimal health response.
4. Verify browser auth and Socket.IO work on the same HTTPS origin.
5. Verify the Orchestrator is unreachable except through Caddy's allowlisted paths.
6. Verify migrations work with the chosen Supabase connection string.
7. Measure memory under realistic dashboard and Socket.IO use. If the free instance is unstable or exceeds memory, stop; do not deploy personal data.
8. Confirm provider terms, quotas, and any potential charges with the account owner.

## Rollback

Revert this deployment branch or select a previous Render deploy. Do not delete or reset the Supabase database as a rollback method. Preserve any data only after an adult account owner has arranged an independent backup.
