#!/usr/bin/env bash
# Stop all AIComp development services: dashboard, orchestrator, PostgreSQL, and Redis.
# Usage: bash stop.sh
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

PID_FILE=".aicomp-dev.pid"

is_aicomp_dev_process() {
  local pid="$1"
  local command_line process_cwd
  [[ -r "/proc/$pid/cmdline" && -d "/proc/$pid" ]] || return 1
  command_line="$(ps -p "$pid" -o args= 2>/dev/null || true)"
  process_cwd="$(readlink -f "/proc/$pid/cwd" 2>/dev/null || true)"
  [[ "$process_cwd" == "$ROOT_DIR" && "$command_line" == *pnpm*dev* ]]
}

signal_tree() {
  local signal="$1"
  local parent="$2"
  local child
  if command -v pgrep >/dev/null 2>&1; then
    while IFS= read -r child; do
      [[ -n "$child" ]] && signal_tree "$signal" "$child"
    done < <(pgrep -P "$parent" 2>/dev/null || true)
  fi
  kill "-$signal" "$parent" 2>/dev/null || true
}

if [[ -f "$PID_FILE" ]]; then
  PID="$(cat "$PID_FILE")"
  if [[ "$PID" =~ ^[0-9]+$ ]] && kill -0 "$PID" 2>/dev/null && is_aicomp_dev_process "$PID"; then
    printf '[stop] Menghentikan proses dashboard dan orchestrator (PID %s)...\n' "$PID"
    signal_tree TERM "$PID"
    for _ in $(seq 1 10); do
      kill -0 "$PID" 2>/dev/null || break
      sleep 1
    done
    if kill -0 "$PID" 2>/dev/null; then
      signal_tree KILL "$PID"
    fi
    printf '[stop] Proses development dihentikan.\n'
  else
    printf '[stop] PID tidak aktif atau tidak cocok dengan proses pnpm dev di folder AIComp; proses tersebut tidak disentuh.\n'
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
