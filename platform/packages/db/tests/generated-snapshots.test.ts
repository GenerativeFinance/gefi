import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { matchesCurrentDatasetBindings } from "../../../apps/api/src/dataset-rights.js";
import { admitGeneratedSnapshot, generatorProviderId, resolveGeneratedSnapshotBinding } from "../../../apps/api/src/generated-snapshots.js";
import { generatedSnapshotBinding } from "../../schemas/src/domain/generated-snapshots.js";
import { createProvisionedDatasetRepository } from "../../../apps/api/src/project-admission.js";
import { canonical } from "../../schemas/src/domain/common.js";
import { postgresRepository } from "../src/repository.js";
import { TEST_SOURCES } from "./fixtures/dataset-sources.js";

const url = process.env.TEST_DATASET_DATABASE_URL;
const restored = process.env.TEST_DATASET_RESTORED === "1";
const tenantId = "44444444-4444-4444-8444-444444444444";
const userId = "55555555-5555-4555-8555-555555555555";
const principal = { organizationId: tenantId, subject: "github|20871" };
const scope = { tenantId, projectId: "research" };
const unenrolled = { tenantId, projectId: "unenrolled" };
const replica = { tenantId, projectId: "research-replica" };
const generator = "synthetic-cashflow-dgp-1.0.0";
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** A handoff for changed records: every digest recomputed by the producer's rules, so only the content differs. */
function rehashed(manifest: Record<string, any>, records: string) {
  const rows = records.trimEnd().split("\n").map(line => JSON.parse(line));
  const meta = rows.map(({ id, eventTime, availableAt, vintageId }) => ({ id, eventTime, availableAt, vintageId }));
  const contentDigest = sha256(canonical(rows.map(({ eventTime: _e, availableAt: _a, vintageId: _v, ...content }) => content)));
  const ids = { datasetId: manifest.datasetId, snapshotId: manifest.snapshotId, version: manifest.version };
  return { ...manifest, files: { ...manifest.files, "snapshot-records.jsonl": sha256(records) },
    snapshot: { ...manifest.snapshot, contentDigest, snapshotDigest: sha256(canonical({ ...ids, records: meta, contentDigest })) } };
}

/**
 * A generated-snapshot handoff: the actual ENG-28 output when `TEST_GENERATED_HANDOFF_DIR` names it (as written by
 * `evaluation/eng28_handoff.py`), otherwise a small population in the same shape whose digests follow the same rules.
 */
function handoff(): { manifest: Record<string, any>; records: string; source: "eng28_handoff" | "in_test" } {
  const directory = process.env.TEST_GENERATED_HANDOFF_DIR;
  if (directory) {
    for (const file of ["manifest.json", "snapshot-records.jsonl"]) {
      if (!existsSync(`${directory}/${file}`)) throw new Error(`generated_handoff_missing:${file}`);
    }
    return { manifest: JSON.parse(readFileSync(`${directory}/manifest.json`, "utf8")),
      records: readFileSync(`${directory}/snapshot-records.jsonl`, "utf8"), source: "eng28_handoff" };
  }
  const rows = [];
  for (const entity of ["e000", "e001"]) {
    rows.push({ id: `${entity}-opening-2024-01`, eventTime: "2024-01-01T00:00:00Z", availableAt: "2024-01-01T00:00:00Z",
      vintageId: "opening-cash-2024-01", entity, kind: "opening_cash", month: "2024-01", openingCashMinor: "5000000" });
    for (const [month, end, next] of [["2024-01", "2024-01-31", "2024-02"], ["2024-02", "2024-02-29", "2024-03"], ["2024-03", "2024-03-31", "2024-04"]]) {
      rows.push({ id: `${entity}-${month}`, eventTime: `${end}T23:59:59Z`, availableAt: `${next}-01T00:00:00Z`, vintageId: `reported-through-${month}`,
        entity, kind: "monthly_flows", month, receiptsMinor: "1200000", paymentsMinor: "1100000", stress: month === "2024-03" });
    }
  }
  const records = rows.map(row => canonical(row) + "\n").join("");
  const meta = rows.map(({ id, eventTime, availableAt, vintageId }) => ({ id, eventTime, availableAt, vintageId }));
  const contentDigest = sha256(canonical(rows.map(({ eventTime: _e, availableAt: _a, vintageId: _v, ...content }) => content)));
  const ids = { datasetId: "eng28-synthetic-cashflow", snapshotId: "eng28-synthetic-cashflow-seed87-v1", version: "eng28-snapshot-1.0.0" };
  return { source: "in_test", records, manifest: { ...ids, experimentId: "ENG-28", issue: 87,
    dgp: { version: generator, seed: 87, digest: "3".repeat(64) },
    protocol: { path: "evaluation/protocols/eng28-cashflow-generator-v1.json", sha256: "5".repeat(64) },
    files: { "snapshot-records.jsonl": sha256(records) },
    checks: [{ checkId: "snapshot-boundaries", count: rows.length, detail: "eventTime <= availableAt <= asOf", status: "passed" }],
    snapshot: { asOf: "2024-04-01T00:00:00Z", interval: { start: "2024-01-01T00:00:00Z", end: "2024-04-01T00:00:00Z" }, contentDigest,
      snapshotDigest: sha256(canonical({ ...ids, records: meta, contentDigest })), records: rows.length,
      quality: [{ checkId: "synthetic-population", status: "passed",
        limitation: `Records are generated by ${generator} with seed 87; results describe this synthetic population only.` }],
      suggestedPolicy: { permittedUses: ["training", "evaluation"], permittedOutputs: ["aggregate_metrics"] } } } };
}

const policy = { id: "eng28-synthetic-policy", version: 1, validFrom: "2026-01-01T00:00:00Z", expiresAt: "2028-01-01T00:00:00Z",
  retentionUntil: "2028-01-01T00:00:00Z", existingArtifactAction: "require_review" as const };

describe.runIf(url)("generated snapshot admission on PostgreSQL", () => {
  const sql = postgres(url!);
  const repository = postgresRepository(url!);
  const other = postgresRepository(url!);
  const datasets = createProvisionedDatasetRepository(repository, principal, undefined, TEST_SOURCES);
  const second = createProvisionedDatasetRepository(other, principal, undefined, TEST_SOURCES);
  const input = handoff();

  beforeAll(async () => {
    if (restored) return;
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await sql`insert into organizations(id,name,slug) values (${tenantId},'Generated data fixture','generated-data-fixture')`;
    await sql`insert into users(id,email,display_name,identity_subject) values (${userId},'generated@example.test','Research operator',${principal.subject})`;
    await sql`insert into memberships(organization_id,user_id,role) values (${tenantId},${userId},'developer')`;
    await sql`insert into domain_projects(organization_id,id) values (${tenantId},'research'), (${tenantId},'unenrolled'), (${tenantId},'research-replica')`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions)
      values (${tenantId},'research',${userId},ARRAY['datasets:read','datasets:write']),
        (${tenantId},'unenrolled',${userId},ARRAY['datasets:read','datasets:write']),
        (${tenantId},'research-replica',${userId},ARRAY['datasets:read','datasets:write'])`;
    await sql`insert into domain_dataset_provider_grants(organization_id,project_id,user_id,provider_id)
      values (${tenantId},'research',${userId},${generatorProviderId(generator)}),
        (${tenantId},'research-replica',${userId},${generatorProviderId(generator)})`;
  });
  afterAll(async () => { await Promise.all([sql.end(), repository.close(), other.close()]); });

  it.runIf(!restored)("admits a generated population only after checking it against its own bytes, with provenance bound in the digest", async () => {
    const { manifest, records } = input;
    const admit = (changes: { manifest?: Record<string, any>; records?: string } = {}, target = scope) =>
      admitGeneratedSnapshot(datasets, target, { manifest: changes.manifest ?? manifest, records: changes.records ?? records, policy });
    const edited = (snapshot: Record<string, unknown>) => ({ ...manifest, snapshot: { ...manifest.snapshot, ...snapshot } });

    // Every rejection happens before anything is stored.
    const lines = records.split("\n");
    const altered = lines.map((line, i) => i === 1 ? line.replace(/"receiptsMinor":"\d+"/, '"receiptsMinor":"1"') : line).join("\n");
    expect(altered).not.toBe(records);
    await expect(admit({ records: altered })).rejects.toThrow("generated_snapshot_rejected:records_digest");
    const repinned = { ...manifest, files: { ...manifest.files, "snapshot-records.jsonl": sha256(altered) } };
    await expect(admit({ manifest: repinned, records: altered })).rejects.toThrow("generated_snapshot_rejected:content_digest");
    const shifted = lines.map((line, i) => i === 1 ? line.replace(/"availableAt":"[^"]+"/, '"availableAt":"2026-12-31T00:00:00Z"') : line).join("\n");
    await expect(admit({ manifest: { ...manifest, files: { ...manifest.files, "snapshot-records.jsonl": sha256(shifted) } }, records: shifted }))
      .rejects.toThrow("generated_snapshot_rejected:handoff_snapshot_digest");
    await expect(admit({ manifest: { ...manifest, checks: [...manifest.checks, { checkId: "partition", count: 1, status: "failed" }] } }))
      .rejects.toThrow("generated_snapshot_rejected:handoff_check:partition");
    await expect(admit({ manifest: edited({ quality: [{ checkId: "timestamps", status: "passed", limitation: "Unlabelled" }] }) }))
      .rejects.toThrow("generated_snapshot_rejected:synthetic_label_missing");
    for (const suggestedPolicy of [
      { permittedUses: ["evaluation", "derived_artifact"], permittedOutputs: ["aggregate_metrics"] },
      { permittedUses: ["evaluation"], permittedOutputs: ["aggregate_metrics", "raw_records"] },
      { permittedUses: ["synthetic_release"], permittedOutputs: ["synthetic_records"] },
    ]) {
      await expect(admit({ manifest: edited({ suggestedPolicy }) })).rejects.toThrow("generated_snapshot_rejected:use_not_admissible");
    }
    await expect(admit({ manifest: edited({ records: manifest.snapshot.records + 1 }) })).rejects.toThrow("generated_snapshot_rejected:record_count");
    await expect(admit({ manifest: { ...manifest, dgp: { ...manifest.dgp, digest: "not-a-digest" } } }))
      .rejects.toThrow("generated_snapshot_rejected:manifest_shape");
    expect(await sql`select id from domain_datasets where organization_id=${tenantId}`).toHaveLength(0);
    // The generator is a provider like any other: a project that has not enrolled it cannot admit its output.
    await expect(admit({}, unenrolled)).rejects.toThrow("dataset_provider_permission_required");

    const before = performance.now();
    await datasets.get(scope, "absent").catch(() => undefined);
    const emptyTransactionMs = performance.now() - before;
    const started = performance.now();
    const admitted = await admit();
    const admissionMs = performance.now() - started;
    const handoffDigest = manifest.snapshot.snapshotDigest as string;
    expect(admitted).toMatchObject({
      snapshot: { id: manifest.snapshotId, records: manifest.snapshot.records },
      dataset: { id: manifest.datasetId, providerId: "synthetic-cashflow-dgp-1_0_0" },
      handoff: { version: manifest.version, snapshotDigest: handoffDigest, contentDigest: manifest.snapshot.contentDigest,
        recordsSha256: manifest.files["snapshot-records.jsonl"] },
    });
    // The platform digest is project-scoped (scope, provider and policy are in the body), so it is not the handoff digest.
    expect(admitted.snapshot.snapshotDigest).not.toBe(handoffDigest);

    // A second API instance resolves the stored body: exact record metadata and both quality entries.
    const resolved = await second.resolve(scope, manifest.snapshotId);
    expect(resolved.snapshotDigest).toBe(admitted.snapshot.snapshotDigest);
    const meta = records.trimEnd().split("\n").map(line => {
      const { id, eventTime, availableAt, vintageId } = JSON.parse(line);
      return { id, eventTime, availableAt, vintageId };
    });
    expect(resolved.body.records).toEqual(meta);
    expect(resolved.body).toMatchObject({ providerId: "synthetic-cashflow-dgp-1_0_0", contentDigest: manifest.snapshot.contentDigest,
      asOf: manifest.snapshot.asOf, interval: manifest.snapshot.interval, parentSnapshotId: null });
    expect(resolved.body.quality.map(check => check.checkId)).toEqual(["synthetic-population", "generation-provenance"]);
    const provenance = resolved.body.quality[1].limitation;
    for (const bound of [manifest.dgp.version, manifest.dgp.digest, `seed ${manifest.dgp.seed}`, handoffDigest,
      manifest.files["snapshot-records.jsonl"], manifest.protocol.sha256]) expect(provenance).toContain(String(bound));
    expect((await second.get(scope, manifest.datasetId)).fields.map(field => `${field.name}:${field.type}:${field.unit}`))
      .toEqual(expect.arrayContaining(["receiptsMinor:string:minor_units", "stress:boolean:flag", "entity:string:label"]));

    // Rights: training and evaluation as aggregate metrics only.
    for (const use of ["training", "evaluation"] as const) {
      const decision = await second.admitUse(scope, manifest.snapshotId, use, "aggregate_metrics");
      expect(decision).toMatchObject({ status: "permitted", binding: { snapshotId: manifest.snapshotId,
        snapshotDigest: admitted.snapshot.snapshotDigest, policyDigest: admitted.policyDigest } });
    }
    for (const [use, output] of [["evaluation", "raw_records"], ["derived_artifact", "derived_artifact"],
      ["synthetic_release", "synthetic_records"], ["marketplace_redistribution", "aggregate_metrics"]] as const) {
      await expect(second.admitUse(scope, manifest.snapshotId, use, output)).resolves.toMatchObject({ status: "blocked" });
    }
    await expect(second.resolve(unenrolled, manifest.snapshotId)).rejects.toThrow("not_found");
    await expect(admit()).rejects.toThrow("dataset_exists");
    await expect(sql`update domain_dataset_snapshots set snapshot_digest=${"0".repeat(64)} where organization_id=${tenantId}`)
      .rejects.toMatchObject({ code: "23514" });

    // Cost of carrying the whole snapshot body in every tenant transaction.
    const after = performance.now();
    await datasets.get(scope, manifest.datasetId);
    const loadedTransactionMs = performance.now() - after;
    console.info(JSON.stringify({ generatedSnapshot: { source: input.source, records: admitted.snapshot.records,
      bodyBytes: Buffer.byteLength(canonical(resolved.body)), platformSnapshotDigest: admitted.snapshot.snapshotDigest,
      handoffSnapshotDigest: handoffDigest, policyDigest: admitted.policyDigest, admissionMs: Math.round(admissionMs),
      emptyTransactionMs: Math.round(emptyTransactionMs), loadedTransactionMs: Math.round(loadedTransactionMs) } }));

    // The explicit handoff ↔ platform relationship, recomputed from the stored body and the manifest alone.
    const binding = await resolveGeneratedSnapshotBinding(second, scope, manifest, "training");
    expect(binding).toMatchObject({ view: "gefi.generated-snapshot-binding.v1",
      handoff: { version: manifest.version, recordsSha256: sha256(records), contentDigest: manifest.snapshot.contentDigest,
        snapshotDigest: handoffDigest, records: manifest.snapshot.records },
      platform: { scope, providerId: "synthetic-cashflow-dgp-1_0_0", snapshotId: manifest.snapshotId, policyDigest: admitted.policyDigest,
        contentDigest: manifest.snapshot.contentDigest, snapshotDigest: admitted.snapshot.snapshotDigest },
      bindingDigest: expect.stringMatching(/^[a-f0-9]{64}$/), rights: { use: "training", status: "permitted" } });
    // A changed record, re-handed-off with consistent digests, does not bind to the admitted snapshot.
    const changed = lines.map((line, i) => i === 1 ? line.replace(/"receiptsMinor":"\d+"/, '"receiptsMinor":"1"') : line).join("\n");
    const changedManifest = rehashed(manifest, changed);
    await expect(resolveGeneratedSnapshotBinding(second, scope, changedManifest)).rejects.toThrow("generated_binding_content_digest");
    await expect(admit({ manifest: changedManifest, records: changed })).rejects.toThrow("dataset_exists");
    // A tampered body or a forged provenance entry breaks the relationship.
    await expect(generatedSnapshotBinding({ ...resolved, snapshotDigest: handoffDigest }, manifest)).rejects.toThrow("generated_binding_platform_digest");
    await expect(generatedSnapshotBinding(resolved, { ...manifest, protocol: { ...manifest.protocol, sha256: "6".repeat(64) } }))
      .rejects.toThrow("generated_binding_provenance");
    // Another project: the same handoff admitted there has its own platform digest; each project resolves only its own.
    const replicated = await admitGeneratedSnapshot(datasets, replica, { manifest, records, policy });
    const replicaBinding = await resolveGeneratedSnapshotBinding(second, replica, manifest);
    expect(replicated.snapshot.snapshotDigest).not.toBe(admitted.snapshot.snapshotDigest);
    expect(replicaBinding.handoff).toEqual(binding.handoff);
    expect(replicaBinding.platform).toMatchObject({ scope: replica, snapshotDigest: replicated.snapshot.snapshotDigest });
    expect(replicaBinding.bindingDigest).not.toBe(binding.bindingDigest);
    await expect(generatedSnapshotBinding({ ...resolved, snapshotDigest: replicated.snapshot.snapshotDigest }, manifest))
      .rejects.toThrow("generated_binding_platform_digest");
    await expect(resolveGeneratedSnapshotBinding(second, unenrolled, manifest)).rejects.toThrow("not_found");
    console.info(JSON.stringify({ generatedBinding: { handoff: binding.handoff, platform: binding.platform.snapshotDigest,
      replica: replicaBinding.platform.snapshotDigest, bindingDigest: binding.bindingDigest } }));

    // Revoking the rights blocks later use and keeps the prior policy version.
    await datasets.policy({ schemaVersion: "gefi.domain.v1", ...policy, version: 2, datasetId: manifest.datasetId, scope,
      providerId: "synthetic-cashflow-dgp-1_0_0", revoked: true, permittedUses: ["training", "evaluation"], permittedOutputs: ["aggregate_metrics"] });
    await expect(second.admitUse(scope, manifest.snapshotId, "evaluation", "aggregate_metrics"))
      .resolves.toMatchObject({ status: "blocked", existingArtifactAction: "require_review" });
    await expect(second.resolvePolicy(scope, admitted.policyDigest)).resolves.toMatchObject({ version: 1, revoked: false });
    const datasetBinding = { datasetId: manifest.datasetId, snapshotId: manifest.snapshotId, snapshotDigest: admitted.snapshot.snapshotDigest,
      schemaDigest: resolved.body.schemaDigest, policyDigest: admitted.policyDigest };
    expect(await repository.transaction(tenantId, async state =>
      matchesCurrentDatasetBindings(state, scope, [datasetBinding], "evaluation", "aggregate_metrics", new Date()))).toBe(false);
    // The research policy is revoked: the identity relationship still verifies, and research use is blocked.
    const revokedBinding = await resolveGeneratedSnapshotBinding(second, scope, manifest, "training");
    expect({ ...revokedBinding, rights: undefined }).toEqual({ ...binding, rights: undefined });
    expect(revokedBinding.rights).toEqual({ use: "training", status: "blocked", reason: "rights_expired_revoked_or_incompatible" });
    expect((await resolveGeneratedSnapshotBinding(second, replica, manifest, "training")).rights).toMatchObject({ status: "permitted" });
  }, 120_000);

  it.runIf(restored)("reopens the generated snapshot with the same digest, provenance and revoked rights after restore", async () => {
    const { manifest, records } = input;
    const [row] = await sql`select snapshot_digest from domain_dataset_snapshots where organization_id=${tenantId} and project_id='research'`;
    const resolved = await second.resolve(scope, manifest.snapshotId);
    expect(resolved.snapshotDigest).toBe(row.snapshot_digest);
    expect(resolved.body.records).toHaveLength(records.trimEnd().split("\n").length);
    expect(resolved.body.quality[1].limitation).toContain(manifest.snapshot.snapshotDigest);
    await expect(second.admitUse(scope, manifest.snapshotId, "evaluation", "aggregate_metrics"))
      .resolves.toMatchObject({ status: "blocked", existingArtifactAction: "require_review" });
    // The relationship is recomputed from the restored body: same identities, research use still revoked here only.
    const binding = await resolveGeneratedSnapshotBinding(second, scope, manifest, "training");
    expect(binding).toMatchObject({ handoff: { snapshotDigest: manifest.snapshot.snapshotDigest, recordsSha256: sha256(records) },
      platform: { snapshotDigest: row.snapshot_digest }, rights: { status: "blocked" } });
    const replica = await resolveGeneratedSnapshotBinding(second, { tenantId, projectId: "research-replica" }, manifest, "training");
    expect(replica.handoff).toEqual(binding.handoff);
    expect(replica.rights).toMatchObject({ status: "permitted" });
    const changed = records.split("\n").map((line, i) => i === 1 ? line.replace(/"receiptsMinor":"\d+"/, '"receiptsMinor":"1"') : line).join("\n");
    await expect(resolveGeneratedSnapshotBinding(second, scope, rehashed(manifest, changed))).rejects.toThrow("generated_binding_content_digest");
    console.info(JSON.stringify({ restoredGeneratedBinding: { bindingDigest: binding.bindingDigest, platform: binding.platform.snapshotDigest } }));
  });
});
