#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh

: "${TEST_IRRBB_PYTHON:?set an absolute path to the reviewed Python interpreter}"
pg_bin=${GEFI_IRRBB_PG_BIN:-$(pg_config --bindir 2>/dev/null || true)}
if [[ -z "${GEFI_IRRBB_PG_BIN:-}" && ! -x "$pg_bin/initdb" ]]; then
  pg_bin=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
fi
if [[ ! -x "$pg_bin/initdb" || ! -x "$pg_bin/pg_ctl" ]]; then
  echo "need PostgreSQL server binaries (initdb and pg_ctl) in $pg_bin" >&2
  exit 1
fi

fixture=$(mktemp -d /tmp/gefi-irrbb-ci.XXXXXX)
cleanup() {
  local status=$?
  if [[ "$status" != 0 && -f "$fixture/postgres.log" ]]; then
    tail -40 "$fixture/postgres.log" >&2
  fi
  "$pg_bin/pg_ctl" -D "$fixture/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$fixture"
}
trap cleanup EXIT

"$pg_bin/initdb" -D "$fixture/data" -U gefi --auth-local=trust --auth-host=reject >/dev/null
server_options="-c listen_addresses='' -k $fixture -p 5432"
"$pg_bin/pg_ctl" -D "$fixture/data" -l "$fixture/postgres.log" -o "$server_options" -w start

export PGHOST="$fixture" PGPORT=5432 PGUSER=gefi
export TEST_IRRBB_DATABASE_URL=postgresql:///postgres
export TEST_IRRBB_EVIDENCE="$fixture/irrbb-evidence.json"
TEST_IRRBB_PHASE=write run_suite postgres-irrbb tests/irrbb-runs.test.ts
"$pg_bin/pg_ctl" -D "$fixture/data" -l "$fixture/postgres.log" -o "$server_options" -m fast -w restart
TEST_IRRBB_PHASE=read run_suite postgres-irrbb-restore tests/irrbb-runs.test.ts
