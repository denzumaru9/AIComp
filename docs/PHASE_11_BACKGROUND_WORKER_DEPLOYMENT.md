# Phase 11 — Isolated Background Worker Container

This is a deployment template for running the Phase 11 worker as a separate process.
It does not deploy the dashboard, HTTP orchestrator, PostgreSQL, Redis, or a public gateway.

## Build the image

From the repository root:

```sh
docker build -f apps/orchestrator/Dockerfile.worker -t aicomp-background-worker:local .
```

The Docker build uses the checked-in pnpm lockfile, generates the Prisma client, and compiles
the orchestrator workspace. The runtime starts only
`apps/orchestrator/dist/background-worker.js`; it does not start the HTTP server.

## Attach it to the private data network

Create (or reuse) a private Docker network shared with the PostgreSQL service:

```sh
docker network create aicomp-internal
```

Attach PostgreSQL to that network without publishing its port publicly. The worker's
`DATABASE_URL` must use the PostgreSQL service's private DNS name and port on this network.

Set the connection string in the deployment environment (do not commit it to this repository):

```sh
export DATABASE_URL='postgresql://USER:PASSWORD@postgres:5432/DATABASE'
export AICOMP_BACKGROUND_WORKER_ID='worker-prod-1'
docker compose -f docker-compose.worker.yml up -d --build
```

If the private network has another name, set `AICOMP_INTERNAL_NETWORK` before running
Compose. The Compose service deliberately has no published ports, drops Linux capabilities,
uses a read-only root filesystem, and has a 35-second stop grace period for the worker's
30-second graceful-shutdown limit.

## Required production boundary

- Keep PostgreSQL private; do not publish port 5432 to the internet.
- Keep the dashboard behind HTTPS and a Security Gateway that enforces authentication,
  authorization, and rate limits.
- Do not expose the HTTP orchestrator or worker directly to the public internet.
- Supply database credentials through the deployment platform's secret/environment facility,
  not a committed `.env` file or image layer.
- Use a dedicated least-privilege database role for the worker in a later hardening pass.
- Monitor container restarts and worker logs; this template does not yet provide metrics,
  a dedicated liveness endpoint, or automated deployment.

## Current limitations

This first image intentionally retains the built workspace and its installed dependencies
to preserve pnpm workspace links and the generated Prisma client. It is functional packaging,
not a minimized or fully hardened production image. The Compose file is a worker-only service
template and assumes the private PostgreSQL network already exists. It does not claim that a
production deployment has been performed or security-certified.
