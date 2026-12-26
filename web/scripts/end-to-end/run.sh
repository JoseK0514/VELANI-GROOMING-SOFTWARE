#!/usr/bin/env bash
# Runs the web app against the real server on this machine and walks a visit
# from sign-in to ready in a browser.
#
# It needs PostgreSQL on localhost with a superuser (MIGRATION_DATABASE_URL,
# by default postgres:postgres), both apps built (`npm run build` in backend
# and in web) and Playwright with Chromium. It makes a database named
# velani_e2e, and drops the one from the last run first. E2E_DATABASE, API_PORT
# and WEB_PORT let two runs go on at the same time.
#
# RUN is a command to run against the server alone, in place of the browser's
# walks. The iPhone's check uses it: ios/scripts/live-server/run.sh.
#
# Every password and secret below is made up for this run and opens nothing
# outside this machine. No email leaves it: the stand-in keeps the last
# one in a file.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
web="$(cd "$here/../.." && pwd)"
backend="$(cd "$web/../backend" && pwd)"
work="$(mktemp -d)"
owner="${MIGRATION_DATABASE_URL:-postgres://postgres:postgres@localhost:5432/postgres}"
name="${E2E_DATABASE:-velani_e2e}"
database="${owner%/*}/$name"
api_port="${API_PORT:-3200}"
web_port="${WEB_PORT:-3101}"
files_port="${FILES_PORT:-$((web_port + 200))}"
shared="made-up-for-this-run-only-0123456789"

psql "$owner" -q -c "drop database if exists $name" -c "create database $name"
# The same preparation the server's own tests use: the tables, then the two sign-in roles.
(cd "$backend" && MIGRATION_DATABASE_URL="$database" npx tsx -e "import('./tests/global-setup.ts').then((m) => m.default())")

set -m
stop() {
  for pid in "${files_pid:-}" "${api_pid:-}" "${web_pid:-}"; do
    [ -z "$pid" ] || kill -- -"$pid" 2>/dev/null || true
  done
}
trap stop EXIT

node "$here/fileStandIn.mjs" "$files_port" "http://localhost:$web_port" > "$work/files.log" 2>&1 &
files_pid=$!
(cd "$backend" && exec env \
  DATABASE_URL="postgres://velani_app:velani_app@localhost:5432/$name" \
  AUTH_DATABASE_URL="postgres://velani_auth:velani_auth@localhost:5432/$name" \
  AUTH_SECRET="$shared" WEB_PROXY_SECRET="$shared" \
  RESEND_API_KEY="none" SIGN_IN_EMAIL_FROM="PomBop <local@example.test>" WEB_APP_URL="http://localhost:$web_port" \
  FILES_ENDPOINT="http://localhost:$files_port" FILES_REGION="local" FILES_BUCKET="made-up" \
  FILES_ACCESS_KEY_ID="made-up" FILES_SECRET_ACCESS_KEY="$shared" \
  CAPTURE_FILE="$work/mail.json" NODE_OPTIONS="--require $here/emailStandIn.cjs" \
  npx next start -p "$api_port") > "$work/api.log" 2>&1 &
api_pid=$!
if [ -z "${RUN:-}" ]; then
(cd "$web" && exec env API_ORIGIN="http://localhost:$api_port" WEB_PROXY_SECRET="$shared" \
  FILES_ORIGIN="http://localhost:$files_port" npx next start -p "$web_port") > "$work/web.log" 2>&1 &
web_pid=$!
fi

asked="http://localhost:$web_port"
[ -z "${RUN:-}" ] || asked="http://localhost:$api_port"
for _ in $(seq 1 60); do
  if [ "$(curl -s -o /dev/null -w '%{http_code}' "$asked/api/v1/me")" = "401" ]; then ready=1; break; fi
  sleep 1
done
if [ -z "${ready:-}" ]; then
  echo "The servers did not start. Their logs:"; tail -n 20 "$work"/*.log; exit 1
fi

if [ -n "${RUN:-}" ]; then
  API_ORIGIN="$asked" CAPTURE_FILE="$work/mail.json" E2E_DATABASE_URL="$database" bash -c "$RUN" || {
    echo "The server's log:"; tail -n 20 "$work/api.log"; exit 1
  }
  exit 0
fi

# The visit first, then each feature's own walk. WALKS picks some, such as "clients".
for walk in ${WALKS:-walk $(cd "$here/features" 2>/dev/null && ls *.mjs 2>/dev/null | sed 's/\.mjs$//')}; do
  file="$here/walk.mjs"
  [ "$walk" = walk ] || file="$here/features/$walk.mjs"
  echo "== $walk"
  # The account walk stops the API for a while, to sign out while it is away.
  API_GROUP="$api_pid" CAPTURE_FILE="$work/mail.json" node "$file" "http://localhost:$web_port" "${1:-}" || {
    echo "The server's log:"; tail -n 20 "$work/api.log"; exit 1
  }
done
