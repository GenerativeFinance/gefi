import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CONTRACT_VERSION } from "../../packages/schemas/src/service-contracts.ts";
import { bytesDigest, digest } from "../../packages/schemas/src/domain/common.ts";
import { EvidenceRepository, type ExperimentResult } from "../../packages/schemas/src/domain/evidence.ts";
import { admission, artifact, createdAt, manifestBody } from "../../packages/schemas/src/domain/fixtures.ts";
import { buildManifest, ManifestRepository } from "../../packages/schemas/src/domain/manifests.ts";
import { NUMERICAL_CONFORMANCE_SCOPE } from "../../packages/schemas/src/domain/numerical-evidence.ts";
import { COVERAGE_VIEW, experimentCoverage } from "../experiment-coverage.mts";
import { GFM_ROLE, GFM_SCOPE } from "../gfm-experiment-admission.mts";

const catalogue = JSON.parse(readFileSync(new URL("../../packages/schemas/src/domain/catalogue.v1.json", import.meta.url), "utf8"));
const runway = catalogue.find((model: { experimentId: string }) => model.experimentId === "GF-M38");
const merger = catalogue.find((model: { experimentId: string }) => model.experimentId === "GF-M21");
const PRODUCER = { module: "gefi_quant.runway", path: "services/quant-engine/gefi_quant/runway.py", version: "runway-1.0.0",
  entry: "gefi_quant.runway.plan_runway" };
const protocols = { "GF-M38": { registeredBy: "Session 03 (s03)", registeredAt: "2026-12-04", issue: 113 } };

type Body = Omit<typeof manifestBody, "parameters"> & { parameters: Record<string, unknown> };

async function record(runs: ManifestRepository, evidence: EvidenceRepository, context: typeof admission, options: {
  body: Body; planId: string; attempts: { id: string; parent: string | null; status: ExperimentResult["wire"]["status"]; value: number }[];
}) {
  const manifest = await runs.admit(context, await buildManifest(options.body));
  const criteriaDigest = await evidence.registerPlan(context, {
    schemaVersion: options.body.schemaVersion, id: options.planId, version: "v1", scope: options.body.scope, manifestId: manifest.manifestId,
    criteria: [{ id: "residual", metricId: "residual", unit: "USD minor units", operator: "eq", threshold: 0, description: "Exact residual" }],
    requiredArtifactRoles: [GFM_ROLE], requiredSuite: false,
  });
  const ids = [];
  for (const { id, parent, status, value } of options.attempts) {
    const attempt = runs.attempt(context, { id, manifestId: manifest.manifestId, runId: options.planId, parentAttemptId: parent, createdAt });
    const bytes = new TextEncoder().encode(`report ${id}`);
    const receipt = await runs.recordOutput(context, { id: `${id}-receipt`, scope: options.body.scope, runId: options.planId, attemptId: attempt.id,
      manifestId: manifest.manifestId, modelVersionId: options.body.modelVersionId,
      artifact: { ...artifact, bytes: bytes.length, sha256: await bytesDigest(bytes) }, createdAt }, bytes);
    const result: ExperimentResult = {
      schemaVersion: options.body.schemaVersion, id: `${id}-result`, experimentId: options.planId, experimentVersion: "v1", scope: options.body.scope,
      wire: { schemaVersion: CONTRACT_VERSION, runId: options.planId, sourceRevision: options.body.sourceRevision, status },
      attemptId: attempt.id, parentAttemptId: parent, manifestId: manifest.manifestId, environmentDigest: options.body.environmentDigest,
      dataVersions: [], configurationDigest: await digest("configuration", options.body.parameters), criteriaDigest,
      metrics: [{ id: "residual", unit: "USD minor units", value, denominator: 3, interval: null }],
      artifacts: [{ role: GFM_ROLE, receiptId: receipt.id }], suite: null, processExitCode: 0, startedAt: createdAt, completedAt: createdAt,
      states: { computation: status, proof: "not_run", privacy: "not_run", review: "unreviewed" }, limitations: ["Synthetic."],
    };
    await evidence.ingest(context, result);
    ids.push(result.id);
  }
  return ids;
}

async function fixture(experimentDefinition = runway.id) {
  const context = { ...admission, permissions: [...admission.permissions, "evidence:publish"] };
  const runs = new ManifestRepository();
  const evidence = new EvidenceRepository(runs);
  const producer = { id: "gefi_quant-runway", sha256: "d".repeat(64), mediaType: "text/x-python", bytes: 4096 };
  const reference = await record(runs, evidence, context, {
    body: { ...manifestBody, modelDefinitionId: runway.id, modelVersionId: "runway-2026-12-04",
      parameters: { scope: NUMERICAL_CONFORMANCE_SCOPE, profile: "runway-2026-12-04" } },
    planId: "numerical-conformance-runway-2026-12-04", attempts: [{ id: "reference-attempt", parent: null, status: "passed", value: 0 }],
  });
  const experiment = await record(runs, evidence, context, {
    body: { ...manifestBody, modelDefinitionId: experimentDefinition, modelVersionId: "runway-1_0_0", engine: producer,
      parameters: { scope: GFM_SCOPE, experimentId: "GF-M38", protocolSha256: "e".repeat(64), producer: PRODUCER,
        measurement: { module: "gfm_s03_venture.py", sha256: "f".repeat(64) } } },
    planId: "GF-M38",
    // The first attempt failed its criterion; the retry passed. Both stay in the record.
    attempts: [{ id: "GF-M38-attempt-1", parent: null, status: "failed", value: 2 },
      { id: "GF-M38-attempt-2", parent: "GF-M38-attempt-1", status: "passed", value: 0 }],
  });
  return { catalogue, context, runs, evidence, sourceRevision: manifestBody.sourceRevision,
    referenceResultIds: reference, experimentResultIds: experiment, protocols };
}

test("connects model, producer version, protocol, every attempt, result and artifacts without inferring availability", async () => {
  const coverage = experimentCoverage(await fixture());
  assert.equal(coverage.view, COVERAGE_VIEW);
  assert.equal(coverage.models.length, 92);
  const model = coverage.models.find(m => m.experimentId === "GF-M38")!;
  assert.equal(model.evidenceState, "experiment_passed");
  assert.deepEqual(model.producer, { ...PRODUCER, engineId: "gefi_quant-runway", sha256: "d".repeat(64), modelVersionId: "runway-1_0_0" });
  assert.deepEqual(model.experiment!.protocol, { version: "v1", sha256: "e".repeat(64), ...protocols["GF-M38"] });
  assert.deepEqual(model.experiment!.measurement, { module: "gfm_s03_venture.py", sha256: "f".repeat(64) });
  // The first, failed attempt is retained with its own outcome; the current attempt is the retry.
  assert.deepEqual(model.experiment!.attempts.map(a => [a.attempt.id, a.attempt.parentAttemptId, a.status]),
    [["GF-M38-attempt-1", null, "failed"], ["GF-M38-attempt-2", "GF-M38-attempt-1", "passed"]]);
  assert.equal(model.experiment!.current.attempt.id, "GF-M38-attempt-2");
  assert.match(model.experiment!.current.artifacts[0].sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(model.referenceStudies.map(s => (s as { status: string }).status), ["passed"]);
  // A passed experiment is not an admitted version, availability, or proof.
  assert.deepEqual(model.admittedVersion, { status: "not_admitted", reason: "requires_registry_model_version_activation" });
  assert.deepEqual(model.availability, { catalogue: "planned", catalogueExperimentStatus: "not_run", effective: "unavailable", reason: "model_not_activated" });
  assert.deepEqual(model.proof, { capability: "unsupported_complete_workload", state: "not_run" });
  assert.equal(coverage.totals.experimentPassed, 1);
  assert.equal(coverage.totals.admittedVersions, 0);
  assert.equal(coverage.totals.noAdmittedEvidence, 91);
  // A model with code but no admitted result is never shown as passed.
  assert.equal(coverage.models.find(m => m.experimentId === "GF-M21")!.evidenceState, "no_admitted_evidence");
  assert.ok(!JSON.stringify(coverage).includes("report GF-M38"));
});

test("lists a shared component's reference study apart from the catalogue models", async () => {
  const input = await fixture();
  const component = await record(input.runs, input.evidence, input.context as never, {
    body: { ...manifestBody, modelDefinitionId: "cashflow-core", modelVersionId: "cash-owner-reference",
      parameters: { scope: NUMERICAL_CONFORMANCE_SCOPE, profile: "cash-owner-reference" } },
    planId: "numerical-conformance-cash-owner-reference", attempts: [{ id: "cash-attempt", parent: null, status: "passed", value: 0 }],
  });
  const coverage = experimentCoverage({ ...input, referenceResultIds: [...input.referenceResultIds, ...component] });
  assert.deepEqual(coverage.sharedComponents.map(c => [(c as { componentId: string }).componentId, (c as { studyId: string }).studyId]),
    [["cashflow-core", "cash-owner-reference"]]);
  assert.equal(coverage.models.filter(m => m.referenceStudies.length).length, 1);
});

test("shows reference-study success separately when no experiment result is admitted", async () => {
  const input = await fixture();
  const coverage = experimentCoverage({ ...input, experimentResultIds: [] });
  const model = coverage.models.find(m => m.experimentId === "GF-M38")!;
  assert.equal(model.evidenceState, "reference_studies_only");
  assert.equal(model.experiment, null);
  assert.equal(model.producer, null);
});

test("rejects an experiment result attached to another model, a stale source, a missing protocol or duplicates", async () => {
  await assert.rejects(async () => experimentCoverage(await fixture(merger.id)), /coverage_model_mismatch:GF-M38-attempt-1-result/);
  const input = await fixture();
  assert.throws(() => experimentCoverage({ ...input, sourceRevision: "b".repeat(40) }), /coverage_source_mismatch/);
  assert.throws(() => experimentCoverage({ ...input, protocols: {} }), /coverage_protocol_missing/);
  assert.throws(() => experimentCoverage({ ...input, experimentResultIds: [...input.experimentResultIds, input.experimentResultIds[0]] }),
    /coverage_duplicate_result/);
  // A reference result cannot be presented as an experiment result, nor the reverse.
  assert.throws(() => experimentCoverage({ ...input, experimentResultIds: input.referenceResultIds }), /coverage_scope_mismatch/);
  assert.throws(() => experimentCoverage({ ...input, referenceResultIds: input.experimentResultIds }), /coverage_scope_mismatch/);
});

test("shows each attempt's replay apart from its outcome and rejects a replay of another attempt", async () => {
  const input = await fixture();
  const current = input.evidence.get(input.context, input.experimentResultIds[1]);
  const receiptId = current.artifacts[0].receiptId;
  const replay = { experimentId: "GF-M38", resultId: current.id, receiptId, classification: "exact_reproduction" as const, wallClockMetrics: [],
    retrieval: { artifactDigestVerified: true as const, sha256: "a".repeat(64), bytes: 10 },
    receipt: { mode: "exact_replay" as const, status: "passed" as const, requestAttemptId: "GF-M38-replay-1", originalReceiptId: receiptId,
      originalAttemptId: String(current.attemptId), newAttemptId: "GF-M38-replay-1", manifestId: current.manifestId, engineDigest: "d".repeat(64),
      inputMatch: true, outputMatch: true, outputDigest: "a".repeat(64), reason: "exact_output_digest_match", limitations: [] } };
  const coverage = experimentCoverage({ ...input, replays: { [current.id]: replay } });
  const model = coverage.models.find(m => m.experimentId === "GF-M38")!;
  assert.equal(model.experiment!.current.replay.state, "exact_reproduction");
  // The earlier attempt was not replayed in this run, and says so; its failed outcome is unchanged.
  assert.deepEqual(model.experiment!.attempts.map(a => [a.status, a.replay]), [["failed", "not_replayed"], ["passed", "exact_reproduction"]]);
  assert.deepEqual([coverage.totals.replayExact, coverage.totals.replayExceptWallClock, coverage.totals.notReplayed], [1, 0, 0]);
  assert.throws(() => experimentCoverage({ ...input, replays: { [current.id]: { ...replay, receipt: { ...replay.receipt, originalAttemptId: "GF-M38-attempt-1" } } } }),
    /coverage_replay_mismatch/);
});

test("rejects a replay whose classification its own receipt does not support", async () => {
  const input = await fixture();
  const current = input.evidence.get(input.context, input.experimentResultIds[1]);
  const receiptId = current.artifacts[0].receiptId;
  const receipt = { mode: "exact_replay" as const, status: "failed" as const, requestAttemptId: "GF-M38-replay-1", originalReceiptId: receiptId,
    originalAttemptId: String(current.attemptId), newAttemptId: "GF-M38-replay-1", manifestId: current.manifestId, engineDigest: "d".repeat(64),
    inputMatch: true, outputMatch: false, outputDigest: "b".repeat(64), reason: "output_digest_mismatch", limitations: [] };
  const replay = { experimentId: "GF-M38", resultId: current.id, receiptId, classification: "exact_reproduction" as const, wallClockMetrics: [],
    retrieval: { artifactDigestVerified: true as const, sha256: "a".repeat(64), bytes: 10 }, receipt };
  // A failed exact replay labelled as reproduced, an approximate rerun labelled exact, or a replay of another receipt.
  for (const bad of [replay, { ...replay, receipt: { ...receipt, mode: "approximate_rerun" as const, status: "inconclusive" as const, outputMatch: null } },
    { ...replay, classification: "reproduced_except_wall_clock" as const, receipt: { ...receipt, mode: "approximate_rerun" as const, status: "inconclusive" as const } },
    { ...replay, receipt: { ...receipt, status: "passed" as const, outputMatch: true, originalReceiptId: "other-receipt" } }]) {
    assert.throws(() => experimentCoverage({ ...input, replays: { [current.id]: bad } }), /coverage_replay_mismatch/);
  }
  assert.equal(experimentCoverage(input).totals.sharedComponents, 0);
});

test("lists declared versions beside the admitted result, and only the admitted version cites it", async () => {
  const input = await fixture();
  const base = { sha256: "a".repeat(64), modelDefinitionId: runway.id, experimentId: "GF-M38", kind: "model-version-declaration" as const,
    producer: { module: "gefi_quant.runway", path: PRODUCER.path, pin: "pinned" as const }, admittedModelVersionId: "runway-1_0_0",
    revision: null, verifiedFiles: 3, closure: { complete: false, missing: ["services/quant-engine/gefi_quant/__init__.py"], extra: [] } };
  const declarations = [
    { ...base, file: "runway-1.0.0.json", version: "runway-1.0.0", modelVersionId: "runway-1_0_0", relation: "admitted_version" as const },
    { ...base, file: "runway-1.1.0.json", version: "runway-1.1.0", modelVersionId: "runway-1_1_0", relation: "revision_of_admitted" as const,
      revision: { historicalVersion: "runway-1.0.0", revisedExperimentStatus: "not_run" }, closure: { complete: true, missing: [], extra: [] } },
  ];
  const coverage = experimentCoverage({ ...input, declarations });
  const model = coverage.models.find(m => m.experimentId === "GF-M38")!;
  assert.deepEqual(model.declaredVersions.map(d => [d.modelVersionId, d.relation, d.citesAdmittedResult, d.importClosure, d.missingImports.length]),
    [["runway-1_0_0", "admitted_version", true, "incomplete", 1], ["runway-1_1_0", "revision_of_admitted", false, "complete", 0]]);
  // Declaring a version never makes it admitted or available.
  assert.deepEqual(model.admittedVersion, { status: "not_admitted", reason: "requires_registry_model_version_activation" });
  assert.deepEqual([coverage.totals.declaredVersions, coverage.totals.declaredCitingAdmittedResult], [2, 1]);
  // A declaration must point at this model's experiment and the version this run admitted for it.
  assert.throws(() => experimentCoverage({ ...input, declarations: [{ ...declarations[0], admittedModelVersionId: "runway-0_9_0" }] }),
    /coverage_declaration_mismatch:runway-1\.0\.0\.json/);
  assert.throws(() => experimentCoverage({ ...input, declarations: [{ ...declarations[0], experimentId: "GF-M21" }] }),
    /coverage_declaration_mismatch/);
  assert.throws(() => experimentCoverage({ ...input, declarations: [{ ...declarations[0], modelDefinitionId: "model-unknown" }] }),
    /coverage_declaration_unknown_model/);
  // Without a check in this run, the view shows no declared versions rather than guessing.
  assert.equal(experimentCoverage(input).totals.declaredVersions, 0);
});

test("shows a registered study's recorded outcome beside the model it measures, apart from the admitted experiment", async () => {
  const input = await fixture();
  const study = (studyId: string, experimentId: string, catalogueExperimentId: string | null, recordedStatus: string) => ({
    protocolFile: `${studyId}-v1.json`, protocolSha256: "c".repeat(64), studyId, experimentId, catalogueExperimentId,
    registeredAt: "2026-12-01", resultsFolder: studyId, admission: "not_admitted" as const,
    attempts: [{ file: "final-attempt-1.json", stage: "final" as const, ordinal: 1, sha256: "b".repeat(64), recordedStatus,
      protocolBinding: "unrecorded" as const, protocolDigest: null, contract: null }],
    outcome: { attempt: "final-attempt-1.json", recordedStatus, kind: "final" as const },
  });
  const coverage = experimentCoverage({ ...input, studies: [study("gfm38-stress", "GF-M38-ST", "GF-M38", "failed"), study("eng28", "ENG-28", null, "passed")] });
  const model = coverage.models.find(m => m.experimentId === "GF-M38")!;
  // The admitted experiment keeps its own outcome; the study's failure is shown beside it, not merged into it.
  assert.equal(model.experiment?.status, "passed");
  assert.deepEqual(model.registeredStudies.map(s => [s.experimentId, s.outcome?.recordedStatus, s.admission, s.attempts[0].protocolBinding]),
    [["GF-M38-ST", "failed", "not_admitted", "unrecorded"]]);
  assert.deepEqual([coverage.totals.registeredStudies, coverage.totals.studyOutcomeDiffersFromExperiment], [2, 1]);
  assert.deepEqual(coverage.studiesOutsideCatalogue.map(s => s.experimentId), ["ENG-28"]);
  assert.equal(coverage.models.find(m => m.experimentId === "GF-M21")!.registeredStudies.length, 0);
  // Without discovery in this run, the view shows no studies rather than guessing.
  assert.deepEqual([experimentCoverage(input).totals.registeredStudies, experimentCoverage(input).studiesOutsideCatalogue.length], [0, 0]);
});

// #170: the model view shows GF-M58's retained inconclusive outcome exactly as shared discovery reads it, and keeps
// missing evidence (no attempt) and an unknown outcome (attempt without a recognised status) distinct from it.
test("shows GF-M58's recorded inconclusive outcome as discovered, apart from missing or unknown outcomes", async () => {
  const { discoverRegisteredStudies } = await import("../registered-studies.mts");
  const platform = new URL("../..", import.meta.url).pathname;
  const discovered = discoverRegisteredStudies({ protocols: `${platform}evaluation/protocols`, results: `${platform}evaluation/results` });
  const input = await fixture();
  const coverage = experimentCoverage({ ...input, studies: discovered.studies });
  const model = coverage.models.find(m => m.experimentId === "GF-M58")!;
  const pairs = discovered.studies.find(s => s.studyId === "gfm58-frozen-pairs")!;
  assert.equal(model.registeredStudies.length, 1);
  const [view] = model.registeredStudies;
  // Parity: the view carries the discovered outcome, attempt digest, binding, contract check and admission unchanged.
  // The attempt's #73 contract (attempt-1.contract.json) recomputes the same inconclusive outcome under the shared rule.
  assert.deepEqual(view.outcome, pairs.outcome);
  assert.deepEqual(view.outcome, { attempt: "attempt-1.json", recordedStatus: "inconclusive", kind: "single" });
  assert.deepEqual(view.attempts.map(a => [a.sha256, a.recordedStatus, a.protocolBinding, a.contractVerified]),
    [["af0be139aa8e997c4c80ba432342dbd3ea12c02aeaf749dab9e7423615e8f3c9", "inconclusive", "bound", true]]);
  assert.equal(view.admission, "not_admitted");
  // A registered study is never an admitted experiment: GF-M58 has no admitted evidence of its own.
  assert.equal(model.experiment, null);
  assert.equal(model.evidenceState, "no_admitted_evidence");

  const base = { ...pairs, protocolSha256: "c".repeat(64) };
  const missing = { ...base, studyId: "gfm58-missing", experimentId: "GF-M58-MISSING", resultsFolder: null, attempts: [], outcome: null };
  const unknown = { ...base, studyId: "gfm58-unknown", experimentId: "GF-M58-UNKNOWN",
    attempts: [{ ...pairs.attempts[0], recordedStatus: null }], outcome: { ...pairs.outcome!, recordedStatus: null } };
  const both = experimentCoverage({ ...input, studies: [pairs, missing, unknown] }).models.find(m => m.experimentId === "GF-M58")!;
  assert.deepEqual(both.registeredStudies.map(s => [s.experimentId, s.outcome === null ? "no_outcome" : s.outcome.recordedStatus, s.attempts.length]),
    [["GF-M58", "inconclusive", 1], ["GF-M58-MISSING", "no_outcome", 0], ["GF-M58-UNKNOWN", null, 1]]);
  // Neither missing nor unknown evidence is shown as inconclusive, passed or failed, and none becomes admitted.
  assert.ok(both.registeredStudies.every(s => s.admission === "not_admitted"));
  assert.equal(both.evidenceState, "no_admitted_evidence");
});
