// The exit package for one organisation (#1518): an inventory of every table, the rows that may leave, what is held back and
// why, and the work, access and subscriptions still open. It reads one snapshot of the database and changes nothing.
// docs/operations/customer-exit.md says what it does not do.
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DataPolicy, evaluateUse } from "@gefi/schemas/domain/datasets";
import postgres from "postgres";
import { verifyAuditChains } from "./audit-chain";

export const EXIT_SCHEMA = "gefi.tenant-exit/v1" as const;
export const EXIT_READER = "read_exit_package.py";
const readerSource = fileURLToPath(new URL("../../../scripts/read_exit_package.py", import.meta.url));

type Scope = "organization" | "self" | "membership" | "model" | "round";
/** `key` lists the columns that name a row of a table without an `id` column, or whose `id` repeats across projects. `batch` keeps
 * few rows in memory at once when each can be large. */
type Rule = { section: string; scope?: Scope; key?: string[]; batch?: number; columns?: Record<string, string>; withheld?: { reason: string; alternative: string } };

const PERSONAL = "Personal data of an individual. Release needs the privacy decision in #1257.";
const LEASE = "A credential for work in progress. It has no use after the exit.";
const MY_WORKSPACE = { reason: "My workspace of an individual (#1256). It belongs to that person, and nobody in the organisation can read it.",
  alternative: "The count here. The person can copy their own work from My workspace while the service runs." };
const PROVIDER = { reason: "Records received from the payment provider, which may name a person or a payment method.",
  alternative: "The ledger and subscription rows in this package, and the invoices from the payment provider." };

/** Every table in the public schema. An export stops when the database has a table that is not listed here. */
export const EXIT_TABLES: Record<string, Rule> = {
  organizations: { section: "organisation", scope: "self" },
  memberships: { section: "access" },
  users: { section: "access", scope: "membership", columns: { email: PERSONAL, identity_subject: PERSONAL } },
  organization_invitations: { section: "access", columns: { email: PERSONAL, token_digest: LEASE } },
  browser_sessions: { section: "access", withheld: { reason: "Sign-in records of individuals.", alternative: "The count here, and the sign-in events in audit_events." } },
  domain_project_grants: { section: "access" },
  domain_dataset_provider_grants: { section: "access" },
  participants: { section: "access" },
  domain_projects: { section: "projects" },
  domain_project_names: { section: "projects" },
  models: { section: "models" },
  model_versions: { section: "models", scope: "model" },
  scenarios: { section: "models", scope: "model" },
  assumptions: { section: "models", scope: "model" },
  calculations: { section: "models", scope: "model" },
  domain_model_versions: { section: "models" },
  domain_model_activations: { section: "models" },
  domain_model_activation_revocations: { section: "models" },
  domain_model_definition_versions: { section: "models", key: ["project_id", "definition_id", "version"] },
  domain_model_definition_reviews: { section: "models", key: ["seq"] },
  domain_model_use_thresholds: { section: "models" },
  domain_model_uses: { section: "models" },
  domain_model_use_observations: { section: "models" },
  domain_model_use_events: { section: "models" },
  domain_model_use_releases: { section: "approvals" },
  domain_model_use_release_outcomes: { section: "approvals" },
  domain_holdout_studies: { section: "models", key: ["project_id", "id"] },
  domain_holdout_events: { section: "models", key: ["seq"] },
  domain_holdout_labels: { section: "models", withheld: { reason: "Sealed evaluation labels. Every read has to be recorded as a use of the holdout, and an export records none.",
    alternative: "labels_sha256 in domain_holdout_studies, checked against the organisation's own copy of the labels." } },
  domain_datasets: { section: "datasets" },
  domain_dataset_policies: { section: "datasets" },
  domain_dataset_snapshots: { section: "datasets" },
  domain_dataset_snapshot_sources: { section: "datasets" },
  domain_dataset_artifact_handling: { section: "datasets" },
  domain_dataset_upload_records: { section: "datasets" },
  domain_dataset_upload_objects: { section: "datasets", key: ["upload_id", "name"], batch: 8 },
  domain_dated_views: { section: "datasets" },
  domain_run_manifests: { section: "runs" },
  domain_run_attempts: { section: "runs" },
  domain_run_outputs: { section: "runs" },
  domain_run_output_artifacts: { section: "runs" },
  domain_run_output_objects: { section: "runs", key: ["key"], batch: 1 },
  domain_cash_policies: { section: "runs" },
  domain_cash_data_changes: { section: "runs" },
  domain_cash_runs: { section: "runs" },
  domain_cash_replays: { section: "runs" },
  domain_valuation_replays: { section: "runs" },
  domain_scenario_comparison_records: { section: "runs" },
  domain_approved_runs: { section: "runs" },
  domain_approved_run_outcomes: { section: "runs", key: ["run_id"] },
  domain_backtest_inputs: { section: "runs", key: ["project_id", "input_sha256"] },
  domain_experiment_plans: { section: "runs" },
  domain_experiment_results: { section: "runs" },
  artifacts: { section: "runs" },
  grounded_records: { section: "runs" },
  domain_jobs: { section: "work" },
  domain_job_events: { section: "work" },
  domain_job_attempt_bindings: { section: "work" },
  domain_job_observations: { section: "work" },
  tool_changes: { section: "work" },
  domain_cash_reviews: { section: "approvals" },
  domain_cash_review_decisions: { section: "approvals" },
  domain_evidence_reviews: { section: "approvals" },
  domain_evidence_review_decisions: { section: "approvals" },
  governance_reviews: { section: "approvals" },
  governance_events: { section: "approvals" },
  release_authorizations: { section: "approvals" },
  release_executions: { section: "approvals" },
  domain_report_records: { section: "reports" },
  domain_control_records: { section: "reports" },
  domain_project_questions: { section: "reports" },
  domain_assisted_revisions: { section: "reports", key: ["project_id", "record_id", "revision"] },
  domain_assisted_approvals: { section: "reports", key: ["project_id", "record_id", "revision"] },
  domain_assisted_events: { section: "reports", key: ["seq"] },
  domain_funding_records: { section: "funding" },
  domain_funding_gaps: { section: "funding" },
  domain_financing_comparisons: { section: "funding" },
  domain_grant_records: { section: "funding" },
  domain_award_records: { section: "funding" },
  domain_sponsored_records: { section: "funding" },
  audit_events: { section: "audit" },
  domain_audit_export_records: { section: "audit" },
  domain_access_elevations: { section: "audit" },
  domain_access_change_receipts: { section: "audit" },
  billing_products: { section: "subscriptions" },
  billing_subscriptions: { section: "subscriptions" },
  billing_ledger: { section: "subscriptions" },
  billing_operations: { section: "subscriptions", withheld: PROVIDER },
  billing_events: { section: "subscriptions", withheld: PROVIDER },
  billing_observations: { section: "subscriptions", withheld: PROVIDER },
  training_rounds: { section: "federation", scope: "model" },
  round_manifests: { section: "federation", scope: "round" },
  round_roster: { section: "federation", scope: "round" },
  round_operations: { section: "federation" },
  round_effects: { section: "federation", columns: { lease_token: LEASE } },
  round_events: { section: "federation" },
  update_commitments: { section: "federation", scope: "round" },
  client_updates: { section: "federation", scope: "round", withheld: { reason: "Contributions of single participants. Even masked, they are not part of a result.",
    alternative: "The commitment to each contribution, in update_commitments." } },
  aggregation_commitments: { section: "federation", scope: "round" },
  proof_artifacts: { section: "federation", scope: "round" },
  exposure_events: { section: "privacy" },
  privacy_budgets: { section: "privacy", scope: "model" },
  budget_reservations: { section: "privacy", scope: "model" },
  model_privacy_policies: { section: "privacy" },
  protected_privacy_scopes: { section: "privacy" },
  privacy_releases: { section: "privacy" },
  privacy_release_events: { section: "privacy" },
  verifier_admissions: { section: "federation" },
  verifier_revocations: { section: "federation" },
  numeric_verifications: { section: "federation" },
  transport_dispatch_grants: { section: "federation" },
  transport_dispatch_attempts: { section: "federation" },
  transport_dispatch_outcomes: { section: "federation" },
  personal_workspaces: { section: "personal", withheld: MY_WORKSPACE },
  personal_sessions: { section: "personal", withheld: MY_WORKSPACE },
  personal_runs: { section: "personal", withheld: MY_WORKSPACE },
  personal_reports: { section: "personal", withheld: MY_WORKSPACE },
  personal_report_checks: { section: "personal", withheld: MY_WORKSPACE },
};

const SCOPES: Record<Scope, string> = {
  organization: "t.organization_id = $1",
  self: "t.id = $1",
  membership: "t.id in (select user_id from memberships where organization_id = $1)",
  model: "t.model_id in (select id from models where organization_id = $1)",
  round: "t.round_id in (select r.id from training_rounds r join models m on m.id = r.model_id where m.organization_id = $1)",
};

/** A column with a name like this is refused until a rule withholds it, so a new secret column cannot slip into an export. */
const SENSITIVE = /token|secret|password|credential|email|identity_subject|sign_in/;

/** What names a row, and the order of rows. */
const keys = (name: string) => (EXIT_TABLES[name].key ?? ["id"]).map(column => `t.${quoted(column)}`);
const rowId = (name: string) => keys(name).map(column => `${column}::text`).join(" || '/' || ");

/** What is still running, payable or able to act at the cutoff. Each condition is on the table's own row. */
const OPEN: { item: string; table: string; where: string }[] = [
  { item: "unfinished job", table: "domain_jobs", where: "t.body->>'stage' is null or t.body->>'stage' not in ('completed','failed','canceled')" },
  { item: "unfinished federation operation", table: "round_operations", where: "t.stage not in ('accepted','failed')" },
  { item: "unfinished federation effect", table: "round_effects", where: "t.state <> 'completed'" },
  { item: "unfinished payment operation", table: "billing_operations", where: "t.state <> 'completed'" },
  { item: "subscription not cancelled", table: "billing_subscriptions", where: "t.state <> 'canceled'" },
  { item: "proposed or approved change", table: "tool_changes", where: "t.state in ('proposed','approved')" },
  { item: "unfinished upload", table: "domain_dataset_upload_records", where: `t.kind = 'grant' and not exists (select 1 from domain_dataset_upload_records e
    where e.organization_id = t.organization_id and e.upload_id = t.upload_id and (e.kind in ('reviewed','withdrawn','expired') or e.outcome = 'refused'))` },
  { item: "cash review without a decision", table: "domain_cash_reviews", where: "not exists (select 1 from domain_cash_review_decisions d where d.review_id = t.id)" },
  // One rejection settles it. An approval needs every named reviewer.
  { item: "evidence review without a decision", table: "domain_evidence_reviews", where: `not exists (select 1 from domain_evidence_review_decisions d where d.review_id = t.id and d.decision = 'reject')
    and exists (select 1 from unnest(t.reviewer_ids) reviewer where not exists (select 1 from domain_evidence_review_decisions d where d.review_id = t.id and d.actor_id = reviewer))` },
  { item: "governance review without a decision", table: "governance_reviews", where: "not exists (select 1 from governance_events e where e.review_id = t.id and e.kind = 'decision.recorded')" },
  { item: "model release not settled", table: "domain_model_use_releases", where: "not exists (select 1 from domain_model_use_release_outcomes o where o.release_id = t.id)" },
  { item: "holdout evaluation not closed", table: "domain_holdout_events", where: `t.event = 'reserved' and not exists (select 1 from domain_holdout_events o where o.event = 'outcome'
    and (o.organization_id, o.project_id, o.study_id, o.attempt_id) = (t.organization_id, t.project_id, t.study_id, t.attempt_id))` },
  { item: "saved run without an outcome", table: "domain_approved_runs", where: "not exists (select 1 from domain_approved_run_outcomes o where (o.organization_id, o.run_id) = (t.organization_id, t.id))" },
  { item: "privacy budget still reserved", table: "budget_reservations", where: "t.status = 'reserved'" },
  { item: "privacy release still reserved or possible", table: "privacy_releases", where: "t.state in ('reserved','possible')" },
  { item: "member", table: "memberships", where: "t.removed_at is null" },
  { item: "invitation still open", table: "organization_invitations", where: "t.accepted_at is null and t.revoked_at is null and t.expires_at > now()" },
  { item: "project grant in force", table: "domain_project_grants", where: "t.revoked_at is null and (t.expires_at is null or t.expires_at > now())" },
  { item: "data provider grant in force", table: "domain_dataset_provider_grants", where: "t.revoked_at is null and (t.expires_at is null or t.expires_at > now())" },
  { item: "transport grant in force", table: "transport_dispatch_grants", where: "t.expires_at > now()" },
  { item: "verifier admission in force", table: "verifier_admissions", where: "t.expires_at > now() and not exists (select 1 from verifier_revocations r where r.admission_id = t.id)" },
  { item: "browser session in force", table: "browser_sessions", where: "t.revoked_at is null and t.expires_at > now()" },
];

/** What a database export cannot see. A person has to account for each of these. */
export const OUTSIDE = [
  "Database backups and restored copies",
  "Files in object storage",
  "Copies that members or recipients already downloaded",
  "Records held by the payment provider and the sign-in provider",
  "Service logs and monitoring data",
] as const;

export type WithheldValue = { table: string; id: string; column: string; reason: string; alternative: string };
export type ExitTable = { name: string; section: string; rows: number; file: string | null; sha256: string | null;
  withheldColumns: Record<string, string>; withheld: { reason: string; alternative: string } | null };
export type ExitManifest = {
  schema: typeof EXIT_SCHEMA;
  organizationId: string;
  /** The time of the database snapshot. Later changes are not in this package. */
  cutoff: string;
  migrations: number;
  auditHead: { sequence: number; hash: string } | null;
  tables: ExitTable[];
  withheldValues: WithheldValue[];
  openAtCutoff: { item: string; table: string; ids: string[] }[];
  notInThisPackage: string[];
  files: { name: string; sha256: string }[];
};

const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const exists = (path: string) => stat(path).then(() => true, () => false);

type Sql = postgres.TransactionSql;

/** Tables whose content can repeat a figure of any run in the same project: the column, and how to check it when it is held back. */
const QUOTES_RUNS: [table: string, column: string, alternative: string][] = [
  ["domain_report_records", "record", "record_digest in the same row."],
  ["domain_funding_records", "record", "record_digest in the same row."],
  ["domain_project_questions", "record", "record_digest in the same row."],
  ["domain_funding_gaps", "result", "calculation_sha256 in the same row."],
  ["domain_financing_comparisons", "result", "comparison_sha256 in the same row."],
  ["domain_assisted_revisions", "content", "content_sha256 in the same row."],
];

async function checkCatalogue(sql: Sql) {
  const columns = await sql<{ table: string; column: string }[]>`select c.table_name as table, c.column_name as column
    from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
    where c.table_schema = 'public' and t.table_type = 'BASE TABLE' order by 1, c.ordinal_position`;
  const present = new Set(columns.map(row => row.table));
  const unknown = [...present].filter(name => !Object.hasOwn(EXIT_TABLES, name));
  if (unknown.length) throw new Error(`exit_table_unclassified:${unknown.join(",")}`);
  const absent = Object.keys(EXIT_TABLES).filter(name => !present.has(name));
  if (absent.length) throw new Error(`exit_table_missing:${absent.join(",")}`);
  const exposed = columns.filter(({ table, column }) => SENSITIVE.test(column) && !EXIT_TABLES[table].withheld && !EXIT_TABLES[table].columns?.[column]);
  if (exposed.length) throw new Error(`exit_column_unclassified:${exposed.map(row => `${row.table}.${row.column}`).join(",")}`);
  const [{ hidden }] = await sql<{ hidden: string | null }[]>`select string_agg(c.relname, ',') as hidden from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p') and row_security_active(c.oid)`;
  if (hidden) throw new Error("exit_role_must_bypass_row_security");
}

/** Values the data owner's current terms do not let us hand over. Data without readable terms counts as not permitted. */
async function restricted(sql: Sql, organizationId: string, cutoff: string) {
  const policies = await sql<{ project: string; policy: unknown }[]>`select distinct on (project_id, dataset_id) project_id as project, policy
    from domain_dataset_policies where organization_id = ${organizationId} order by project_id, dataset_id, version desc`;
  const terms = new Map<string, DataPolicy>();
  for (const { project, policy } of policies) {
    const parsed = DataPolicy.safeParse(policy);
    if (parsed.success) terms.set(JSON.stringify([project, parsed.data.datasetId]), parsed.data);
  }
  const blocked = (project: string, dataset: string, output: "raw_records" | "derived_artifact") => {
    const policy = terms.get(JSON.stringify([project, dataset]));
    return !policy || evaluateUse(policy, "derived_artifact", output, cutoff).status !== "permitted";
  };
  const values = new Map<string, WithheldValue>();
  const hold = (table: string, id: string, column: string, datasets: string[], alternative: string) =>
    values.set(`${table}:${id}`, { table, id, column, alternative,
      reason: `The current terms of dataset ${[...new Set(datasets)].sort().join(", ")} do not permit it, or its file was withdrawn.` });

  for (const row of await sql<{ id: string; project: string; dataset: string | null }[]>`select id, project_id as project, body->>'datasetId' as dataset
    from domain_dataset_snapshots where organization_id = ${organizationId}`) {
    if (blocked(row.project, row.dataset ?? "", "raw_records")) {
      hold("domain_dataset_snapshots", row.id, "body", [row.dataset ?? "unknown"], "snapshot_digest in the same row, checked against the data owner's copy.");
    }
  }
  // The file itself, and the totals and differences in its records. The grant that opened the upload names its dataset.
  for (const row of await sql<{ table: string; id: string; column: string; project: string; dataset: string | null }[]>`with files as (
      select upload_id, project_id as project, record->>'datasetId' as dataset from domain_dataset_upload_records where organization_id = ${organizationId} and kind = 'grant')
    select 'domain_dataset_upload_records' as table, r.id::text, 'record' as column, r.project_id as project, f.dataset from domain_dataset_upload_records r left join files f using (upload_id) where r.organization_id = ${organizationId}
    union all select 'domain_dataset_upload_objects', o.upload_id::text || '/' || o.name, 'bytes', coalesce(f.project, ''), f.dataset from domain_dataset_upload_objects o left join files f using (upload_id) where o.organization_id = ${organizationId}`) {
    if (blocked(row.project, row.dataset ?? "", "raw_records")) hold(row.table, row.id, row.column, [row.dataset ?? "unknown"], row.column === "bytes" ? "sha256 in the same row, checked against the data owner's copy." : "record_digest in the same row.");
  }
  // A withdrawn file no longer supports anything made from it, whatever the terms of its dataset say.
  const withdrawn = new Set((await sql<{ project: string; snapshot: string }[]>`select project_id as project, 'upload-' || upload_id::text as snapshot
    from domain_dataset_upload_records where organization_id = ${organizationId} and kind = 'withdrawn'`).map(row => JSON.stringify([row.project, row.snapshot])));
  const manifests = new Map<string, string[]>();
  const projects = new Map<string, Set<string>>();
  for (const row of await sql<{ id: string; project: string; datasets: { datasetId: string; snapshotId?: string }[] }[]>`select id, project_id as project,
      coalesce(manifest->'body'->'datasets', '[]'::jsonb) as datasets from domain_run_manifests where organization_id = ${organizationId}`) {
    const names = row.datasets.filter(item => blocked(row.project, item.datasetId, "derived_artifact") || withdrawn.has(JSON.stringify([row.project, item.snapshotId]))).map(item => item.datasetId);
    if (!names.length) continue;
    manifests.set(row.id, names);
    projects.set(row.project, new Set([...(projects.get(row.project) ?? []), ...names]));
  }
  const ids = [...manifests.keys()];
  const digest = "The digest in the same row or its receipt, checked against a copy the data owner accepts.";
  for (const row of await sql<{ manifest: string; artifact: string }[]>`select manifest_id as manifest, receipt->'artifact'->>'id' as artifact
    from domain_run_outputs where organization_id = ${organizationId} and manifest_id = any(${ids})`) {
    const names = manifests.get(row.manifest)!;
    for (const { id } of await sql<{ id: string }[]>`select id::text from artifacts where organization_id = ${organizationId} and id::text = ${row.artifact}`) hold("artifacts", id, "content", names, digest);
    for (const { id } of await sql<{ id: string }[]>`select id from domain_run_output_artifacts where organization_id = ${organizationId} and artifact_id = ${row.artifact}`) hold("domain_run_output_artifacts", id, "content", names, digest);
  }
  // A key ends in the digest of its bytes. Bytes without a receipt name no run, so nobody can say which terms cover them.
  const published = new Map<string, string[]>();
  for (const row of await sql<{ manifest: string; sha256: string }[]>`select manifest_id as manifest, receipt->'artifact'->>'sha256' as sha256
    from domain_run_outputs where organization_id = ${organizationId}`) {
    published.set(row.sha256, [...(published.get(row.sha256) ?? []), ...(manifests.get(row.manifest) ?? [])]);
  }
  for (const { key } of await sql<{ key: string }[]>`select key from domain_run_output_objects where organization_id = ${organizationId}`) {
    const names = published.get(key.slice(-64));
    if (names?.length !== 0) hold("domain_run_output_objects", key, "bytes", names ?? ["unknown"], digest);
  }
  for (const row of await sql<{ id: string; manifest: string }[]>`select id, manifest_id as manifest from domain_experiment_results
    where organization_id = ${organizationId} and manifest_id = any(${ids})`) hold("domain_experiment_results", row.id, "result", manifests.get(row.manifest)!, "The run's receipt and its audit events.");
  for (const row of await sql<{ id: string; manifest: string }[]>`select r.id::text, c.manifest_id as manifest from domain_cash_replays r
    join domain_cash_runs c on c.id = r.original_run_id where r.organization_id = ${organizationId} and c.manifest_id = any(${ids})`) hold("domain_cash_replays", row.id, "result", manifests.get(row.manifest)!, digest);
  // A grounded record can quote any result of its project, and it does not name the run.
  for (const row of await sql<{ id: string; project: string | null }[]>`select id::text, project_id as project from grounded_records where organization_id = ${organizationId}`) {
    const names = row.project === null ? [...projects.values()].flatMap(set => [...set]) : [...(projects.get(row.project) ?? [])];
    if (names.length) hold("grounded_records", row.id, "body", names, "sha256 in the same row.");
  }
  // Reports and funding records repeat figures of the runs of their project, and not every record names its run.
  for (const [project, names] of projects) for (const [table, column, alternative] of QUOTES_RUNS) {
    for (const { id } of await sql.unsafe<{ id: string }[]>(`select ${rowId(table)} as id from ${quoted(table)} t where organization_id = $1 and project_id = $2`, [organizationId, project])) hold(table, id, column, [...names], alternative);
  }
  return values;
}

async function writeTable(sql: Sql, folder: string, name: string, organizationId: string, held: Map<string, WithheldValue>): Promise<ExitTable> {
  const rule = EXIT_TABLES[name];
  const from = `from ${quoted(name)} t where ${SCOPES[rule.scope ?? "organization"]}`;
  const base = { name, section: rule.section, withheldColumns: rule.columns ?? {}, withheld: rule.withheld ?? null };
  if (rule.withheld) {
    const [{ count }] = await sql.unsafe(`select count(*)::int as count ${from}`, [organizationId]);
    return { ...base, rows: count, file: null, sha256: null };
  }
  const file = `tables/${name}.jsonl`;
  const handle = await open(join(folder, file), "wx", 0o600);
  const digest = createHash("sha256");
  let rows = 0;
  try {
    // The database writes the JSON, so a number keeps every digit it was stored with.
    // It also leaves out the withheld values: a second query cannot run while this one still has rows to give.
    const mine = [...held.values()].filter(value => value.table === name);
    if (new Set(mine.map(value => value.column)).size > 1) throw new Error(`exit_withheld_columns_differ:${name}`);
    const query = sql.unsafe<{ row: string }[]>(`select (to_jsonb(t) - $2::text[] - case when ${rowId(name)} = any($3::text[]) then $4::text[] else '{}' end)::text as row ${from} order by ${keys(name).join(", ")}`,
      [organizationId, Object.keys(rule.columns ?? {}), mine.map(value => value.id), mine.slice(0, 1).map(value => value.column)]);
    for await (const batch of query.cursor(rule.batch ?? 500)) {
      let text = "";
      for (const { row } of batch) text += `${row}\n`;
      digest.update(text);
      await handle.write(text);
      rows += batch.length;
    }
  } finally { await handle.close(); }
  return { ...base, rows, file, sha256: digest.digest("hex") };
}

const guide = (manifest: Omit<ExitManifest, "files">) => `# Exit package

Organisation ${manifest.organizationId}, as of ${manifest.cutoff}.

## Check it

You need Python 3.10 or later. Nothing else is installed, and nothing is sent anywhere.

1. Compare the SHA-256 of \`exit.json\` with the one you received by another route. Without that, the check shows only that the package agrees with itself.
2. Run \`python3 -I ${EXIT_READER} .\` in this folder.

The reader is a plain text file. Read it before you run it, or write your own from \`exit.json\`.

## What is here

- \`exit.json\`: every table with its row count, what was held back and why, and what was still open at the cutoff.
- \`tables/\`: one JSON object per line and row. Times are in UTC. Amounts whose names end in \`Minor\` are in the currency's smallest unit.

## What is not here

${manifest.notInThisPackage.map(item => `- ${item}`).join("\n")}

This package does not stop work, remove access or delete anything.
`;

export async function exportTenant(options: { url: string; organizationId: string; folder: string }) {
  const { url, organizationId } = options;
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(organizationId)) throw new Error("exit_organization_invalid");
  const target = resolve(options.folder);
  if (await exists(target)) throw new Error("exit_folder_exists");
  // A broken chain must be explained before the history leaves. The reader checks the exported chain again.
  const chain = (await verifyAuditChains(url)).organizations.find(row => row.organizationId === organizationId);
  if (!chain) throw new Error("exit_organization_unknown");
  if (chain.broken) throw new Error(`exit_audit_chain_broken:${chain.broken.sequence}:${chain.broken.reason}`);
  // The package appears under its own name only when it is complete. An interrupted export is started again.
  const folder = await mkdtemp(join(dirname(target), `.${basename(target)}-`));
  const client = postgres(url, { max: 1, onnotice: () => undefined, connection: { TimeZone: "UTC", DateStyle: "ISO", extra_float_digits: 1 } });
  try {
    await mkdir(join(folder, "tables"), { mode: 0o700 });
    const manifest = await client.begin("isolation level repeatable read read only", async sql => {
      await checkCatalogue(sql);
      const [organization] = await sql<{ cutoff: string }[]>`select to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as cutoff from organizations where id = ${organizationId}`;
      if (!organization) throw new Error("exit_organization_unknown");
      const [auditHead = null] = await sql<{ sequence: number; hash: string }[]>`select sequence, hash from audit_events
        where organization_id = ${organizationId} and sequence is not null order by sequence desc limit 1`;
      const held = await restricted(sql, organizationId, organization.cutoff);
      const tables: ExitTable[] = [];
      for (const name of Object.keys(EXIT_TABLES)) tables.push(await writeTable(sql, folder, name, organizationId, held));
      const openAtCutoff = [];
      for (const { item, table, where } of OPEN) {
        const rows = await sql.unsafe<{ id: string }[]>(`select ${rowId(table)} as id from ${quoted(table)} t
          where ${SCOPES[EXIT_TABLES[table].scope ?? "organization"]} and (${where}) order by ${keys(table).join(", ")}`, [organizationId]);
        if (rows.length) openAtCutoff.push({ item, table, ids: rows.map(row => row.id) });
      }
      const [{ migrations }] = await sql<{ migrations: number }[]>`select count(*)::int as migrations from drizzle.__drizzle_migrations`;
      return { schema: EXIT_SCHEMA, organizationId, cutoff: organization.cutoff, migrations, auditHead: auditHead && { ...auditHead }, tables,
        withheldValues: [...held.values()].sort((a, b) => order(a.table, b.table) || order(a.id, b.id)), openAtCutoff, notInThisPackage: [...OUTSIDE] };
    }) as Omit<ExitManifest, "files">;
    const files = { [EXIT_READER]: await readFile(readerSource, "utf8"), "README.md": guide(manifest) };
    for (const [name, text] of Object.entries(files)) await writeFile(join(folder, name), text, { mode: 0o600 });
    const complete: ExitManifest = { ...manifest, files: Object.entries(files).map(([name, text]) => ({ name, sha256: sha(text) })) };
    const text = `${JSON.stringify(complete, null, 2)}\n`;
    await writeFile(join(folder, "exit.json"), text, { mode: 0o600 });
    if (await exists(target)) throw new Error("exit_folder_exists");
    await rename(folder, target);
    return { folder: target, sha256: sha(text), manifest: complete };
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  } finally { await client.end({ timeout: 1 }); }
}
