#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh

fixture="gefi-manifests-test-$$"
dump=$(mktemp)
cleanup() {
  docker rm -fv "$fixture" >/dev/null 2>&1 || true
  rm -f "$dump"
}
trap cleanup EXIT
docker run -d --name "$fixture" -e POSTGRES_USER=gefi -e POSTGRES_PASSWORD=fixture-only \
  -e POSTGRES_DB=gefi_runs_test -p 127.0.0.1::5432 postgres:17 >/dev/null
ready() {
  for attempt in $(seq 1 60); do
    if docker exec "$fixture" pg_isready -h 127.0.0.1 -U gefi; then return; fi
    sleep 1
  done
  return 1
}

ready
docker exec "$fixture" psql -U gefi -d gefi_runs_test -Atc 'show server_version'
port=$(docker port "$fixture" 5432/tcp | sed 's/.*://')
TEST_RUN_MANIFEST_URL="postgres://gefi:fixture-only@127.0.0.1:$port/gefi_runs_test" \
  run_suite postgres-run-manifests tests/run-manifests.test.ts --reporter=verbose
docker restart "$fixture" >/dev/null
ready
docker exec "$fixture" pg_dump -U gefi -d gefi_runs_test -Fc > "$dump"
docker exec "$fixture" createdb -U gefi gefi_runs_restore
docker exec -i "$fixture" pg_restore -U gefi -d gefi_runs_restore --exit-on-error < "$dump"
port=$(docker port "$fixture" 5432/tcp | sed 's/.*://')
TEST_RUN_MANIFEST_RESTORE_URL="postgres://gefi:fixture-only@127.0.0.1:$port/gefi_runs_restore" \
  run_suite postgres-run-manifests-restore tests/run-manifests.test.ts --reporter=verbose
docker exec "$fixture" psql -U gefi -d gefi_runs_restore -Atc \
  'select id, hash from drizzle.__drizzle_migrations order by id'
