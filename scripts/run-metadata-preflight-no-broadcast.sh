#!/usr/bin/env bash
set -euo pipefail

# The server dry-run gate rejects live-shaped requests before metadata checks.
# This process tests those checks with an unreachable loopback RPC, no uploader,
# no Jito, no funded wallet, and no production credentials.
export DRY_RUN=false
export JITO_ENABLED=false
export RPC_URL=http://127.0.0.1:59999
export PINATA_JWT=''
export SESSION_AUTH_SECRET=playwright-local-only-session-auth-secret-2026
export SESSION_ENCRYPTION_KEY=0000000000000000000000000000000000000000000000000000000000000001
export SESSION_DIR=/tmp/relaunch-preflight-sessions
export NEXT_TELEMETRY_DISABLED=1

./node_modules/.bin/next dev --hostname 127.0.0.1 --port 3101 > /tmp/relaunch-preflight-next.log 2>&1 &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' EXIT

ready=0
for _ in $(seq 1 30); do
  if curl --silent --max-time 2 --output /dev/null http://127.0.0.1:3101/api/sessions; then
    ready=1
    break
  fi
  sleep 1
done
if [ "$ready" -ne 1 ]; then
  cat /tmp/relaunch-preflight-next.log
  exit 1
fi

TEST_BASE_URL=http://127.0.0.1:3101 ./node_modules/.bin/playwright test \
  tests/integration/spl-metadata-preflight.test.ts \
  --project=api --workers=1 --reporter=line
