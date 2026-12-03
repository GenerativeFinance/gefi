#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh
: "${TEST_CASH_PYTHON:?set an absolute path to the reviewed Python interpreter}"
container="gefi-cash-test-$$"
dump=$(mktemp)
cleanup() {
  docker rm -fv "$container" >/dev/null 2>&1 || true
  rm -f "$dump"
}
trap cleanup EXIT
docker run -d --name "$container" -e POSTGRES_USER=gefi -e POSTGRES_PASSWORD=fixture-only \
  -e POSTGRES_DB=gefi_cash_test -p 127.0.0.1::5432 postgres:17 >/dev/null
for _ in $(seq 1 60); do
  if docker exec "$container" pg_isready -U gefi -h 127.0.0.1; then break; fi
  sleep 1
done
port=$(docker port "$container" 5432/tcp | sed 's/.*://')
TEST_CASH_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:$port/gefi_cash_test" \
  run_suite postgres-cash tests/cash-runs.test.ts --reporter=verbose
docker restart "$container" >/dev/null
for _ in $(seq 1 60); do
  if docker exec "$container" pg_isready -U gefi -h 127.0.0.1; then break; fi
  sleep 1
done
docker exec "$container" pg_dump -U gefi -d gefi_cash_test -Fc > "$dump"
docker exec "$container" createdb -U gefi gefi_cash_restored
docker exec -i "$container" pg_restore -U gefi -d gefi_cash_restored --exit-on-error < "$dump"
port=$(docker port "$container" 5432/tcp | sed 's/.*://')
TEST_CASH_RESTORED=1 TEST_CASH_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:$port/gefi_cash_restored" \
  run_suite postgres-cash-restore tests/cash-runs.test.ts --reporter=verbose
