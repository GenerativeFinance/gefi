#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh

pg_bin=${GEFI_FUNDING_PG_BIN:-$(pg_config --bindir 2>/dev/null || true)}
if [[ -z "${GEFI_FUNDING_PG_BIN:-}" && ! -x "$pg_bin/initdb" ]]; then
  pg_bin=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
fi
if [[ ! -x "$pg_bin/initdb" || ! -x "$pg_bin/pg_ctl" ]]; then
  echo "need PostgreSQL server binaries (initdb and pg_ctl) in $pg_bin" >&2
  exit 1
fi

fixture=$(mktemp -d /tmp/gefi-funding-ci.XXXXXX)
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
export TEST_FUNDING_DATABASE_URL=postgresql:///postgres
export TEST_FUNDING_HANDOFF="$fixture/handoff.json"
run_suite postgres-funding-records tests/funding-records.test.ts
"$pg_bin/pg_ctl" -D "$fixture/data" -l "$fixture/postgres.log" -o "$server_options" -m fast -w restart
run_suite postgres-funding-records-restart tests/funding-records-restart.test.ts
# The same records over HTTP, in a database of its own (the suite above leaves rows behind for the restart check).
"$pg_bin/createdb" gefi_funding_routes
TEST_FUNDING_DATABASE_URL=postgresql:///gefi_funding_routes run_suite postgres-funding-routes tests/funding-routes.test.ts
# The money side of an award, compared with the Python reference.
"$pg_bin/createdb" gefi_award_accounts
TEST_AWARD_DATABASE_URL=postgresql:///gefi_award_accounts run_suite postgres-award-accounts tests/award-accounts.test.ts
# Research sponsorships and task bounties.
"$pg_bin/createdb" gefi_sponsored_work
TEST_SPONSORED_DATABASE_URL=postgresql:///gefi_sponsored_work run_suite postgres-sponsored-work tests/sponsored-work.test.ts
