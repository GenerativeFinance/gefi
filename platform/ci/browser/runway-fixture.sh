#!/usr/bin/env bash
# Run a command with the fixture the runway-workspace journey needs (#1230): the #726 project, its stored receipt from
# before a database restart, and the real API that serves both. Everything is synthetic, on loopback, and removed at the end.
#   ci/browser/runway-fixture.sh node ci/browser/run-journeys.mjs --evidence <dir>
set -euo pipefail
cd "$(dirname "$0")/../.."
python=$(realpath -s "$(command -v "${TEST_RUNWAY_PYTHON:-python3}")")
pg_bin=${GEFI_RUNWAY_PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}
[[ -x "$pg_bin/initdb" && -x "$pg_bin/pg_ctl" ]] || { echo "need PostgreSQL server binaries (initdb and pg_ctl)" >&2; exit 1; }

fixture=$(mktemp -d /tmp/gefi-runway-browser.XXXXXX)
api=
cleanup() {
  local status=$?
  [[ -z "$api" ]] || kill "$api" 2>/dev/null || true
  "$pg_bin/pg_ctl" -D "$fixture/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$fixture"
  exit "$status"
}
trap cleanup EXIT
fail() { echo "runway fixture: $1" >&2; tail -n 40 "$2" >&2; exit 1; }
port() { node -e 'const s=require("node:net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'; }

pg_port=$(port)
"$pg_bin/initdb" -D "$fixture/data" -U gefi --auth=trust >/dev/null
options="-c listen_addresses=127.0.0.1 -k $fixture -p $pg_port"
"$pg_bin/pg_ctl" -D "$fixture/data" -l "$fixture/postgres.log" -o "$options" -w start >/dev/null || fail "PostgreSQL did not start" "$fixture/postgres.log"
export TEST_RUNWAY_DATABASE_URL="postgresql://gefi@127.0.0.1:$pg_port/postgres" TEST_RUNWAY_PYTHON="$python"
export TEST_RUNWAY_EVIDENCE="$fixture/runway-evidence.json"
seed() { TEST_RUNWAY_PHASE=$1 pnpm --filter @gefi/db exec vitest run tests/runway-runs.test.ts >"$fixture/seed.log" 2>&1 || fail "the $1 phase failed" "$fixture/seed.log"; }
seed write
"$pg_bin/pg_ctl" -D "$fixture/data" -l "$fixture/postgres.log" -o "$options" -m fast -w restart >/dev/null || fail "PostgreSQL did not restart" "$fixture/postgres.log"
seed read

api_port=$(port)
(cd apps/api && TEST_RUNWAY_API_PORT=$api_port exec node --import tsx ../web/scripts/fixtures/gfm38-authorized-owner.mts) >"$fixture/api.log" 2>&1 &
api=$!
export TEST_RUNWAY_API_URL="http://127.0.0.1:$api_port"
for _ in $(seq 60); do
  kill -0 "$api" 2>/dev/null || fail "the API stopped" "$fixture/api.log"
  if [[ $(curl -s -o /dev/null -w '%{http_code}' "$TEST_RUNWAY_API_URL/ready") != 000 ]]; then ready=1; break; fi
  sleep 0.5
done
[[ -n "${ready:-}" ]] || fail "the API did not answer" "$fixture/api.log"
echo "runway fixture ready" >&2
"$@"
