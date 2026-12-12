# AIComp Production Security-Boundary Design (Provider-Neutral)

**Status:** Design baseline only — not deployed and not a production approval.
**Applies to:** Phase 10 and all subsequent services.
**Date:** 2026-12-12

## 1. Security objectives

1. The only public application entry point is an HTTPS Security Gateway.
2. The Orchestrator is reachable only on a private application network.
3. PostgreSQL and Redis are reachable only from explicitly authorized internal services.
4. HTTP and WebSocket traffic receive consistent authentication, authorization, abuse controls, and audit treatment.
5. A failure in authentication, authorization, rate limiting, or audit persistence fails closed for protected operations.
6. Deployment configuration never exposes development secrets, database ports, Redis ports, or direct Orchestrator ports publicly.

## 2. Logical topology

```text
Internet
   |
   | HTTPS :443 only
   v
Public Edge / Security Gateway
   |-- TLS termination and HTTPS redirect
   |-- request size, timeout, connection and rate limits
   |-- trusted forwarded-header normalization
   |-- route allowlist and security headers
   |-- WebSocket upgrade policy and limits
   |
   | private application network only
   v
AIComp Orchestrator
   |-- application authentication and Creator authorization
   |-- session/token revocation checks
   |-- per-Creator and per-route quotas
   |-- transactional audit for protected mutations
   |
   +------ private data network ------+
   |                                  |
   v                                  v
PostgreSQL                           Redis
(no public port)                     (no public port)
```

The dashboard is served over HTTPS. Browser API and Socket.IO/WebSocket requests use the public gateway origin. The gateway proxies only the explicitly required routes to the private Orchestrator. The Orchestrator must not have a public load-balancer address or public host-port mapping.

## 3. Network-zone requirements

### Public edge
- Expose TCP 443 only; expose TCP 80 only if it performs a redirect to HTTPS.
- Do not expose Orchestrator, PostgreSQL, or Redis ports.
- Normalize and overwrite forwarded headers; never trust client-supplied forwarded identity headers.
- Apply TLS policy, HSTS after HTTPS deployment is verified, request body limits, header limits, connection/time limits, and route-specific throttles.
- Support WebSocket upgrades only for the expected Socket.IO path and enforce connection/handshake limits.
- Restrict health checks to an internal monitor or a minimal non-sensitive public liveness endpoint.

### Private application network
- Orchestrator has no public IP and no public port publication.
- Bind to a container/private interface; firewall/service policy permits ingress only from the gateway and explicitly authorized internal monitoring.
- Trust proxy metadata only from known gateway addresses. Do not derive client identity from arbitrary X-Forwarded-For headers.
- Keep hook endpoints separately authenticated with signature verification, timestamp tolerance, and replay protection before enabling external delivery.

### Private data network
- PostgreSQL and Redis have no public IP and no host-published ports.
- Only Orchestrator (and tightly controlled migration/operations jobs) may connect.
- Use strong unique secrets from the deployment secret manager; never use development defaults.
- Restrict database roles to least privilege. Separate migration credentials from runtime credentials where practical.
- Enable backups, restoration tests, retention policy, and encrypted transport where supported by the hosting platform.

## 4. HTTP and WebSocket control requirements

- Authenticate every protected request and authorize the Creator, resource, and action at the service boundary.
- Enforce per-IP limits at the edge and per-Creator/per-route limits in the application. Authentication limits remain separate.
- Use atomic Redis counters or another shared limiter; never rely on process-local counters in multi-instance production.
- Define explicit limits for request body bytes, header bytes, URL length, concurrent requests, WebSocket connections per IP/Creator, message size, and message frequency.
- Return 429 with a bounded Retry-After value for rate-limit denials. Fail closed for protected writes if the limiter is unavailable.
- Re-check revocation, permission, and emergency-stop state for sensitive operations at the persistence transaction boundary.
- Validate WebSocket origin, authentication, ownership, authorization, payload schema, and per-message quotas. CORS alone is not an access-control boundary.
- Health and metrics endpoints must not expose secrets, tokens, environment variables, database details, or internal topology.

## 5. Audit and monitoring requirements

- Protected mutations must write audit events in the same database transaction as the mutation where feasible.
- Audit-write failure must abort the protected mutation.
- Record authentication denials, permission denials, emergency-stop activations, rate-limit events, administrative changes, hook verification failures, and deployment/security configuration changes.
- Do not log passwords, access/refresh tokens, API keys, session cookies, full sensitive payloads, or secret-bearing headers.
- Define retention, access control, backup, alerting, and tamper-resistance requirements before production.
- Monitor gateway 4xx/5xx, rate-limit events, WebSocket connection churn, Orchestrator health, DB/Redis health, and audit-write failures.

## 6. Deployment and release gates

A production deployment is blocked until all of the following are evidenced for the selected hosting target:

- HTTPS gateway configuration and certificate lifecycle are active.
- Direct public access to Orchestrator, PostgreSQL, and Redis is impossible (verified from outside the private network).
- Gateway-to-Orchestrator routing and WebSocket upgrade behavior are tested.
- Trusted proxy/header handling is tested against spoofed client headers.
- HTTP and WebSocket rate limits are tested across multiple application instances.
- Request-size, timeout, connection, and payload limits are tested.
- Database and Redis network policies and least-privilege credentials are verified.
- Health, hooks, logs, metrics, backups, and restoration behavior are reviewed.
- CI passes on the exact integrated commit.
- Independent security review and deployment-boundary review are completed.
- Explicit Creator authorization is obtained before production deployment.

## 7. Repository-specific next implementation steps

1. Select the hosting platform and deployment target.
2. Add provider-specific gateway/ingress and private-network configuration in a separate reviewable PR.
3. Add a configurable Orchestrator bind host and safe production startup validation; reject unsafe production configurations.
4. Remove database/cache host port publication from production manifests; keep development compose isolated and clearly labeled.
5. Add shared HTTP and WebSocket rate limiting, payload and connection caps, and tests.
6. Add deployment smoke tests proving only the gateway is publicly reachable.
7. Update the Phase 10 audit with evidence and close each blocker individually.

## 8. Current status

This document is a provider-neutral architecture baseline. No gateway, network policy, TLS endpoint, production secret manager, or production environment has been created by this document. Phase 10 remains blocked for production pending implementation and verification. All PRs remain Draft until explicitly accepted; no merge or deployment is authorized by this design.
