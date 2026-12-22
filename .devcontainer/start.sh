#!/usr/bin/env bash
# Start the app in the background each time the container starts. Log: server.log
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${PORT:-8787}"
up() { curl -fs -m 3 "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; }

if ! up; then
  npm run data >server.log 2>&1 || echo "Could not refresh the timetable; using the previous copy." >>server.log
  # setsid: keep running after the start-up command's shell exits
  setsid nohup npm start >>server.log 2>&1 </dev/null &
  for _ in $(seq 60); do up && break; sleep 2; done
fi
up || { echo "The app did not start. See server.log:"; tail -20 server.log; exit 1; }

if [ -n "${CODESPACE_NAME:-}" ]; then
  echo "Open on your phone (signed in to GitHub): https://$CODESPACE_NAME-$PORT.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}/"
else
  echo "Running at http://127.0.0.1:$PORT/"
fi
