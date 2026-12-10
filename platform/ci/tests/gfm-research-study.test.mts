import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { digest } from "../../packages/schemas/src/domain/common.ts";
import { DatasetRepository } from "../../packages/schemas/src/domain/datasets.ts";
import { EvidenceRepository } from "../../packages/schemas/src/domain/evidence.ts";
import { ManifestRepository } from "../../packages/schemas/src/domain/manifests.ts";
import { RESEARCH_CONTEXT, admissionReport, admitResearchStudy, loadStudy, registerStudySnapshot, retainedRole, type ResearchStudy } from "../gfm-research-study.mts";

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

function cohortStudy(change?: Parameters<typeof study>[0]) {
  return study(s => {
    s.snapshot.rows = rows([...ROWS, ...[
      ["a-may", "2026-05-15", "2026-05-25"], ["a-jul", "2026-07-15", "2026-07-25"],
    ].map(([id, event, available]) => JSON.stringify({
      id, eventTime: `${event}T00:00:00Z`, availableAt: `${available}T00:00:00Z`, vintageId: "seed-20261201", net_cash: 96,
    }))]);
    s.snapshot.declaredRowsSha256 = sha(s.snapshot.rows);
    s.split.profile = "cohort-origins-v1";
    s.split.holdout.kind = "cohorts";
    s.split.holdout.entities.a.push("a-may", "a-jul");
    s.split.holdout.cohorts = [
      { id: "later-same-entity", rule: "time", records: ["a-jul"] },
      { id: "held-entity", rule: "entity", records: ["c-may"] },
      { id: "held-joint", rule: "entity_and_time", records: ["c-jul", "c-aug"] },
    ];
    s.split.test.push("c-may", "a-jul");
    s.split.context = ["c-apr", "a-may"];
    s.split.origins.push(
      { unitId: "final-c-early", entity: "c", stage: "final", originAt: "2026-04-28T00:00:00Z", history: ["c-apr"], targets: ["c-may"] },
      { unitId: "final-a-late", entity: "a", stage: "final", originAt: "2026-06-02T00:00:00Z", history: ["a-mar", "a-may"], targets: ["a-jul"] },
    );
    change?.(s);
  });
}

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
  assert.equal(admitted.split.originScope, undefined);
});

test("the opted-in cohort scope and cutoff read back through the existing study and receipt bindings", async () => {
  const candidate = await cohortStudy(s => {
    // A synthetic final report may bind the admission without changing a measured failure.
    s.final.metrics[0] = { ...s.final.metrics[0], value: 1.3, denominator: 4, interval: [1.15, 1.45] };
    s.final.registeredStatus = s.attempts[2].registeredStatus = "failed";
  });
  const reportPins = candidate.attempts.map(a => sha(a.report));
  const runs = new ManifestRepository();
  const admitted = await admitResearchStudy(RESEARCH_CONTEXT, candidate, {
    runs, evidence: new EvidenceRepository(runs), datasets: new DatasetRepository(),
  });
  assert.equal(admitted.result.wire.status, "failed");
  assert.equal(admitted.result.states.proof, "not_run");
  assert.deepEqual(admissionReport(candidate, admitted).split.originScope, {
    profile: "cohort-origins-v1",
    snapshotAsOf: "2026-09-01T00:00:00Z",
    holdoutCutoff: "2026-06-01T00:00:00Z",
    cohorts: [
      { id: "later-same-entity", finalOrigins: 1, earliestOriginAt: "2026-06-02T00:00:00Z", latestOriginAt: "2026-06-02T00:00:00Z" },
      { id: "held-entity", finalOrigins: 1, earliestOriginAt: "2026-04-28T00:00:00Z", latestOriginAt: "2026-04-28T00:00:00Z" },
      { id: "held-joint", finalOrigins: 2, earliestOriginAt: "2026-06-01T00:00:00Z", latestOriginAt: "2026-07-28T00:00:00Z" },
    ],
  });
  assert.deepEqual(admitted.split.cohorts?.map(c => [c.id, c.sharesFittingEntities, c.inFittingPeriod]),
    [["later-same-entity", true, false], ["held-entity", false, true], ["held-joint", false, false]]);
  assert.equal(admitted.split.originsDigest, await digest("gfm-research-origins", candidate.split.origins));
  assert.deepEqual(admitted.retained.map(a => a.reportSha256), reportPins);
  assert.deepEqual(candidate.attempts.map(a => sha(a.report)), reportPins);
  for (const { role, receiptId } of admitted.result.artifacts) {
    const receipt = runs.receipt(RESEARCH_CONTEXT, receiptId);
    const manifest = runs.get(RESEARCH_CONTEXT, receipt.manifestId);
    const expected = role === "research-report" ? candidate.attempts[2] : candidate.attempts.find(a => retainedRole(a.id) === role)!;
    assert.equal(receipt.artifact.sha256, sha(expected.report));
    assert.equal(receipt.artifact.bytes, expected.report.length);
    assert.equal(manifest.body.datasets[0].snapshotDigest, admitted.snapshot.snapshotDigest);
    assert.equal(manifest.body.parameters.splitDigest, await digest("gfm-research-split", candidate.split));
    assert.equal(admitted.result.configurationDigest, await digest("configuration", manifest.body.parameters));
  }
  const altered = structuredClone(candidate.split);
  altered.origins[5].originAt = "2026-06-03T00:00:00Z";
  assert.notEqual(await digest("gfm-research-split", altered), admitted.split.splitDigest);
  altered.origins[5].originAt = candidate.split.origins[5].originAt;
  altered.holdout.cohorts[0].id = "another-group";
  assert.notEqual(await digest("gfm-research-split", altered), admitted.split.splitDigest);
});

test("cohort origins require an explicit compatible profile and one target group per final origin", async () => {
  await refuses(cohortStudy(s => { delete s.split.profile; }), "research_split_invalid:research-rolling-fixture:context");
  await refuses(cohortStudy(s => { s.split.profile = "cohort-origins-v2"; }), "research_split_invalid");
  await refuses(cohortStudy(s => { s.split.holdout.kind = "entity_and_time"; delete s.split.holdout.cohorts; }), "research_split_invalid");
  await refuses(cohortStudy(s => { s.split.origins = []; }), "research_split_invalid");
  await refuses(cohortStudy(s => {
    s.split.origins[4].targets.push("c-jul");
  }), "research_origin_cohort:research-rolling-fixture:final-c-early");
  await refuses(cohortStudy(s => {
    s.split.holdout.cohorts[0].rule = "entity_and_time";
  }), "research_entity_leak:research-rolling-fixture:a");
  await refuses(cohortStudy(s => {
    s.split.origins[5].originAt = "2026-05-30T00:00:00Z";
  }), "research_origin_partition:research-rolling-fixture:final-a-late");
});

test("the opt-in keeps reporting lag, entity, coverage, rights and reused-test guards", async () => {
  await refuses(cohortStudy(s => { s.split.origins[3].originAt = "2026-07-20T00:00:00Z"; }), "research_history_unavailable:research-rolling-fixture:final-c-2:c-jul");
  await refuses(cohortStudy(s => { s.split.origins[5].history.push("b-feb"); }), "research_origin_invalid:research-rolling-fixture:final-a-late:b-feb");
  await refuses(cohortStudy(s => { s.split.origins.pop(); }), "research_test_unscored:research-rolling-fixture:a-jul");
  await refuses(cohortStudy(s => { s.split.origins[5].history = ["a-mar"]; }), "research_context_unread:research-rolling-fixture:a-may");
  await refuses(cohortStudy(s => { s.rights.revoked = true; }), "research_rights_blocked");
  await refuses(cohortStudy(s => {
    s.prior = [{ experimentVersion: "v0", snapshotId: s.snapshot.id, test: ["c-may"] }];
  }), "research_test_reuse_undeclared");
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
