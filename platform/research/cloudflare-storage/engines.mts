// Starts the three engines #1519 compares. Synthetic data only; every store here is disposable.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { valuationOptionsFromEnvironment } from "../../apps/api/src/valuation-producer.js";
import { admissionBundleOptionsFromEnvironment } from "../../apps/api/src/admission-bundle-runtime.js";
import { createApp } from "../../apps/api/src/index.js";
import type { ApiSecurity } from "../../apps/api/src/authorization.js";
import { postgresRepository, repositoryRules, type Repository } from "../../packages/db/src/repository.js";
import { candidateRepository, type Reference, type Send } from "./repository.mjs";

export const root = fileURLToPath(new URL("../../", import.meta.url));
const db = createRequire(new URL("../../packages/db/package.json", import.meta.url));
const cloudflare = createRequire(new URL("../../../infrastructure/cloudflare/package.json", import.meta.url));
export const workerdRequire = createRequire(cloudflare.resolve("wrangler/package.json"));
const { Miniflare, convertV4MiniflareOptions } = workerdRequire("miniflare");
const postgres = db("postgres") as (url: string, options?: object) => any; // Not resolvable from this folder, so untyped here.
export const versions = { node: process.version, wrangler: cloudflare("wrangler/package.json").version as string };

export const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
export const TENANTS = [
  { org: "c1519000-0000-4000-8000-00000000000a", user: "c1519000-0000-4000-8000-0000000000a1", subject: "github|15190001", token: "Bearer gho_parityA" },
  { org: "c1519000-0000-4000-8000-00000000000b", user: "c1519000-0000-4000-8000-0000000000b1", subject: "github|15190002", token: "Bearer gho_parityB" },
] as const;
export type Tenant = (typeof TENANTS)[number];
export const PROJECT = "storage-parity";
export const PERMISSIONS = ["models:read", "models:write", "models:activate", "runs:read", "runs:write", "evidence:read", "evidence:write"];

/** The reference URL must name an empty, disposable database, because this migrates and fills it. */
export function referenceUrl() {
  const text = process.env.GEFI_PARITY_DATABASE_URL;
  if (!text || !/^gefi_storage_parity[a-z_]*$/.test(new URL(text).pathname.slice(1))) {
    throw new Error("GEFI_PARITY_DATABASE_URL must name a disposable database called gefi_storage_parity*");
  }
  return text;
}

export async function prepareReference(url: string) {
  const sql = postgres(url, { onnotice: () => {} });
  const { drizzle } = db("drizzle-orm/postgres-js"), { migrate } = db("drizzle-orm/postgres-js/migrator");
  await migrate(drizzle(sql), { migrationsFolder: `${root}packages/db/drizzle` });
  await sql.unsafe(readFileSync(`${root}packages/db/scripts/setup-database-roles.sql`, "utf8"));
  for (const { org, user, subject } of TENANTS) {
    await sql`insert into organizations(id,name,slug) values (${org}, ${"Parity " + org.at(-1)}, ${"parity-" + org.at(-1)})`;
    await sql`insert into users(id,email,display_name,identity_subject) values (${user}, ${org.at(-1) + "@example.test"}, 'Synthetic owner', ${subject})`;
    await sql`insert into memberships(organization_id,user_id,role) values (${org},${user},'owner')`;
    await sql`insert into domain_projects(organization_id,id) values (${org},${PROJECT})`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values (${org},${PROJECT},${user},${PERMISSIONS})`;
  }
  const appUrl = new URL(url);
  appUrl.username = "gefi_app";
  return { sql, reference: await readReference(sql), appUrl: appUrl.href };
}

const camel = (name: string) => name.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
async function readReference(sql: ReturnType<typeof postgres>): Promise<Reference> {
  const byTable = new Map(Object.entries(repositoryRules.tables).map(([key, table]) => [table as string, key as keyof typeof repositoryRules.tables]));
  const columns: Reference["columns"] = {};
  for (const row of await sql`select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public'`) {
    const key = byTable.get(row.table_name);
    if (!key) continue;
    const text = row.column_default as string | null;
    const fallback = text === null ? "none" : text === "now()" ? "now" : text === "gen_random_uuid()" ? "uuid" : "value";
    (columns[key] ??= {})[camel(row.column_name)] = { type: row.data_type, nullable: row.is_nullable === "YES", fallback,
      ...(fallback === "value" && { value: (await sql.unsafe(`select ${text} as value`))[0]!.value }) };
  }
  // Tables whose every UPDATE is refused by the shared trigger. Column-limited or delete-only triggers are not counted.
  const immutable = (await sql`select distinct c.relname from pg_trigger t join pg_proc p on p.oid = t.tgfoid join pg_class c on c.oid = t.tgrelid
    where p.proname = 'gefi_immutable_receipt' and t.tgtype & 16 > 0 and t.tgqual is null and array_length(t.tgattr::int[], 1) is null`)
    .map((row: { relname: string }) => byTable.get(row.relname)).filter((key: string | undefined) => key !== undefined).sort();
  const journal = JSON.parse(readFileSync(`${root}packages/db/drizzle/meta/_journal.json`, "utf8")) as { entries: { tag: string }[] };
  return { columns, immutable, migration: journal.entries.at(-1)!.tag };
}

export function startWorkerd(persistence: string, options: { jurisdiction?: string; tenants?: readonly string[] } = {}) {
  const tenants = options.tenants ?? TENANTS.map(tenant => tenant.org);
  const runtime = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: readFileSync(new URL("./store.mjs", import.meta.url), "utf8"), compatibilityDate: "2026-04-01",
    durableObjects: { TENANT: { className: "TenantStore", useSQLite: true } },
    d1Databases: Object.fromEntries(tenants.map(org => [`D1_${org.replaceAll("-", "_")}`, `parity-${org}`])),
    bindings: options.jurisdiction ? { JURISDICTION: options.jurisdiction } : {},
    resourcePersistencePath: persistence, isolatedResourcePersistencePath: persistence,
  }));
  const send: Send = async (path, body) => {
    const response = await runtime.dispatchFetch(`http://store.internal${path}`, { method: "POST", body: JSON.stringify(body) });
    const text = await response.text();
    // Local workerd answers an uncaught error with plain text.
    try { return { status: response.status, body: JSON.parse(text) }; } catch { return { status: 500, body: { error: "store_unavailable", detail: text.split("\n", 1)[0] } }; }
  };
  return { send, stop: () => runtime.dispose() as Promise<void> };
}

export type EngineName = "postgresql" | "durable-object" | "d1";
export const ENGINES: EngineName[] = ["postgresql", "durable-object", "d1"];
export function openRepository(engine: EngineName, appUrl: string, send: Send, reference: Reference): Repository {
  return engine === "postgresql" ? postgresRepository(appUrl) : candidateRepository(engine, send, reference).repository;
}

/** The unmodified API over one repository. The verifier is a fixture; the private identity relay is a separate check. */
export async function openApp(repository: Repository, tenant: Tenant) {
  const security: ApiSecurity = { mode: "authenticated", audience: "storage-parity", verifyIdentity: async request => {
    const known = TENANTS.find(entry => entry.token === request.headers.get("authorization"));
    const now = Math.floor(Date.now() / 1000);
    return known ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: known.subject, aud: "storage-parity", iat: now - 1, exp: now + 60 } }
      : { active: false };
  } };
  const python = process.env.GEFI_PARITY_PYTHON;
  if (!python?.startsWith("/")) throw new Error("GEFI_PARITY_PYTHON must be the absolute path of the reviewed Python interpreter");
  const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: python });
  const bundles = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root });
  return { producers: producers!, app: createApp(repository, tenant.org, security, undefined, undefined, undefined, undefined, undefined, bundles, undefined, producers) };
}
