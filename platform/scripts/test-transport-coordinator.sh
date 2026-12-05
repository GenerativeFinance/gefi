#!/usr/bin/env bash
# Bounded #79/#76 integration: the actual Python mTLS coordinator (role.py) under the durable transport grant
# route (#419), with real coordinator/participant/recipient processes, disposable PostgreSQL and the pinned
# accountant. Uses TEST_TRANSPORT_COORDINATOR_DATABASE_URL when given (a dedicated *_test database that will be
# wiped), otherwise starts a disposable postgres:17 container. Writes coordinator-cases.json to
# TEST_TRANSPORT_EVIDENCE_DIR when set. Exits non-zero on any failure or skip.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh
: "${TEST_ACCOUNTANT_PYTHON:?actual pinned accountant Python required}"
: "${TEST_ACCOUNTANT_ROOT:?accountant checkout required}"
: "${TEST_ACCOUNTANT_SOURCE_REVISION:?exact accountant source revision required}"
export TEST_TRANSPORT_PYTHON="${TEST_TRANSPORT_PYTHON:-python3.11}"
container=""
cleanup(){ [[ -n "$container" ]] && docker rm -fv "$container" >/dev/null 2>&1 || true; }
trap cleanup EXIT
if [[ -z "${TEST_TRANSPORT_COORDINATOR_DATABASE_URL:-}" ]]; then
  container="gefi-transport-coordinator-test-$$"
  docker run -d --name "$container" -e POSTGRES_USER=gefi -e POSTGRES_PASSWORD=fixture-only -e POSTGRES_DB=gefi_transport_test -p 127.0.0.1::5432 postgres:17 >/dev/null
  for attempt in $(seq 1 60); do if docker exec "$container" pg_isready -h 127.0.0.1 -U gefi >/dev/null 2>&1; then break; fi; sleep 1; done
  docker exec "$container" pg_isready -h 127.0.0.1 -U gefi
  port=$(docker port "$container" 5432/tcp | sed 's/.*://')
  export TEST_TRANSPORT_COORDINATOR_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_transport_test"
fi
psql "$TEST_TRANSPORT_COORDINATOR_DATABASE_URL" -Atc 'show server_version' 2>/dev/null || true
"$TEST_TRANSPORT_PYTHON" -c 'import platform, ssl; print(platform.python_implementation(), platform.python_version(), ssl.OPENSSL_VERSION)'
"$TEST_ACCOUNTANT_PYTHON" -c 'import importlib.metadata as m, platform; print(platform.python_implementation(), platform.python_version(), "dp-accounting", m.version("dp-accounting"))'
openssl version
pnpm --filter @gefi/db exec tsc --noEmit -p tsconfig.integration.json
"$TEST_TRANSPORT_PYTHON" -m unittest discover -s services/secure-aggregation/isolated-transport/tests
run_suite postgres-transport-coordinator tests/transport-coordinator.integration.ts --config vitest.transport.config.ts --reporter=verbose --hookTimeout=60000 --testTimeout=120000
printf 'PASS: actual mTLS coordinator processes under durable transport grants (one trusted host)\n'
