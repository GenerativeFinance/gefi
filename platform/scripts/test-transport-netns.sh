#!/usr/bin/env bash
# Bounded #79/#76 distinct-address integration: the actual Python mTLS coordinator, participants and recipients each
# in their own Linux network namespace (one host), verifying the coordinator by hostname; the durable grant route
# (#419) over HTTPS under a separate private CA; disposable PostgreSQL; the pinned accountant. Also the recipient
# deadline / delayed-dispatch cases and a restart of the grant service (and PostgreSQL when
# TEST_TRANSPORT_POSTGRES_RESTART_COMMAND is given). Requires root and iproute2 (ip netns).
# Uses TEST_TRANSPORT_COORDINATOR_DATABASE_URL when given (a dedicated *_test database that will be wiped), otherwise a
# disposable postgres:17 container. Writes topology-probe.json and netns-cases.json to TEST_TRANSPORT_EVIDENCE_DIR when
# set. Exits non-zero on any failure or skip.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh
: "${TEST_ACCOUNTANT_PYTHON:?actual pinned accountant Python required}"
: "${TEST_ACCOUNTANT_ROOT:?accountant checkout required}"
: "${TEST_ACCOUNTANT_SOURCE_REVISION:?exact accountant source revision required}"
[[ $(id -u) -eq 0 ]] || { echo 'root required for network namespaces' >&2; exit 2; }
command -v ip >/dev/null || { echo 'iproute2 (ip) required' >&2; exit 2; }
export TEST_TRANSPORT_PYTHON="${TEST_TRANSPORT_PYTHON:-python3.11}"
transport=services/secure-aggregation/isolated-transport
work=$(mktemp -d)
export TEST_TRANSPORT_TOPOLOGY="$work/topology.json"
container=""
cleanup(){
  "$TEST_TRANSPORT_PYTHON" "$transport/topology.py" teardown --topology "$TEST_TRANSPORT_TOPOLOGY" >/dev/null 2>&1 || true
  [[ -n "$container" ]] && docker rm -fv "$container" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
if [[ -z "${TEST_TRANSPORT_COORDINATOR_DATABASE_URL:-}" ]]; then
  container="gefi-transport-netns-test-$$"
  docker run -d --name "$container" -e POSTGRES_USER=gefi -e POSTGRES_PASSWORD=fixture-only -e POSTGRES_DB=gefi_transport_test -p 127.0.0.1::5432 postgres:17 >/dev/null
  for attempt in $(seq 1 60); do if docker exec "$container" pg_isready -h 127.0.0.1 -U gefi >/dev/null 2>&1; then break; fi; sleep 1; done
  docker exec "$container" pg_isready -h 127.0.0.1 -U gefi
  port=$(docker port "$container" 5432/tcp | sed 's/.*://')
  export TEST_TRANSPORT_COORDINATOR_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_transport_test"
  export TEST_TRANSPORT_POSTGRES_RESTART_COMMAND="${TEST_TRANSPORT_POSTGRES_RESTART_COMMAND:-docker restart $container && until docker exec $container pg_isready -h 127.0.0.1 -U gefi; do sleep 1; done}"
fi
psql "$TEST_TRANSPORT_COORDINATOR_DATABASE_URL" -Atc 'show server_version' 2>/dev/null || true
"$TEST_TRANSPORT_PYTHON" -c 'import platform, ssl; print(platform.python_implementation(), platform.python_version(), ssl.OPENSSL_VERSION)'
"$TEST_ACCOUNTANT_PYTHON" -c 'import importlib.metadata as m, platform; print(platform.python_implementation(), platform.python_version(), "dp-accounting", m.version("dp-accounting"))'
openssl version; ip -V; uname -sr
pnpm --filter @gefi/db exec tsc --noEmit -p tsconfig.integration.json
"$TEST_TRANSPORT_PYTHON" -m unittest discover -s "$transport/tests"
(cd "$transport" && "$TEST_TRANSPORT_PYTHON" dispatch_reply_check.py)
"$TEST_TRANSPORT_PYTHON" "$transport/topology.py" setup --out "$TEST_TRANSPORT_TOPOLOGY"
"$TEST_TRANSPORT_PYTHON" "$transport/topology.py" probe --topology "$TEST_TRANSPORT_TOPOLOGY" > "$work/topology-probe.json"
cat "$work/topology-probe.json"
[[ -n "${TEST_TRANSPORT_EVIDENCE_DIR:-}" ]] && cp "$work/topology-probe.json" "$TEST_TRANSPORT_TOPOLOGY" "$TEST_TRANSPORT_EVIDENCE_DIR/"
run_suite postgres-transport-netns tests/transport-netns.integration.ts --config vitest.transport-netns.config.ts --reporter=verbose --hookTimeout=60000 --testTimeout=120000
printf 'PASS: actual mTLS roles in separate network namespaces under durable transport grants (one host)\n'
