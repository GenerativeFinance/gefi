import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { assertPostgresMigrations } from "./migration-state.js";

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
const rolesFile = new URL("../scripts/setup-database-roles.sql", import.meta.url);
/** Any fixed number: two deployments at once must not both migrate. */
const DEPLOY_LOCK = 1274_1283;

export type DeployStep = "migrate" | "setup";
export type DeployOptions = {
  /** A role that may use `gefi_operator`, for example the break-glass group of managed PostgreSQL. `setup` only. */
  operatorMember?: string;
  /** Creates pgAudit, which the provider must have loaded, so that changes are logged. `setup` only. */
  audit?: boolean;
  rolesScript?: string;
};

/**
 * Applies the tracked migrations, and for `setup` also the database roles, with production packages only.
 * `migrate` runs as `gefi_migrator`; `setup` runs once on a new database, as its administrator. Both may be repeated;
 * later migrations always go through `migrate`.
 */
export async function deployDatabase(connectionString: string, step: DeployStep, options: DeployOptions = {}): Promise<void> {
  const client = postgres(connectionString, { max: 1, connect_timeout: 10, onnotice: () => {} });
  try {
    const [{ locked }] = await client<{ locked: boolean }[]>`select pg_try_advisory_lock(${DEPLOY_LOCK}) as locked`;
    if (!locked) throw new Error("database_deployment_already_running");
    // Checked first, because without it a migration fails halfway through with a message that does not name the cause.
    const [{ sees }] = await client<{ sees: boolean }[]>`select rolsuper or rolbypassrls as sees from pg_roles where rolname = current_user`;
    if (!sees) throw new Error("database_deployment_role_needs_bypassrls");
    // Once gefi_migrator owns the journal, only it can migrate; a repeated setup then renews roles and grants only.
    const [{ handedOver }] = await client<{ handedOver: boolean }[]>`
      select exists(select 1 from pg_namespace where nspname = 'drizzle' and pg_get_userbyid(nspowner) = 'gefi_migrator') as "handedOver"`;
    if (step === "migrate" || !handedOver) {
      await migrate(drizzle(client), { migrationsFolder });
      await assertPostgresMigrations(connectionString);
    }
    if (step === "setup") {
      // One transaction, so a refused attribute leaves no half-made roles.
      await client.begin(async sql => {
        if (options.audit) await sql`create extension if not exists pgaudit`;
        await sql.unsafe(options.rolesScript ?? readFileSync(rolesFile, "utf8"));
        if (options.operatorMember) {
          // Quoted here: the driver's own identifier helper splits a name at each dot, and these names are email addresses.
          await sql.unsafe(`grant gefi_operator to "${options.operatorMember.replaceAll('"', '""')}"`);
        }
      });
    }
  } finally {
    await client.end({ timeout: 5 });
  }
}
