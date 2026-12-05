#!/usr/bin/env bash
# Import the financial tier's exported GF-M38 admission into a project and activate it (#416).
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh

fixture="gefi-gfm-activation-test-$$"
cleanup() { docker rm -fv "$fixture" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$fixture" -e POSTGRES_USER=gefi -e POSTGRES_PASSWORD=fixture-only \
  -e POSTGRES_DB=gefi_gfm_test -p 127.0.0.1::5432 postgres:17 >/dev/null
for _ in $(seq 1 60); do
  if docker exec "$fixture" pg_isready -h 127.0.0.1 -U gefi; then break; fi
  sleep 1
done
port=$(docker port "$fixture" 5432/tcp | sed 's/.*://')
TEST_GFM_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:$port/gefi_gfm_test" \
  run_suite postgres-gfm-activation tests/gfm-admission-activation.test.ts --reporter=verbose
