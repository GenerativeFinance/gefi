import assert from "node:assert/strict";
import test from "node:test";
import { DOMAIN_VERSION, digest } from "../../packages/schemas/src/domain/common.ts";
import { DatasetRepository } from "../../packages/schemas/src/domain/datasets.ts";
import { admission, manifestBody, scope } from "../../packages/schemas/src/domain/fixtures.ts";
import { buildManifest } from "../../packages/schemas/src/domain/manifests.ts";
import { admitResearchSplit, type PriorEvaluation } from "../gfm-research-admission.mts";

const NOW = "2026-12-04T00:00:00Z";
// Two fitting entities in the first half of 2026, one holdout entity after the cutoff, one record excluded.
const RECORDS = [
  ["a-jan", "2026-01-15", "2026-01-20"], ["a-feb", "2026-02-15", "2026-02-20"],
  ["b-mar", "2026-03-15", "2026-03-20"], ["b-apr", "2026-04-15", "2026-04-20"],
  ["c-aug", "2026-08-15", "2026-08-20"], ["c-sep", "2026-09-15", "2026-09-20"],
  ["a-oct", "2026-10-15", "2026-10-20"],
].map(([id, event, available]) => ({ id, eventTime: `${event}T00:00:00Z`, availableAt: `${available}T00:00:00Z`, vintageId: "v1" }));

async function fixture(options: { uses?: string[]; records?: typeof RECORDS } = {}) {
  const datasets = new DatasetRepository();
  const dataset = datasets.register(admission, { schemaVersion: DOMAIN_VERSION, id: "cash-histories", scope, providerId: "provider-1",
    name: "authorized synthetic cash histories", storageBoundary: "tenant", fields: [{ name: "net_cash", type: "number", unit: "USD minor units" }] });
  const policy = { schemaVersion: DOMAIN_VERSION, id: "policy-1", datasetId: dataset.id, scope, providerId: dataset.providerId, version: 1,
    validFrom: "2026-01-01T00:00:00Z", expiresAt: "2027-06-01T00:00:00Z", retentionUntil: "2027-06-01T00:00:00Z", revoked: false,
    permittedUses: options.uses ?? ["training", "evaluation"], permittedOutputs: ["aggregate_metrics"], existingArtifactAction: "quarantine" };
  const policyDigest = await datasets.policy(admission, policy);
  const snapshot = await datasets.snapshot(admission, { schemaVersion: DOMAIN_VERSION, id: "cash-histories-2026-11", datasetId: dataset.id, scope,
    providerId: dataset.providerId, contentDigest: "a".repeat(64), schemaDigest: await digest("data-schema", dataset.fields), policyDigest,
    asOf: "2026-11-30T00:00:00Z", interval: { start: "2026-01-01T00:00:00Z", end: "2026-11-01T00:00:00Z" }, records: options.records ?? RECORDS,
    quality: [{ checkId: "structure", status: "passed", limitation: "Synthetic metadata only" }], parentSnapshotId: null, correctionReason: null });
  const binding = { datasetId: dataset.id, snapshotId: snapshot.body.id, snapshotDigest: snapshot.snapshotDigest,
    schemaDigest: snapshot.body.schemaDigest, policyDigest };
  const manifest = await buildManifest({ ...manifestBody, datasets: [binding] });
  const split = {
    datasetId: dataset.id, snapshotId: snapshot.body.id, snapshotDigest: snapshot.snapshotDigest,
    holdout: { kind: "entity_and_time", cutoff: "2026-07-01T00:00:00Z", entities: { a: ["a-jan", "a-feb"], b: ["b-mar", "b-apr"], c: ["c-aug", "c-sep"] } },
    train: ["a-jan", "a-feb", "b-mar"], validation: ["b-apr"], test: ["c-aug", "c-sep"],
    excluded: [{ recordId: "a-oct", reason: "entity a after the cutoff: would put a fitting entity in the holdout period" }],
    priorTestEvaluations: [] as string[],
  };
  return { datasets, policy, manifest, binding, split };
}

const protocol = (dataSplit: unknown, version = "v1") => ({ experimentId: "research-cashflow-fixture", version, registeredAt: "2026-12-01", dataSplit });
async function admit(f: Awaited<ReturnType<typeof fixture>>, dataSplit: unknown = f.split, prior: PriorEvaluation[] = [], version = "v1") {
  return admitResearchSplit(admission, { datasets: f.datasets, manifest: f.manifest, protocol: protocol(dataSplit, version), prior, now: NOW });
}

test("admits a declared entity-and-time holdout over one bound snapshot", async () => {
  const f = await fixture();
  const admitted = await admit(f);
  assert.deepEqual(admitted.dataVersions, ["cash-histories-2026-11"]);
  assert.deepEqual(admitted.counts, { train: 3, validation: 1, test: 2, excluded: 1 });
  assert.match(admitted.testSetDigest, /^[a-f0-9]{64}$/);
  assert.ok(admitted.limitations.some(l => l.includes("Entity membership is declared")));
  // A pure time holdout needs no entity map; a test-only evaluation needs no training right.
  const time = { ...f.split, holdout: { kind: "time", cutoff: f.split.holdout.cutoff } };
  assert.equal((await admit(f, time)).counts.test, 2);
  const evaluationOnly = await fixture({ uses: ["evaluation"] });
  assert.equal((await admit(evaluationOnly, { ...evaluationOnly.split, train: [], validation: [],
    holdout: { kind: "time", cutoff: f.split.holdout.cutoff },
    excluded: [...evaluationOnly.split.excluded, ...["a-jan", "a-feb", "b-mar", "b-apr"].map(recordId => ({ recordId, reason: "not used" }))] })).counts.train, 0);
});

test("rejects leakage across the time or entity holdout", async () => {
  const f = await fixture();
  // A fitting record that became available after the cutoff.
  await assert.rejects(admit(f, { ...f.split, holdout: { ...f.split.holdout, cutoff: "2026-04-18T00:00:00Z" } }), /research_holdout_leak:research-cashflow-fixture:b-apr/);
  // A test event on or before the cutoff.
  await assert.rejects(admit(f, { ...f.split, holdout: { ...f.split.holdout, cutoff: "2026-08-15T00:00:00Z" } }), /research_holdout_leak:research-cashflow-fixture:(b-apr|c-aug)/);
  // The same entity on both sides.
  const leaked = { ...f.split, test: ["c-aug", "c-sep", "a-oct"], excluded: [],
    holdout: { ...f.split.holdout, entities: { ...f.split.holdout.entities, a: ["a-jan", "a-feb", "a-oct"] } } };
  await assert.rejects(admit(f, leaked), /research_entity_leak:research-cashflow-fixture:a/);
  // Entities must cover every used record exactly once.
  await assert.rejects(admit(f, { ...f.split, holdout: { ...f.split.holdout, entities: { a: ["a-jan", "a-feb"], c: ["c-aug", "c-sep"] } } }),
    /research_split_invalid:research-cashflow-fixture:entity_cover/);
  await assert.rejects(admit(f, { ...f.split, holdout: { kind: "entity_and_time", cutoff: f.split.holdout.cutoff } }), /research_split_invalid/);
});

test("requires the split to partition the bound snapshot's records", async () => {
  const f = await fixture();
  await assert.rejects(admit(f, { ...f.split, excluded: [] }), /research_split_not_partition/);
  await assert.rejects(admit(f, { ...f.split, validation: ["b-apr", "a-jan"] }), /research_split_not_partition/);
  await assert.rejects(admit(f, { ...f.split, test: ["c-aug", "c-sep", "z-unknown"] }), /research_split_not_partition/);
  await assert.rejects(admit(f, { ...f.split, test: [] }), /research_split_invalid/);
  await assert.rejects(admit(f, { ...f.split, extra: true }), /research_split_invalid/);
});

test("binds the manifest to the declared snapshot and re-evaluates rights now", async () => {
  const f = await fixture();
  await assert.rejects(admit(f, { ...f.split, snapshotDigest: "b".repeat(64) }), /research_snapshot_unbound/);
  const unbound = await buildManifest({ ...manifestBody, datasets: [] });
  await assert.rejects(admitResearchSplit(admission, { datasets: f.datasets, manifest: unbound, protocol: protocol(f.split), prior: [], now: NOW }),
    /research_snapshot_unbound/);
  // Fitting data needs a training right, not only evaluation.
  const evaluationOnly = await fixture({ uses: ["evaluation"] });
  await assert.rejects(admit(evaluationOnly), /research_rights_blocked:research-cashflow-fixture:training:rights_expired_revoked_or_incompatible/);
  // A revocation after the snapshot blocks new work.
  await f.datasets.policy(admission, { ...f.policy, id: "policy-2", version: 2, revoked: true });
  await assert.rejects(admit(f), /research_rights_blocked/);
  // A later policy version that still permits the use is not the one the manifest bound.
  const g = await fixture();
  await g.datasets.policy(admission, { ...g.policy, id: "policy-3", version: 2, expiresAt: "2027-05-01T00:00:00Z" });
  await assert.rejects(admit(g), /research_policy_stale:research-cashflow-fixture:training/);
});

test("requires every earlier evaluation of the same test set to be declared", async () => {
  const f = await fixture();
  const { testSetDigest } = await admit(f);
  const prior = [{ experimentVersion: "v1", testSetDigest }];
  // Version 2 reuses the test set that v1 already evaluated: undeclared reuse is rejected, declared reuse is reported.
  await assert.rejects(admit(f, f.split, prior, "v2"), /research_test_reuse_undeclared/);
  const reused = await admit(f, { ...f.split, priorTestEvaluations: ["v1"] }, prior, "v2");
  assert.ok(reused.limitations.some(l => l.includes("already evaluated by v1")));
  // Declaring reuse that did not happen is also rejected; a retry of the same version is not reuse.
  await assert.rejects(admit(f, { ...f.split, priorTestEvaluations: ["v0"] }), /research_test_reuse_undeclared/);
  assert.ok((await admit(f, f.split, prior, "v1")).limitations.every(l => !l.includes("already evaluated")));
  // The protocol, with its thresholds and baseline, is registered before the evaluation.
  await assert.rejects(admitResearchSplit(admission, { datasets: f.datasets, manifest: f.manifest,
    protocol: { ...protocol(f.split), registeredAt: "2026-12-05" }, prior: [], now: NOW }), /research_registration_after_access/);
});
