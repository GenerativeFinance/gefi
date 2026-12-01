#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${TEST_CASH_SOURCE_REVISION:?pinned actual numerical source revision required}"
container="gefi-cash-test-$$"
artifacts=$(mktemp -d)
cleanup(){ docker rm -fv "$container" >/dev/null 2>&1 || true; rm -rf "$artifacts"; }
trap cleanup EXIT
docker run -d --name "$container" -e POSTGRES_USER=gefi -e POSTGRES_PASSWORD=fixture-only -e POSTGRES_DB=gefi_cash_test -p 127.0.0.1::5432 postgres:17 >/dev/null
for attempt in $(seq 1 60); do if docker exec "$container" pg_isready -h 127.0.0.1 -U gefi >/dev/null 2>&1; then break; fi; sleep 1; done
docker exec "$container" pg_isready -h 127.0.0.1 -U gefi
port=$(docker port "$container" 5432/tcp | sed 's/.*://')
export TEST_CASH_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_cash_test"
pnpm --filter @gefi/db exec tsc --noEmit -p tsconfig.integration.json
pnpm --filter @gefi/db exec vitest run tests/cash-runs.test.ts -t 'actual exact cash API and durable receipts'
docker restart "$container" >/dev/null
for attempt in $(seq 1 60); do if docker exec "$container" pg_isready -h 127.0.0.1 -U gefi >/dev/null 2>&1; then break; fi; sleep 1; done
port=$(docker port "$container" 5432/tcp | sed 's/.*://')
export TEST_CASH_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_cash_test"
docker exec "$container" pg_dump -U gefi -d gefi_cash_test -Fc > "$artifacts/grounding.dump"
docker exec "$container" createdb -U gefi gefi_cash_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_cash_restored_test --exit-on-error < "$artifacts/grounding.dump"
RESTORE_CASH_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_cash_restored_test" pnpm --filter @gefi/db exec vitest run tests/cash-runs.test.ts -t 'restored exact cash receipts'
printf 'PASS: actual numerical cash API, immutable exact receipts, idempotency and restore\n'
