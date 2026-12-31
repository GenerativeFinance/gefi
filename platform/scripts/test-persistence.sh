#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/postgres-test-report.sh
# This script owns an isolated database container and temporary dump, never an
# existing database. It requires Docker, pnpm 10.33.3, Node >=20, and free API
# ports 18871/18872. The container's host port is assigned dynamically.
container="gefi-persistence-test-$$"
artifacts=$(mktemp -d)
cleanup() { docker rm -f "$container" >/dev/null 2>&1 || true; rm -rf "$artifacts"; }
trap cleanup EXIT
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
# PostgreSQL clients for the suites that dump and restore. Always the fixture container's own: a host client older
# than the server (GitHub runners ship PostgreSQL 16; the fixture is postgres:17) aborts the dump. The user comes from
# the URL each suite passes, so a dump the driver asks for as gefi_operator runs as gefi_operator (#1274).
restore_bin="$artifacts/pg-bin"
mkdir -p "$restore_bin"
cat > "$restore_bin/pg_dump" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
file=""; db=""; format="p"; extra=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --file) file=$2; shift 2 ;;
    --dbname) db=$2; shift 2 ;;
    --format=*) format=${1#--format=}; shift ;;
    --format) format=$2; shift 2 ;;
    --no-owner) shift ;;
    *) extra+=("$1"); shift ;;
  esac
done
user=${db#postgres://}; user=${user%%[:@]*}
docker exec "$GEFI_RESTORE_CONTAINER" pg_dump -U "$user" -d "${db##*/}" --format="$format" --no-owner "${extra[@]}" > "$file"
EOF
cat > "$restore_bin/pg_restore" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
db=""; file=""; extra=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dbname) db=$2; shift 2 ;;
    --*) extra+=("$1"); shift ;;
    *) file=$1; shift ;;
  esac
done
user=${db#postgres://}; user=${user%%[:@]*}
docker exec -i "$GEFI_RESTORE_CONTAINER" pg_restore -U "$user" -d "${db##*/}" "${extra[@]}" < "$file"
EOF
chmod +x "$restore_bin/pg_dump" "$restore_bin/pg_restore"
export GEFI_RESTORE_CONTAINER="$container" TEST_RECOVERY_PG_BIN="$restore_bin"
run_suite postgres-persistence src/repository.test.ts
# #1524 a stopped transaction or an endless statement cannot hold an institution's lock.
docker exec "$container" createdb -U gefi gefi_connection_limits_test
TEST_CONNECTION_LIMITS_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_connection_limits_test" \
  run_suite postgres-connection-limits src/connection-limits.test.ts
# Separate database for the canonical two-tenant authorization matrix.
pnpm --filter @gefi/db exec tsc --noEmit -p tsconfig.integration.json
docker exec "$container" createdb -U gefi gefi_auth_test
TEST_AUTH_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_auth_test" \
  run_suite postgres-authorization tests/authorization.test.ts
# Every registered route is classified; each tenant-protected route is checked against two tenants.
docker exec "$container" createdb -U gefi gefi_route_auth_test
TEST_AUTH_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_route_auth_test" \
  run_suite postgres-route-authorization tests/route-authorization.test.ts
# #1273 browser sessions: every revocation path, then the same suite's read-back from a pg_restore copy.
docker exec "$container" createdb -U gefi gefi_browser_session_test
TEST_BROWSER_SESSION_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_browser_session_test" \
  run_suite postgres-browser-sessions tests/browser-sessions.test.ts
docker exec "$container" pg_dump -U gefi -d gefi_browser_session_test -Fc > "$artifacts/browser-sessions.dump"
docker exec "$container" createdb -U gefi gefi_browser_session_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_browser_session_restored_test --exit-on-error < "$artifacts/browser-sessions.dump"
RESTORE_BROWSER_SESSION_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_browser_session_restored_test" \
  run_suite postgres-browser-sessions-restore tests/browser-sessions.test.ts
# #83/#112 subject-scoped audit feed: member, viewer and unavailable cases filter before the 100-event limit.
docker exec "$container" createdb -U gefi gefi_audit_scope_test
TEST_AUDIT_SCOPE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_audit_scope_test" \
TEST_AUDIT_SCOPE_EVIDENCE="$artifacts/audit-scope.json" \
  run_suite postgres-audit-scope tests/audit-scope.test.ts
# #1275 audit hash chain: migration over existing rows, concurrent writers, tampering, then a pg_restore copy.
docker exec "$container" createdb -U gefi gefi_audit_chain_test
TEST_AUDIT_CHAIN_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_audit_chain_test" \
  run_suite postgres-audit-chain tests/audit-chain.test.ts
docker exec "$container" pg_dump -U gefi -d gefi_audit_chain_test -Fc > "$artifacts/audit-chain.dump"
docker exec "$container" createdb -U gefi gefi_audit_chain_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_audit_chain_restored_test --exit-on-error < "$artifacts/audit-chain.dump"
RESTORE_AUDIT_CHAIN_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_audit_chain_restored_test" \
  run_suite postgres-audit-chain-restore tests/audit-chain.test.ts
# #1518 exit package: every table classified, one organisation's rows, withheld values, and the standalone reader.
docker exec "$container" createdb -U gefi gefi_tenant_exit_test
TEST_TENANT_EXIT_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_tenant_exit_test" \
  run_suite postgres-tenant-exit tests/tenant-exit.test.ts
# #1276 project creation, archiving and grants: concurrent retries, refusals, rollback and the restricted role.
docker exec "$container" createdb -U gefi gefi_project_admin_test
TEST_PROJECT_ADMIN_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_project_admin_test" \
  run_suite postgres-project-administration tests/project-administration.test.ts
# #1517 periodic access review over two organisations with similarly named projects.
docker exec "$container" createdb -U gefi gefi_access_review_test
TEST_ACCESS_REVIEW_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_access_review_test" \
  run_suite postgres-access-review tests/access-review.test.ts
# Agents over the Model Context Protocol: each call as the person's own route, with two institutions and ended access.
docker exec "$container" createdb -U gefi gefi_agent_interface_test
TEST_AGENT_INTERFACE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_agent_interface_test" \
  run_suite postgres-agent-interface tests/agent-interface.test.ts
# #1517 temporary access to a project: a second owner or admin approves it, and it ends.
docker exec "$container" createdb -U gefi gefi_access_elevation_test
TEST_ACCESS_ELEVATION_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_access_elevation_test" \
  run_suite postgres-access-elevations tests/access-elevations.test.ts
docker exec "$container" createdb -U gefi gefi_member_admin_test
TEST_MEMBER_ADMIN_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_member_admin_test" \
  run_suite postgres-member-administration tests/member-administration.test.ts
# #1256 My workspace: two identities through the restricted role; neither reads, changes or erases the other's rows.
docker exec "$container" createdb -U gefi gefi_personal_workspace_test
TEST_PERSONAL_WORKSPACE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_personal_workspace_test" \
  run_suite postgres-personal-workspace tests/personal-workspace.test.ts
# #1522 job outbox: duplicate and lost deliveries, expiry and redrive, cancellation against completion at twenty points.
docker exec "$container" createdb -U gefi gefi_job_dispatch_test
TEST_JOB_DISPATCH_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_job_dispatch_test" \
  run_suite postgres-job-dispatch tests/job-dispatch.test.ts
# #1525 run outputs: create-once publication by the lease holder, storage faults, download checks and cleanup.
docker exec "$container" createdb -U gefi gefi_output_store_test
TEST_OUTPUT_STORE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_output_store_test" \
  run_suite postgres-output-store tests/output-store.test.ts
# #1522 a calculation from submission to download, with the real worker client and supervisor. The container itself is
# checked by check_container.py; here the same worker program runs as a plain process.
docker exec "$container" createdb -U gefi gefi_calculation_jobs_test
TEST_CALCULATION_JOBS_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_calculation_jobs_test" \
  run_suite postgres-calculation-jobs tests/calculation-jobs.test.ts
# #1526 restored ledger and object store from different moments, compared through a checkpoint. It creates its own copies.
docker exec "$container" createdb -U gefi gefi_recovery_checkpoint_test
TEST_RECOVERY_CHECKPOINT_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_recovery_checkpoint_test" \
  run_suite postgres-recovery-checkpoint tests/recovery-checkpoint.test.ts
# Recovery reconciliation across additive migrations (#93): only a rewrite or backfill reads as changed state.
docker exec "$container" createdb -U gefi gefi_recovery_driver_test
TEST_RECOVERY_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_recovery_driver_test" \
  run_suite postgres-recovery-driver tests/recovery-driver.test.ts
docker exec "$container" createdb -U gefi gefi_contribution_test
TEST_CONTRIBUTION_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_contribution_test" \
  run_suite postgres-contribution tests/contributions.test.ts
docker exec "$container" createdb -U gefi gefi_tools_test
TEST_TOOL_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_tools_test" \
  run_suite postgres-tools tests/tools.test.ts -t 'durable financial tool lifecycle'
# #66 project boundary, reviewed lifecycle through two API processes, export digests and adversarial input.
docker exec "$container" createdb -U gefi gefi_tool_projects_test
TEST_TOOL_PROJECT_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_tool_projects_test" \
  run_suite postgres-tool-projects tests/tool-projects.test.ts
docker exec "$container" createdb -U gefi gefi_acceptance_test
TEST_ACCEPTANCE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_acceptance_test" \
  run_suite postgres-acceptance tests/acceptance.test.ts -t 'durable round acceptance and exposure'
# #113 retry lineage: the parent-attempt key accepts only a parent in the same run (characterization before any API change).
docker exec "$container" createdb -U gefi gefi_run_lineage_test
TEST_RUN_LINEAGE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_run_lineage_test" \
  run_suite postgres-run-lineage tests/run-attempt-lineage.test.ts
# The same lineage read back from a pg_restore copy: rows and constraints survive dump and restore.
docker exec "$container" pg_dump -U gefi -d gefi_run_lineage_test -Fc > "$artifacts/run-lineage.dump"
docker exec "$container" createdb -U gefi gefi_run_lineage_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_run_lineage_restored_test --exit-on-error < "$artifacts/run-lineage.dump"
RESTORE_RUN_LINEAGE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_run_lineage_restored_test" \
  run_suite postgres-run-lineage-restore tests/run-attempt-lineage.test.ts
docker exec "$container" createdb -U gefi gefi_governance_test
TEST_GOVERNANCE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_governance_test" \
  run_suite postgres-governance tests/governance.test.ts -t 'durable scoped governance'
# #188-#192 grounded drafts: authorized sources, blocked provider attempts, independent review and export.
docker exec "$container" createdb -U gefi gefi_grounded_test
TEST_GROUNDED_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_grounded_test" \
  run_suite postgres-grounding tests/generative-grounding.test.ts -t 'durable authorized grounding and draft review'
docker exec "$container" createdb -U gefi gefi_billing_test
TEST_BILLING_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_billing_test" \
  run_suite postgres-billing tests/billing.test.ts -t 'durable billing and entitlement reconciliation'
docker exec "$container" createdb -U gefi gefi_billing_scenario_test
TEST_BILLING_SCENARIO_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_billing_scenario_test" \
BILLING_SCENARIO_STATE="$artifacts/billing-scenarios.json" \
  run_suite postgres-billing-scenarios tests/billing-scenarios.test.ts -t '^customer-visible billing outcomes'
# #1523 approved cap, funds and slot reserved together, costs of every attempt, one settlement. Invented prices.
docker exec "$container" createdb -U gefi gefi_spend_cap_test
TEST_SPEND_CAP_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_spend_cap_test" \
  run_suite postgres-spend-cap tests/spend-cap.test.ts
# AI token allowances, bought credits and usage history, through the restricted roles. No price and no payment.
docker exec "$container" createdb -U gefi gefi_token_allowance_test
TEST_TOKEN_ALLOWANCE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_token_allowance_test" \
  run_suite postgres-token-allowance tests/token-allowance.test.ts
# #2262 the disabled assistant gate joined with that ledger: one hold and one settlement whatever happens to the attempts. No provider.
docker exec "$container" createdb -U gefi gefi_assistance_metering_test
TEST_ASSISTANCE_METERING_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_assistance_metering_test" \
  run_suite postgres-assistance-metering tests/assistance-metering.test.ts
# #1527 internal service report: 100 operations, 120 attempts, lost responses read again and lost outcome records.
docker exec "$container" createdb -U gefi gefi_service_report_test
TEST_SERVICE_REPORT_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_service_report_test" \
  run_suite postgres-service-report tests/service-report.test.ts
docker exec "$container" createdb -U gefi gefi_identity_test
TEST_IDENTITY_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_identity_test" \
  run_suite postgres-identity tests/identity-composition.test.ts
docker exec "$container" createdb -U gefi gefi_genuine_test
TEST_GENUINE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_genuine_test" \
  run_suite postgres-verifier tests/genuine-verifier.test.ts -t 'durable verifier-v2 admission and numeric scope'
# Migration ordering: fresh install, upgrade, both merge orders of two appended entries, and a backdated entry Drizzle skips.
docker exec "$container" createdb -U gefi gefi_migration_order_test
TEST_MIGRATION_ORDER_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_migration_order_test" \
  run_suite postgres-migration-order tests/migration-order.test.ts
# A connection PostgreSQL ends inside a transaction: the process survives and nothing reaches the next transaction.
docker exec "$container" createdb -U gefi gefi_connection_loss_test
TEST_CONNECTION_LOSS_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_connection_loss_test" \
  run_suite postgres-connection-loss tests/connection-loss.test.ts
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
# pg_dump uses a consistent MVCC snapshot of all tables (including migrations). As docs/persistence.md says, the roles
# script runs after the migrations, and gefi_operator, which is no superuser, makes the dump and the restore (#1274).
docker exec -i "$container" psql -U gefi -d gefi_test -q -v ON_ERROR_STOP=1 < packages/db/scripts/setup-database-roles.sql
docker exec "$container" pg_dump -U gefi_operator -d gefi_test -Fc > "$artifacts/accepted-state.dump"
docker exec "$container" createdb -U gefi -O gefi_migrator gefi_restored_test
docker exec -i "$container" pg_restore -U gefi_operator --role=gefi_migrator -d gefi_restored_test --exit-on-error < "$artifacts/accepted-state.dump"
export RESTORE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_restored_test"
run_suite postgres-restore src/restore.test.ts
# #1285 scheduled restore check: pg_dump of a migrated source, restored into an isolated copy.
export TEST_RESTORE_CHECK_ADMIN_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/postgres"
export TEST_RESTORE_CHECK_PG_BIN="$restore_bin"
run_suite postgres-restore-check tests/restore-check.test.ts
docker exec "$container" psql -U gefi -d gefi_restored_test -c \
  'select id, hash, created_at from drizzle.__drizzle_migrations order by id;'
# Tool proposals/artifact bytes are included in an independent restored fixture.
docker exec "$container" pg_dump -U gefi -d gefi_tools_test -Fc > "$artifacts/tools.dump"
docker exec "$container" createdb -U gefi gefi_tools_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_tools_restored_test --exit-on-error < "$artifacts/tools.dump"
TEST_TOOL_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_tools_test" \
RESTORE_TOOL_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_tools_restored_test" \
  run_suite postgres-tools-restore tests/tools.test.ts -t 'restored tool lifecycle'
# Critical financial-tool read repeated through the API process against a restored copy.
docker exec "$container" pg_dump -U gefi -d gefi_tool_projects_test -Fc > "$artifacts/tool-projects.dump"
docker exec "$container" createdb -U gefi gefi_tool_projects_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_tool_projects_restored_test --exit-on-error < "$artifacts/tool-projects.dump"
TEST_TOOL_PROJECT_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_tool_projects_test" \
RESTORE_TOOL_PROJECT_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_tool_projects_restored_test" \
  run_suite postgres-tool-projects-restore tests/tool-projects.test.ts
docker exec "$container" pg_dump -U gefi -d gefi_acceptance_test -Fc > "$artifacts/acceptance.dump"
docker exec "$container" createdb -U gefi gefi_acceptance_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_acceptance_restored_test --exit-on-error < "$artifacts/acceptance.dump"
TEST_ACCEPTANCE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_acceptance_test" \
RESTORE_ACCEPTANCE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_acceptance_restored_test" \
  run_suite postgres-acceptance-restore tests/acceptance.test.ts -t 'restored acceptance and exposure journal'
docker exec "$container" pg_dump -U gefi -d gefi_governance_test -Fc > "$artifacts/governance.dump"
docker exec "$container" createdb -U gefi gefi_governance_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_governance_restored_test --exit-on-error < "$artifacts/governance.dump"
TEST_GOVERNANCE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_governance_test" \
RESTORE_GOVERNANCE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_governance_restored_test" \
  run_suite postgres-governance-restore tests/governance.test.ts -t 'restored governance history'
docker exec "$container" pg_dump -U gefi -d gefi_audit_scope_test -Fc > "$artifacts/audit-scope.dump"
docker exec "$container" createdb -U gefi gefi_audit_scope_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_audit_scope_restored_test --exit-on-error < "$artifacts/audit-scope.dump"
RESTORE_AUDIT_SCOPE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_audit_scope_restored_test" \
TEST_AUDIT_SCOPE_EVIDENCE="$artifacts/audit-scope.json" \
  run_suite postgres-audit-scope-restore tests/audit-scope.test.ts
docker exec "$container" pg_dump -U gefi -d gefi_grounded_test -Fc > "$artifacts/grounding.dump"
docker exec "$container" createdb -U gefi gefi_grounded_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_grounded_restored_test --exit-on-error < "$artifacts/grounding.dump"
TEST_GROUNDED_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_grounded_test" \
RESTORE_GROUNDED_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_grounded_restored_test" \
  run_suite postgres-grounding-restore tests/generative-grounding.test.ts -t 'restored grounded drafts'
docker exec "$container" pg_dump -U gefi -d gefi_billing_test -Fc > "$artifacts/billing.dump"
docker exec "$container" createdb -U gefi gefi_billing_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_billing_restored_test --exit-on-error < "$artifacts/billing.dump"
TEST_BILLING_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_billing_test" \
RESTORE_BILLING_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_billing_restored_test" \
  run_suite postgres-billing-restore tests/billing.test.ts -t 'restored billing ledger'
docker exec "$container" pg_dump -U gefi -d gefi_billing_scenario_test -Fc > "$artifacts/billing-scenarios.dump"
docker exec "$container" createdb -U gefi gefi_billing_scenario_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_billing_scenario_restored_test --exit-on-error < "$artifacts/billing-scenarios.dump"
TEST_BILLING_SCENARIO_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_billing_scenario_test" \
RESTORE_BILLING_SCENARIO_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_billing_scenario_restored_test" \
BILLING_SCENARIO_STATE="$artifacts/billing-scenarios.json" \
  run_suite postgres-billing-scenarios-restore tests/billing-scenarios.test.ts -t 'restored customer-visible billing outcomes'
docker exec "$container" pg_dump -U gefi -d gefi_genuine_test -Fc > "$artifacts/genuine.dump"
docker exec "$container" createdb -U gefi gefi_genuine_restored_test
docker exec -i "$container" pg_restore -U gefi -d gefi_genuine_restored_test --exit-on-error < "$artifacts/genuine.dump"
TEST_GENUINE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_genuine_test" \
RESTORE_GENUINE_DATABASE_URL="postgres://gefi:fixture-only@127.0.0.1:${port}/gefi_genuine_restored_test" \
  run_suite postgres-verifier-restore tests/genuine-verifier.test.ts -t 'restored numeric verification metadata'
printf 'PASS: migration, restart, concurrent acceptance, tenant invariants, and restore fixture\n'
