import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { DatasetRepository } from "../../packages/schemas/src/domain/datasets.ts";
import { DOMAIN_VERSION, canonical, digest } from "../../packages/schemas/src/domain/common.ts";
import { EvidenceRepository } from "../../packages/schemas/src/domain/evidence.ts";
import { generatedSnapshotBinding, generationProvenance, generatorProviderId, handoffSnapshotDigest } from "../../packages/schemas/src/domain/generated-snapshots.ts";
import { ManifestRepository } from "../../packages/schemas/src/domain/manifests.ts";
import { postgresResearchDatasets } from "../gfm-research-postgres.mts";
import { RESEARCH_CONTEXT, admitResearchStudy, loadStudy, registerStudySnapshot, retainedRole, type ResearchStudy } from "../gfm-research-study.mts";

/**
 * A seeded synthetic population with rolling forecast origins. Entities a and b fit and select (before the 2026-06-01
 * cutoff); entity c is held out. c's April and May months are context (read, never scored); c-jul is the target of the
 * first final origin and, once reported on 07-25 (a ten-day reporting lag), history for the second.
 */
const ROWS = [
  ["a-jan", "a", "2026-01-15", "2026-01-20", 101], ["a-feb", "a", "2026-02-15", "2026-02-20", 97], ["a-mar", "a", "2026-03-15", "2026-03-20", 94],
  ["b-jan", "b", "2026-01-15", "2026-01-25", 55], ["b-feb", "b", "2026-02-15", "2026-02-25", 58], ["b-mar", "b", "2026-03-15", "2026-03-25", 61],
  ["c-apr", "c", "2026-04-15", "2026-04-25", 210], ["c-may", "c", "2026-05-15", "2026-05-25", 204],
  ["c-jul", "c", "2026-07-15", "2026-07-25", 199], ["c-aug", "c", "2026-08-15", "2026-08-25", 190],
].map(([id, entity, event, available, cash]) =>
  JSON.stringify({ id, entity, eventTime: `${event}T00:00:00Z`, availableAt: `${available}T00:00:00Z`, vintageId: "seed-20261201", net_cash: cash }));
const rows = (lines = ROWS) => Buffer.from(lines.join("\n") + "\n");
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const report = (value: unknown) => Buffer.from(JSON.stringify(value));

function origins() {
  return [
    { unitId: "dev-a", entity: "a", stage: "development", originAt: "2026-03-01T00:00:00Z", history: ["a-jan", "a-feb"], targets: ["a-mar"] },
    { unitId: "dev-b", entity: "b", stage: "development", originAt: "2026-03-01T00:00:00Z", history: ["b-jan", "b-feb"], targets: ["b-mar"] },
    { unitId: "final-c-1", entity: "c", stage: "final", originAt: "2026-06-01T00:00:00Z", history: ["c-apr", "c-may"], targets: ["c-jul"] },
    { unitId: "final-c-2", entity: "c", stage: "final", originAt: "2026-07-28T00:00:00Z", history: ["c-apr", "c-may", "c-jul"], targets: ["c-aug"] },
  ];
}

async function study(change: (s: ResearchStudy & { split: Record<string, any> }) => void = () => {}) {
  const bytes = rows();
  const s = {
    experimentId: "research-rolling-fixture", experimentVersion: "v1", registeredAt: "2026-11-20", protocolSha256: "f".repeat(64),
    criteria: [{ id: "beats-naive", metricId: "mase-vs-naive", unit: "ratio", operator: "lte", threshold: 1,
      description: "Mean absolute scaled error against the last-value baseline is at most 1 over final origins" }],
    baseline: { id: "last-value", description: "Repeat the last available observation at each origin" },
    dataset: { id: "synthetic-cash-population", providerId: "gefi-synthetic", name: "seeded synthetic cash population",
      storageBoundary: "tenant", fields: [{ name: "net_cash", type: "number", unit: "USD thousands" }] },
    rights: { id: "synthetic-rights", version: 1, validFrom: "2026-01-01T00:00:00Z", expiresAt: "2027-12-01T00:00:00Z",
      retentionUntil: "2027-12-01T00:00:00Z", revoked: false, permittedUses: ["training", "evaluation"], permittedOutputs: ["aggregate_metrics"],
      existingArtifactAction: "quarantine" },
    snapshot: { id: "synthetic-cash-seed-7", asOf: "2026-09-01T00:00:00Z", interval: { start: "2026-01-01T00:00:00Z", end: "2026-09-01T00:00:00Z" },
      quality: [{ checkId: "generator-seed", status: "passed", limitation: "Seeded synthetic rows; not observations of real companies" }],
      rows: bytes, declaredRowsSha256: sha(bytes) },
    split: {
      datasetId: "synthetic-cash-population", snapshotId: "synthetic-cash-seed-7", snapshotDigest: "",
      holdout: { kind: "entity_and_time", cutoff: "2026-06-01T00:00:00Z",
        entities: { a: ["a-jan", "a-feb", "a-mar"], b: ["b-jan", "b-feb", "b-mar"], c: ["c-apr", "c-may", "c-jul", "c-aug"] } },
      train: ["a-jan", "a-feb", "b-jan", "b-feb"], validation: ["a-mar", "b-mar"], test: ["c-jul", "c-aug"], context: ["c-apr", "c-may"],
      origins: origins(), excluded: [], priorTestEvaluations: [],
    },
    model: { definitionId: "model-cash-forecast", module: "gefi_quant.cash_forecast", version: "cash-forecast-0.3.0",
      entry: "gefi_quant.cash_forecast.forecast", engine: { id: "gefi_quant-cash_forecast", sha256: "e".repeat(64), bytes: 1, mediaType: "text/x-python" } },
    attempts: [
      { id: "dev-attempt-1", stage: "development", registeredStatus: "incomplete", modelVersion: "cash-forecast-0.2.0", report: report({ stage: "dev", n: 1 }) },
      { id: "dev-attempt-2", stage: "development", registeredStatus: "failed", modelVersion: "cash-forecast-0.3.0", report: report({ stage: "dev", n: 2 }) },
      { id: "final-attempt-1", stage: "final", registeredStatus: "passed", modelVersion: "cash-forecast-0.3.0", report: report({ stage: "final", n: 1 }) },
    ],
    final: { attemptId: "final-attempt-1", registeredStatus: "passed", startedAt: "2026-12-02T00:00:00Z", completedAt: "2026-12-02T01:00:00Z",
      metrics: [{ id: "mase-vs-naive", value: 0.82, unit: "ratio", denominator: 2, interval: [0.7, 0.95] },
        { id: "coverage-80", value: null, unit: "proportion", denominator: null, interval: null }],
      limitations: ["Two final origins on one held-out entity; the interval is wide relative to a real study."] },
    evaluationStartedAt: "2026-12-02T00:00:00Z", now: "2026-12-04T00:00:00Z", prior: [],
    source: { revision: "a".repeat(40), digest: "b".repeat(64) }, environmentDigest: "c".repeat(64),
  } as unknown as ResearchStudy & { split: Record<string, any> };
  change(s);
  // The split declares the digest the snapshot gets (unless the case substitutes one).
  if (!s.split.snapshotDigest) s.split.snapshotDigest = (await registerStudySnapshot(RESEARCH_CONTEXT, s, new DatasetRepository())).snapshot.snapshotDigest;
  return s;
}
const refuses = async (s: Promise<ResearchStudy>, reason: string) =>
  assert.rejects(async () => admitResearchStudy(RESEARCH_CONTEXT, await s), new RegExp(`^Error: ${reason}`), reason);

test("admits a rolling-origin study with its snapshot, protocol, model version and every retained attempt", async () => {
  const admitted = await admitResearchStudy(RESEARCH_CONTEXT, await study());
  assert.equal(admitted.result.wire.status, "passed");
  assert.deepEqual(admitted.result.dataVersions, ["synthetic-cash-seed-7"]);
  assert.equal(admitted.manifest.body.modelVersionId, "cash-forecast-0_3_0");
  assert.equal(admitted.snapshot.body.contentDigest, sha(rows()));
  assert.deepEqual(admitted.split.counts, { train: 4, validation: 2, test: 2, context: 2, excluded: 0,
    origins: { development: 2, final: 2, historyReads: 9 } });
  const parameters = admitted.manifest.body.parameters as Record<string, any>;
  assert.equal(parameters.scope, "registered_research_experiment");
  assert.deepEqual(parameters.retainedAttempts.map((a: { id: string; registeredStatus: string }) => [a.id, a.registeredStatus]),
    [["dev-attempt-1", "incomplete"], ["dev-attempt-2", "failed"], ["final-attempt-1", "passed"]]);
  assert.deepEqual(admitted.plan.requiredArtifactRoles, ["research-report", retainedRole("dev-attempt-1"), retainedRole("dev-attempt-2")]);
  assert.deepEqual(admitted.result.artifacts.map(a => a.role), admitted.plan.requiredArtifactRoles);
  assert.ok(admitted.result.limitations.some(l => l.includes("dev-attempt-1 (incomplete)")));
});

test("a valid study whose criterion fails is admitted as failed", async () => {
  const admitted = await admitResearchStudy(RESEARCH_CONTEXT, await study(s => {
    s.final.metrics[0] = { ...s.final.metrics[0], value: 1.3, interval: [1.15, 1.45] };
    s.final.registeredStatus = "failed";
    s.attempts[2].registeredStatus = "failed";
  }));
  assert.equal(admitted.result.wire.status, "failed");
});

test("invalid or incomplete evidence fails admission for its actual reason", async () => {
  // A future observation used as history: c-jul happened before the origin but was reported after it.
  await refuses(study(s => { s.split.origins[3].originAt = "2026-07-20T00:00:00Z"; }), "research_history_unavailable:research-rolling-fixture:final-c-2:c-jul");
  // A held-out entity in training.
  await refuses(study(s => { s.split.train.push("c-apr"); s.split.context = ["c-may"]; }), "research_entity_leak:research-rolling-fixture:c");
  // A substituted dataset: different rows under the declared digest, or a split naming another snapshot digest.
  await refuses(study(s => { s.snapshot.rows = rows(ROWS.map(r => r.replace('"net_cash":190', '"net_cash":150'))); }), "research_dataset_digest_mismatch");
  await refuses(study(s => { s.split.snapshotDigest = "0".repeat(64); }), "research_snapshot_unbound");
  // Unavailable rights: no training use, or a revoked policy.
  await refuses(study(s => { s.rights.permittedUses = ["evaluation"]; }), "research_rights_blocked:research-rolling-fixture:training");
  await refuses(study(s => { s.rights.revoked = true; }), "research_rights_blocked");
  // Undeclared reuse of the final observations by an earlier protocol version; declared reuse is admitted and reported.
  const prior = [{ experimentVersion: "v0", snapshotId: "synthetic-cash-seed-7", test: ["c-aug"] }];
  await refuses(study(s => { s.prior = prior; }), "research_test_reuse_undeclared");
  const declared = await admitResearchStudy(RESEARCH_CONTEXT, await study(s => { s.prior = prior; s.split.priorTestEvaluations = ["v0"]; }));
  assert.ok(declared.result.limitations.some(l => l.includes("already evaluated by v0")));
  // Incomplete evidence: a missing criterion metric, a missing final attempt, an outcome the criteria contradict.
  await refuses(study(s => { s.final.metrics = s.final.metrics.slice(1); }), "research_metric_missing:research-rolling-fixture:mase-vs-naive");
  await refuses(study(s => { s.attempts = s.attempts.slice(0, 2); }), "research_attempts_invalid");
  await refuses(study(s => { s.final.registeredStatus = "inconclusive"; s.attempts[2].registeredStatus = "inconclusive"; }), "research_outcome_contradiction");
  // A held-out test month that no final origin scores, and a target scored before its origin.
  await refuses(study(s => { s.split.origins = s.split.origins.slice(0, 3); }), "research_test_unscored");
  await refuses(study(s => { s.split.origins[2].originAt = "2026-07-16T00:00:00Z"; }), "research_target_before_origin");
});

test("the admission command's example study loads from files and admits; a changed protocol file is refused", async () => {
  const path = new URL("../fixtures/research-rolling/study.json", import.meta.url).pathname;
  const admitted = await admitResearchStudy(RESEARCH_CONTEXT, await loadStudy(path));
  assert.equal(admitted.result.wire.status, "passed");
  assert.equal(admitted.snapshot.snapshotDigest, "f03882a21cd74897c0d93c71b7f69565536fae083eff5345ac1fdb061324baa4");
  const { readFileSync, writeFileSync, mkdtempSync, cpSync } = await import("node:fs");
  const { join, dirname } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const copy = mkdtempSync(join(tmpdir(), "research-study-"));
  cpSync(dirname(path), copy, { recursive: true });
  writeFileSync(join(copy, "protocol.json"), readFileSync(join(copy, "protocol.json"), "utf8").replace('"threshold": 1', '"threshold": 1.2'));
  await assert.rejects(loadStudy(join(copy, "study.json")), /^Error: research_protocol_digest_mismatch/);
});

/**
 * The study's population as a generated snapshot admitted by another repository (as `admitGeneratedSnapshot`, #433,
 * stores it): the generator is the provider, the content digest excludes timing fields, and the body carries the
 * provenance entry the handoff manifest implies.
 */
async function generatedFixture(s: ResearchStudy & { split: Record<string, any> }) {
  const memory = new DatasetRepository();
  const scope = { tenantId: RESEARCH_CONTEXT.tenantId, projectId: RESEARCH_CONTEXT.projectIds[0] };
  const lines = s.snapshot.rows.toString("utf8").split("\n").filter(Boolean).map(line => JSON.parse(line) as Record<string, unknown>);
  const records = lines.map(({ id, eventTime, availableAt, vintageId }) => ({ id, eventTime, availableAt, vintageId })) as any;
  const contentDigest = sha(Buffer.from(canonical(lines.map(({ eventTime: _e, availableAt: _a, vintageId: _v, ...content }) => content))));
  const ids = { datasetId: s.split.datasetId, snapshotId: s.snapshot.id, version: "fixture-snapshot-1.0.0" };
  const manifest = { ...ids, experimentId: s.experimentId, dgp: { version: "fixture-dgp-1.0.0", seed: 7, digest: "3".repeat(64) },
    protocol: { path: "protocols/fixture.json", sha256: "5".repeat(64) }, files: { "snapshot-records.jsonl": sha(s.snapshot.rows) },
    checks: [{ checkId: "snapshot-boundaries", status: "passed", count: lines.length }],
    snapshot: { asOf: s.snapshot.asOf, interval: s.snapshot.interval, contentDigest, records: lines.length, quality: s.snapshot.quality,
      snapshotDigest: await handoffSnapshotDigest({ ...ids, records, contentDigest }),
      suggestedPolicy: { permittedUses: ["training", "evaluation"], permittedOutputs: ["aggregate_metrics"] } } };
  const providerId = generatorProviderId(manifest.dgp.version);
  const dataset = memory.register(RESEARCH_CONTEXT, { schemaVersion: DOMAIN_VERSION, scope, ...s.dataset, providerId });
  const policyDigest = await memory.policy(RESEARCH_CONTEXT, { schemaVersion: DOMAIN_VERSION, scope, datasetId: dataset.id, providerId, ...s.rights });
  const snapshot = await memory.snapshot(RESEARCH_CONTEXT, { schemaVersion: DOMAIN_VERSION, id: s.snapshot.id, datasetId: dataset.id, scope,
    providerId, contentDigest, schemaDigest: await digest("data-schema", dataset.fields), policyDigest, asOf: s.snapshot.asOf,
    interval: s.snapshot.interval, records, quality: [...s.snapshot.quality, generationProvenance(manifest as any)],
    parentSnapshotId: null, correctionReason: null });
  return { memory, scope, manifest, snapshot };
}

test("a generated snapshot admitted by the durable repository is bound to the study's rows and decided by that repository", async () => {
  const s = await study(x => { x.split.snapshotDigest = "pending"; });
  const { memory, scope, manifest, snapshot } = await generatedFixture(s);
  s.split.snapshotDigest = snapshot.snapshotDigest;
  // A stand-in for the durable repository (`createDatasetRepository`): project-scoped and asynchronous.
  const durable = (decide: (d: any) => any = d => d) => ({
    resolve: async (_: unknown, id: string) => memory.resolve(RESEARCH_CONTEXT, id),
    admitUse: async (_: unknown, id: string, use: "training" | "evaluation", output: "aggregate_metrics") => {
      const d = await memory.admitUse(RESEARCH_CONTEXT, id, use, output, s.now);
      return decide(d.status === "permitted"
        ? { status: "permitted", binding: { snapshotId: id, snapshotDigest: d.snapshotDigest, policyDigest: d.currentPolicyDigest } } : d);
    },
  });
  const admit = async (target: ResearchStudy, options: { decide?: (d: any) => any; manifest?: unknown } = {}) => {
    const runs = new ManifestRepository();
    return admitResearchStudy(RESEARCH_CONTEXT, target, { runs, evidence: new EvidenceRepository(runs),
      datasets: await postgresResearchDatasets(durable(options.decide), scope, [target.snapshot.id]),
      generated: { snapshot, manifest: options.manifest ?? manifest } });
  };
  const fixture = "research-rolling-fixture";
  const admitted = await admit(s);
  assert.equal(admitted.result.wire.status, "passed");
  assert.equal(admitted.manifest.body.datasets[0].snapshotDigest, snapshot.snapshotDigest);
  assert.equal(admitted.rowsSha256, sha(rows()));
  const bound = (admitted.manifest.body.parameters as any).bindings.generatedSnapshot;
  assert.equal(bound.bindingDigest, (await generatedSnapshotBinding(snapshot, manifest)).bindingDigest);
  assert.equal(bound.handoff.recordsSha256, sha(rows()));

  await assert.rejects(admit(s, { decide: () => ({ status: "blocked", reason: "rights_expired_revoked_or_incompatible" }) }),
    new RegExp(`^Error: research_rights_blocked:${fixture}:training:rights_expired_revoked_or_incompatible`));
  await assert.rejects(admit(s, { decide: d => ({ ...d, binding: { ...d.binding, snapshotDigest: "f".repeat(64) } }) }),
    new RegExp(`^Error: research_rights_blocked:${fixture}:training:snapshot_changed`));
  const changed = { ...s, snapshot: { ...s.snapshot, rows: rows([...ROWS.slice(0, -1), ROWS.at(-1)!.replace("2026-08-25", "2026-08-26")]) } };
  changed.snapshot.declaredRowsSha256 = sha(changed.snapshot.rows);
  await assert.rejects(admit(changed), new RegExp(`^Error: research_snapshot_unbound:${fixture}:generated_rows`));
  await assert.rejects(admit(s, { manifest: { ...manifest, snapshot: { ...manifest.snapshot, contentDigest: "0".repeat(64) } } }),
    new RegExp(`^Error: research_snapshot_unbound:${fixture}:generated_binding_content_digest`));
  const runs = new ManifestRepository();
  await assert.rejects(admitResearchStudy(RESEARCH_CONTEXT, s, { runs, evidence: new EvidenceRepository(runs),
    datasets: await postgresResearchDatasets(durable(), scope, [s.snapshot.id]) }), new RegExp(`^Error: research_snapshot_unbound:${fixture}:generated`));
  await assert.rejects(postgresResearchDatasets(durable(), scope, [s.snapshot.id])
    .then(d => d.resolve({ ...RESEARCH_CONTEXT, projectIds: ["other"] }, s.snapshot.id)), /not_found/);
});
