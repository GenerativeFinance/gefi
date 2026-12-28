import postgres from "postgres";
import { CONNECTION_LIMITS, connectionLimits, type ConnectionLimits } from "./connection-limits";
import { createMemoryStore, type MemoryStore } from "./index";
import { personalUnitOfWork, type PersonalUnitOfWork } from "./personal-repository";

/** A request-scoped unit of work. No live state is cached between requests. */
export interface Repository {
  readonly kind: "postgres" | "memory";
  transaction<T>(tenantId: string | null, work: (state: MemoryStore) => Promise<T>): Promise<T>;
  /** The same unit of work, also allowed to write projects and grants (#1276). Only administration routes use it. */
  administer?<T>(tenantId: string | null, work: (state: MemoryStore) => Promise<T>): Promise<T>;
  /** The same unit of work, also allowed to write memberships, invitations and grants (#1276). Only the member routes use it. */
  administerMembers?<T>(tenantId: string | null, work: (state: MemoryStore, provision: ProvisionInvitedUser) => Promise<T>): Promise<T>;
  /** The same unit of work, also allowed to write which data a cash model may use (#1536). Only the cash data service uses it. */
  administerCashData?<T>(tenantId: string | null, work: (state: MemoryStore) => Promise<T>): Promise<T>;
  /** The same unit of work, also allowed to write who may send an institution's own files (#1536). Only the dataset setup service uses it. */
  administerDataSenders?<T>(tenantId: string | null, work: (state: MemoryStore) => Promise<T>): Promise<T>;
  /** The same unit of work, with the bytes of uploaded files (#1536). They commit or roll back with the upload's history. */
  withUploadObjects?<T>(tenantId: string | null, work: (state: MemoryStore, objects: UploadObjects) => Promise<T>): Promise<T>;
  personal?: PersonalUnitOfWork; // My workspace (#1256): one person's own rows, by verified identity subject. PostgreSQL only.
  close(): Promise<void>;
}

/** The bytes of one organisation's uploads. They are never part of the state that every request loads. */
export type UploadObjects = {
  put(uploadId: string, name: string, bytes: Uint8Array): Promise<void>;
  read(uploadId: string, name: string): Promise<Uint8Array | null>;
  removeAll(uploadId: string): Promise<void>;
};

/** Finds the account of a verified identity, or creates it for an open invitation. The database checks the invitation. */
export type ProvisionInvitedUser = (invitationId: string, subject: string, displayName: string) =>
  Promise<{ userId: string | null; outcome: "created" | "existing" | "disabled" | "email_in_use" | "no_open_invitation" }>;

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
  organizations: "organizations", users: "users", memberships: "memberships", browserSessions: "browser_sessions", invitations: "organization_invitations", models: "models", modelVersions: "model_versions",
  scenarios: "scenarios", assumptions: "assumptions", calculations: "calculations",
  participants: "participants", trainingRounds: "training_rounds",
  roundManifests: "round_manifests", roundRoster: "round_roster", clientUpdates: "client_updates",
  updateCommitments: "update_commitments", aggregationCommitments: "aggregation_commitments",
  privacyBudgets: "privacy_budgets", budgetReservations: "budget_reservations",
  proofArtifacts: "proof_artifacts", auditEvents: "audit_events", artifacts: "artifacts", groundedRecords:"grounded_records", toolChanges: "tool_changes", protectedPrivacyScopes:"protected_privacy_scopes", modelPrivacyPolicies:"model_privacy_policies", privacyReleases:"privacy_releases", privacyReleaseEvents:"privacy_release_events", verifierAdmissions:"verifier_admissions", numericVerifications:"numeric_verifications", verifierRevocations:"verifier_revocations", billingProducts:"billing_products", billingOperations:"billing_operations", billingSubscriptions:"billing_subscriptions", billingEvents:"billing_events", billingObservations:"billing_observations", billingLedger:"billing_ledger", governanceReviews:"governance_reviews", governanceEvents:"governance_events", releaseAuthorizations:"release_authorizations", releaseExecutions:"release_executions", roundOperations:"round_operations", roundEffects:"round_effects", roundEvents:"round_events", exposureEvents:"exposure_events",
  runManifests: "domain_run_manifests", runAttempts: "domain_run_attempts", runOutputs: "domain_run_outputs",
  runOutputArtifacts: "domain_run_output_artifacts",
  experimentPlans: "domain_experiment_plans", experimentResults: "domain_experiment_results",
  registryModelVersions: "domain_model_versions",
  modelActivations: "domain_model_activations", modelActivationRevocations: "domain_model_activation_revocations",
  // An observation precedes the event that cites it; a case precedes the release outcome that names it.
  modelUseThresholds: "domain_model_use_thresholds", modelUses: "domain_model_uses",
  modelUseObservations: "domain_model_use_observations", modelUseEvents: "domain_model_use_events",
  modelUseReleases: "domain_model_use_releases", modelUseReleaseOutcomes: "domain_model_use_release_outcomes",
  durableJobs: "domain_jobs", durableJobEvents: "domain_job_events",
  jobAttemptBindings: "domain_job_attempt_bindings", jobObservations: "domain_job_observations",
  // Outcomes precede attempts: opening attempt n+1 records the unknown outcome of an expired attempt n first.
  transportDispatchGrants: "transport_dispatch_grants", transportDispatchOutcomes: "transport_dispatch_outcomes",
  transportDispatchAttempts: "transport_dispatch_attempts",
  cashRuns: "domain_cash_runs", cashReviews: "domain_cash_reviews", cashReviewDecisions: "domain_cash_review_decisions",
  cashReplays: "domain_cash_replays", valuationReplays: "domain_valuation_replays",
  evidenceReviews: "domain_evidence_reviews", evidenceReviewDecisions: "domain_evidence_review_decisions",
  fundingRecords: "domain_funding_records", reportRecords: "domain_report_records",
  controlRecords: "domain_control_records", datasetUploadRecords: "domain_dataset_upload_records", auditExportRecords: "domain_audit_export_records", fundingGaps: "domain_funding_gaps", financingComparisons: "domain_financing_comparisons", grantRecords: "domain_grant_records", awardRecords: "domain_award_records", sponsoredRecords: "domain_sponsored_records", projectQuestions: "domain_project_questions", datedViews: "domain_dated_views",
  accessElevations: "domain_access_elevations", cashDataChanges: "domain_cash_data_changes", accessChangeReceipts: "domain_access_change_receipts",
  domainProjects: "domain_projects", projectGrants: "domain_project_grants",
  projectNames: "domain_project_names",
  datasetProviderGrants: "domain_dataset_provider_grants", cashPolicies: "domain_cash_policies",
  datasets: "domain_datasets", datasetPolicies: "domain_dataset_policies", datasetSnapshots: "domain_dataset_snapshots",
  datasetArtifactHandling: "domain_dataset_artifact_handling", datasetSnapshotSources: "domain_dataset_snapshot_sources",
} as const;
type Key = keyof typeof tables;
const projectAuthority = new Set<Key>(["domainProjects", "projectGrants", "datasetProviderGrants", "cashPolicies"]);
/** The part of `projectAuthority` that `administer` may write. */
const administered = new Set<Key>(["domainProjects", "projectGrants"]);
/** Who belongs to an organisation. Only `administerMembers` writes these; users are never written from request state. */
const memberAuthority = new Set<Key>(["memberships", "invitations"]);
const memberAdministered = new Set<Key>([...memberAuthority, "projectGrants"]);
const cashDataAdministered = new Set<Key>(["cashPolicies"]), dataSendersAdministered = new Set<Key>(["datasetProviderGrants"]);
type Row = Record<string, unknown> & { id: string };
/** Administering access may also end the right to send data that rests on it (#1517). It never gives, reopens or alters one. */
const onlyEnds = (before: MemoryStore["datasetProviderGrants"], after: MemoryStore["datasetProviderGrants"]) => before.length === after.length && before.every((row, at) =>
  JSON.stringify(row) === JSON.stringify(row.revokedAt === null && after[at]!.revokedAt ? { ...after[at], revokedAt: null } : after[at]));
const modelChildren = new Set<Key>(["modelVersions", "scenarios", "assumptions", "calculations", "trainingRounds", "privacyBudgets", "budgetReservations"]);
const appendOnly = new Set<Key>(["transportDispatchGrants", "transportDispatchOutcomes", "transportDispatchAttempts", "billingObservations", "releaseExecutions", "projectNames", "datasetArtifactHandling", "datasetSnapshotSources",
  "modelUseThresholds", "modelUses", "modelUseObservations", "modelUseEvents", "modelUseReleases", "modelUseReleaseOutcomes", "fundingRecords", "reportRecords", "controlRecords", "datasetUploadRecords", "auditExportRecords", "fundingGaps", "financingComparisons", "grantRecords", "awardRecords", "sponsoredRecords", "projectQuestions", "datedViews", "accessElevations", "accessChangeReceipts", "cashDataChanges"]);
const roundChildren = new Set<Key>(["roundManifests", "roundRoster", "clientUpdates", "updateCommitments", "aggregationCommitments", "proofArtifacts"]);
/** The table map and write rules, for a conformance check of another store (#1519). */
export const repositoryRules = { tables, appendOnly,
  operatorOnly: new Set<Key>([...projectAuthority, "users", ...memberAuthority, "billingProducts", "modelPrivacyPolicies"]) } as const;

/** One turn at a time for each tenant, in the order asked. PostgreSQL lets one transaction of a tenant run at a time anyway, so a
 * second one would only hold a connection while it waits for the lock, and enough of them would leave none for other tenants.
 * Waiting here ends after the same time as waiting for the lock, and with the same error, so the caller hears "try again". */
export function tenantTurns(waitMs = CONNECTION_LIMITS.waitForLock) {
  const last = new Map<string, Promise<void>>();
  return async <T>(tenantId: string, work: () => Promise<T>): Promise<T> => {
    const tenant = tenantId.toLowerCase(), before = last.get(tenant);
    let done!: () => void;
    const mine = new Promise<void>(resolve => { done = resolve; });
    last.set(tenant, mine);
    try {
      if (before) await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(Object.assign(new Error("tenant_turn_timeout"), { code: "55P03" })), waitMs);
        void before.then(() => { clearTimeout(timer); resolve(); });
      });
      return await work();
    } finally {
      // One that stopped waiting passes the turn on only when it would have had it, so nobody overtakes the one at work.
      void Promise.resolve(before).then(() => {
        done();
        if (last.get(tenant) === mine) last.delete(tenant);
      });
    }
  };
}
export type TenantTurns = ReturnType<typeof tenantTurns>;

export function postgresRepository(connectionString: string, limits: ConnectionLimits = CONNECTION_LIMITS): Repository {
  const client = postgres(connectionString, { max: 10, connection: connectionLimits(limits), transform: { column: postgres.camel.column } });
  const turn = tenantTurns(limits.waitForLock);
  const unitOfWork = (writable: ReadonlySet<Key>) =>
    async <T>(tenantId: string | null, work: (state: MemoryStore, provision: ProvisionInvitedUser, objects: UploadObjects) => Promise<T>): Promise<T> => {
      if (!tenantId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId)) throw new Error("tenant_required");
      const result = await turn(tenantId, () => client.begin("isolation level read committed", async (sql) => {
        // All writers for one tenant serialize, including different API processes.
        // READ COMMITTED snapshots are acquired AFTER the lock is held.
        await sql`select pg_advisory_xact_lock(hashtextextended(${tenantId}::uuid::text, 59))`;
        await sql`select set_config('gefi.organization_id', ${tenantId}, true)`;
        const state = createMemoryStore();
        for (const [key, table] of Object.entries(tables) as [Key, string][]) {
          let rows;
          if (key === "organizations") rows = await sql`select * from organizations where id = ${tenantId} order by id`;
          else if (key === "users") rows = await sql`select u.* from users u join memberships m on m.user_id=u.id where m.organization_id=${tenantId} order by u.created_at,u.id`;
          // A removed member is absent for every reader. Their row and account name stay stored.
          else if (key === "memberships") rows = await sql`select * from memberships where organization_id = ${tenantId} and removed_at is null order by created_at, id`;
          // An expired session is refused like an unknown one, so only the current hour's rows are read per request.
          else if (key === "browserSessions") rows = await sql`select * from browser_sessions where organization_id = ${tenantId} and expires_at > now() order by created_at, id`;
          else if (key === "privacyBudgets") rows = await sql`select t.* from privacy_budgets t join models m on m.id=t.model_id where m.organization_id=${tenantId} order by t.updated_at, t.id`;
          else if (key === "assumptions") rows = await sql`select t.* from assumptions t join models m on m.id=t.model_id where m.organization_id=${tenantId} order by t.effective_from, t.id`;
          else if (modelChildren.has(key)) rows = await sql`select t.* from ${sql(table)} t join models m on m.id = t.model_id where m.organization_id = ${tenantId} order by t.created_at, t.id`;
          else if (roundChildren.has(key)) rows = await sql`select t.* from ${sql(table)} t join training_rounds r on r.id = t.round_id join models m on m.id = r.model_id where m.organization_id = ${tenantId} order by t.created_at, t.id`;
          else rows = await sql`select * from ${sql(table)} where organization_id = ${tenantId} order by created_at, id`;
          (state[key] as unknown[]) = [...rows];
        }
        if (state.organizations.length !== 1) throw new Error("tenant_not_provisioned");
        const before = structuredClone(state);
        const value = await work(state, async (invitationId, subject, displayName) => {
          if (!writable.has("invitations")) throw new Error("identity_administration_requires_dedicated_repository");
          const [row] = await sql`select user_id, outcome from gefi_invited_user(${invitationId}, ${subject}, ${displayName})`;
          return row as unknown as Awaited<ReturnType<ProvisionInvitedUser>>;
        }, {
          async put(uploadId, name, bytes) {
            await sql`insert into domain_dataset_upload_objects(organization_id, upload_id, name, sha256, bytes)
              values (${tenantId}, ${uploadId}, ${name}, encode(sha256(${Buffer.from(bytes)}::bytea), 'hex'), ${Buffer.from(bytes)})`;
          },
          async read(uploadId, name) {
            const [row] = await sql<{ bytes: Uint8Array }[]>`select bytes from domain_dataset_upload_objects
              where organization_id = ${tenantId} and upload_id = ${uploadId} and name = ${name}`;
            return row ? Uint8Array.from(row.bytes) : null;
          },
          async removeAll(uploadId) {
            await sql`delete from domain_dataset_upload_objects where organization_id = ${tenantId} and upload_id = ${uploadId}`;
          },
        });
        for (const [key, table] of Object.entries(tables) as [Key, string][]) {
          if (projectAuthority.has(key) && !writable.has(key) && JSON.stringify(before[key]) !== JSON.stringify(state[key]) &&
              !(key === "datasetProviderGrants" && writable.has("projectGrants") && onlyEnds(before[key], state[key]))) {
            throw new Error("project_authority_requires_operator_repository");
          }
          if ((key === "users" || memberAuthority.has(key) && !writable.has(key) || key === "billingProducts" || key === "modelPrivacyPolicies") && JSON.stringify(before[key]) !== JSON.stringify(state[key])) {
            throw new Error(key === "billingProducts" ? "billing_catalog_requires_dedicated_repository" : "identity_administration_requires_dedicated_repository");
          }
          const old = new Map((before[key] as Row[]).map(row => [row.id, JSON.stringify(row)]));
          const retained = new Set((state[key] as Row[]).map(row => row.id));
          if ([...old.keys()].some(id => !retained.has(id))) throw new Error("repository_deletion_not_supported");
          for (const row of state[key] as Row[]) {
            if (old.get(row.id) === JSON.stringify(row)) continue;
            // No destructive snapshot replacement: only changed/new rows are written.
            if (old.has(row.id)) {
              if (appendOnly.has(key)) throw new Error(key === "billingObservations" ? "billing_observation_append_only" : key === "releaseExecutions" ? "release_execution_append_only" : key === "projectNames" ? "project_name_append_only" : key === "datasetArtifactHandling" ? "dataset_artifact_handling_append_only" : key === "datasetSnapshotSources" ? "dataset_snapshot_source_append_only" : key.startsWith("modelUse") ? "model_use_append_only" : key === "fundingRecords" ? "funding_record_append_only" : key === "reportRecords" ? "report_record_append_only" : key === "controlRecords" ? "control_record_append_only" : key === "datasetUploadRecords" ? "dataset_upload_append_only" : key === "auditExportRecords" ? "audit_export_append_only" : key === "fundingGaps" ? "funding_gap_append_only" : key === "grantRecords" ? "grant_record_append_only" : key === "awardRecords" ? "award_record_append_only" : key === "sponsoredRecords" ? "sponsored_record_append_only" : key === "projectQuestions" ? "project_question_append_only" : key === "datedViews" ? "dated_view_append_only" : key === "accessElevations" ? "access_elevation_append_only" : key === "accessChangeReceipts" ? "access_change_append_only" : key === "cashDataChanges" ? "cash_data_change_append_only" : "transport_dispatch_append_only");
              if (key === "roundOperations" || key === "billingOperations" || key === "durableJobs" || key === "protectedPrivacyScopes") {
                const previous = JSON.parse(old.get(row.id)!) as { revision: number };
                const updated = await sql`update ${sql(table)} set ${sql(row)} where id = ${row.id} and organization_id = ${tenantId} and revision = ${previous.revision} returning id`;
                if (updated.length !== 1) throw new Error("operation_revision_conflict");
              } else if (key === "roundEffects") {
                const previous = JSON.parse(old.get(row.id)!) as { state: string; attempts: number; leaseToken: string | null };
                const updated = await sql`update ${sql(table)} set ${sql(row)} where id = ${row.id} and state = ${previous.state} and attempts = ${previous.attempts} and lease_token is not distinct from ${previous.leaseToken} returning id`;
                if (updated.length !== 1) throw new Error("effect_lease_conflict");
              } else if (administered.has(key)) {
                // A project id is unique only within its organisation.
                await sql`update ${sql(table)} set ${sql(row)} where id = ${row.id} and organization_id = ${tenantId}`;
              } else {
                await sql`update ${sql(table)} set ${sql(row)} where id = ${row.id}`;
              }
            } else if (key === "memberships") {
              // Someone who was removed earlier comes back as the same row. A current member is never overwritten.
              const joined = await sql`insert into memberships ${sql(row)} on conflict (organization_id, user_id)
                do update set role = excluded.role, removed_at = null where memberships.removed_at is not null returning id`;
              if (joined.length !== 1) throw new Error("membership_exists");
            } else {
              // An ID collision must fail, never overwrite a row outside this tenant.
              await sql`insert into ${sql(table)} ${sql(row)}`;
            }
          }
        }
        return value;
      }));
      return result as T;
    };
  return {
    kind: "postgres",
    transaction: unitOfWork(new Set()),
    administer: unitOfWork(administered),
    administerMembers: unitOfWork(memberAdministered),
    administerCashData: unitOfWork(cashDataAdministered),
    administerDataSenders: unitOfWork(dataSendersAdministered),
    withUploadObjects: (tenantId, work) => unitOfWork(new Set())(tenantId, (state, _provision, objects) => work(state, objects)),
    personal: personalUnitOfWork(client, turn),
    async close() { await client.end(); },
  };
}
