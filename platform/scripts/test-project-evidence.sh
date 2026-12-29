#!/usr/bin/env bash
# #1216: project-evidence and run-boundary suites that need only a producer interpreter and an empty database. One
# disposable loopback server; a fresh database per suite, under the name that suite insists on. A failing suite does not
# hide the ones after it: every suite runs, and the script fails if any did.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh

: "${TEST_PROJECT_EVIDENCE_PYTHON:?set an absolute path to the reviewed Python interpreter}"
pg_bin=${GEFI_PROJECT_EVIDENCE_PG_BIN:-$(pg_config --bindir 2>/dev/null || true)}
if [[ -z "${GEFI_PROJECT_EVIDENCE_PG_BIN:-}" && ! -x "$pg_bin/initdb" ]]; then
  pg_bin=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
fi
if [[ ! -x "$pg_bin/initdb" || ! -x "$pg_bin/pg_ctl" ]]; then
  echo "need PostgreSQL server binaries (initdb and pg_ctl) in $pg_bin" >&2
  exit 1
fi

fixture=$(mktemp -d /tmp/gefi-project-evidence-ci.XXXXXX)
cleanup() {
  local status=$?
  if [[ "$status" != 0 && -f "$fixture/postgres.log" ]]; then
    tail -40 "$fixture/postgres.log" >&2
  fi
  "$pg_bin/pg_ctl" -D "$fixture/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$fixture"
}
trap cleanup EXIT

# Seven suites accept only 127.0.0.1, so the server listens there, with a password made for this run.
password=$("$TEST_PROJECT_EVIDENCE_PYTHON" -c 'import secrets; print(secrets.token_hex(16))')
(umask 077; printf '%s\n' "$password" > "$fixture/password")
"$pg_bin/initdb" -D "$fixture/data" -U gefi --auth-local=trust --auth-host=scram-sha-256 --pwfile="$fixture/password" >/dev/null
port=$("$TEST_PROJECT_EVIDENCE_PYTHON" -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')
"$pg_bin/pg_ctl" -D "$fixture/data" -l "$fixture/postgres.log" \
  -o "-c listen_addresses=127.0.0.1 -k $fixture -p $port" -w start

database() {
  "$pg_bin/createdb" -h "$fixture" -p "$port" -U gefi "$1"
  echo "postgresql://gefi:$password@127.0.0.1:$port/$1"
}

export TEST_BASEL_PROJECT_PYTHON="$TEST_PROJECT_EVIDENCE_PYTHON" TEST_CREDIT_PYTHON="$TEST_PROJECT_EVIDENCE_PYTHON" \
  TEST_DEBT_PYTHON="$TEST_PROJECT_EVIDENCE_PYTHON" TEST_FUND_PYTHON="$TEST_PROJECT_EVIDENCE_PYTHON" \
  TEST_LIQUIDITY_PYTHON="$TEST_PROJECT_EVIDENCE_PYTHON" TEST_REGISTERED_MODEL_PYTHON="$TEST_PROJECT_EVIDENCE_PYTHON" TEST_RENEWABLE_PYTHON="$TEST_PROJECT_EVIDENCE_PYTHON" \
  TEST_RESERVING_PYTHON="$TEST_PROJECT_EVIDENCE_PYTHON" TEST_SECURITIZATION_PYTHON="$TEST_PROJECT_EVIDENCE_PYTHON"

failed=0
url=$(database gefi_basel_project_policy_test)
TEST_BASEL_PROJECT_POLICY_URL=$url run_suite postgres-basel-project-policy tests/basel-project-policy.test.ts || failed=1
url=$(database gefi_credit_project_evidence_test)
TEST_CREDIT_PROJECT_EVIDENCE_URL=$url run_suite postgres-credit-project-evidence tests/credit-project-evidence.test.ts || failed=1
url=$(database gefi_debt_runtime_boundary_test)
TEST_DEBT_DATABASE_URL=$url run_suite postgres-debt-runtime-boundary tests/debt-runtime-boundary.test.ts || failed=1
url=$(database gefi_ecl_project_readback_test)
TEST_ECL_PROJECT_READBACK_URL=$url run_suite postgres-ecl-project-readback tests/ecl-project-readback.test.ts || failed=1
url=$(database gefi_experiment_history_test)
TEST_EXPERIMENT_HISTORY_URL=$url run_suite postgres-experiment-history tests/experiment-history.test.ts || failed=1
url=$(database gefi_fund_cash_runs_test)
TEST_FUND_DATABASE_URL=$url run_suite postgres-fund-cash tests/fund-cash-runs.test.ts || failed=1
url=$(database gefi_liquidity_project_execution_test)
TEST_LIQUIDITY_PROJECT_EXECUTION_URL=$url run_suite postgres-liquidity-project-execution tests/liquidity-project-execution.test.ts || failed=1
url=$(database gefi_registered_model_runs_test)
TEST_REGISTERED_MODEL_RUNS_URL=$url run_suite postgres-registered-model-runs tests/registered-model-runs.test.ts || failed=1
url=$(database gefi_renewable_run_boundary_test)
TEST_RENEWABLE_DATABASE_URL=$url run_suite postgres-renewable-run-boundary tests/renewable-run-boundary.test.ts || failed=1
url=$(database gefi_reserving_evidence_test)
TEST_RESERVING_EVIDENCE_URL=$url run_suite postgres-reserving-interval-evidence tests/reserving-interval-evidence.test.ts || failed=1
url=$(database gefi_securitization_run_binding_test)
TEST_SECURITIZATION_DATABASE_URL=$url run_suite postgres-securitization-run-binding tests/securitization-run-binding.test.ts || failed=1
exit "$failed"
