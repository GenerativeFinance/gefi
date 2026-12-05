import postgres from "postgres";
import { createMemoryStore, type MemoryStore } from "./index";

/** A request-scoped unit of work. No live state is cached between requests. */
export interface Repository {
  readonly kind: "postgres" | "memory";
  transaction<T>(tenantId: string | null, work: (state: MemoryStore) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const snapshotRecordLoaders = new WeakMap<MemoryStore, (ids: string[]) => Promise<void>>();

/**
 * Snapshot record metadata (`body.records`) is not part of a transaction's default state: an organization's snapshots
 * can hold tens of thousands of records, and most operations never read them. A caller that verifies or returns a
 * snapshot body loads the records of exactly those snapshots (state row ids, `<projectId>:<snapshotId>`) first, inside
 * the same database transaction. With the memory adapter the records are always present and this does nothing.
 */
export async function loadDatasetSnapshotRecords(state: MemoryStore, ids: readonly string[]) {
  await snapshotRecordLoaders.get(state)?.([...new Set(ids)]);
}

/** Whether a state row carries its snapshot records (`loadDatasetSnapshotRecords`). */
export function datasetSnapshotRecordsLoaded(row: { body: unknown }) {
  return typeof row.body === "object" && row.body !== null && "records" in row.body;
}

/** Explicit demo/test adapter, with the same rollback and serialization semantics. */
export function memoryRepository(state: MemoryStore): Repository {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    kind: "memory",
    transaction(tenantId, work) {
      if (tenantId !== null) throw new Error("memory_repository_is_demo_only");
      const result = tail.then(async () => {
        const draft = structuredClone(state);
        const value = await work(draft);
        Object.assign(state, draft);
        return value;
      });
      tail = result.catch(() => {});
      return result;
    },
    async close() {},
  };
}

// Dependency order for incremental writes. Tables/columns never come from requests.
const tables = {
  organizations: "organizations", users: "users", memberships: "memberships", models: "models", modelVersions: "model_versions",
  scenarios: "scenarios", assumptions: "assumptions", calculations: "calculations",
  participants: "participants", trainingRounds: "training_rounds",
  roundManifests: "round_manifests", roundRoster: "round_roster", clientUpdates: "client_updates",
  updateCommitments: "update_commitments", aggregationCommitments: "aggregation_commitments",
  privacyBudgets: "privacy_budgets", budgetReservations: "budget_reservations",
  proofArtifacts: "proof_artifacts", auditEvents: "audit_events", artifacts: "artifacts", toolChanges: "tool_changes", protectedPrivacyScopes:"protected_privacy_scopes", modelPrivacyPolicies:"model_privacy_policies", privacyReleases:"privacy_releases", privacyReleaseEvents:"privacy_release_events", verifierAdmissions:"verifier_admissions", numericVerifications:"numeric_verifications", verifierRevocations:"verifier_revocations", billingProducts:"billing_products", billingOperations:"billing_operations", billingSubscriptions:"billing_subscriptions", billingEvents:"billing_events", billingLedger:"billing_ledger", governanceReviews:"governance_reviews", governanceEvents:"governance_events", releaseAuthorizations:"release_authorizations", roundOperations:"round_operations", roundEffects:"round_effects", roundEvents:"round_events", exposureEvents:"exposure_events",
  runManifests: "domain_run_manifests", runAttempts: "domain_run_attempts", runOutputs: "domain_run_outputs",
  experimentPlans: "domain_experiment_plans", experimentResults: "domain_experiment_results",
  registryModelVersions: "domain_model_versions",
  modelActivations: "domain_model_activations", modelActivationRevocations: "domain_model_activation_revocations",
  durableJobs: "domain_jobs", durableJobEvents: "domain_job_events",
  jobAttemptBindings: "domain_job_attempt_bindings", jobObservations: "domain_job_observations",
  // Outcomes precede attempts: opening attempt n+1 records the unknown outcome of an expired attempt n first.
  transportDispatchGrants: "transport_dispatch_grants", transportDispatchOutcomes: "transport_dispatch_outcomes",
  transportDispatchAttempts: "transport_dispatch_attempts",
  cashRuns: "domain_cash_runs", cashReviews: "domain_cash_reviews", cashReviewDecisions: "domain_cash_review_decisions",
  domainProjects: "domain_projects", projectGrants: "domain_project_grants",
  datasetProviderGrants: "domain_dataset_provider_grants", cashPolicies: "domain_cash_policies",
  datasets: "domain_datasets", datasetPolicies: "domain_dataset_policies", datasetSnapshots: "domain_dataset_snapshots",
} as const;
type Key = keyof typeof tables;
const projectAuthority = new Set<Key>(["domainProjects", "projectGrants", "datasetProviderGrants", "cashPolicies"]);
type Row = Record<string, unknown> & { id: string };
const modelChildren = new Set<Key>(["modelVersions", "scenarios", "assumptions", "calculations", "trainingRounds", "privacyBudgets", "budgetReservations"]);
const appendOnly = new Set<Key>(["transportDispatchGrants", "transportDispatchOutcomes", "transportDispatchAttempts"]);
const roundChildren = new Set<Key>(["roundManifests", "roundRoster", "clientUpdates", "updateCommitments", "aggregationCommitments", "proofArtifacts"]);

/** Per-transaction read cost, reported only when an observer is configured (diagnostics and tests). */
export type TransactionStats = {
  rows: number; bytes: number; tables: Record<string, { rows: number; bytes: number }>;
  /** Queries plus the before-image copy; the caller's work; the diff and writes; all of it, lock included. */
  loadMs: number; workMs: number; persistMs: number; totalMs: number;
};
export type PostgresRepositoryOptions = { observe?: (stats: TransactionStats) => void };

export function postgresRepository(connectionString: string, options: PostgresRepositoryOptions = {}): Repository {
  const client = postgres(connectionString, { max: 10, transform: { column: postgres.camel.column } });
  return {
    kind: "postgres",
    async transaction<T>(tenantId: string | null, work: (state: MemoryStore) => Promise<T>) {
      if (!tenantId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId)) throw new Error("tenant_required");
      const result = await client.begin("isolation level read committed", async (sql) => {
        // All writers for one tenant serialize, including different API processes.
        // READ COMMITTED snapshots are acquired AFTER the lock is held.
        const started = performance.now();
        const read: TransactionStats["tables"] = {};
        await sql`select pg_advisory_xact_lock(hashtextextended(${tenantId}::uuid::text, 59))`;
        await sql`select set_config('gefi.organization_id', ${tenantId}, true)`;
        const state = createMemoryStore();
        for (const [key, table] of Object.entries(tables) as [Key, string][]) {
          let rows;
          if (key === "organizations") rows = await sql`select * from organizations where id = ${tenantId} order by id`;
          else if (key === "users") rows = await sql`select u.* from users u join memberships m on m.user_id=u.id where m.organization_id=${tenantId} order by u.created_at,u.id`;
          else if (key === "privacyBudgets") rows = await sql`select t.* from privacy_budgets t join models m on m.id=t.model_id where m.organization_id=${tenantId} order by t.updated_at, t.id`;
          else if (key === "assumptions") rows = await sql`select t.* from assumptions t join models m on m.id=t.model_id where m.organization_id=${tenantId} order by t.effective_from, t.id`;
          else if (modelChildren.has(key)) rows = await sql`select t.* from ${sql(table)} t join models m on m.id = t.model_id where m.organization_id = ${tenantId} order by t.created_at, t.id`;
          else if (key === "datasetSnapshots") {
            rows = await sql`select id, organization_id, project_id, dataset_id, policy_digest, parent_snapshot_id, snapshot_digest,
              created_at, body - 'records' as body from domain_dataset_snapshots where organization_id = ${tenantId} order by created_at, id`;
          }
          else if (roundChildren.has(key)) rows = await sql`select t.* from ${sql(table)} t join training_rounds r on r.id = t.round_id join models m on m.id = r.model_id where m.organization_id = ${tenantId} order by t.created_at, t.id`;
          else rows = await sql`select * from ${sql(table)} where organization_id = ${tenantId} order by created_at, id`;
          (state[key] as unknown[]) = [...rows];
          if (options.observe) read[table] = { rows: rows.length, bytes: Buffer.byteLength(JSON.stringify(rows)) };
        }
        if (state.organizations.length !== 1) throw new Error("tenant_not_provisioned");
        const before = structuredClone(state);
        const loaded = performance.now();
        snapshotRecordLoaders.set(state, async ids => {
          const missing = ids.filter(id => state.datasetSnapshots.some(row => row.id === id && !datasetSnapshotRecordsLoaded(row)));
          if (!missing.length) return;
          const found = await sql`select id, body->'records' as records from domain_dataset_snapshots
            where organization_id = ${tenantId} and id in ${sql(missing)}`;
          for (const { id, records } of found) {
            // The same records go into the before-image, so loading them is never mistaken for a change.
            for (const rows of [state.datasetSnapshots, before.datasetSnapshots]) {
              const index = rows.findIndex(row => row.id === id);
              if (index >= 0 && !datasetSnapshotRecordsLoaded(rows[index])) rows[index] = { ...rows[index], body: { ...rows[index].body as object, records } };
            }
          }
          if (options.observe) {
            const table = read.domain_dataset_snapshots_records ??= { rows: 0, bytes: 0 };
            table.rows += found.length;
            table.bytes += Buffer.byteLength(JSON.stringify(found));
          }
        });
        let value: T;
        try {
          value = await work(state);
        } finally {
          snapshotRecordLoaders.delete(state);
        }
        const worked = performance.now();
        for (const [key, table] of Object.entries(tables) as [Key, string][]) {
          if (projectAuthority.has(key) && JSON.stringify(before[key]) !== JSON.stringify(state[key])) {
            throw new Error("project_authority_requires_operator_repository");
          }
          if ((key === "users" || key === "memberships" || key === "billingProducts" || key === "modelPrivacyPolicies") && JSON.stringify(before[key]) !== JSON.stringify(state[key])) {
            throw new Error(key === "billingProducts" ? "billing_catalog_requires_dedicated_repository" : "identity_administration_requires_dedicated_repository");
          }
          const old = new Map((before[key] as Row[]).map(row => [row.id, JSON.stringify(row)]));
          if (key === "datasetSnapshots" && (state[key] as Row[]).some(row => old.has(row.id) && old.get(row.id) !== JSON.stringify(row))) {
            throw new Error("dataset_snapshot_immutable");
          }
          const retained = new Set((state[key] as Row[]).map(row => row.id));
          if ([...old.keys()].some(id => !retained.has(id))) throw new Error("repository_deletion_not_supported");
          for (const row of state[key] as Row[]) {
            if (old.get(row.id) === JSON.stringify(row)) continue;
            // No destructive snapshot replacement: only changed/new rows are written.
            if (old.has(row.id)) {
              if (appendOnly.has(key)) throw new Error("transport_dispatch_append_only");
              if (key === "roundOperations" || key === "billingOperations" || key === "durableJobs" || key === "protectedPrivacyScopes") {
                const previous = JSON.parse(old.get(row.id)!) as { revision: number };
                const updated = await sql`update ${sql(table)} set ${sql(row)} where id = ${row.id} and organization_id = ${tenantId} and revision = ${previous.revision} returning id`;
                if (updated.length !== 1) throw new Error("operation_revision_conflict");
              } else if (key === "roundEffects") {
                const previous = JSON.parse(old.get(row.id)!) as { state: string; attempts: number; leaseToken: string | null };
                const updated = await sql`update ${sql(table)} set ${sql(row)} where id = ${row.id} and state = ${previous.state} and attempts = ${previous.attempts} and lease_token is not distinct from ${previous.leaseToken} returning id`;
                if (updated.length !== 1) throw new Error("effect_lease_conflict");
              } else {
                await sql`update ${sql(table)} set ${sql(row)} where id = ${row.id}`;
              }
            } else {
              // An ID collision must fail, never overwrite a row outside this tenant.
              await sql`insert into ${sql(table)} ${sql(row)}`;
            }
          }
        }
        if (options.observe) {
          const done = performance.now();
          const totals = Object.values(read).reduce((sum, table) => ({ rows: sum.rows + table.rows, bytes: sum.bytes + table.bytes }), { rows: 0, bytes: 0 });
          options.observe({ ...totals, tables: read, loadMs: loaded - started, workMs: worked - loaded, persistMs: done - worked, totalMs: done - started });
        }
        return value;
      });
      return result as T;
    },
    async close() { await client.end(); },
  };
}
