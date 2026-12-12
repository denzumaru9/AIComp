#!/usr/bin/env bash
# Stop all AIComp development services: dashboard, orchestrator, PostgreSQL, and Redis.
# Usage: bash stop.sh
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

PID_FILE=".aicomp-dev.pid"

terminate_tree() {
  local parent="$1"
  local child
  if command -v pgrep >/dev/null 2>&1; then
    while IFS= read -r child; do
      [[ -n "$child" ]] && terminate_tree "$child"
    done < <(pgrep -P "$parent" 2>/dev/null || true)
  fi
  kill -TERM "$parent" 2>/dev/null || true
}

if [[ -f "$PID_FILE" ]]; then
  PID="$(cat "$PID_FILE")"
  if [[ "$PID" =~ ^[0-9]+$ ]] && kill -0 "$PID" 2>/dev/null; then
    printf '[stop] Menghentikan proses dashboard dan orchestrator (PID %s)...\n' "$PID"
    terminate_tree "$PID"
    for _ in $(seq 1 10); do
      kill -0 "$PID" 2>/dev/null || break
      sleep 1
    done
    kill -KILL "$PID" 2>/dev/null || true
    printf '[stop] Proses development dihentikan.\n'
  else
    printf '[stop] PID lama/tidak aktif; proses development tidak tercatat berjalan.\n'
  fi
  rm -f "$PID_FILE"
else
  printf '[stop] File PID tidak ditemukan; lanjut menghentikan container database.\n'
fi

command -v docker >/dev/null 2>&1 || {
  printf '[stop] Docker tidak ditemukan; PostgreSQL dan Redis mungkin masih berjalan.\n' >&2
  exit 1
}

printf '[stop] Menghentikan seluruh layanan AIComp di Docker Compose...\n'
docker compose stop

printf '[stop] Selesai. Dashboard, orchestrator, PostgreSQL, dan Redis sudah diminta berhenti.\n'
printf '[stop] Data database tetap tersimpan di Docker volumes.\n'
