import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Sql } from "postgres";
import { DATABASE_ROLES } from "../src/row-level-security.js";

/** The same database, as the role the API uses. The password is the fixture's own. */
export function applicationUrl(url: string) {
  const restricted = new URL(url);
  restricted.username = DATABASE_ROLES.application;
  restricted.password = "fixture-only";
  return restricted.toString();
}

/** Gives the migrated database its roles, so a suite serves through `gefi_app` with row-level security on (#1274).
 * A superuser would pass without a grant or a policy that the API needs. */
export async function setUpApplicationRole(admin: Sql) {
  await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
  await admin.unsafe(`alter role ${DATABASE_ROLES.application} password 'fixture-only'`);
  const [role] = await admin`select rolsuper, rolbypassrls from pg_roles where rolname = ${DATABASE_ROLES.application}`;
  if (!role || role.rolsuper || role.rolbypassrls) throw new Error("application_role_not_restricted");
}
