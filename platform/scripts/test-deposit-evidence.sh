#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh

fixture="gefi-deposit-evidence-test-$$"
dump=$(mktemp)
handoff=$(mktemp)
cleanup() {
  docker rm -fv "$fixture" >/dev/null 2>&1 || true
  rm -f "$dump" "$handoff"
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
url() { echo "postgres://gefi:fixture-only@127.0.0.1:$(docker port "$fixture" 5432/tcp | sed 's/.*://')/gefi_deposit_evidence_test"; }
TEST_DEPOSIT_EVIDENCE_URL=$(url) TEST_DEPOSIT_RESTART_EVIDENCE="$handoff" \
  run_suite postgres-deposit-evidence tests/deposit-retention-evidence.test.ts --reporter=verbose
# Copy the written state before the restart phase changes grants, for the restore phase below.
docker exec "$fixture" pg_dump -U gefi -d gefi_deposit_evidence_test -Fc > "$dump"
# Restart the database server itself, then read back from a fresh process.
docker restart "$fixture" >/dev/null
ready
TEST_DEPOSIT_EVIDENCE_URL=$(url) TEST_DEPOSIT_RESTART_EVIDENCE="$handoff" \
  TEST_DEPOSIT_EXPECTED_DATABASE=gefi_deposit_evidence_test \
  run_suite postgres-deposit-readback-restart tests/deposit-readback-restart.test.ts --reporter=verbose
# Read the same identities back from a pg_restore copy of the written state.
docker exec "$fixture" createdb -U gefi gefi_deposit_evidence_restored_test
docker exec -i "$fixture" pg_restore -U gefi -d gefi_deposit_evidence_restored_test --exit-on-error < "$dump"
TEST_DEPOSIT_EVIDENCE_URL=$(url | sed 's#/gefi_deposit_evidence_test$#/gefi_deposit_evidence_restored_test#') \
  TEST_DEPOSIT_RESTART_EVIDENCE="$handoff" TEST_DEPOSIT_EXPECTED_DATABASE=gefi_deposit_evidence_restored_test \
  run_suite postgres-deposit-readback-restored tests/deposit-readback-restart.test.ts --reporter=verbose
