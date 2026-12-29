#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh

fixture="gefi-rls-test-$$"
clients=$(mktemp -d)
cleanup() {
  docker rm -fv "$fixture" >/dev/null 2>&1 || true
  rm -rf "$clients"
}
trap cleanup EXIT

# Dedicated disposable fixture. The test creates several PostgreSQL roles with no passwords.
docker run -d --name "$fixture" -e POSTGRES_USER=gefi -e POSTGRES_DB=gefi_rls_test \
  -e POSTGRES_HOST_AUTH_METHOD=trust -p 127.0.0.1::5432 postgres:17 >/dev/null
for attempt in $(seq 1 60); do
  if docker exec "$fixture" pg_isready -h 127.0.0.1 -U gefi >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$fixture" pg_isready -h 127.0.0.1 -U gefi

export GEFI_RLS_FIXTURE="$fixture"
export GEFI_RLS_PORT
GEFI_RLS_PORT=$(docker port "$fixture" 5432/tcp | sed 's/.*://')
export TEST_RLS_DATABASE_URL="postgres://gefi@127.0.0.1:$GEFI_RLS_PORT/gefi_rls_test"

# Use the database image's own client tools. Inside the container only its loopback port is needed.
cat >"$clients/client" <<'CLIENT'
#!/usr/bin/env bash
set -euo pipefail
client=${0##*/}
args=()
for arg in "$@"; do
  if [[ "$arg" == postgres://* ]]; then
    case "$arg" in
      "postgres://gefi_operator@127.0.0.1:$GEFI_RLS_PORT/gefi_rls_test"|"postgres://gefi_operator@127.0.0.1:$GEFI_RLS_PORT/gefi_rls_test_restored")
        arg=${arg/"127.0.0.1:$GEFI_RLS_PORT"/"127.0.0.1:5432"}
        ;;
      *) echo "Unexpected database selection for the RLS fixture" >&2; exit 1 ;;
    esac
  fi
  args+=("$arg")
done
exec docker exec -i "$GEFI_RLS_FIXTURE" "$client" "${args[@]}"
CLIENT
chmod +x "$clients/client"
ln -s client "$clients/pg_dump"
ln -s client "$clients/pg_restore"
PG_DUMP="$clients/pg_dump" PG_RESTORE="$clients/pg_restore" \
  run_suite postgres-row-level-security tests/row-level-security.test.ts --reporter=verbose

# Keep the existing superuser matrix and exercise the same routes through the restricted role in a fresh database.
docker exec "$fixture" createdb -U gefi gefi_restricted_routes_test
TEST_AUTH_DATABASE_URL="postgres://gefi@127.0.0.1:$GEFI_RLS_PORT/gefi_restricted_routes_test" \
  TEST_AUTH_APPLICATION_ROLE=1 run_suite postgres-row-level-security-routes tests/route-authorization.test.ts --reporter=verbose

# #1524 many, stopped and abandoned requests, and lost connections, against one institution's lock through the restricted role.
docker exec "$fixture" createdb -U gefi gefi_database_load_test
TEST_DATABASE_LOAD_URL="postgres://gefi@127.0.0.1:$GEFI_RLS_PORT/gefi_database_load_test" \
  run_suite postgres-database-load tests/database-load.test.ts --reporter=verbose

# #2307 one page of the valuation history, compared with the reader that loads the whole organisation.
docker exec "$fixture" createdb -U gefi gefi_valuation_history_test
TEST_VALUATION_HISTORY_DATABASE_URL="postgres://gefi@127.0.0.1:$GEFI_RLS_PORT/gefi_valuation_history_test" \
  run_suite postgres-valuation-history tests/valuation-history.test.ts --reporter=verbose
