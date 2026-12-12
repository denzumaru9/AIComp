#!/usr/bin/env bash
# Stop AIComp development processes started by start.sh.
# Usage: bash stop.sh [--all]
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

PID_FILE=".aicomp-dev.pid"
STOP_ALL=false
if [[ "${1:-}" == "--all" ]]; then
  STOP_ALL=true
elif [[ $# -gt 0 ]]; then
  printf 'Penggunaan: bash stop.sh [--all]\n' >&2
  exit 2
fi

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
    printf '[stop] Menghentikan proses AIComp (PID %s)...\n' "$PID"
    terminate_tree "$PID"
    for _ in $(seq 1 10); do
      kill -0 "$PID" 2>/dev/null || break
      sleep 1
    done
    kill -KILL "$PID" 2>/dev/null || true
    printf '[stop] Proses development dihentikan.\n'
  else
    printf '[stop] PID lama/tidak aktif; tidak ada proses development yang tercatat berjalan.\n'
  fi
  rm -f "$PID_FILE"
else
  printf '[stop] File PID tidak ditemukan. Tidak ada proses start.sh yang tercatat.\n'
fi

if [[ "$STOP_ALL" == true ]]; then
  command -v docker >/dev/null 2>&1 || {
    printf '[stop] Docker tidak ditemukan; database tidak dapat dihentikan.\n' >&2
    exit 1
  }
  printf '[stop] Menghentikan container PostgreSQL dan Redis...\n'
  docker compose stop postgres redis
  printf '[stop] PostgreSQL dan Redis juga dihentikan.\n'
else
  printf '[stop] PostgreSQL dan Redis tetap berjalan. Gunakan bash stop.sh --all untuk menghentikannya juga.\n'
fi
