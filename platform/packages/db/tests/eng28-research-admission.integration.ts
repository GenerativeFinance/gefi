import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admitGeneratedSnapshot, generatorProviderId } from "../../../apps/api/src/generated-snapshots.js";
import { createProvisionedDatasetRepository } from "../../../apps/api/src/project-admission.js";
import { EvidenceRepository } from "../../schemas/src/domain/evidence.js";
import { ManifestRepository } from "../../schemas/src/domain/manifests.js";
import { studyFromHandoff } from "../../../ci/gfm-research-handoff.mts";
import { postgresResearchDatasets } from "../../../ci/gfm-research-postgres.mts";
import { RESEARCH_CONTEXT, admissionReport, admitResearchStudy, type ResearchStudy } from "../../../ci/gfm-research-study.mts";
import { postgresRepository } from "../src/repository.js";

/**
 * The registered ENG-28 study (#87), end to end on PostgreSQL: the population regenerated from its pinned inputs
 * (`evaluation/eng28_handoff.py`, #426), checked against the pinned bytes, admitted as a project-scoped durable snapshot
 * (`admitGeneratedSnapshot`, #433), and the study admitted against that snapshot (#432). Run by
 * `scripts/eng28-research-admission.sh` (with `vitest.eng28.config.ts`), which regenerates the handoff and provides the database. Every result and
 * refusal is written to `ENG28_OUT`.
 */
const url = process.env.TEST_ENG28_DATABASE_URL;
const root = process.env.ENG28_HANDOFF_ROOT;
const out = process.env.ENG28_OUT;

/** The regenerated files must be these bytes (Session 03's handoff, #426). */
export const PINNED = {
  "snapshot-records.jsonl": "0906214c676d8eba02427b40e7a3b0ad54c2e0188ab362ba0ab2e12fd45486c2",
  "split.json": "05b6fd55236e83e70043ece263e7420bda92dbda2276e39cf1a6a6674f8f3524",
  "units.json": "38855b7703fd5b8893d8f378a08d4cdae7b5a4da84aeb96b6feaa2a35774fa2f",
} as const;

const tenantId = "87878787-8787-4787-8787-878787878787";
const userId = "87878787-0000-4000-8000-000000000087";
const principal = { organizationId: tenantId, subject: "github|eng28-research" };
const scope = { tenantId, projectId: "eng28-research" };
const context = { ...RESEARCH_CONTEXT, tenantId, projectIds: [scope.projectId] };
const NOW = new Date().toISOString();
const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
type Split = { snapshotDigest: string; origins: { unitId: string; stage: string; originAt: string; history: string[] }[];
  validation: string[]; context: string[] };
type Study = ResearchStudy & { split: Split };

describe.runIf(url && root && out)("ENG-28 research admission against the durable snapshot", () => {
  const sql = postgres(url!);
  const repository = postgresRepository(url!);
  const datasets = createProvisionedDatasetRepository(repository, principal, () => new Date(NOW));
  const file = (name: string) => readFileSync(resolve(root!, "evaluation/results/eng28/handoff", name));
  const manifest = root ? JSON.parse(file("manifest.json").toString("utf8")) : {};
  const policy = { id: "eng28-synthetic-cashflow-rights", version: 1, validFrom: manifest.snapshot.interval.start,
    expiresAt: "2028-01-01T00:00:00Z", retentionUntil: "2028-01-01T00:00:00Z", existingArtifactAction: "quarantine" as const };
  const write = (name: string, value: unknown) => {
    mkdirSync(resolve(out!, name, ".."), { recursive: true });
    writeFileSync(resolve(out!, name), JSON.stringify(value, null, 2) + "\n");
  };
  let admission: Awaited<ReturnType<typeof admitGeneratedSnapshot>>;

  /** The study, bound to the durable snapshot; `change` alters it as a refusal case needs. */
  const admit = async (change: (study: Study) => void = () => {}, handoff: unknown = manifest) => {
    const study = await studyFromHandoff(root!, { now: NOW }) as Study;
    study.split.snapshotDigest = admission.snapshot.snapshotDigest;
    change(study);
    const snapshot = await datasets.resolve(scope, study.snapshot.id);
    const runs = new ManifestRepository();
    return { study, admitted: await admitResearchStudy(context, study, { runs, evidence: new EvidenceRepository(runs),
      datasets: await postgresResearchDatasets(datasets, scope, [study.snapshot.id]),
      generated: { snapshot, manifest: handoff } }) };
  };
  /** A refusal, with what was changed and the identities it was checked against, so a reviewer can reproduce it. */
  const refuses = async (name: string, change: string, run: () => Promise<unknown>, reason: RegExp) => {
    let error: unknown;
    try { await run(); } catch (caught) { error = caught; }
    const message = error instanceof Error ? error.message : String(error);
    write(`refusals/${name}.json`, { case: name, change, refused: error !== undefined, reason: message,
      snapshotDigest: admission?.snapshot.snapshotDigest, policyDigest: admission?.policyDigest, now: NOW,
      reproduce: "bash scripts/eng28-research-admission.sh <output directory>" });
    expect(error, name).toBeInstanceOf(Error);
    expect(message).toMatch(reason);
  };

  beforeAll(async () => {
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await sql`insert into organizations(id,name,slug) values (${tenantId},'ENG-28 research','eng28-research')`;
    await sql`insert into users(id,email,display_name,identity_subject) values (${userId},'eng28@example.test','Research operator',${principal.subject})`;
    await sql`insert into memberships(organization_id,user_id,role) values (${tenantId},${userId},'developer')`;
    await sql`insert into domain_projects(organization_id,id) values (${tenantId},${scope.projectId}), (${tenantId},'unenrolled')`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions)
      values (${tenantId},${scope.projectId},${userId},ARRAY['datasets:read','datasets:write']),
        (${tenantId},'unenrolled',${userId},ARRAY['datasets:read','datasets:write'])`;
    await sql`insert into domain_dataset_provider_grants(organization_id,project_id,user_id,provider_id)
      values (${tenantId},${scope.projectId},${userId},${generatorProviderId(manifest.dgp.version)})`;
  });
  afterAll(async () => { await Promise.all([sql.end(), repository.close()]); });

  it("regenerated the pinned population bytes", () => {
    const observed = Object.fromEntries(Object.keys(PINNED).map(name => [name, sha256(file(name))]));
    write("handoff-digests.json", { pinned: PINNED, observed, manifest: { sha256: sha256(file("manifest.json")),
      files: manifest.files, snapshot: { contentDigest: manifest.snapshot.contentDigest, snapshotDigest: manifest.snapshot.snapshotDigest,
        records: manifest.snapshot.records }, dgp: manifest.dgp, protocol: manifest.protocol },
      bytes: Object.fromEntries(Object.keys(PINNED).map(name => [name, file(name).length])) });
    expect(observed).toEqual(PINNED);
    expect(manifest.files).toMatchObject(PINNED);
  });

  it("admits the population as a project-scoped durable snapshot, and only for an enrolled generator", async () => {
    const records = file("snapshot-records.jsonl").toString("utf8");
    await refuses("changed-records-before-storage", "One receipts amount changed in the regenerated records file.",
      () => admitGeneratedSnapshot(datasets, scope, { manifest, policy,
        records: records.replace(/"receiptsMinor":"\d+"/, '"receiptsMinor":"1"') }), /generated_snapshot_rejected:records_digest/);
    await refuses("generator-not-enrolled", "The same handoff admitted in a project that has not enrolled the generator.",
      () => admitGeneratedSnapshot(datasets, { tenantId, projectId: "unenrolled" }, { manifest, records, policy }),
      /dataset_provider_permission_required/);
    admission = await admitGeneratedSnapshot(datasets, scope, { manifest, records, policy });
    expect(admission.handoff).toEqual({ version: manifest.version, snapshotDigest: manifest.snapshot.snapshotDigest,
      contentDigest: manifest.snapshot.contentDigest, recordsSha256: PINNED["snapshot-records.jsonl"] });
    expect(admission.snapshot.records).toBe(manifest.snapshot.records);
    write("durable-snapshot.json", { scope, ...admission });
  });

  it("admits the study: five retained attempts with their statuses, the exclusions, 976 final units and their cutoffs", async () => {
    const { study, admitted } = await admit();
    const report = admissionReport(study, admitted);
    write("eng28-admission.json", report);
    expect(admitted.result.wire.status).toBe("passed");
    expect(admitted.manifest.body.datasets).toEqual([{ datasetId: "eng28-synthetic-cashflow", snapshotId: study.snapshot.id,
      snapshotDigest: admission.snapshot.snapshotDigest, schemaDigest: admitted.snapshot.body.schemaDigest, policyDigest: admission.policyDigest }]);
    expect(admitted.rowsSha256).toBe(PINNED["snapshot-records.jsonl"]);
    expect(admitted.snapshot.body.contentDigest).toBe(manifest.snapshot.contentDigest);
    expect(admitted.split.counts).toEqual({ train: 0, validation: 5450, test: 3426, context: 11506, excluded: 2587,
      origins: { development: 419, final: 976, historyReads: 101252 } });
    expect(admitted.retained.map(a => [a.id, a.registeredStatus])).toEqual([["development-attempt-1", "incomplete"],
      ["development-attempt-2", "failed"], ["development-attempt-3", "failed"], ["development-attempt-4", "passed"], ["final-attempt-1", "passed"]]);
    expect(admitted.manifest.body.modelVersionId).toBe("cashflow-generator-1_3_0");
    // The handoff and the durable snapshot are bound (generatedSnapshotBinding, #433), and the manifest names the pair.
    const bound = (admitted.manifest.body.parameters as { bindings: { generatedSnapshot: Record<string, any> } }).bindings.generatedSnapshot;
    expect(bound.handoff).toMatchObject({ recordsSha256: PINNED["snapshot-records.jsonl"], contentDigest: manifest.snapshot.contentDigest,
      snapshotDigest: manifest.snapshot.snapshotDigest });
    expect(bound.platform).toMatchObject({ scope, snapshotDigest: admission.snapshot.snapshotDigest, policyDigest: admission.policyDigest });
    write("generated-snapshot-binding.json", bound);
  });

  it("refuses a report received after its origin, a held-out company in selection, and a changed snapshot", async () => {
    await refuses("report-after-origin", "A final origin moved one day earlier, before its latest history record was reported.",
      () => admit(s => {
        const unit = s.split.origins.find(o => o.stage === "final")!;
        unit.originAt = new Date(Date.parse(unit.originAt) - 86_400_000).toISOString();
      }), /^research_history_unavailable:ENG-28:/);
    await refuses("held-out-company-in-selection", "A held-out company's context record moved into the validation (selection) set.",
      () => admit(s => { const id = s.split.context[0]; s.split.context = s.split.context.slice(1); s.split.validation.push(id); }),
      /^research_entity_leak:ENG-28:/);
    await refuses("study-rows-differ-from-durable-snapshot", "The study's rows changed and re-declared; the durable snapshot is unchanged.",
      () => admit(s => {
        s.snapshot.rows = Buffer.from(s.snapshot.rows.toString("utf8").replace(/"availableAt":"[^"]+"/, '"availableAt":"2019-01-01T00:00:00Z"'));
        s.snapshot.declaredRowsSha256 = sha256(s.snapshot.rows);
      }), /^research_snapshot_unbound:ENG-28:generated_rows/);
    await refuses("handoff-differs-from-durable-snapshot", "The handoff manifest declares another content digest than the stored body's.",
      () => admit(() => {}, { ...manifest, snapshot: { ...manifest.snapshot, contentDigest: "0".repeat(64) } }),
      /^research_snapshot_unbound:ENG-28:generated_binding_content_digest/);
    await refuses("split-bound-to-another-snapshot-digest", "The split declares the handoff's own snapshot digest, not the durable one.",
      () => admit(s => { s.split.snapshotDigest = manifest.snapshot.snapshotDigest; }), /^research_snapshot_unbound:ENG-28/);
  });

  it("refuses the study once the project's rights are revoked", async () => {
    const revokedDigest = await datasets.policy({ schemaVersion: "gefi.domain.v1", ...policy, version: 2, revoked: true,
      datasetId: "eng28-synthetic-cashflow", scope, providerId: generatorProviderId(manifest.dgp.version),
      permittedUses: manifest.snapshot.suggestedPolicy.permittedUses, permittedOutputs: manifest.snapshot.suggestedPolicy.permittedOutputs });
    expect(await datasets.admitUse(scope, manifest.snapshotId, "evaluation", "aggregate_metrics"))
      .toMatchObject({ status: "blocked", reason: "rights_expired_revoked_or_incompatible" });
    await refuses("rights-revoked", `Policy version 2 (${revokedDigest}) revokes the population's rights in the project.`,
      () => admit(), /^research_rights_blocked:ENG-28:training:rights_expired_revoked_or_incompatible/);
  });
});
