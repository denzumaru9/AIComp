#!/usr/bin/env bash
# AIComp local development launcher.
# Run from the repository root with: bash start.sh

set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

log() { printf '\n[start] %s\n' "$*"; }
fail() { printf '\n[start] ERROR: %s\n' "$*" >&2; exit 1; }

is_aicomp_dev_process() {
  local pid="$1"
  local command_line process_cwd
  [[ -r "/proc/$pid/cmdline" && -d "/proc/$pid" ]] || return 1
  command_line="$(ps -p "$pid" -o args= 2>/dev/null || true)"
  process_cwd="$(readlink -f "/proc/$pid/cwd" 2>/dev/null || true)"
  [[ "$process_cwd" == "$ROOT_DIR" && "$command_line" == *pnpm*dev* ]]
}

for pid_file in .aicomp-dev.pid .aicomp-worker.pid; do
  if [[ -f "$pid_file" ]]; then
    EXISTING_PID="$(cat "$pid_file")"
    if [[ "$EXISTING_PID" =~ ^[0-9]+$ ]] && kill -0 "$EXISTING_PID" 2>/dev/null && is_aicomp_dev_process "$EXISTING_PID"; then
      fail "Layanan AIComp tampaknya sudah berjalan (PID $EXISTING_PID). Gunakan bash stop.sh sebelum memulai ulang."
    fi
    rm -f "$pid_file"
  fi
done

command -v docker >/dev/null 2>&1 || fail "Docker tidak ditemukan. Aktifkan Docker/Codespaces."
command -v pnpm >/dev/null 2>&1 || fail "pnpm tidak ditemukan."
command -v node >/dev/null 2>&1 || fail "Node.js tidak ditemukan."

NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
(( NODE_MAJOR >= 22 )) || fail "AIComp membutuhkan Node.js 22 atau lebih baru (terdeteksi: $(node --version))."

log "Memeriksa file environment"
if [[ ! -f .env ]]; then
  [[ -f .env.example ]] || fail "File .env.example tidak ditemukan."
  cp .env.example .env
  log "File .env dibuat dari .env.example. Periksa dan lengkapi AICOMP_AUTH_SECRET sebelum menjalankan ulang."
  exit 1
fi

mkdir -p apps/orchestrator apps/web
if [[ ! -f apps/orchestrator/.env ]]; then
  cp .env apps/orchestrator/.env
  log "Membuat apps/orchestrator/.env dari .env"
fi

ROOT_DATABASE_URL="$(sed -n 's/^DATABASE_URL=//p' .env | head -n 1)"
ORCHESTRATOR_DATABASE_URL="$(sed -n 's/^DATABASE_URL=//p' apps/orchestrator/.env | head -n 1)"
[[ -n "$ROOT_DATABASE_URL" ]] || fail "DATABASE_URL tidak ditemukan di .env."
[[ -n "$ORCHESTRATOR_DATABASE_URL" ]] || fail "DATABASE_URL tidak ditemukan di apps/orchestrator/.env."
[[ "$ROOT_DATABASE_URL" == "$ORCHESTRATOR_DATABASE_URL" ]] || fail "DATABASE_URL di .env dan apps/orchestrator/.env berbeda. Samakan keduanya agar migrasi dan aplikasi memakai database yang sama."
if [[ ! -f apps/web/.env.local ]]; then
  [[ -f apps/web/.env.example ]] || fail "File apps/web/.env.example tidak ditemukan."
  cp apps/web/.env.example apps/web/.env.local
  log "Membuat apps/web/.env.local. Atur NEXT_PUBLIC_ORCHESTRATOR_URL ke URL port 4000 Codespaces jika diperlukan."
fi

ROOT_AUTH_SECRET="$(sed -n 's/^AICOMP_AUTH_SECRET=//p' .env | head -n 1)"
ORCHESTRATOR_AUTH_SECRET="$(sed -n 's/^AICOMP_AUTH_SECRET=//p' apps/orchestrator/.env | head -n 1)"
[[ "$ROOT_AUTH_SECRET" == "$ORCHESTRATOR_AUTH_SECRET" ]] || fail "AICOMP_AUTH_SECRET di .env dan apps/orchestrator/.env berbeda. Samakan keduanya agar autentikasi memakai secret yang sama."
if [[ "${#ORCHESTRATOR_AUTH_SECRET}" -lt 32 ]]; then
  fail "AICOMP_AUTH_SECRET belum diisi dengan secret acak minimal 32 karakter di apps/orchestrator/.env. Jangan gunakan nilai contoh."
fi
log "Menyalakan PostgreSQL dan Redis"
docker compose up -d postgres redis

log "Menunggu PostgreSQL dan Redis siap"
ready=0
for attempt in $(seq 1 40); do
  if docker compose exec -T postgres pg_isready -U rigelhq >/dev/null 2>&1 \
    && docker compose exec -T redis redis-cli ping 2>/dev/null | grep -q PONG; then
    ready=1
    break
  fi
  sleep 2
done
(( ready == 1 )) || fail "PostgreSQL/Redis belum siap. Periksa dengan: docker compose ps"

if [[ ! -d node_modules/.pnpm ]]; then
  log "Menginstal dependensi workspace"
  pnpm install --frozen-lockfile
fi

log "Memvalidasi konfigurasi dan menyiapkan Prisma"
pnpm --filter @aicomp/orchestrator exec prisma validate
pnpm db:generate
pnpm db:migrate

log "Menjalankan layanan AIComp"
log "Dashboard: http://localhost:3000 | Orchestrator: http://localhost:4000"

DEV_PID=""
WORKER_PID=""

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

cleanup() {
  log "Menghentikan proses development..."
  if [[ -n "$DEV_PID" ]]; then
    terminate_tree "$DEV_PID"
    wait "$DEV_PID" 2>/dev/null || true
  fi
  if [[ -n "$WORKER_PID" ]]; then
    terminate_tree "$WORKER_PID"
    wait "$WORKER_PID" 2>/dev/null || true
  fi
  rm -f .aicomp-dev.pid .aicomp-worker.pid
}
trap cleanup EXIT INT TERM

if grep -Fxq 'AICOMP_BACKGROUND_WORKER_ENABLED=false' apps/orchestrator/.env; then
  log "Embedded worker dinonaktifkan; menjalankan worker terpisah"
  pnpm --filter @aicomp/orchestrator dev:worker &
  WORKER_PID=$!
  printf '%s\n' "$WORKER_PID" > .aicomp-worker.pid
fi

pnpm dev &
DEV_PID=$!
printf '%s\n' "$DEV_PID" > .aicomp-dev.pid
log "PID proses dicatat; gunakan bash stop.sh untuk menghentikan semua layanan."
wait "$DEV_PID"
 apps/orchestrator/.env; then
  fail "AICOMP_AUTH_SECRET belum diisi dengan secret acak minimal 32 karakter di apps/orchestrator/.env. Jangan gunakan nilai contoh."
fi

log "Menyalakan PostgreSQL dan Redis"
docker compose up -d postgres redis

log "Menunggu PostgreSQL dan Redis siap"
ready=0
for attempt in $(seq 1 40); do
  if docker compose exec -T postgres pg_isready -U rigelhq >/dev/null 2>&1 \
    && docker compose exec -T redis redis-cli ping 2>/dev/null | grep -q PONG; then
    ready=1
    break
  fi
  sleep 2
done
(( ready == 1 )) || fail "PostgreSQL/Redis belum siap. Periksa dengan: docker compose ps"

if [[ ! -d node_modules/.pnpm ]]; then
  log "Menginstal dependensi workspace"
  pnpm install --frozen-lockfile
fi

log "Memvalidasi konfigurasi dan menyiapkan Prisma"
pnpm --filter @aicomp/orchestrator exec prisma validate
pnpm db:generate
pnpm db:migrate

log "Menjalankan layanan AIComp"
log "Dashboard: http://localhost:3000 | Orchestrator: http://localhost:4000"

DEV_PID=""
WORKER_PID=""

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

cleanup() {
  log "Menghentikan proses development..."
  if [[ -n "$DEV_PID" ]]; then
    terminate_tree "$DEV_PID"
    wait "$DEV_PID" 2>/dev/null || true
  fi
  if [[ -n "$WORKER_PID" ]]; then
    terminate_tree "$WORKER_PID"
    wait "$WORKER_PID" 2>/dev/null || true
  fi
  rm -f .aicomp-dev.pid .aicomp-worker.pid
}
trap cleanup EXIT INT TERM

if grep -Eq '^AICOMP_BACKGROUND_WORKER_ENABLED=false$' .env; then
  log "Embedded worker dinonaktifkan; menjalankan worker terpisah"
  pnpm --filter @aicomp/orchestrator dev:worker &
  WORKER_PID=$!
  printf '%s\n' "$WORKER_PID" > .aicomp-worker.pid
fi

pnpm dev &
DEV_PID=$!
printf '%s\n' "$DEV_PID" > .aicomp-dev.pid
log "PID proses dicatat; gunakan bash stop.sh untuk menghentikan semua layanan."
wait "$DEV_PID"
 apps/orchestrator/.env; then
  log "Embedded worker dinonaktifkan; menjalankan worker terpisah"
  pnpm --filter @aicomp/orchestrator dev:worker &
  WORKER_PID=$!
  printf '%s\n' "$WORKER_PID" > .aicomp-worker.pid
fi

pnpm dev &
DEV_PID=$!
printf '%s\n' "$DEV_PID" > .aicomp-dev.pid
log "PID proses dicatat; gunakan bash stop.sh untuk menghentikan semua layanan."
wait "$DEV_PID"
 apps/orchestrator/.env; then
  fail "AICOMP_AUTH_SECRET belum diisi dengan secret acak minimal 32 karakter di apps/orchestrator/.env. Jangan gunakan nilai contoh."
fi

log "Menyalakan PostgreSQL dan Redis"
docker compose up -d postgres redis

log "Menunggu PostgreSQL dan Redis siap"
ready=0
for attempt in $(seq 1 40); do
  if docker compose exec -T postgres pg_isready -U rigelhq >/dev/null 2>&1 \
    && docker compose exec -T redis redis-cli ping 2>/dev/null | grep -q PONG; then
    ready=1
    break
  fi
  sleep 2
done
(( ready == 1 )) || fail "PostgreSQL/Redis belum siap. Periksa dengan: docker compose ps"

if [[ ! -d node_modules/.pnpm ]]; then
  log "Menginstal dependensi workspace"
  pnpm install --frozen-lockfile
fi

log "Memvalidasi konfigurasi dan menyiapkan Prisma"
pnpm --filter @aicomp/orchestrator exec prisma validate
pnpm db:generate
pnpm db:migrate

log "Menjalankan layanan AIComp"
log "Dashboard: http://localhost:3000 | Orchestrator: http://localhost:4000"

DEV_PID=""
WORKER_PID=""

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

cleanup() {
  log "Menghentikan proses development..."
  if [[ -n "$DEV_PID" ]]; then
    terminate_tree "$DEV_PID"
    wait "$DEV_PID" 2>/dev/null || true
  fi
  if [[ -n "$WORKER_PID" ]]; then
    terminate_tree "$WORKER_PID"
    wait "$WORKER_PID" 2>/dev/null || true
  fi
  rm -f .aicomp-dev.pid .aicomp-worker.pid
}
trap cleanup EXIT INT TERM

if grep -Eq '^AICOMP_BACKGROUND_WORKER_ENABLED=false$' .env; then
  log "Embedded worker dinonaktifkan; menjalankan worker terpisah"
  pnpm --filter @aicomp/orchestrator dev:worker &
  WORKER_PID=$!
  printf '%s\n' "$WORKER_PID" > .aicomp-worker.pid
fi

pnpm dev &
DEV_PID=$!
printf '%s\n' "$DEV_PID" > .aicomp-dev.pid
log "PID proses dicatat; gunakan bash stop.sh untuk menghentikan semua layanan."
wait "$DEV_PID"
 apps/orchestrator/.env; then
  fail "AICOMP_AUTH_SECRET belum diisi dengan secret acak minimal 32 karakter di apps/orchestrator/.env. Jangan gunakan nilai contoh."
fi

log "Menyalakan PostgreSQL dan Redis"
docker compose up -d postgres redis

log "Menunggu PostgreSQL dan Redis siap"
ready=0
for attempt in $(seq 1 40); do
  if docker compose exec -T postgres pg_isready -U rigelhq >/dev/null 2>&1 \
    && docker compose exec -T redis redis-cli ping 2>/dev/null | grep -q PONG; then
    ready=1
    break
  fi
  sleep 2
done
(( ready == 1 )) || fail "PostgreSQL/Redis belum siap. Periksa dengan: docker compose ps"

if [[ ! -d node_modules/.pnpm ]]; then
  log "Menginstal dependensi workspace"
  pnpm install --frozen-lockfile
fi

log "Memvalidasi konfigurasi dan menyiapkan Prisma"
pnpm --filter @aicomp/orchestrator exec prisma validate
pnpm db:generate
pnpm db:migrate

log "Menjalankan layanan AIComp"
log "Dashboard: http://localhost:3000 | Orchestrator: http://localhost:4000"

DEV_PID=""
WORKER_PID=""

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

cleanup() {
  log "Menghentikan proses development..."
  if [[ -n "$DEV_PID" ]]; then
    terminate_tree "$DEV_PID"
    wait "$DEV_PID" 2>/dev/null || true
  fi
  if [[ -n "$WORKER_PID" ]]; then
    terminate_tree "$WORKER_PID"
    wait "$WORKER_PID" 2>/dev/null || true
  fi
  rm -f .aicomp-dev.pid .aicomp-worker.pid
}
trap cleanup EXIT INT TERM

if grep -Eq '^AICOMP_BACKGROUND_WORKER_ENABLED=false
  log "Embedded worker dinonaktifkan; menjalankan worker terpisah"
  pnpm --filter @aicomp/orchestrator dev:worker &
  WORKER_PID=$!
  printf '%s\n' "$WORKER_PID" > .aicomp-worker.pid
fi

pnpm dev &
DEV_PID=$!
printf '%s\n' "$DEV_PID" > .aicomp-dev.pid
log "PID proses dicatat; gunakan bash stop.sh untuk menghentikan semua layanan."
wait "$DEV_PID"
 apps/orchestrator/.env; then
  fail "AICOMP_AUTH_SECRET belum diisi dengan secret acak minimal 32 karakter di apps/orchestrator/.env. Jangan gunakan nilai contoh."
fi

log "Menyalakan PostgreSQL dan Redis"
docker compose up -d postgres redis

log "Menunggu PostgreSQL dan Redis siap"
ready=0
for attempt in $(seq 1 40); do
  if docker compose exec -T postgres pg_isready -U rigelhq >/dev/null 2>&1 \
    && docker compose exec -T redis redis-cli ping 2>/dev/null | grep -q PONG; then
    ready=1
    break
  fi
  sleep 2
done
(( ready == 1 )) || fail "PostgreSQL/Redis belum siap. Periksa dengan: docker compose ps"

if [[ ! -d node_modules/.pnpm ]]; then
  log "Menginstal dependensi workspace"
  pnpm install --frozen-lockfile
fi

log "Memvalidasi konfigurasi dan menyiapkan Prisma"
pnpm --filter @aicomp/orchestrator exec prisma validate
pnpm db:generate
pnpm db:migrate

log "Menjalankan layanan AIComp"
log "Dashboard: http://localhost:3000 | Orchestrator: http://localhost:4000"

DEV_PID=""
WORKER_PID=""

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

cleanup() {
  log "Menghentikan proses development..."
  if [[ -n "$DEV_PID" ]]; then
    terminate_tree "$DEV_PID"
    wait "$DEV_PID" 2>/dev/null || true
  fi
  if [[ -n "$WORKER_PID" ]]; then
    terminate_tree "$WORKER_PID"
    wait "$WORKER_PID" 2>/dev/null || true
  fi
  rm -f .aicomp-dev.pid .aicomp-worker.pid
}
trap cleanup EXIT INT TERM

if grep -Eq '^AICOMP_BACKGROUND_WORKER_ENABLED=false$' .env; then
  log "Embedded worker dinonaktifkan; menjalankan worker terpisah"
  pnpm --filter @aicomp/orchestrator dev:worker &
  WORKER_PID=$!
  printf '%s\n' "$WORKER_PID" > .aicomp-worker.pid
fi

pnpm dev &
DEV_PID=$!
printf '%s\n' "$DEV_PID" > .aicomp-dev.pid
log "PID proses dicatat; gunakan bash stop.sh untuk menghentikan semua layanan."
wait "$DEV_PID"
 apps/orchestrator/.env; then
  log "Embedded worker dinonaktifkan; menjalankan worker terpisah"
  pnpm --filter @aicomp/orchestrator dev:worker &
  WORKER_PID=$!
  printf '%s\n' "$WORKER_PID" > .aicomp-worker.pid
fi

pnpm dev &
DEV_PID=$!
printf '%s\n' "$DEV_PID" > .aicomp-dev.pid
log "PID proses dicatat; gunakan bash stop.sh untuk menghentikan semua layanan."
wait "$DEV_PID"
 apps/orchestrator/.env; then
  fail "AICOMP_AUTH_SECRET belum diisi dengan secret acak minimal 32 karakter di apps/orchestrator/.env. Jangan gunakan nilai contoh."
fi

log "Menyalakan PostgreSQL dan Redis"
docker compose up -d postgres redis

log "Menunggu PostgreSQL dan Redis siap"
ready=0
for attempt in $(seq 1 40); do
  if docker compose exec -T postgres pg_isready -U rigelhq >/dev/null 2>&1 \
    && docker compose exec -T redis redis-cli ping 2>/dev/null | grep -q PONG; then
    ready=1
    break
  fi
  sleep 2
done
(( ready == 1 )) || fail "PostgreSQL/Redis belum siap. Periksa dengan: docker compose ps"

if [[ ! -d node_modules/.pnpm ]]; then
  log "Menginstal dependensi workspace"
  pnpm install --frozen-lockfile
fi

log "Memvalidasi konfigurasi dan menyiapkan Prisma"
pnpm --filter @aicomp/orchestrator exec prisma validate
pnpm db:generate
pnpm db:migrate

log "Menjalankan layanan AIComp"
log "Dashboard: http://localhost:3000 | Orchestrator: http://localhost:4000"

DEV_PID=""
WORKER_PID=""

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

cleanup() {
  log "Menghentikan proses development..."
  if [[ -n "$DEV_PID" ]]; then
    terminate_tree "$DEV_PID"
    wait "$DEV_PID" 2>/dev/null || true
  fi
  if [[ -n "$WORKER_PID" ]]; then
    terminate_tree "$WORKER_PID"
    wait "$WORKER_PID" 2>/dev/null || true
  fi
  rm -f .aicomp-dev.pid .aicomp-worker.pid
}
trap cleanup EXIT INT TERM

if grep -Eq '^AICOMP_BACKGROUND_WORKER_ENABLED=false$' .env; then
  log "Embedded worker dinonaktifkan; menjalankan worker terpisah"
  pnpm --filter @aicomp/orchestrator dev:worker &
  WORKER_PID=$!
  printf '%s\n' "$WORKER_PID" > .aicomp-worker.pid
fi

pnpm dev &
DEV_PID=$!
printf '%s\n' "$DEV_PID" > .aicomp-dev.pid
log "PID proses dicatat; gunakan bash stop.sh untuk menghentikan semua layanan."
wait "$DEV_PID"
