import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readMigrationFiles } from "drizzle-orm/migrator";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { projectEvidenceServices } from "../../../apps/api/src/project-evidence-routes.js";
import { readDepositResult, type DepositReadPorts } from "../../../apps/api/src/model-results/deposit-readback.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { assertPostgresMigrations } from "../src/migration-state.js";
import { postgresRepository } from "../src/repository.js";

// GF-M83 (#195): the reader phase after a real PostgreSQL server restart.
// deposit-retention-evidence.test.ts retains two cohorts of the grouped
// retention version, one balance forecast and one crossed upload, removes the
// analyst's membership and hands the identities over. scripts/test-deposit-evidence.sh
// then restarts the database server and runs this file in a fresh process. It
// also runs this file against a pg_dump/pg_restore copy taken after the write
// phase (gefi_deposit_evidence_restored_test), so the restored database must
// return the same identities, receipts and artifact digests (#195, queue 02-073).
const database = process.env.TEST_DEPOSIT_EVIDENCE_URL;
const handoff = process.env.TEST_DEPOSIT_RESTART_EVIDENCE;
// The database this phase must read, set per phase by the script (#1215, #195): the origin for the restart phase and
// the pg_restore copy for the restored phase. A phase aimed at the wrong database fails for that reason alone,
// whatever grant or membership state that database happens to hold.
const expectedDatabase = process.env.TEST_DEPOSIT_EXPECTED_DATABASE;
const origin = "gefi_deposit_evidence_test", restored = "gefi_deposit_evidence_restored_test";
const retention = "deposit-retention-grouped-1_0_0", behaviour = "deposit-behavior-1_0_0";

describe("GF-M83 deposit readback after a database restart", () => {
  it("refuses a malformed selection before reading any store", async () => {
    const untouched: DepositReadPorts = {
      getResult: () => { throw new Error("store read"); },
      getRun: () => { throw new Error("store read"); },
      retrieveReceipt: () => { throw new Error("store read"); },
    };
    const scope = { tenantId: "t", projectId: "p" };
    for (const selection of [{ scope, resultId: "", modelVersionId: retention }, { scope, resultId: "r", modelVersionId: "deposit-1_0_0" },
      { scope, resultId: "r", modelVersionId: retention, cohortId: "" }, { scope, resultId: "r", modelVersionId: behaviour, cohortId: "c" }])
      await expect(readDepositResult(untouched, selection as never)).rejects.not.toThrow("store read");
  });

  if (database && handoff) it("returns the selected retained version, cohort and receipt and refuses stale or mismatched reads", async () => {
    const url = new URL(database);
    if (url.hostname !== "127.0.0.1" || ![`/${origin}`, `/${restored}`].includes(url.pathname)) {
      throw new Error("Use an isolated loopback deposit evidence database");
    }
    if (expectedDatabase !== origin && expectedDatabase !== restored) {
      throw new Error(`TEST_DEPOSIT_EXPECTED_DATABASE must name ${origin} or ${restored} for this phase`);
    }
    const written = JSON.parse(readFileSync(handoff, "utf8"));
    const { org, user, scope, principal, permissions } = written;
    type Row = { key: string; manifestId: string; modelVersionId: string; runId: string; attemptId: string; receiptId: string;
      resultId: string; artifact: { sha256: string } };
    const row = (key: string) => written.retained.find((r: Row) => r.key === key) as Row;
    const [a, b, bal, crossed] = ["cohort-a", "cohort-b", "balance", "forged-balance"].map(row);
    const admin = postgres(database);
    const repo = postgresRepository(database);
    try {
      // Restore target first: the connection reads exactly the database this phase declares, and the restored phase
      // never reads the origin it was copied from.
      const [{ current }] = await admin`select current_database() as current`;
      expect({ phase: expectedDatabase, read: current }).toEqual({ phase: expectedDatabase, read: expectedDatabase });
      expect(written.origin).toBe(origin);
      expect(current === written.origin).toBe(expectedDatabase === origin);
      // The server process really restarted between the phases.
      const [{ started }] = await admin`select pg_postmaster_start_time()::text as started`;
      expect(started).not.toBe(written.postmasterStartedAt);
      // Origin and restored schema references: the ledger read here is the one the writer recorded on the origin
      // database, and both equal this checkout's migration journal (hash and folder time, in order).
      expect(current).toBe(url.pathname.slice(1));
      const ledger = (await admin`select hash, created_at::text as "createdAt" from drizzle.__drizzle_migrations order by id`)
        .map(row => ({ hash: row.hash, createdAt: row.createdAt }));
      const journal = readMigrationFiles({ migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) })
        .map(entry => ({ hash: entry.hash, createdAt: String(entry.folderMillis) }));
      expect(journal.length).toBeGreaterThan(0);
      expect({ origin: written.migrations, here: ledger }).toEqual({ origin: journal, here: journal });
      await assertPostgresMigrations(database);

      const reader = (who = principal): DepositReadPorts => {
        const services = { ...projectEvidenceServices(repo), checkBindings: () => true };
        const runs = createRunManifestRepository(repo, who, services);
        const evidence = createExperimentEvidenceRepository(repo, who, services);
        return {
          getResult: (s, id) => evidence.get(s, id),
          getRun: (s, runId) => runs.run(s, runId),
          retrieveReceipt: (s, id) => runs.retrieve(s, id),
        };
      };
      const read = (resultId: string, modelVersionId: string, extra: Record<string, unknown> = {}, ports = reader()) =>
        readDepositResult(ports, { scope, resultId, modelVersionId, ...extra } as never);

      // The membership removal made before the restart still holds afterwards.
      await expect(read(a.resultId, retention)).rejects.toThrow();
      // Removing the membership also removed its project grants: restoring one is not enough.
      await admin`insert into memberships (organization_id, user_id, role) values (${org}, ${user}, 'owner')`;
      await expect(read(a.resultId, retention)).rejects.toThrow("not_found");
      await admin`insert into domain_project_grants (organization_id, project_id, user_id, permissions)
        values (${org}, ${scope.projectId}, ${user}, ${permissions}), (${org}, 'other-project', ${user}, ${permissions})`;

      // Each read returns exactly the version, cohort, run and receipt retained for that result.
      for (const [r, version, cohortId] of [[a, retention, "synthetic-cohort"], [b, retention, "synthetic-cohort-b"],
        [bal, behaviour, undefined]] as const) {
        const got = await read(r.resultId, version, cohortId ? { cohortId } : {});
        expect(r.modelVersionId).toBe(version);
        expect(got).toMatchObject({ resultId: r.resultId, runId: r.runId, attemptId: r.attemptId, manifestId: r.manifestId,
          receiptId: r.receiptId, artifactSha256: r.artifact.sha256, modelVersionId: version, cohortId: cohortId ?? null });
      }
      expect(a.receiptId).not.toBe(b.receiptId);
      expect(a.artifact.sha256).not.toBe(b.artifact.sha256);

      // Mismatched cohort or version selections are refused, never re-labelled.
      await expect(read(a.resultId, retention, { cohortId: "synthetic-cohort-b" })).rejects.toThrow("deposit_cohort_selection");
      await expect(read(b.resultId, retention, { cohortId: "synthetic-cohort" })).rejects.toThrow("deposit_cohort_selection");
      await expect(read(bal.resultId, behaviour, { cohortId: "synthetic-cohort" })).rejects.toThrow("deposit_cohort_selection");
      await expect(read(b.resultId, behaviour)).rejects.toThrow("deposit_model_identity");
      await expect(read(bal.resultId, retention)).rejects.toThrow("deposit_model_identity");
      await expect(read(crossed.resultId, behaviour)).rejects.toThrow("deposit_output_version");

      // Stale or foreign identifiers resolve to nothing.
      await expect(read("deposit-result-retired", retention)).rejects.toThrow("not_found");
      await expect(read(a.runId, retention)).rejects.toThrow("not_found");
      await expect(read(a.receiptId, retention)).rejects.toThrow("not_found");
      await expect(readDepositResult(reader(), { scope: { ...scope, projectId: "other-project" }, resultId: a.resultId,
        modelVersionId: retention })).rejects.toThrow("not_found");
      await expect(readDepositResult(reader(), { scope: { ...scope, tenantId: "00000000-0000-4000-8000-000000000000" },
        resultId: a.resultId, modelVersionId: retention })).rejects.toThrow();
      await expect(read(a.resultId, retention, {}, reader({ ...principal, subject: "github|0" }))).rejects.toThrow();

      // Revoking the project grant after the restart stops the next read.
      await admin`delete from domain_project_grants where organization_id = ${org} and project_id = ${scope.projectId}`;
      await expect(read(a.resultId, retention, { cohortId: "synthetic-cohort" })).rejects.toThrow("not_found");
      await admin`insert into domain_project_grants (organization_id, project_id, user_id, permissions)
        values (${org}, ${scope.projectId}, ${user}, ${permissions})`;
      expect(await read(a.resultId, retention, { cohortId: "synthetic-cohort" })).toMatchObject({ receiptId: a.receiptId });
    } finally {
      await Promise.all([repo.close(), admin.end()]);
    }
  }, 60_000);
});
