import assert from "node:assert/strict";
import { after, test } from "node:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DOMAIN_VERSION, digest } from "../../packages/schemas/src/domain/common.ts";
import { DatasetRepository } from "../../packages/schemas/src/domain/datasets.ts";
import { admission, manifestBody, scope } from "../../packages/schemas/src/domain/fixtures.ts";
import { buildManifest } from "../../packages/schemas/src/domain/manifests.ts";
import { admitResearchSplit, parseResearchSplit } from "../../ci/gfm-research-admission.mts";

const path = new URL("../fixtures/mortgage-origin-admission-v1.json", import.meta.url);
const bytes = readFileSync(path);
const spec = JSON.parse(bytes.toString());
const observations: unknown[] = [];
const EXPERIMENT = "mortgage-origin-contract-fixture";
const checksum = createHash("sha256").update(bytes).digest("hex");

async function fixture(records = spec.records) {
  const datasets = new DatasetRepository();
  const dataset = datasets.register(admission, { schemaVersion: DOMAIN_VERSION, id: "mortgage-origins", scope,
    providerId: "synthetic-servicing", name: "synthetic mortgage origin metadata only", storageBoundary: "tenant",
    fields: [{ name: "servicing_state", type: "string", unit: "synthetic status metadata, no fitted hazard" }] });
  const policy = { schemaVersion: DOMAIN_VERSION, id: "mortgage-policy", datasetId: dataset.id, scope, providerId: dataset.providerId,
    version: 1, validFrom: "2020-01-01T00:00:00Z", expiresAt: "2030-01-01T00:00:00Z", retentionUntil: "2030-01-01T00:00:00Z",
    revoked: false, permittedUses: ["training", "evaluation"], permittedOutputs: ["aggregate_metrics"], existingArtifactAction: "quarantine" };
  const policyDigest = await datasets.policy(admission, policy);
  const snapshot = await datasets.snapshot(admission, { schemaVersion: DOMAIN_VERSION, id: "mortgage-origin-snapshot", datasetId: dataset.id,
    scope, providerId: dataset.providerId, contentDigest: checksum, schemaDigest: await digest("data-schema", dataset.fields), policyDigest,
    asOf: spec.asOf, interval: { start: "2023-01-01T00:00:00Z", end: "2024-08-01T00:00:00Z" }, records,
    quality: [{ checkId: "synthetic-fixture", status: "passed", limitation: "Provider declarations, no real servicing or historical attempt" }],
    parentSnapshotId: null, correctionReason: null });
  const binding = { datasetId: dataset.id, snapshotId: snapshot.body.id, snapshotDigest: snapshot.snapshotDigest,
    schemaDigest: snapshot.body.schemaDigest, policyDigest };
  const manifest = await buildManifest({ ...manifestBody, datasets: [binding] });
  const split = { datasetId: dataset.id, snapshotId: snapshot.body.id, snapshotDigest: snapshot.snapshotDigest,
    ...structuredClone(Object.fromEntries(["holdout", "train", "validation", "test", "context", "origins", "excluded", "priorTestEvaluations"].map(k => [k, spec[k]]))) };
  return { datasets, policy, snapshot, manifest, split };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
function protocol(split: unknown) {
  return { experimentId: EXPERIMENT, version: "v1", registeredAt: spec.fixtureClock.registeredAt, dataSplit: split };
}
async function admit(f: Fixture, split: unknown) {
  return admitResearchSplit(admission, { datasets: f.datasets, manifest: f.manifest, protocol: protocol(split), prior: [],
    evaluationStartedAt: spec.fixtureClock.evaluationStartedAt, now: spec.fixtureClock.now });
}
function capture(id: string, f: Fixture, split: unknown, result: unknown) {
  observations.push({ id, protocol: protocol(split), manifestDatasets: f.manifest.body.datasets, snapshot: f.snapshot, result });
}
function cohortOnly(f: Fixture) {
  const split = structuredClone(f.split) as any;
  split.excluded.push(...split.context.map((recordId: string) => ({ recordId, reason: "diagnostic control omits conditioning, not per-origin validation" })));
  delete split.context; delete split.origins;
  const used = new Set([...split.train, ...split.validation, ...split.test]);
  for (const entity of Object.keys(split.holdout.entities)) split.holdout.entities[entity] = split.holdout.entities[entity].filter((id: string) => used.has(id));
  return split;
}
function heldOnly(f: Fixture) {
  const split = structuredClone(f.split) as any;
  split.test = ["c-mar"]; split.context = ["c-ltv", "c-feb"];
  split.origins = split.origins.filter((o: { unitId: string }) => o.unitId === "held-c");
  split.holdout = { kind: "entity_and_time", cutoff: spec.holdout.cutoff,
    entities: { "fit-servicer": ["fit-a", "validate-a"], "held-servicer": ["c-ltv", "c-feb", "c-mar"] } };
  const used = new Set([...split.train, ...split.validation, ...split.test, ...split.context]);
  split.excluded = spec.records.filter((r: { id: string }) => !used.has(r.id)).map((r: { id: string }) => ({ recordId: r.id, reason: "other mortgage cohort outside this positive control" }));
  return split;
}

test("actual shared gate admits cohort-only metadata without claiming per-origin validation", async () => {
  const f = await fixture(); const split = cohortOnly(f); const result = await admit(f, split);
  assert.equal(result.cohorts?.length, 3);
  assert.equal(result.counts.test, 3);
  assert.equal(result.originsDigest, undefined);
  capture("cohort-only-positive", f, split, result);
});

test("exact mortgage cohorts plus context and origins fails at the context guard", async () => {
  const f = await fixture(); assert.ok(parseResearchSplit(f.split));
  const error = `research_split_invalid:${EXPERIMENT}:context`;
  await assert.rejects(admit(f, f.split), { message: error });
  capture("full-composition-context-refusal", f, f.split, { error });
});

test("diagnostic removal of context isolates the explicit cohorts-with-origins refusal", async () => {
  const f = await fixture(); const split = { ...cohortOnly(f), origins: structuredClone(spec.origins) };
  const error = `research_split_invalid:${EXPERIMENT}:cohorts_with_origins`;
  await assert.rejects(admit(f, split), { message: error });
  capture("diagnostic-origins-refusal", f, split, { error, limitation: "History remains excluded in this diagnostic; not a valid proposed admission" });
});

test("ordinary held-entity origin admits targets available after prediction and by snapshot as-of", async () => {
  const f = await fixture(); const split = heldOnly(f); const result = await admit(f, split);
  assert.deepEqual(result.counts.origins, { development: 0, final: 1, historyReads: 2 });
  assert.ok(result.originsDigest);
  capture("held-origin-positive", f, split, result);
});

test("actual origin check rejects a delayed servicing feature even in the admitted snapshot", async () => {
  const records = structuredClone(spec.records);
  records.find((r: { id: string }) => r.id === "c-ltv").availableAt = "2024-03-02T00:00:00Z";
  const f = await fixture(records); const split = heldOnly(f);
  const error = `research_history_unavailable:${EXPERIMENT}:held-c:c-ltv`;
  await assert.rejects(admit(f, split), { message: error });
  capture("delayed-history-refusal", f, split, { error });
});

test("existing snapshot schema refuses outcome publication after evaluation snapshot as-of", async () => {
  const records = structuredClone(spec.records);
  records.find((r: { id: string }) => r.id === "c-mar").availableAt = "2024-07-05T00:00:00Z";
  await assert.rejects(fixture(records), /invalid event\/availability\/vintage boundary/);
  observations.push({ id: "delayed-outcome-snapshot-refusal", records, snapshotAsOf: spec.asOf,
    result: { error: "invalid event/availability/vintage boundary", boundary: "SnapshotBody before split admission" } });
});

// The frozen fixture records the profile as an unimplemented proposal; main has since implemented it (#932). This
// observes the implemented gate on the same split. The fixture's proposal text is kept unchanged as frozen.
test("opt-in cohort-origins-v1 profile, now implemented by the shared parser, admits the full per-origin cohort split", async () => {
  const f = await fixture(); const split = { ...f.split, profile: spec.proposal.profile };
  assert.equal(spec.proposal.profile, "cohort-origins-v1");
  assert.notEqual(parseResearchSplit(split), null);
  const result = await admit(f, split);
  assert.deepEqual(result.cohorts?.map(c => [c.id, c.rule, c.records, c.sharesFittingEntities]),
    [["later-vintage", "time", 1, true], ["held-servicer", "entity", 1, false], ["future-origin", "time", 1, true]]);
  assert.deepEqual(result.counts.origins, { development: 0, final: 3, historyReads: 6 });
  assert.equal(result.counts.context, 6);
  assert.match(result.originsDigest ?? "", /^[0-9a-f]{64}$/);
  capture("profile-implemented-positive", f, split, result);
});

test("current policy revocation still blocks the otherwise valid held-origin control", async () => {
  const f = await fixture(); const split = heldOnly(f);
  await f.datasets.policy(admission, { ...f.policy, id: "mortgage-policy-revoked", version: 2, revoked: true });
  await assert.rejects(admit(f, split), /research_rights_blocked/);
  capture("rights-revocation-refusal", f, split, { error: "research_rights_blocked", boundary: "Current dataset policy" });
});

after(() => {
  const output = process.env.GEFI_MORTGAGE_CONTRACT_EVIDENCE;
  if (output) writeFileSync(output, JSON.stringify({ version: "mortgage-origin-contract-observations-1", fixtureSha256: checksum,
    fixtureClock: spec.fixtureClock, observations, proposal: spec.proposal,
    scope: "Synthetic in-memory shared-function controls, not historical study admission or durable authority" }, null, 2)+"\n", { flag: "wx" });
});
