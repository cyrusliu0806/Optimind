#!/usr/bin/env bash
# Optimind V2 dev environment: precise start/stop (V2.1 discipline — no broad pkill).
# Usage:
#   scripts/start_v2_dev.sh start   -> start API(8031) + vite(5173), record PIDs
#   scripts/start_v2_dev.sh stop    -> stop exactly the recorded processes (incl. children)
#   scripts/start_v2_dev.sh status  -> show recorded PIDs and port state
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PID_DIR="${TMPDIR:-/tmp}/optimind-v2"
API_LOG="/tmp/optimind-v2/api.log"
VITE_LOG="/tmp/optimind-v2/vite.log"
VENV_PY="${OPTIMIND_V2_PYTHON:-python3}"

mkdir -p "$PID_DIR"

children_of() { pgrep -P "$1" 2>/dev/null || true; }

do_start() {
  if [ -f "$PID_DIR/api.pid" ] && kill -0 "$(cat "$PID_DIR/api.pid")" 2>/dev/null; then
    echo "API already running (pid $(cat "$PID_DIR/api.pid"))"
  else
    (cd "$ROOT" && PYTHONPATH="$ROOT/src" nohup "$VENV_PY" -m uvicorn optimind.v2.webapi:app \
      --host 127.0.0.1 --port 8031 > "$API_LOG" 2>&1 & echo $! > "$PID_DIR/api.pid")
    echo "API started: pid $(cat "$PID_DIR/api.pid") -> http://127.0.0.1:8031"
  fi
  if [ -f "$PID_DIR/vite.pid" ] && kill -0 "$(cat "$PID_DIR/vite.pid")" 2>/dev/null; then
    echo "vite already running (pid $(cat "$PID_DIR/vite.pid"))"
  else
    (cd "$ROOT/web" && nohup npm run dev > "$VITE_LOG" 2>&1 & echo $! > "$PID_DIR/vite.pid")
    echo "vite started: pid $(cat "$PID_DIR/vite.pid") -> http://127.0.0.1:5173"
  fi
}

do_stop() {
  # record children BEFORE killing parents (npm/vite wrappers spawn descendants)
  for name in api vite; do
    f="$PID_DIR/$name.pid"
    [ -f "$f" ] || { echo "no pid file for $name"; continue; }
    pid="$(cat "$f")"
    kids="$(children_of "$pid")"
    grandkids=""
    for k in $kids; do grandkids="$grandkids $(children_of "$k")"; done
    for p in $grandkids $kids $pid; do
      [ -n "$p" ] && kill "$p" 2>/dev/null && echo "stopped $p ($name tree)"
    done
    rm -f "$f"
  done
}

do_status() {
  for name in api vite; do
    f="$PID_DIR/$name.pid"
    if [ -f "$f" ] && kill -0 "$(cat "$f")" 2>/dev/null; then
      echo "$name: running (pid $(cat "$f"))"
    else
      echo "$name: not running"
    fi
  done
  ss -tln 2>/dev/null | grep -E ':(8031|5173)\b' || echo "ports 8031/5173 free"
}

case "${1:-status}" in
  start) do_start ;;
  stop) do_stop ;;
  status) do_status ;;
  *) echo "usage: $0 {start|stop|status}"; exit 2 ;;
esac
