#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh

fixture="gefi-dataset-rights-$$"
dump=$(mktemp)
trap 'docker rm -fv "$fixture" >/dev/null 2>&1 || true; rm -f "$dump"' EXIT
docker run -d --name "$fixture" -e POSTGRES_USER=gefi -e POSTGRES_PASSWORD=fixture-only \
  -e POSTGRES_DB=gefi_dataset_test -p 127.0.0.1::5432 postgres:17 >/dev/null
for _ in $(seq 1 60); do
  if docker exec "$fixture" pg_isready -U gefi -h 127.0.0.1; then break; fi
  sleep 1
done
docker exec "$fixture" pg_isready -U gefi -h 127.0.0.1
port=$(docker port "$fixture" 5432/tcp | sed 's/.*://')
TEST_DATASET_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:$port/gefi_dataset_test" \
  run_suite postgres-datasets tests/dataset-rights.test.ts --reporter=verbose
TEST_DATASET_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:$port/gefi_dataset_test" \
  run_suite postgres-generated-snapshots tests/generated-snapshots.test.ts --reporter=verbose
TEST_DATASET_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:$port/gefi_dataset_test" \
  run_suite postgres-dataset-read-cost tests/dataset-read-cost.test.ts --reporter=verbose
docker restart "$fixture" >/dev/null
for _ in $(seq 1 60); do
  if docker exec "$fixture" pg_isready -U gefi -h 127.0.0.1; then break; fi
  sleep 1
done
docker exec "$fixture" pg_dump -U gefi -d gefi_dataset_test -Fc > "$dump"
docker exec "$fixture" createdb -U gefi gefi_dataset_restored
docker exec -i "$fixture" pg_restore -U gefi -d gefi_dataset_restored --exit-on-error < "$dump"
port=$(docker port "$fixture" 5432/tcp | sed 's/.*://')
TEST_DATASET_RESTORED=1 TEST_DATASET_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:$port/gefi_dataset_restored" \
  run_suite postgres-generated-snapshots-restore tests/generated-snapshots.test.ts --reporter=verbose
TEST_DATASET_RESTORED=1 TEST_DATASET_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:$port/gefi_dataset_restored" \
  run_suite postgres-dataset-read-cost-restore tests/dataset-read-cost.test.ts --reporter=verbose
