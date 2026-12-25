// Release recovery drill (#93): one disposable PostgreSQL cluster, one accepted cash result written by the prior
// release, a candidate rollout that fails under a controlled configuration fault, and recovery through the
// documented seam (exerciseRecovery + an actual PostgreSQL driver). Driven by scripts/test-release-recovery-drill.sh,
// which runs the prior release's own cash suite between phases. Every phase appends to $DRILL_DIR/drill.json.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { exerciseRecovery } from "../../schemas/src/domain/releases.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { cashOptionsFromEnvironment } from "../../../apps/api/src/project-admission.js";
import { createRuntime } from "../../../apps/api/src/runtime.js";
import { assertPostgresMigrations } from "../src/migration-state.js";
import { verifyAuditChains } from "../src/audit-chain.js";
import { addedColumns, auditContinuity, backfilledColumns, changedTables, postgresRecoveryDriver, reconcileDatabase, tableColumns, targetUrl,
  type Snapshot } from "../src/recovery-driver.js";

const phase = process.env.DRILL_PHASE;
const adminUrl = process.env.DRILL_ADMIN_URL!;
const target = process.env.DRILL_TARGET ?? "release-validation-drill";
const dir = process.env.DRILL_DIR!;
const priorMigrations = process.env.DRILL_PRIOR_MIGRATIONS!;
const candidateMigrations = fileURLToPath(new URL("../drizzle", import.meta.url));
const PRIOR = "prior-release";
const org = "11111111-1111-4111-8111-111111111111";
const base = "/v1/financial/cash-runs";
const tokens: Record<string, string> = { "Bearer gho_cashfixture": "github|1072", "Bearer gho_reviewertwo": "github|2002",
  "Bearer gho_readonly": "github|2003", "Bearer gho_foreign": "github|2004" };
const security: ApiSecurity = {
  mode: "authenticated", identityEnvironment: "dev", audience: "cash-fixture",
  verifyIdentity: async request => {
    const subject = tokens[request.headers.get("authorization") ?? ""];
    if (!subject) return { active: false };
    const iat = Math.floor(Date.now() / 1000);
    return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "cash-fixture", iat, exp: iat + 60 } };
  },
};
const as = (token: string) => ({ authorization: `Bearer gho_${token}` });
const sha = (bytes: string) => createHash("sha256").update(bytes).digest("hex");
const record = join(dir ?? ".", "drill.json");
const load = () => (existsSync(record) ? JSON.parse(readFileSync(record, "utf8")) : {}) as Record<string, any>;
const save = (key: string, value: unknown) => writeFileSync(record, JSON.stringify({ ...load(), [key]: value }, null, 2) + "\n");
const url = () => targetUrl(adminUrl, target);
const journal = (folder: string) => readMigrationFiles({ migrationsFolder: folder }).map(entry => ({ hash: entry.hash, createdAt: String(entry.folderMillis) }));
const summary = (s: Snapshot | { stateDigest: string; auditDigest: string }) => ({ stateDigest: s.stateDigest, auditDigest: s.auditDigest });

function driver() {
  const d = postgresRecoveryDriver({ adminUrl, snapshotDir: dir, pgBin: process.env.DRILL_PG_BIN });
  const prior = load().preRollout?.snapshot as Snapshot | undefined;
  if (prior) { d.snapshots.set(prior.snapshotId, prior); d.pinRelease(PRIOR, prior.snapshotId); }
  return d;
}

async function service(env: Record<string, string | undefined>) {
  const options = await cashOptionsFromEnvironment(env);
  return createRuntime({ GEFI_MODE: "demo", GEFI_ORGANIZATION_ID: org, DATABASE_URL: url(), ...env }, security,
    undefined, undefined, undefined, undefined, undefined, options).app;
}

/** Read the accepted result through the service, with the authorization outcomes a reader would see. */
async function readAccepted(app: Awaited<ReturnType<typeof service>>, accepted: { runId: string; reviewId: string }) {
  const runUrl = `${base}/${accepted.runId}`;
  const owner = await app.request(runUrl, { headers: as("cashfixture") });
  if (owner.status !== 200) return { runStatus: owner.status };
  const run = await owner.json();
  const artifact = await app.request(run.artifact.uri, { headers: as("cashfixture") });
  const bytes = await artifact.text();
  const exported = await app.request(`${runUrl}/reviews/${accepted.reviewId}/export`, { headers: as("readonly") });
  const exportBytes = await exported.text();
  return {
    runStatus: owner.status, receiptId: run.receipt.id, receiptArtifactSha256: run.receipt.artifact.sha256,
    artifactStatus: artifact.status, artifactSha256: sha(bytes), artifactHeaderSha256: artifact.headers.get("X-Content-SHA256"),
    reviewExportStatus: exported.status, reviewExportSha256: sha(exportBytes),
    unauthenticated: (await app.request(runUrl)).status,
    foreignOrganization: (await app.request(runUrl, { headers: as("foreign") })).status,
    readOnlyMemberRun: (await app.request(runUrl, { headers: as("readonly") })).status,
  };
}

describe.runIf(phase && adminUrl && dir)("release recovery drill", () => {
  it.runIf(phase === "rollout")("fails a candidate rollout under a configuration fault and recovers the prior release state", async () => {
    const d = driver();
    const sql = postgres(url(), { max: 1, onnotice: () => undefined });
    try {
      const [run] = await sql`select id, receipt_id from domain_cash_runs where idempotency_key='durable-main'`;
      const [review] = await sql`select id, artifact_sha256 from domain_cash_reviews where idempotency_key='board-pack'`;
      const decisions = await sql`select decision from domain_cash_review_decisions where review_id=${review.id} order by created_at`;
      expect(decisions.map(row => row.decision)).toContain("approve");
      const accepted = { runId: run.id, receiptId: run.receipt_id, reviewId: review.id, reviewArtifactSha256: review.artifact_sha256,
        decisions: decisions.map(row => row.decision) };

      // 1. Pre-rollout snapshot of the prior release's state: the rollback target.
      const snapshot = await d.backup(target);
      expect(snapshot.reconciliation.migrations).toEqual(journal(priorMigrations));
      expect(snapshot.reconciliation.auditEventIds.length).toBeGreaterThan(0);
      save("preRollout", { accepted, snapshot });
      d.pinRelease(PRIOR, snapshot.snapshotId);

      // 2. The candidate's own startup gate refuses the unmigrated database.
      await expect(assertPostgresMigrations(url())).rejects.toThrow("database_migration_history_mismatch");

      // 3. Rollout: candidate migrations commit, then the candidate starts with the rollout configuration under test.
      //    Controlled fault: that configuration omits GEFI_CASH_PYTHON, so the cash producer is not configured.
      await migrate(drizzle(sql), { migrationsFolder: candidateMigrations });
      await assertPostgresMigrations(url());
      const migrated = await reconcileDatabase(url());
      const faulty = await readAccepted(await service({ GEFI_CASH_PYTHON: undefined }), accepted);
      expect(faulty.runStatus).not.toBe(200);
      // The prior release's startup gate now refuses the migrated database, so rolling back code alone cannot recover.
      expect(migrated.migrations).not.toEqual(journal(priorMigrations));
      save("rollout", { status: "failed", reason: "smoke_read_of_accepted_result_failed", configurationFault: "GEFI_CASH_PYTHON unset",
        appliedMigrations: migrated.migrations.length, smoke: faulty, priorStartupGate: "database_migration_history_mismatch",
        candidateStartupGate: "passed_after_migration" });
    } finally { await sql.end({ timeout: 1 }); }

    // 4. Documented recovery: roll back to the prior release's pinned snapshot, then reconcile against it.
    await d.rollback(PRIOR, target);
    const recovered = await d.reconcile(target);
    expect(summary(recovered)).toEqual(summary(load().preRollout.snapshot));
    expect(recovered.migrations).toEqual(journal(priorMigrations));
    // 5. Full procedure on the recovered target: backup, restore, reconcile, rollback, reconcile.
    const procedure = await exerciseRecovery(d, target, PRIOR);
    expect(procedure).toMatchObject({ status: "passed", executionScope: "actual_persistence" });
    expect(summary(await d.reconcile(target))).toEqual(summary(load().preRollout.snapshot));
    save("recovery", { rollout: "failed", recovery: "restored", recovered: summary(recovered),
      migrations: recovered.migrations.length, procedure: { status: procedure.status, executionScope: procedure.executionScope,
        events: procedure.events, snapshot: summary(procedure.snapshot!) } });
  }, 120_000);

  it.runIf(phase === "rollforward")("rolls the candidate forward with its approved configuration and reads the original result", async () => {
    const before = load().preRollout as { accepted: { runId: string; reviewId: string; reviewArtifactSha256: string }; snapshot: Snapshot };
    const tables = before.snapshot.reconciliation.tables;
    const priorColumns = await tableColumns(url(), tables);
    const sql = postgres(url(), { max: 1, onnotice: () => undefined });
    try { await migrate(drizzle(sql), { migrationsFolder: candidateMigrations }); } finally { await sql.end({ timeout: 1 }); }
    await assertPostgresMigrations(url());
    // Additive columns are compared out of each row; a value in one on a pre-existing row is a rewrite and fails.
    const added = addedColumns(priorColumns, await tableColumns(url(), tables));
    const afterPriorReads = load().afterPriorReads as { tableDigests: Record<string, string>; auditRowDigests: string[] };
    const after = await reconcileDatabase(url(), tables, added);
    const retained = afterPriorReads.auditRowDigests.length;
    expect(await backfilledColumns(url(), added, { audit_events: after.auditEventIds.slice(0, retained) })).toEqual([]);
    // The candidate migrations change no row of any pre-existing table (compared with the state the prior release left).
    // Migration 0038 adds only the events that seal the earlier audit history (#1275), and every chain verifies.
    expect({ ...after.tableDigests, audit_events: null }).toEqual({ ...afterPriorReads.tableDigests, audit_events: null });
    expect(after.auditRowDigests.slice(0, retained)).toEqual(afterPriorReads.auditRowDigests);
    const sealed = postgres(url(), { max: 1 });
    try {
      const appended = after.auditEventIds.slice(retained);
      expect((await sealed`select id::text from audit_events where kind='audit.chain.sealed' order by created_at, id`).map(row => row.id)).toEqual(appended);
    } finally { await sealed.end({ timeout: 1 }); }
    const chains = await verifyAuditChains(url());
    expect(chains.ok, JSON.stringify(chains)).toBe(true);
    const continuity = auditContinuity(before.snapshot.reconciliation, after);
    expect(continuity.continuous).toBe(true);
    expect(after.migrations.slice(0, before.snapshot.reconciliation.migrations.length)).toEqual(before.snapshot.reconciliation.migrations);
    expect(after.migrations).toEqual(journal(candidateMigrations));
    const read = await readAccepted(await service({ GEFI_CASH_PYTHON: process.env.TEST_CASH_PYTHON }), before.accepted);
    expect(read).toMatchObject({ runStatus: 200, artifactStatus: 200, reviewExportStatus: 200, unauthenticated: 401 });
    expect(read.artifactSha256).toBe(read.receiptArtifactSha256);
    expect(read.artifactHeaderSha256).toBe(read.artifactSha256);
    expect(read.reviewExportSha256).toBe(before.accepted.reviewArtifactSha256);
    expect([403, 404]).toContain(read.foreignOrganization);
    save("rollforward", { status: "passed", migrations: after.migrations.length, preExistingTables: after.tables.length,
      preExistingRowsChangedByMigration: [], addedColumns: added, state: summary(after), read,
      sincePreRollout: { changedTables: changedTables(before.snapshot.reconciliation, after), audit: continuity } });
  }, 120_000);

  it.runIf(phase === "prior-read")("records what the prior release's own reads changed after recovery", async () => {
    const before = load().preRollout.snapshot as Snapshot;
    const after = await reconcileDatabase(url(), before.reconciliation.tables);
    const continuity = auditContinuity(before.reconciliation, after);
    expect(continuity.continuous).toBe(true);
    expect(after.migrations).toEqual(journal(priorMigrations));
    save("afterPriorReads", { tableDigests: after.tableDigests, auditRowDigests: after.auditRowDigests,
      changedTables: changedTables(before.reconciliation, after), audit: continuity,
      rowCountChanges: Object.fromEntries(before.reconciliation.tables.filter(n => after.rowCounts[n] !== before.reconciliation.rowCounts[n])
        .map(n => [n, [before.reconciliation.rowCounts[n], after.rowCounts[n]]])) });
  });

  it.runIf(phase === "final")("keeps audit continuity after every service read", async () => {
    const before = load().preRollout.snapshot as Snapshot;
    const after = await reconcileDatabase(url(), before.reconciliation.tables, load().rollforward?.addedColumns ?? {});
    const continuity = auditContinuity(before.reconciliation, after);
    expect(continuity.continuous).toBe(true);
    // The accepted result's own rows are untouched by recovery, roll-forward and every read.
    const sql = postgres(url(), { max: 1 });
    try {
      const accepted = load().preRollout.accepted;
      const [run] = await sql`select receipt_id from domain_cash_runs where id=${accepted.runId}`;
      const [review] = await sql`select artifact_sha256 from domain_cash_reviews where id=${accepted.reviewId}`;
      const decisions = await sql`select decision from domain_cash_review_decisions where review_id=${accepted.reviewId} order by created_at`;
      expect({ receiptId: run.receipt_id, reviewArtifactSha256: review.artifact_sha256, decisions: decisions.map(r => r.decision) })
        .toEqual({ receiptId: accepted.receiptId, reviewArtifactSha256: accepted.reviewArtifactSha256, decisions: accepted.decisions });
    } finally { await sql.end({ timeout: 1 }); }
    save("final", { audit: continuity, changedTables: changedTables(before.reconciliation, after), state: summary(after) });
  });
});
