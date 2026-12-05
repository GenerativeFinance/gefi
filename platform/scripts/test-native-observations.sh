#!/usr/bin/env bash
# Bounded #84 check: the actual native supervisor stamps observation sequences at production, those sequences
# survive 64-entry ring eviction, worker SIGKILL/respawn and shutdown, measurements.py normalizes the real
# snapshots, and the #417 PostgreSQL ingestion route attributes duplicate, reversed and late deliveries to the
# original attempt, worker and fence. Uses TEST_NATIVE_OBSERVATION_DATABASE_URL (a dedicated loopback *_test
# database that is wiped) or starts a disposable postgres:17 container. Writes evidence to
# TEST_NATIVE_OBSERVATION_EVIDENCE_DIR when set. Exits non-zero on any failure or skip.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh
evidence="${TEST_NATIVE_OBSERVATION_EVIDENCE_DIR:-$(mktemp -d)}"
mkdir -p "$evidence"
container=""
cleanup(){ [[ -n "$container" ]] && docker rm -fv "$container" >/dev/null 2>&1 || true; }
trap cleanup EXIT
if [[ -z "${TEST_NATIVE_OBSERVATION_DATABASE_URL:-}" ]]; then
  container="gefi-native-observations-test-$$"
  docker run -d --name "$container" -e POSTGRES_USER=gefi -e POSTGRES_PASSWORD=fixture-only -e POSTGRES_DB=gefi_observations_test -p 127.0.0.1::5432 postgres:17 >/dev/null
  for attempt in $(seq 1 60); do if docker exec "$container" pg_isready -h 127.0.0.1 -U gefi >/dev/null 2>&1; then break; fi; sleep 1; done
  docker exec "$container" pg_isready -h 127.0.0.1 -U gefi
  port=$(docker port "$container" 5432/tcp | sed 's/.*://')
  export TEST_NATIVE_OBSERVATION_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_observations_test"
fi
rustc --version; cargo --version; python3 --version; node --version
cargo test --locked --manifest-path services/zk-verifier/Cargo.toml --lib observation_ring -- --format terse
GEFI_OBSERVATION_EVIDENCE_DIR="$evidence" cargo test --locked --manifest-path services/zk-verifier/Cargo.toml --test linux_observation_sequence -- --format terse
(cd services/zk-verifier/job-conformance && python3 -m unittest -v test_measurements)
export TEST_NATIVE_OBSERVATION_SNAPSHOTS="$evidence/native-observation-snapshots.json"
export TEST_NATIVE_OBSERVATION_EVIDENCE="$evidence/ingestion.json"
pnpm --filter @gefi/db exec tsc --noEmit -p tsconfig.integration.json
run_suite postgres-native-observations tests/native-observation-ingestion.integration.ts --config vitest.native-observations.config.ts --reporter=verbose --hookTimeout=60000 --testTimeout=120000
printf 'PASS: real native observation sequences through durable ingestion (evidence in %s)\n' "$evidence"
