#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# This script owns an isolated database container and temporary dump, never an
# existing database. It requires Docker, pnpm 10.33.3, Node >=20, and free API
# ports 18871/18872. The container's host port is assigned dynamically.
container="gefi-persistence-test-$$"
artifacts=$(mktemp -d)
cleanup() { docker rm -f "$container" >/dev/null 2>&1 || true; rm -rf "$artifacts"; }
trap cleanup EXIT
# Report each real database phase independently when the canonical runner requests it.
run_suite() {
  local name=$1
  local test_file=$2
  shift 2
  shift 2
  shift 2
  local -a reporters=()
  if [[ -n "${GEFI_POSTGRES_REPORT_DIR:-}" ]]; then
    reporters=(--reporter=default --reporter=json "--outputFile.json=$GEFI_POSTGRES_REPORT_DIR/$name.json")
  fi
  pnpm --filter @gefi/db exec vitest run "$test_file" "$@" "${reporters[@]}"
}
# Ephemeral local fixture credentials only; never use these for a deployed DB.
docker run -d --name "$container" -e POSTGRES_USER=gefi -e POSTGRES_PASSWORD=fixture-only \
  -e POSTGRES_DB=gefi_test -p 127.0.0.1::5432 postgres:17 > /dev/null
for attempt in $(seq 1 60); do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U gefi >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$container" pg_isready -h 127.0.0.1 -U gefi
port=$(docker port "$container" 5432/tcp | sed 's/.*://')
export TEST_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_test"
docker exec "$container" psql -U gefi -d gefi_test -Atc 'select version();'
run_suite postgres-persistence src/repository.test.ts
# Separate database for the canonical two-tenant authorization matrix.
pnpm --filter @gefi/db exec tsc --noEmit -p tsconfig.integration.json
docker exec "$container" createdb -U gefi gefi_auth_test
TEST_AUTH_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_auth_test" \
  run_suite postgres-authorization tests/authorization.test.ts
docker exec "$container" createdb -U gefi gefi_contribution_test
TEST_CONTRIBUTION_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_contribution_test" \
  run_suite postgres-contribution tests/contributions.test.ts
docker exec "$container" createdb -U gefi gefi_tools_test
TEST_TOOL_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_tools_test" \
  pnpm --filter @gefi/db exec vitest run tests/tools.test.ts -t 'durable financial tool lifecycle'
docker exec "$container" createdb -U gefi gefi_acceptance_test
TEST_ACCEPTANCE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_acceptance_test" \
  pnpm --filter @gefi/db exec vitest run tests/acceptance.test.ts -t 'durable round acceptance and exposure'
docker exec "$container" createdb -U gefi gefi_governance_test
TEST_GOVERNANCE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_governance_test" \
  pnpm --filter @gefi/db exec vitest run tests/governance.test.ts -t 'durable scoped governance'
docker exec "$container" createdb -U gefi gefi_billing_test
TEST_BILLING_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_billing_test" \
  pnpm --filter @gefi/db exec vitest run tests/billing.test.ts -t 'durable billing and entitlement reconciliation'
docker exec "$container" createdb -U gefi gefi_identity_test
TEST_IDENTITY_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_identity_test" \
  run_suite postgres-identity tests/identity-composition.test.ts
docker exec "$container" createdb -U gefi gefi_genuine_test
TEST_GENUINE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_genuine_test" \
  pnpm --filter @gefi/db exec vitest run tests/genuine-verifier.test.ts -t 'durable verifier-v2 admission and numeric scope'
# Verify durable rows survive a database restart, as well as API process restarts.
docker restart "$container" >/dev/null
for attempt in $(seq 1 60); do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U gefi >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$container" pg_isready -h 127.0.0.1 -U gefi
# Docker can reassign an ephemeral host port when the container restarts.
port=$(docker port "$container" 5432/tcp | sed 's/.*://')
export TEST_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_test"
# pg_dump uses a consistent MVCC snapshot of all tables (including migrations).
docker exec "$container" pg_dump -U gefi -d gefi_test -Fc > "$artifacts/accepted-state.dump"
docker exec "$container" createdb -U gefi gefi_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_restored_test --exit-on-error < "$artifacts/accepted-state.dump"
export RESTORE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_restored_test"
run_suite postgres-restore src/restore.test.ts
docker exec "$container" psql -U gefi -d gefi_restored_test -c \
  'select id, hash, created_at from drizzle.__drizzle_migrations order by id;'
# Tool proposals/artifact bytes are included in an independent restored fixture.
docker exec "$container" pg_dump -U gefi -d gefi_tools_test -Fc > "$artifacts/tools.dump"
docker exec "$container" createdb -U gefi gefi_tools_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_tools_restored_test --exit-on-error < "$artifacts/tools.dump"
TEST_TOOL_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_tools_test" \
RESTORE_TOOL_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_tools_restored_test" \
  pnpm --filter @gefi/db exec vitest run tests/tools.test.ts -t 'restored tool lifecycle'
docker exec "$container" pg_dump -U gefi -d gefi_acceptance_test -Fc > "$artifacts/acceptance.dump"
docker exec "$container" createdb -U gefi gefi_acceptance_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_acceptance_restored_test --exit-on-error < "$artifacts/acceptance.dump"
TEST_ACCEPTANCE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_acceptance_test" \
RESTORE_ACCEPTANCE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_acceptance_restored_test" \
  pnpm --filter @gefi/db exec vitest run tests/acceptance.test.ts -t 'restored acceptance and exposure journal'
docker exec "$container" pg_dump -U gefi -d gefi_governance_test -Fc > "$artifacts/governance.dump"
docker exec "$container" createdb -U gefi gefi_governance_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_governance_restored_test --exit-on-error < "$artifacts/governance.dump"
TEST_GOVERNANCE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_governance_test" \
RESTORE_GOVERNANCE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_governance_restored_test" \
  pnpm --filter @gefi/db exec vitest run tests/governance.test.ts -t 'restored governance history'
docker exec "$container" pg_dump -U gefi -d gefi_billing_test -Fc > "$artifacts/billing.dump"
docker exec "$container" createdb -U gefi gefi_billing_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_billing_restored_test --exit-on-error < "$artifacts/billing.dump"
TEST_BILLING_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_billing_test" \
RESTORE_BILLING_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_billing_restored_test" \
  pnpm --filter @gefi/db exec vitest run tests/billing.test.ts -t 'restored billing ledger'
docker exec "$container" pg_dump -U gefi -d gefi_genuine_test -Fc > "$artifacts/genuine.dump"
docker exec "$container" createdb -U gefi gefi_genuine_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_genuine_restored_test --exit-on-error < "$artifacts/genuine.dump"
TEST_GENUINE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_genuine_test" \
RESTORE_GENUINE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_genuine_restored_test" \
  pnpm --filter @gefi/db exec vitest run tests/genuine-verifier.test.ts -t 'restored numeric verification metadata'
printf 'PASS: migration, restart, concurrent acceptance, tenant invariants, and restore fixture\n'
