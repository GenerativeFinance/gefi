#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh

pg_bin=${GEFI_REPORT_PG_BIN:-$(pg_config --bindir 2>/dev/null || true)}
if [[ -z "${GEFI_REPORT_PG_BIN:-}" && ! -x "$pg_bin/initdb" ]]; then
  pg_bin=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
fi
if [[ ! -x "$pg_bin/initdb" || ! -x "$pg_bin/pg_ctl" ]]; then
  echo "need PostgreSQL server binaries (initdb and pg_ctl) in $pg_bin" >&2
  exit 1
fi

fixture=$(mktemp -d /tmp/gefi-report-ci.XXXXXX)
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
export TEST_REPORT_PYTHON="${TEST_REPORT_PYTHON:-${TEST_CASH_PYTHON:?set an absolute path to the reviewed Python interpreter}}"
export TEST_REPORT_DATABASE_URL=postgresql:///postgres
export TEST_REPORT_HANDOFF="$fixture/handoff.json"
run_suite postgres-institutional-reports tests/institutional-reports.test.ts
"$pg_bin/pg_dump" -Fc -d postgres > "$fixture/reports.dump"
"$pg_bin/createdb" gefi_reports_restored
"$pg_bin/pg_restore" -d gefi_reports_restored --exit-on-error "$fixture/reports.dump"
TEST_REPORT_RESTORED_URL=postgresql:///gefi_reports_restored \
  run_suite postgres-institutional-reports-restore tests/institutional-reports-restore.test.ts

"$pg_bin/createdb" gefi_schedules
TEST_SCHEDULE_DATABASE_URL=postgresql:///gefi_schedules \
  run_suite postgres-institutional-schedules tests/institutional-schedules.test.ts

"$pg_bin/createdb" gefi_access_changes
TEST_ACCESS_CHANGE_DATABASE_URL=postgresql:///gefi_access_changes \
  run_suite postgres-access-changes tests/access-changes.test.ts

"$pg_bin/createdb" gefi_cash_data
TEST_CASH_DATA_DATABASE_URL=postgresql:///gefi_cash_data \
  run_suite postgres-cash-data tests/cash-data.test.ts

"$pg_bin/createdb" gefi_dataset_setup
TEST_DATASET_SETUP_DATABASE_URL=postgresql:///gefi_dataset_setup \
  run_suite postgres-dataset-setup tests/dataset-setup.test.ts

"$pg_bin/createdb" gefi_withheld
TEST_WITHHELD_DATABASE_URL=postgresql:///gefi_withheld \
  run_suite postgres-withheld-figures tests/withheld-figures.test.ts

"$pg_bin/createdb" gefi_gaps
TEST_GAP_DATABASE_URL=postgresql:///gefi_gaps \
  run_suite postgres-funding-gaps tests/funding-gaps.test.ts

"$pg_bin/createdb" gefi_questions
TEST_QUESTION_DATABASE_URL=postgresql:///gefi_questions \
  run_suite postgres-project-questions tests/project-questions.test.ts

"$pg_bin/createdb" gefi_grants
TEST_GRANT_DATABASE_URL=postgresql:///gefi_grants \
  run_suite postgres-grant-shortlist tests/grant-shortlist.test.ts

"$pg_bin/createdb" gefi_journey
export TEST_JOURNEY_DATABASE_URL=postgresql:///gefi_journey
export TEST_JOURNEY_HANDOFF="$fixture/journey.json"
run_suite postgres-institutional-journey tests/institutional-journey.test.ts
"$pg_bin/pg_dump" -Fc -d gefi_journey > "$fixture/journey.dump"
"$pg_bin/createdb" gefi_journey_restored
"$pg_bin/pg_restore" -d gefi_journey_restored --exit-on-error "$fixture/journey.dump"
TEST_JOURNEY_RESTORED_URL=postgresql:///gefi_journey_restored \
  run_suite postgres-institutional-journey-restore tests/institutional-journey-restore.test.ts
