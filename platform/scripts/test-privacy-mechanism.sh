#!/usr/bin/env bash
# #64: the discrete Gaussian component's six ledger cases, each counted, on a disposable PostgreSQL. Public fixture only.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh
: "${TEST_MECHANISM_PYTHON:?pinned mechanism (OpenDP) interpreter required}"
: "${TEST_ACCOUNTANT_PYTHON:?pinned accountant interpreter required}"
: "${TEST_ACCOUNTANT_ROOT:?accountant checkout required}"
: "${TEST_ACCOUNTANT_SOURCE_REVISION:?exact accountant source revision required}"
container="gefi-privacy-mechanism-test-$$"
cleanup(){ docker rm -fv "$container" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$container" -e POSTGRES_USER=gefi -e POSTGRES_PASSWORD=fixture-only -e POSTGRES_DB=gefi_mechanism_test -p 127.0.0.1::5432 postgres:17 >/dev/null
for attempt in $(seq 1 60); do if docker exec "$container" pg_isready -h 127.0.0.1 -U gefi >/dev/null 2>&1; then break; fi; sleep 1; done
docker exec "$container" pg_isready -h 127.0.0.1 -U gefi
port=$(docker port "$container" 5432/tcp | sed 's/.*://')
export TEST_MECHANISM_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_mechanism_test"
docker exec "$container" psql -U gefi -d gefi_mechanism_test -Atc 'show server_version'
"$TEST_MECHANISM_PYTHON" -c 'import importlib.metadata as m, platform; print(platform.python_implementation(), platform.python_version(), "opendp", m.version("opendp"))'
"$TEST_ACCOUNTANT_PYTHON" -c 'import importlib.metadata as m, platform; print(platform.python_implementation(), platform.python_version(), "dp-accounting", m.version("dp-accounting"))'
pnpm --filter @gefi/db exec tsc --noEmit -p tsconfig.integration.json
run_suite postgres-privacy-mechanism tests/privacy-mechanism-ledger.test.ts --reporter=verbose --hookTimeout=60000 --testTimeout=60000
printf 'PASS: six counted mechanism and durable ledger composition cases on a fresh database\n'
