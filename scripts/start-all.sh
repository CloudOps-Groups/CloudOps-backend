#!/usr/bin/env bash
# Start all 3 CloudOps services locally, stream every log line, health-check them.
# Run from anywhere: CloudOps-backend/scripts/start-all.sh [--install]
# Expects CloudOps-frontend, CloudOps-backend and CloudOps-ai-server side by side
# (override parent folder with CLOUDOPS_ROOT=/path/to/CloudOps).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="${CLOUDOPS_ROOT:-$(cd "$SCRIPT_DIR/../.." && pwd)}"
LOG_DIR="$ROOT/.logs"
VENV="$ROOT/.venv"
mkdir -p "$LOG_DIR"

log() { printf '[%s] %s\n' "$(date +%H:%M:%S)" "$*"; }
die() { log "ERROR: $*"; exit 1; }

INSTALL=0
for arg in "$@"; do
  case "$arg" in
    --install|-i) INSTALL=1 ;;
  esac
done

log "ROOT=$ROOT"
log "LOG_DIR=$LOG_DIR"
log "INSTALL=$INSTALL"

for dir in CloudOps-frontend CloudOps-backend CloudOps-ai-server; do
  [ -d "$ROOT/$dir" ] || die "Missing $ROOT/$dir (set CLOUDOPS_ROOT if repos live elsewhere)"
done
for dir in CloudOps-frontend CloudOps-backend; do
  if [ ! -s "$ROOT/$dir/.env" ]; then
    log "WARNING: $dir/.env is empty or missing — copy $dir/.env.example and fill real values"
  fi
done

# Next.js 16 requires Node >= 20.9
if [ -x "$HOME/.local/opt/node/bin/node" ]; then
  export PATH="$HOME/.local/opt/node/bin:$PATH"
fi
command -v node >/dev/null 2>&1 || die "Node.js >=20.9 not found"
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
log "Using node $(node -v) at $(command -v node)"
[ "$NODE_MAJOR" -ge 20 ] || die "Node >=20.9 required (found $(node -v))"

if [ "$INSTALL" = 1 ]; then
  log "STEP: install frontend deps: cd CloudOps-frontend && npm ci"
  (cd "$ROOT/CloudOps-frontend" && npm ci)
  log "STEP: install backend deps: cd CloudOps-backend && npm ci"
  (cd "$ROOT/CloudOps-backend" && npm ci)
  log "STEP: create venv at $VENV"
  [ -d "$VENV" ] || python3 -m venv "$VENV"
  log "STEP: install ai-server deps: pip install -r requirements.txt"
  "$VENV/bin/pip" install -r "$ROOT/CloudOps-ai-server/requirements.txt"
  log "STEP: install done"
fi

PIDS=()
TAIL_PIDS=()
CLEANED=0
kill_ports() {
  if command -v fuser >/dev/null 2>&1; then
    for port in 8000 8080 3000; do fuser -k -n tcp "$port" 2>/dev/null || true; done
  fi
}
cleanup() {
  [ "$CLEANED" -eq 0 ] || return 0
  CLEANED=1
  log "STOPPING all services..."
  for pid in "${TAIL_PIDS[@]:-}"; do kill "$pid" 2>/dev/null || true; done
  for pid in "${PIDS[@]:-}"; do
    kill -- -"$pid" 2>/dev/null || kill "$pid" 2>/dev/null || true
  done
  kill_ports
  wait 2>/dev/null || true
  log "Stopped."
}
trap cleanup EXIT INT TERM

free_port() {
  local name="$1" port="$2" pids
  command -v fuser >/dev/null 2>&1 || return 0
  pids="$(fuser -n tcp "$port" 2>/dev/null | tr -s ' ' || true)"
  if [ -n "$pids" ]; then
    log "PORT $port ($name) busy by PID(s) $pids — stopping them"
    fuser -k -n tcp "$port" 2>/dev/null || true
    sleep 1
  fi
}

run_service() {
  local name="$1" dir="$2" port="$3"; shift 3
  local logfile="$LOG_DIR/$name.log"
  free_port "$name" "$port"
  log "START $name (port $port) in $dir: $*"
  : > "$logfile"
  ( cd "$dir" && setsid "$@" ) >>"$logfile" 2>&1 &
  PIDS+=($!)
  tail -n 0 -f "$logfile" | stdbuf -oL sed -u "s/^/[$name] /" &
  TAIL_PIDS+=($!)
}

run_service ai-server "$ROOT/CloudOps-ai-server" 8000 "$VENV/bin/uvicorn" app.main:app --host 127.0.0.1 --port 8000
run_service backend   "$ROOT/CloudOps-backend"   8080 npm run dev
run_service frontend  "$ROOT/CloudOps-frontend"  3000 npm run dev

wait_healthy() {
  local name="$1" url="$2" i
  for i in $(seq 1 60); do
    log "HEALTH-CHECK $name attempt $i/60: GET $url"
    if curl -fsS "$url" >/dev/null 2>&1; then
      log "OK $name -> $url"
      return 0
    fi
    sleep 2
  done
  log "FAILED $name -> $url (see $LOG_DIR/$name.log)"
  return 1
}

wait_healthy ai-server http://127.0.0.1:8000/health
wait_healthy backend  http://127.0.0.1:8080/health
wait_healthy frontend http://127.0.0.1:3000

log "ALL 3 SERVICES RUNNING — press Ctrl+C to stop"
wait
