#!/bin/bash
set -euo pipefail

readonly APP_DIR="/opt/clipboard-online"
readonly NODE_BIN="/root/.nvm/versions/node/v26.15.0/bin"
readonly LOCK_FILE="/run/clipboard-deploy.lock"

export PATH="$NODE_BIN:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "Another deployment is already running." >&2
  exit 1
fi

echo "Deploying $(date -u +%Y-%m-%dT%H:%M:%SZ)"

git -C "$APP_DIR" fetch --prune origin main
git -C "$APP_DIR" reset --hard origin/main

(
  cd "$APP_DIR"
  pnpm install --frozen-lockfile
)

systemctl restart clipboard-online.service

for attempt in 1 2 3 4 5; do
  if curl --fail --silent --show-error \
    --max-time 5 \
    "http://127.0.0.1:3000/api/health" >/dev/null; then
    echo "Deployment healthy."
    exit 0
  fi

  sleep 2
done

echo "Health check failed; recent service logs follow." >&2
journalctl -u clipboard-online.service -n 40 --no-pager >&2
exit 1
