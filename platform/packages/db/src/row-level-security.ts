/**
 * Tables exempt from the forced row-level-security rule (#1274). The catalogue test in
 * tests/row-level-security.test.ts fails when any other table lacks FORCE ROW LEVEL SECURITY and a policy.
 *
 * TEMPORARY_EXCEPTIONS may only shrink: #1274 PR 2 gives `organizations` and `users` their own policies, and the
 * legacy model and federation tables reach a tenant only through `models` or `training_rounds`.
 */
export const RLS_TEMPORARY_EXCEPTIONS = [
  "organizations", "users",
  "scenarios", "assumptions", "calculations", "model_versions", "training_rounds", "client_updates",
  "update_commitments", "aggregation_commitments", "proof_artifacts", "privacy_budgets", "round_manifests",
  "budget_reservations", "round_roster",
] as const;

/** Tables that hold no tenant data, each with its reason. */
export const RLS_GLOBAL_TABLES: Record<string, string> = {};

/** The policy every tenant table carries. */
export const RLS_POLICY_NAME = "gefi_tenant_isolation";

/** Database roles created by scripts/setup-database-roles.sql. */
export const DATABASE_ROLES = { application: "gefi_app", migration: "gefi_migrator", operator: "gefi_operator" } as const;
