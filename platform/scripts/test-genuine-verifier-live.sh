#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh

: "${TEST_NATIVE_VERIFIER_BIN:?Set the absolute path to the pinned Rust verifier executable}"
: "${TEST_NATIVE_VERIFIER_SOURCE_REVISION:?Set the exact native implementation revision}"
[[ "$TEST_NATIVE_VERIFIER_BIN" = /* && -x "$TEST_NATIVE_VERIFIER_BIN" ]]
[[ "$TEST_NATIVE_VERIFIER_SOURCE_REVISION" =~ ^[a-f0-9]{40}$ ]]

container="gefi-native-verifier-test-$$"
cleanup() { docker rm -fv "$container" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$container" -e POSTGRES_USER=gefi -e POSTGRES_PASSWORD=fixture-only \
  -e POSTGRES_DB=gefi_native_verifier_test -p 127.0.0.1::5432 postgres:17 >/dev/null
for attempt in $(seq 1 60); do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U gefi >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$container" pg_isready -h 127.0.0.1 -U gefi
port=$(docker port "$container" 5432/tcp | sed 's/.*://')

pnpm --filter @gefi/db exec tsc --noEmit -p tsconfig.integration.json
export TEST_NATIVE_VERIFIER_REQUIRED=1
export TEST_NATIVE_VERIFIER_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_native_verifier_test"
run_suite postgres-native-verifier tests/genuine-verifier-live.test.ts \
  --reporter=verbose --hookTimeout=60000 --testTimeout=120000
