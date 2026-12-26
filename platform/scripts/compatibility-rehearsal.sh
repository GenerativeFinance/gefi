#!/usr/bin/env bash
# Does a saved financial result survive an upgrade and an API rollback? (#1514)
#
#   compatibility-rehearsal.sh <old platform/ checkout> <new platform/ checkout> <empty output directory>
#
# Both checkouts need `pnpm install --frozen-lockfile`. Needs Docker, node, pnpm and TEST_CASH_PYTHON (the reviewed Python).
# It runs each version's own cash suite, which compares exact bytes, units, manifests and refusal codes:
#   1  old API, old schema: creates the results
#   2  new API reads them after the new migrations
#   3  old API reads them after the new migrations (a rolled-back API)
#   4  old API writes new results on the new schema
#   5  new API reads the database of step 3 (the forward fix after a rollback)
# and then the new version's audit-chain verifier, where it exists, on what steps 4 and 5 left. Fictional data, throwaway database.
# A step that did not run stops the rehearsal. A failed test does not: read the list, because a schema may refuse an old writer on
# purpose. The exit status is 1 when step 1 failed or an audit chain is broken.
set -euo pipefail
old="$(cd "$1" && pwd)"; new="$(cd "$2" && pwd)"; mkdir -p "$3"; out="$(cd "$3" && pwd)"
: "${TEST_CASH_PYTHON:?set an absolute path to the reviewed Python interpreter}"
container="gefi-compatibility-$$"
trap 'docker rm -f "$container" >/dev/null 2>&1 || true' EXIT
docker run -d --name "$container" -e POSTGRES_USER=gefi -e POSTGRES_PASSWORD=fixture-only -e POSTGRES_DB=gefi_old_test -p 127.0.0.1::5432 postgres:17 >/dev/null
port="$(docker port "$container" 5432/tcp | sed 's/.*://')"
for _ in $(seq 60); do docker exec "$container" pg_isready -h 127.0.0.1 -U gefi -d gefi_old_test -q && break; sleep 0.5; done
url="postgres://gefi:fixture-only@127.0.0.1:$port"
failed=0

suite() { # <name> <checkout> <database> [restored]
  local report="$out/$1.json"
  (cd "$2/packages/db" && env ${4:+TEST_CASH_RESTORED=1} TEST_CASH_DATABASE_URL="$url/$3" npx vitest run tests/cash-runs.test.ts \
    --reporter=json --outputFile="$report" >"$out/$1.log" 2>&1) || [ "${1%%-*}" != 1 ] || failed=1
  node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1])); console.log(`${process.argv[2]}: ${r.numPassedTests} passed, ${r.numFailedTests} failed`);
    for (const t of r.testResults.flatMap(f=>f.assertionResults)) if (t.status==="failed") console.log("  failed:", t.title);
    if (!r.numPassedTests) process.exit(1)' "$report" "$1"
}
migrate() { # The new version's migrations, applied to <database>
  (cd "$new/packages/db" && node --input-type=module -e '
    import postgres from "postgres"; import { drizzle } from "drizzle-orm/postgres-js"; import { migrate } from "drizzle-orm/postgres-js/migrator";
    const sql = postgres(process.argv[1], { max: 1, onnotice() {} }); await migrate(drizzle(sql), { migrationsFolder: "drizzle" });
    console.log("migrations applied:", (await sql`select count(*)::int as n from drizzle.__drizzle_migrations`)[0].n); await sql.end();' "$url/$1")
}
create() { docker exec "$container" createdb -U gefi "$@"; }

for tree in "$old" "$new"; do git -C "$tree" log -1 --format="%h %cs $(basename "$(dirname "$tree")")"; done
suite 1-old-api-creates-results "$old" gefi_old_test
create -T gefi_old_test gefi_upgraded_test; migrate gefi_upgraded_test
create -T gefi_upgraded_test gefi_rolled_back_test
suite 2-new-api-reads-old-results "$new" gefi_upgraded_test restored
suite 3-old-api-reads-on-new-schema "$old" gefi_rolled_back_test restored
create gefi_rollback_writes_test; migrate gefi_rollback_writes_test
suite 4-old-api-writes-on-new-schema "$old" gefi_rollback_writes_test
suite 5-new-api-returns-after-rollback "$new" gefi_rolled_back_test restored
if [ -f "$new/packages/db/src/audit-chain-cli.ts" ]; then
  for database in gefi_rollback_writes_test gefi_rolled_back_test; do
    status=0
    (cd "$new/apps/api" && AUDIT_CHAIN_DATABASE_URL="$url/$database" npx tsx ../../packages/db/src/audit-chain-cli.ts >"$out/audit-chain-$database.json") || status=$?
    echo "audit chain in $database: exit $status (0 intact, 1 broken)"; [ "$status" = 0 ] || failed=1
  done
fi
exit "$failed"
