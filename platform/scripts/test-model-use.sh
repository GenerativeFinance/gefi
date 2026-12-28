#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh

pg_bin=${GEFI_MODEL_USE_PG_BIN:-$(pg_config --bindir 2>/dev/null || true)}
if [[ -z "${GEFI_MODEL_USE_PG_BIN:-}" && ! -x "$pg_bin/initdb" ]]; then
  pg_bin=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
fi
if [[ ! -x "$pg_bin/initdb" || ! -x "$pg_bin/pg_ctl" ]]; then
  echo "need PostgreSQL server binaries (initdb and pg_ctl) in $pg_bin" >&2
  exit 1
fi

fixture=$(mktemp -d /tmp/gefi-model-use-ci.XXXXXX)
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
export TEST_MODEL_USE_DATABASE_URL=postgresql:///postgres
export TEST_MODEL_USE_HANDOFF="$fixture/handoff.json"
# #2308: cash runs under the same register, in a database of their own.
export TEST_CASH_MODEL_USE_DATABASE_URL=postgresql:///gefi_cash_model_use
export TEST_CASH_MODEL_USE_HANDOFF="$fixture/cash-handoff.json"
"$pg_bin/createdb" gefi_cash_model_use
run_suite postgres-model-use tests/model-use.test.ts
run_suite postgres-cash-model-use tests/cash-model-use.test.ts
"$pg_bin/pg_ctl" -D "$fixture/data" -l "$fixture/postgres.log" -o "$server_options" -m fast -w restart
run_suite postgres-model-use-restart tests/model-use-restart.test.ts
run_suite postgres-cash-model-use-restart tests/cash-model-use-restart.test.ts
