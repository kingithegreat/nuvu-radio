#!/usr/bin/env bash
# NR-12: build + start the app against a running LOCAL Supabase stack, then run scripts/e2e-supabase.mjs.
# Used by CI (job "supabase e2e") and locally. Reads keys from `supabase status -o env`; never echoes them.
# The local stack's keys are the CLI's public development defaults, not production secrets.
set -euo pipefail
cd "$(dirname "$0")/.."
SUPABASE_BIN="${SUPABASE_BIN:-supabase}"
ENV_FILE="$(mktemp)"
trap 'rm -f "$ENV_FILE"; [ -n "${SERVER_PID:-}" ] && kill "$SERVER_PID" 2>/dev/null || true' EXIT
"$SUPABASE_BIN" status -o env > "$ENV_FILE" 2>/dev/null
set -a; . "$ENV_FILE"; set +a
export SB_URL="$API_URL" SB_ANON="$ANON_KEY" DB_URL="$DB_URL" MAILPIT="${MAILPIT_URL:-${INBUCKET_URL:-}}"
SERVICE_KEY="$SERVICE_ROLE_KEY"
unset SERVICE_ROLE_KEY SECRET_KEY JWT_SECRET
PORT="${PORT:-3000}"
APP_ENV=(NEXT_PUBLIC_SUPABASE_URL="$SB_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$SB_ANON" NEXT_PUBLIC_GOOGLE_AUTH=on)
if [ "${SKIP_BUILD:-0}" != "1" ]; then
  rm -rf .next
  env "${APP_ENV[@]}" npx next build > "${BUILD_LOG:-/tmp/nuvu-sb-build.log}" 2>&1 || { tail -50 "${BUILD_LOG:-/tmp/nuvu-sb-build.log}"; exit 1; }
fi
env "${APP_ENV[@]}" npx next start -p "$PORT" > "${SERVER_LOG:-/tmp/nuvu-sb-server.log}" 2>&1 &
SERVER_PID=$!
for _ in $(seq 1 60); do curl -sf "http://localhost:$PORT/api/now-playing" >/dev/null && break; sleep 1; done
SUPABASE_SERVICE_ROLE_KEY="$SERVICE_KEY" BASE="http://localhost:$PORT" node scripts/e2e-supabase.mjs
