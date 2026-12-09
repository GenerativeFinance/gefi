#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh

fixture="gefi-deposit-evidence-test-$$"
dump=$(mktemp)
cleanup() {
  docker rm -fv "$fixture" >/dev/null 2>&1 || true
  rm -f "$dump"
}
trap cleanup EXIT
docker run -d --name "$fixture" -e POSTGRES_USER=gefi -e POSTGRES_PASSWORD=fixture-only \
  -e POSTGRES_DB=gefi_deposit_evidence_test -p 127.0.0.1::5432 postgres:17 >/dev/null
ready() {
  for attempt in $(seq 1 60); do
    if docker exec "$fixture" pg_isready -h 127.0.0.1 -U gefi; then return; fi
    sleep 1
  done
  return 1
}

ready
docker exec "$fixture" psql -U gefi -d gefi_deposit_evidence_test -Atc 'show server_version'
port=$(docker port "$fixture" 5432/tcp | sed 's/.*://')
TEST_DEPOSIT_EVIDENCE_URL="postgres://gefi:fixture-only@127.0.0.1:$port/gefi_deposit_evidence_test" \
  run_suite postgres-deposit-evidence tests/deposit-retention-evidence.test.ts --reporter=verbose
