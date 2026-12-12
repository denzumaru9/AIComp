# AIComp Hosting Architecture and Deployment Gate

Status: architecture preparation only. No external account, domain, service, database, or paid resource has been created.

## Provider decision

Use Render as the initial hosting target because AIComp currently needs a persistent Node.js application and Socket.IO/WebSocket connections. Render web services support WebSockets and managed TLS. Vercel Functions do not act as WebSocket servers, so a Vercel-only deployment would require a separate real-time backend and additional gateway configuration.

A custom domain is not required for the first controlled deployment: Render provides an `onrender.com` hostname and managed TLS. A custom domain can be added later.

## Proposed topology

One public Render web service runs a reverse-proxy gateway (Caddy) and the Next.js dashboard. The Orchestrator is a separate process in the same container, bound only to loopback; Caddy is the only public listener. PostgreSQL and Redis-compatible Key Value are managed data services, reachable only over Render's private network.

Public path routing:
- `/` and Next.js assets / `/api/voice/*` → Next.js on loopback.
- `/socket.io/*` → Orchestrator on loopback, with WebSocket upgrade support.
- `/auth/*`, `/security/*`, and `/creator/*` → Orchestrator on loopback.
- `/health` → restricted health response; do not expose diagnostics or secrets.
- `/hooks/event` → disabled from public routing until an explicit trusted webhook ingress and signature policy exist.

Network boundaries:
- Public internet → Render TLS edge → Caddy gateway only.
- Caddy → Next.js and Orchestrator over loopback.
- App processes → PostgreSQL and Redis-compatible Key Value over private service connections.
- No public database ports; no direct public Orchestrator service.

## Required application changes before deployment

1. Add an explicit bind-host setting and bind the Orchestrator to `127.0.0.1` in the single-container topology.
2. Change the browser-facing `NEXT_PUBLIC_ORCHESTRATOR_URL` to the same HTTPS origin as the dashboard so browser API and Socket.IO traffic traverse the gateway.
3. Add a Caddy configuration with strict route allowlists, WebSocket upgrade support, request-size/time limits, trusted forwarded-header handling, and no public route to internal diagnostics.
4. Ensure login, refresh-cookie, CORS, WebSocket Origin, and CSRF policies work on the single same-origin HTTPS deployment.
5. Add per-route and per-Creator rate limits at the gateway or application layer. Existing login throttling alone is not sufficient.
6. Add a production migration command and test graceful shutdown, health checks, backup/restore, and deploy rollback.
7. Review webhook handling and disable public webhook ingress until a separate verification policy is ready.
8. Do not enable real AI adapters or external provider credentials as part of the first hosting deployment. Keep the mock adapter until provider permissions and costs are reviewed.

## Cost and free-tier warning

Render free web services spin down after 15 minutes of inactivity and can take about a minute to wake. Render explicitly says free instances are for exploration and not production. Free Render Postgres expires after 30 days and has no backups. Free Key Value is in-memory and loses data on restart. Therefore, do not place real Creator accounts, sessions, or business data on those free data services.

The production-capable topology requires paid compute and durable managed data services. Current Render pricing lists small paid compute starting at $7/month; database and Key Value charges are additional and must be checked in the account before creating resources. No purchase or paid resource is authorized by this plan.

## Deployment gate

Do not deploy until:
- a responsible account owner has reviewed the provider terms and any charges;
- the application changes above are implemented and CI passes;
- private data services and backups are configured;
- the gateway security review is accepted;
- a stable HTTPS Render hostname is confirmed;
- the Creator explicitly approves the deployment.

## Android APK dependency

The Android wrapper must use the final HTTPS dashboard origin, not a Codespaces URL or public Orchestrator port. Set the repository Actions variable `AICOMP_APP_URL` only after the gateway deployment has passed its checks. Then run the manual Android APK workflow.

## Current decision

Render is the recommended target. The repository is not deployed yet. The next implementation slice is the single-origin Caddy gateway and process/container packaging; this must remain a Draft PR until verified.
