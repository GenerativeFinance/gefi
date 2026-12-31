#!/usr/bin/env bash
# #2266: rehearsed runway explanations on two new databases and on a restored copy of the first, all on one disposable server.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh
: "${TEST_RUNWAY_REHEARSAL_PYTHON:?set an absolute path to the reviewed Python interpreter}"

pg_bin=${GEFI_RUNWAY_REHEARSAL_PG_BIN:-$(pg_config --bindir 2>/dev/null || true)}
if [[ -z "${GEFI_RUNWAY_REHEARSAL_PG_BIN:-}" && ! -x "$pg_bin/initdb" ]]; then
  pg_bin=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
fi
if [[ ! -x "$pg_bin/initdb" || ! -x "$pg_bin/pg_ctl" ]]; then
  echo "need PostgreSQL server binaries (initdb and pg_ctl) in $pg_bin" >&2
  exit 1
fi

fixture=$(mktemp -d /tmp/gefi-runway-rehearsal-ci.XXXXXX)
cleanup() {
  local status=$?
  if [[ "$status" != 0 && -f "$fixture/postgres.log" ]]; then tail -40 "$fixture/postgres.log" >&2; fi
  "$pg_bin/pg_ctl" -D "$fixture/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$fixture"
}
trap cleanup EXIT

port=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
"$pg_bin/initdb" -D "$fixture/data" -U gefi --auth-local=reject --auth-host=trust >/dev/null
"$pg_bin/pg_ctl" -D "$fixture/data" -l "$fixture/postgres.log" -o "-c listen_addresses=127.0.0.1 -c unix_socket_directories='' -p $port" -w start
export PGHOST=127.0.0.1 PGPORT="$port" PGUSER=gefi
server="postgresql://gefi@127.0.0.1:$port"

# Each database starts empty, and both must give the digest that is committed in the shared fixture.
"$pg_bin/createdb" rehearsal_first
TEST_RUNWAY_REHEARSAL_DATABASE_URL="$server/rehearsal_first" run_suite postgres-runway-rehearsal-first tests/runway-rehearsal.test.ts
"$pg_bin/createdb" rehearsal_second
TEST_RUNWAY_REHEARSAL_DATABASE_URL="$server/rehearsal_second" run_suite postgres-runway-rehearsal-second tests/runway-rehearsal.test.ts
"$pg_bin/createdb" rehearsal_restored
"$pg_bin/pg_dump" -Fc rehearsal_first >"$fixture/first.dump"
"$pg_bin/pg_restore" --exit-on-error -d rehearsal_restored "$fixture/first.dump"
TEST_RUNWAY_REHEARSAL_PHASE=restored TEST_RUNWAY_REHEARSAL_DATABASE_URL="$server/rehearsal_restored" \
  run_suite postgres-runway-rehearsal-restored tests/runway-rehearsal.test.ts
