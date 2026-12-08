#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh
: "${TEST_ACCOUNTANT_PYTHON:?actual pinned Python interpreter required}"
: "${TEST_ACCOUNTANT_ROOT:?Session 04 accountant checkout required}"
: "${TEST_ACCOUNTANT_SOURCE_REVISION:?exact accountant source revision required}"
container="gefi-privacy-ledger-test-$$"
artifacts=$(mktemp -d)
export TEST_PRIVACY_LEDGER_TERMINAL_RECORD_FILE="$artifacts/terminal-before-restart.json"
cleanup(){ docker rm -fv "$container" >/dev/null 2>&1 || true; rm -rf "$artifacts"; }
trap cleanup EXIT
docker run -d --name "$container" -e POSTGRES_USER=gefi -e POSTGRES_PASSWORD=fixture-only -e POSTGRES_DB=gefi_privacy_test -p 127.0.0.1::5432 postgres:17 >/dev/null
for attempt in $(seq 1 60); do if docker exec "$container" pg_isready -h 127.0.0.1 -U gefi >/dev/null 2>&1; then break; fi; sleep 1; done
docker exec "$container" pg_isready -h 127.0.0.1 -U gefi
port=$(docker port "$container" 5432/tcp | sed 's/.*://')
export TEST_PRIVACY_LEDGER_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_privacy_test"
docker exec "$container" psql -U gefi -d gefi_privacy_test -Atc 'show server_version'
"$TEST_ACCOUNTANT_PYTHON" -c 'import importlib.metadata as m, platform; print(platform.python_implementation(), platform.python_version(), "dp-accounting", m.version("dp-accounting"))'
printf 'Accountant source: %s\n' "$TEST_ACCOUNTANT_SOURCE_REVISION"
pnpm --filter @gefi/db exec tsc --noEmit -p tsconfig.integration.json
run_suite postgres-privacy tests/privacy-ledger.test.ts -t 'durable conditional Gaussian scope ledger' --reporter=verbose --hookTimeout=30000 --testTimeout=30000
docker restart "$container" >/dev/null
for attempt in $(seq 1 60); do if docker exec "$container" pg_isready -h 127.0.0.1 -U gefi >/dev/null 2>&1; then break; fi; sleep 1; done
port=$(docker port "$container" 5432/tcp | sed 's/.*://')
export TEST_PRIVACY_LEDGER_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_privacy_test"
TEST_PRIVACY_LEDGER_RESTART_READBACK=1 run_suite postgres-privacy-restart tests/privacy-ledger.test.ts -t 'restarted terminal privacy ledger' --reporter=verbose --hookTimeout=30000 --testTimeout=30000
docker exec "$container" pg_dump -U gefi -d gefi_privacy_test -Fc > "$artifacts/privacy.dump"
docker exec "$container" createdb -U gefi gefi_privacy_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_privacy_restored_test --exit-on-error < "$artifacts/privacy.dump"
RESTORE_PRIVACY_LEDGER_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_privacy_restored_test" run_suite postgres-privacy-restore tests/privacy-ledger.test.ts -t 'restored protected scope ledger' --reporter=verbose --hookTimeout=30000 --testTimeout=30000
printf 'PASS: actual pinned conditional accountant, atomic multi-model reservations, disclosure retention and restore\n'
