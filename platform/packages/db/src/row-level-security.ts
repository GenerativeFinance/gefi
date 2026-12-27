/**
 * Tables exempt from the forced row-level-security rule (#1274). The catalogue test in
 * tests/row-level-security.test.ts fails when any other table lacks FORCE ROW LEVEL SECURITY and a policy.
 *
 * Empty since migration 0036 (#1274 PR 2). Adding a table here weakens tenant isolation and needs its own review.
 */
export const RLS_TEMPORARY_EXCEPTIONS: readonly string[] = [];

/**
 * Tables without an organization_id column whose policy derives the tenant from a parent row (migration 0036).
 * `organizations` matches its own id; `users` is visible through a membership of the current tenant.
 */
export const RLS_DERIVED_TENANT_TABLES: Record<string, string> = {
  organizations: "id",
  users: "memberships.user_id",
  model_versions: "models.id", scenarios: "models.id", assumptions: "models.id", calculations: "models.id",
  training_rounds: "models.id", privacy_budgets: "models.id", budget_reservations: "models.id",
  round_manifests: "training_rounds.id", round_roster: "training_rounds.id", client_updates: "training_rounds.id",
  update_commitments: "training_rounds.id", aggregation_commitments: "training_rounds.id", proof_artifacts: "training_rounds.id",
};

/**
 * My workspace (#1256): tables whose policy requires the person as well as the organisation (migrations 0060 and 0061), so an
 * organisation request reads none of their rows. `personal_workspaces` may be read by any personal request of the partition,
 * because the enrolment cap counts its rows; a row is written for the current person only.
 */
export const RLS_PERSONAL_TABLES = ["personal_workspaces", "personal_sessions", "personal_runs", "personal_reports", "personal_report_checks"] as const;

/** Tables on which gefi_app may never INSERT or DELETE: provisioning runs as gefi_operator or gefi_migrator. */
export const RLS_PROVISIONING_ONLY_TABLES = ["organizations", "users"] as const;

/** Tables that hold no tenant data, each with its reason. */
export const RLS_GLOBAL_TABLES: Record<string, string> = {};

/** The policy every tenant table carries. */
export const RLS_POLICY_NAME = "gefi_tenant_isolation";

/** Database roles created by scripts/setup-database-roles.sql. */
export const DATABASE_ROLES = { application: "gefi_app", migration: "gefi_migrator", operator: "gefi_operator" } as const;
