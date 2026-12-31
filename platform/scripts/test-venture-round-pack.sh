#!/usr/bin/env bash
# The venture round pack (#1279): GF-M31, GF-M32 and GF-M38 through the project API on a disposable, socket-only server.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh

: "${TEST_VENTURE_ROUND_PACK_PYTHON:?set an absolute path to the reviewed Python interpreter}"
pg_bin=${GEFI_VENTURE_ROUND_PACK_PG_BIN:-$(pg_config --bindir 2>/dev/null || true)}
if [[ -z "${GEFI_VENTURE_ROUND_PACK_PG_BIN:-}" && ! -x "$pg_bin/initdb" ]]; then
  pg_bin=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
fi
if [[ ! -x "$pg_bin/initdb" || ! -x "$pg_bin/pg_ctl" ]]; then
  echo "need PostgreSQL server binaries (initdb and pg_ctl) in $pg_bin" >&2
  exit 1
fi

fixture=$(mktemp -d /tmp/gefi-venture-round-pack-ci.XXXXXX)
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
"$pg_bin/pg_ctl" -D "$fixture/data" -l "$fixture/postgres.log" -o "-c listen_addresses='' -k $fixture -p 5432" -w start

export PGHOST="$fixture" PGPORT=5432 PGUSER=gefi
export TEST_VENTURE_ROUND_PACK_DATABASE_URL=postgresql:///postgres
mkdir "$fixture/bundles"
export TEST_VENTURE_ROUND_PACK_BUNDLES="$fixture/bundles"
run_suite postgres-venture-round-pack tests/venture-round-pack.test.ts
cat "$fixture"/bundles/*.record.json

# #2310 saved scenario comparisons: interrupted, resumed and read again with real runs, through the restricted role.
"$pg_bin/createdb" gefi_scenario_comparisons_test
TEST_SCENARIO_COMPARISONS_DATABASE_URL=postgresql:///gefi_scenario_comparisons_test \
  run_suite postgres-scenario-comparisons tests/scenario-comparisons.test.ts
