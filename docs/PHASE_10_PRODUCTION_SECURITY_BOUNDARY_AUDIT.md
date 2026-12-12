# Phase 10 — Production Security-Boundary Audit

**Audit date:** 2026-12-12  
**Pull request:** #12 — Phase 10: Marketing & Customer Intelligence  
**Audited head:** `154d67ba51d4951ee66238ff010dd6efe5733233`  
**Result:** NOT ACCEPTED FOR PRODUCTION

## Scope and method

This is a static repository review of the Phase 10 integrated branch and its checked-in runtime/development configuration. It is not a penetration test, deployment inspection, independent security review, or certification. No live production environment or hosting/network control plane was available to inspect.

## Verified findings

### Blocker — Orchestrator is a directly listening HTTP service

- `apps/orchestrator/src/index.ts` creates a Node.js `http.createServer` and calls `httpServer.listen(config.AICOMP_ORCHESTRATOR_PORT)`.
- No explicit internal bind address is supplied. Node.js therefore uses its default listening behavior, which commonly binds on all interfaces.
- The checked-in repository tree contains no production Security Gateway/reverse-proxy configuration (for example, gateway service, ingress, Nginx/Caddy/Traefik configuration, or production deployment manifest).
- The current application-level SessionGateway is an agent/session service, not an edge Security Gateway.
- Consequence: this repository does not demonstrate that public clients are forced through a centralized authentication/authorization/rate-limiting boundary or that the Orchestrator is private.

**Required before production:** introduce a documented production topology with a public HTTPS entry point/Security Gateway; bind the Orchestrator only to a private interface/network; ensure firewall/service policy prevents direct public access; verify WebSocket upgrades traverse the same gateway and authorization boundary.

### Blocker — Production database and Redis isolation are not demonstrated

- `docker-compose.yml` publishes PostgreSQL `5432:5432` and Redis `6379:6379` to the host.
- The file is a development-oriented compose configuration, not proof of a production exposure. However, no separate production compose/manifest or network policy is present in the audited tree to demonstrate private-only database/cache access.
- Consequence: production isolation cannot be accepted from the repository evidence.

**Required before production:** use private service networking; remove public host port publication for PostgreSQL/Redis; restrict inbound access to the Orchestrator and explicitly authorized operators; document encrypted transport where the hosting environment requires it; verify with deployment/network inspection.

### Blocker — No end-to-end production ingress/rate-limit evidence

- `apps/orchestrator/src/security/http-handler.ts` applies a Redis-backed limit to login/registration/MFA-related attempts (10 attempts per 15-minute bucket).
- The creator API handler and WebSocket message handlers do not show a general per-user/IP request-rate policy in the reviewed code.
- Origin validation and authenticated route checks are useful application controls, but Origin is not a substitute for an authenticated edge gateway, and CORS is not an access-control boundary.
- The application has no checked-in gateway policy demonstrating global/per-route quotas, request-size/time limits, connection limits, abuse controls, or consistent WebSocket throttling.

**Required before production:** define and test gateway-level and application-level limits for HTTP and WebSocket traffic, with per-route/per-Creator controls, bounded payloads/connections, and fail-closed behavior for security-control outages.

### Open deployment verification — TLS termination and public exposure

- The Orchestrator server is created with Node.js `http.createServer`; TLS is not terminated in this process.
- TLS may be terminated by an external ingress, but no production ingress configuration or deployment evidence is included in this branch.
- The `/health` route is served by the same HTTP listener. Its reachability and exposure policy must be explicitly defined.
- The hook endpoint is also routed through this listener and needs a verified production ingress/authenticity policy.

**Required before production:** prove HTTPS-only external access, safe redirect/HSTS policy at the edge, secure WebSocket transport, health endpoint restrictions, and hook signature/replay protections through the deployed topology.

## Controls found in code (not a production-boundary substitute)

- Creator authentication and scoped permissions are applied to Creator HTTP routes.
- WebSocket connections require an access token and re-check token validity for incoming packets.
- Auth Origin allowlisting is configured, with development-only localhost/Codespaces allowances.
- Authentication attempt limiting uses Redis and fails closed if Redis is unavailable.
- Phase 8/9/10 mutation paths include dedicated permission checks, emergency-stop rechecks, and transactional audit protections as covered by the current test suite.

These controls reduce application-level risk but do not prove network isolation or gateway enforcement.

## CI evidence

The audited head `154d67ba51d4951ee66238ff010dd6efe5733233` has a successful GitHub Actions pull-request run: [48936770052](https://github.com/denzumaru9/AIComp/actions/runs/48936770052). The run completed successfully. CI validates the repository's configured build/test workflow; it does not validate deployed ingress, firewall rules, TLS termination, or production network isolation.

## Acceptance decision

**Phase 10 production-boundary acceptance: BLOCKED.**

Do not expose the Orchestrator, PostgreSQL, or Redis directly to the public internet. Do not treat the application-level SessionGateway as the production Security Gateway. Do not claim production readiness based only on passing CI.

Next implementation slice should be a separately reviewable production deployment-boundary design and implementation (HTTPS ingress/Security Gateway, private Orchestrator, private database/cache networking, global rate limits, audit/monitoring policy), followed by integration tests and deployment-level verification. The hosting platform and deployment target must be selected before provider-specific infrastructure can be safely implemented.

PR remains Draft and unmerged. Independent external security review remains a recommended pre-production gate and has not been performed.
