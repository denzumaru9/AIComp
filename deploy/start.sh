#!/usr/bin/env bash
set -Eeuo pipefail

# Apply checked-in Prisma migrations using the configured PostgreSQL URL.
pnpm --filter @aicomp/orchestrator exec prisma migrate deploy

node /app/apps/orchestrator/dist/index.js &
ORCHESTRATOR_PID=$!

pnpm --filter @aicomp/web exec next start --hostname 127.0.0.1 --port 3000 &
WEB_PID=$!

caddy run --config /etc/caddy/Caddyfile --adapter caddyfile &
CADDY_PID=$!

cleanup() {
  kill "$CADDY_PID" "$WEB_PID" "$ORCHESTRATOR_PID" 2>/dev/null || true
  wait "$CADDY_PID" "$WEB_PID" "$ORCHESTRATOR_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

set +e
wait -n "$CADDY_PID" "$WEB_PID" "$ORCHESTRATOR_PID"
status=$?
set -e
exit "$status"
