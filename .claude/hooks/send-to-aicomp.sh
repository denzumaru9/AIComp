#!/bin/bash
# Forward Claude Code hook events to AIComp. Hook delivery must never block Claude.
INPUT=$(cat)
if [ -z "${AICOMP_HOOK_SECRET:-}" ]; then
  exit 0
fi

PORT="${AICOMP_ORCHESTRATOR_PORT:-4000}"
if ! [[ "$PORT" =~ ^[0-9]{1,5}$ ]] || [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then
  exit 0
fi

curl --silent --show-error --max-time 3 \
  --request POST "http://127.0.0.1:${PORT}/hooks/event" \
  --header 'Content-Type: application/json' \
  --header "Authorization: Bearer ${AICOMP_HOOK_SECRET}" \
  --data-binary "$INPUT" \
  >/dev/null 2>&1 || true
exit 0
