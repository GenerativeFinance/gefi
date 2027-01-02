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

/** One more admitted experiment with a single attempt, for another catalogue model, in a fixture's repositories. */
async function admit(input: Awaited<ReturnType<typeof fixture>>, experimentId: string, status: "passed" | "failed") {
  const model = catalogue.find((m: { experimentId: string }) => m.experimentId === experimentId);
  const ids = await record(input.runs, input.evidence, input.context as never, {
    body: { ...manifestBody, modelDefinitionId: model.id, modelVersionId: `${experimentId}-1_0_0`,
      parameters: { scope: GFM_SCOPE, experimentId, protocolSha256: experimentId === "GF-M21" ? "2".repeat(64) : "e".repeat(64),
        producer: PRODUCER, measurement: null } },
    planId: experimentId, attempts: [{ id: `${experimentId}-attempt-1`, parent: null, status, value: status === "passed" ? 0 : 2 }],
  });
  return { ...input, experimentResultIds: [...input.experimentResultIds, ...ids],
    protocols: { ...input.protocols, [experimentId]: { registeredBy: "Synthetic", registeredAt: "2026-12-04", issue: 0 } } };
}

/** A registered study of a catalogue experiment whose latest final attempt recorded `recordedStatus` (null: no status). */
const registered = (studyId: string, catalogueExperimentId: string, recordedStatus: string | null, outcome = true) => ({
  protocolFile: `${studyId}-v1.json`, protocolSha256: "c".repeat(64), studyId, experimentId: `${catalogueExperimentId}-${studyId.toUpperCase()}`,
  catalogueExperimentId, registeredAt: "2026-12-01", resultsFolder: outcome ? studyId : null, admission: "not_admitted" as const,
  attempts: outcome ? [{ file: "final-attempt-1.json", stage: "final" as const, ordinal: 1, sha256: "b".repeat(64), recordedStatus,
    protocolBinding: "unrecorded" as const, protocolDigest: null, contract: null }] : [],
  outcome: outcome ? { attempt: "final-attempt-1.json", recordedStatus, kind: "final" as const } : null,
});

// The 13 Dec CI research: `studyOutcomeDiffersFromExperiment` counts only "experiment passed, study did not", so a
// model whose experiment failed while a separate registered study passed (GF-M64 on repository data) was not shown.
test("names every experiment-versus-study disagreement in both directions, in an order discovery cannot change", async () => {
  // GF-M21 failed and GF-M38 passed; results are listed GF-M38 first, the reverse of catalogue order.
  const input = await admit(await fixture(), "GF-M21", "failed");
  const studies = [
    registered("stress", "GF-M38", "failed"), registered("agrees", "GF-M38", "passed"),
    registered("zeta", "GF-M21", "passed"), registered("alpha", "GF-M21", "inconclusive"), registered("same", "GF-M21", "failed"),
    registered("no-attempt", "GF-M21", null, false), registered("no-status", "GF-M21", null),
    // A study of a model with no admitted experiment has nothing to disagree with.
    registered("alone", "GF-M22", "failed"),
  ];
  const coverage = experimentCoverage({ ...input, studies });
  const result = (experimentId: string) => coverage.models.find(m => m.experimentId === experimentId)!.experiment!.current.result.id;
  assert.deepEqual(coverage.studyOutcomeDisagreements, [
    { definitionId: merger.id, experimentId: "GF-M21",
      experiment: { status: "failed", resultId: result("GF-M21"), protocolSha256: "2".repeat(64), replay: "not_replayed" },
      studies: [
        { studyId: "alpha", experimentId: "GF-M21-ALPHA", protocolSha256: "c".repeat(64), attempt: "final-attempt-1.json", kind: "final",
          status: "inconclusive", direction: "experiment_failed_study_inconclusive" },
        { studyId: "zeta", experimentId: "GF-M21-ZETA", protocolSha256: "c".repeat(64), attempt: "final-attempt-1.json", kind: "final",
          status: "passed", direction: "experiment_failed_study_passed" },
      ] },
    { definitionId: runway.id, experimentId: "GF-M38",
      experiment: { status: "passed", resultId: result("GF-M38"), protocolSha256: "e".repeat(64), replay: "not_replayed" },
      studies: [{ studyId: "stress", experimentId: "GF-M38-STRESS", protocolSha256: "c".repeat(64), attempt: "final-attempt-1.json", kind: "final",
        status: "failed", direction: "experiment_passed_study_failed" }] },
  ]);
  // One model in each direction; GF-M21's inconclusive study is a third pair that neither directional total counts.
  const { studyOutcomeDiffersFromExperiment, experimentOutcomeDiffersFromStudy, studyOutcomeDisagreementModels, studyOutcomeDisagreementPairs } = coverage.totals;
  assert.deepEqual([studyOutcomeDiffersFromExperiment, experimentOutcomeDiffersFromStudy, studyOutcomeDisagreementModels, studyOutcomeDisagreementPairs],
    [1, 1, 2, 3]);
  // Neither the order studies were discovered in nor the order results were admitted in changes the list.
  const reordered = experimentCoverage({ ...input, studies: [...studies].reverse(), experimentResultIds: [...input.experimentResultIds].reverse() });
  assert.deepEqual(reordered.studyOutcomeDisagreements, coverage.studyOutcomeDisagreements);
  assert.deepEqual(reordered.totals, coverage.totals);
  // Naming a disagreement changes neither outcome, and the model's own study list keeps the order it was given.
  const failed = coverage.models.find(m => m.experimentId === "GF-M21")!;
  assert.deepEqual([failed.evidenceState, failed.experiment!.status], ["experiment_failed", "failed"]);
  assert.deepEqual(failed.registeredStudies.map(s => s.studyId), ["zeta", "alpha", "same", "no-attempt", "no-status"]);
  assert.deepEqual(failed.admittedVersion, { status: "not_admitted", reason: "requires_registry_model_version_activation" });
  assert.equal(coverage.totals.admittedVersions, 0);
});

test("counts the reverse direction apart from the earlier total, whose meaning is unchanged", async () => {
  // Experiment failed, study passed: the earlier total stays 0 by design; the reverse total and the list show it.
  const reverse = experimentCoverage({ ...await admit(await fixture(), "GF-M21", "failed"), studies: [registered("hedge", "GF-M21", "passed")] });
  assert.deepEqual([reverse.totals.studyOutcomeDiffersFromExperiment, reverse.totals.experimentOutcomeDiffersFromStudy,
    reverse.totals.studyOutcomeDisagreementModels, reverse.totals.studyOutcomeDisagreementPairs], [0, 1, 1, 1]);
  assert.deepEqual(reverse.studyOutcomeDisagreements.map(row => [row.experimentId, row.experiment.status, row.studies.map(s => s.direction)]),
    [["GF-M21", "failed", ["experiment_failed_study_passed"]]]);
  // Agreement, a study with no attempt and a study of a model without an experiment are not disagreements.
  const none = experimentCoverage({ ...await fixture(), studies: [registered("agrees", "GF-M38", "passed"),
    registered("no-attempt", "GF-M38", null, false), registered("alone", "GF-M21", "failed")] });
  assert.deepEqual(none.studyOutcomeDisagreements, []);
  assert.deepEqual([none.totals.studyOutcomeDiffersFromExperiment, none.totals.experimentOutcomeDiffersFromStudy,
    none.totals.studyOutcomeDisagreementModels, none.totals.studyOutcomeDisagreementPairs], [0, 0, 0, 0]);
  // An attempt that recorded no status is unknown, not a named disagreement. The earlier total still counts it, as it
  // did before the list existed: it counts every final outcome that is not `passed`.
  const unknown = experimentCoverage({ ...await fixture(), studies: [registered("no-status", "GF-M38", null)] });
  assert.deepEqual(unknown.studyOutcomeDisagreements, []);
  assert.deepEqual([unknown.totals.studyOutcomeDiffersFromExperiment, unknown.totals.studyOutcomeDisagreementModels], [1, 0]);
  // Statuses are compared as recorded: a final attempt that recorded another word is named with it, not dropped.
  const other = experimentCoverage({ ...await fixture(), studies: [registered("partial", "GF-M38", "incomplete")] });
  assert.deepEqual(other.studyOutcomeDisagreements.flatMap(row => row.studies.map(s => s.direction)), ["experiment_passed_study_incomplete"]);
  assert.deepEqual([other.totals.studyOutcomeDiffersFromExperiment, other.totals.experimentOutcomeDiffersFromStudy], [1, 0]);
  // Without discovery in this run the list is empty rather than guessed.
  assert.deepEqual((await fixture().then(experimentCoverage)).studyOutcomeDisagreements, []);
});

// Repository data: the retained attempts of gfm49-forecast-accuracy and gfm92-truncation-intervals recorded `failed`
// and gfm64-dated-paper-hedge recorded `passed`. With the outcomes the financial tier admits for those three models
// (GF-M49 and GF-M92 passed, GF-M64 failed), all three are named; the earlier total counts the first two only.
test("names GF-M49, GF-M64 and GF-M92 from the retained study outcomes as discovered", async () => {
  const { discoverRegisteredStudies } = await import("../registered-studies.mts");
  const platform = new URL("../..", import.meta.url).pathname;
  const discovered = discoverRegisteredStudies({ protocols: `${platform}evaluation/protocols`, results: `${platform}evaluation/results` });
  let input = await fixture();
  for (const [experimentId, status] of [["GF-M92", "passed"], ["GF-M64", "failed"], ["GF-M49", "passed"]] as const) input = await admit(input, experimentId, status);
  // Only these three retained studies are pinned. A study registered later for one of the admitted models is healthy
  // input (an open pull request registers a second GF-M64 study that recorded `passed`) and must not fail this test,
  // so the exact list and totals are asserted on the three studies alone, as discovered.
  const pinned = ["gfm49-forecast-accuracy", "gfm64-dated-paper-hedge", "gfm92-truncation-intervals"];
  const coverage = experimentCoverage({ ...input, studies: discovered.studies.filter(s => pinned.includes(s.studyId)) });
  assert.deepEqual(coverage.studyOutcomeDisagreements.map(row => [row.experimentId, row.experiment.status,
    row.studies.map(s => [s.studyId, s.experimentId, s.status, s.direction])]), [
    ["GF-M49", "passed", [["gfm49-forecast-accuracy", "GF-M49-FA", "failed", "experiment_passed_study_failed"]]],
    ["GF-M64", "failed", [["gfm64-dated-paper-hedge", "GF-M64-HEDGE", "passed", "experiment_failed_study_passed"]]],
    ["GF-M92", "passed", [["gfm92-truncation-intervals", "GF-M92", "failed", "experiment_passed_study_failed"]]],
  ]);
  // Each named study carries the digest of its own registered protocol, so the pair is matched by id and protocol.
  for (const row of coverage.studyOutcomeDisagreements) {
    for (const s of row.studies) assert.equal(s.protocolSha256, discovered.studies.find(d => d.studyId === s.studyId)!.protocolSha256);
  }
  assert.deepEqual([coverage.totals.studyOutcomeDiffersFromExperiment, coverage.totals.experimentOutcomeDiffersFromStudy,
    coverage.totals.studyOutcomeDisagreementModels, coverage.totals.studyOutcomeDisagreementPairs], [2, 1, 3, 3]);
  // With every discovered study the same three pairs are still named, unchanged, whatever else is listed beside them.
  const all = experimentCoverage({ ...input, studies: discovered.studies }).studyOutcomeDisagreements;
  for (const row of coverage.studyOutcomeDisagreements) {
    const beside = all.find(r => r.experimentId === row.experimentId)!;
    assert.deepEqual(beside.experiment, row.experiment);
    for (const s of row.studies) assert.deepEqual(beside.studies.find(b => b.studyId === s.studyId), s);
  }
});

// #1277: the committed model evidence register, built from the coverage view and study discovery.
const registerOf = async (change: (input: Awaited<ReturnType<typeof fixture>>) => Record<string, unknown> = input => input,
  discovery: { studies: object[]; studiesWithoutAttempts: object[] } = { studies: [], studiesWithoutAttempts: [] }) => {
  const { modelEvidenceRegister } = await import("../model-evidence-register.mts");
  const coverage = experimentCoverage(change(await fixture()) as Parameters<typeof experimentCoverage>[0]);
  return modelEvidenceRegister({ catalogue, coverage, discovery: discovery as never,
    referencePlans: [{ id: "runway-2026-12-04", modelDefinitionId: runway.id }, { id: "cash-owner-reference", modelDefinitionId: "cashflow-core" }],
    declarationIssues: { "runway-1.0.0.json": 113 }, ownerRecords: {}, routedVersions: [{ versionId: "runway-1_0_0", definitionId: runway.id }] });
};
const studyOf = (studyId: string, experimentId: string, recordedStatus: string | null) => ({
  protocolFile: `${studyId}-v1.json`, protocolSha256: "c".repeat(64), studyId, experimentId, catalogueExperimentId: experimentId.slice(0, 6),
  registeredAt: "2026-12-01", resultsFolder: recordedStatus === null ? null : studyId, admission: "not_admitted" as const,
  attempts: recordedStatus === null ? [] : [{ file: "final-attempt-1.json", stage: "final" as const, ordinal: 1, sha256: "b".repeat(64), recordedStatus,
    protocolBinding: "unrecorded" as const, protocolDigest: null, contract: null }],
  outcome: recordedStatus === null ? null : { attempt: "final-attempt-1.json", recordedStatus, kind: "final" as const },
});

test("#1277: the register has one row per catalogue model, keeps evidence kinds apart and leaves out per-run ids", async () => {
  const register = await registerOf();
  assert.equal(register.models.length, 92);
  assert.deepEqual(register.models.map(m => m.definitionId), catalogue.map((m: { id: string }) => m.id));
  const row = register.models.find(m => m.experimentId === "GF-M38")!;
  // The experiment, its attempts' outcomes, the reference study and the reference plan are separate fields.
  assert.deepEqual([row.evidenceState, row.experiment?.status, row.experiment?.attemptStatuses, row.experiment?.replay],
    ["experiment_passed", "passed", ["failed", "passed"], "not_replayed"]);
  assert.deepEqual([row.referenceStudies, row.referencePlans], [[{ studyId: "runway-2026-12-04", status: "passed" }], ["runway-2026-12-04"]]);
  assert.deepEqual([row.routedApiVersions, row.issue, row.owner, row.availability.catalogue], [["runway-1_0_0"], 113, "unassigned", "planned"]);
  // A model with no admitted evidence says so; a reference plan of a shared component attaches to no model.
  assert.equal(register.models.find(m => m.experimentId === "GF-M21")!.evidenceState, "no_admitted_evidence");
  assert.ok(register.models.every(m => !m.referencePlans.includes("cash-owner-reference")));
  // Per-run identifiers never enter the register, so it changes only when evidence changes.
  const text = JSON.stringify(register);
  for (const id of ["GF-M38-attempt-1-result", "GF-M38-attempt-1\"", "reference-attempt", manifestBody.sourceRevision]) assert.ok(!text.includes(id), id);
});

test("#1232: the result of an earlier protocol version stays beside the current one and never replaces it", async () => {
  const { modelEvidenceRegister } = await import("../model-evidence-register.mts");
  const coverage = experimentCoverage(await fixture());
  const earlier = { experimentId: "GF-M38", protocolVersion: "v0", protocolSha256: "d".repeat(64), registeredAt: "2026-12-01", modelVersion: "runway-0.9.0", status: "failed" };
  const build = (earlierResults: object[]) => modelEvidenceRegister({ catalogue, coverage, discovery: { studies: [], studiesWithoutAttempts: [] } as never,
    referencePlans: [], declarationIssues: {}, ownerRecords: {}, routedVersions: [], earlierResults: earlierResults as never }).models.find(m => m.experimentId === "GF-M38")!;
  const { experimentId: _, ...shown } = earlier;
  assert.deepEqual([build([earlier]).experiment?.status, build([earlier]).experiment?.earlierVersions], ["passed", [shown]]);
  assert.ok(!("earlierVersions" in build([]).experiment!));
  const current = build([]).experiment!.protocolVersion;
  assert.throws(() => build([{ ...earlier, protocolVersion: current }]), /register_earlier_result_current:GF-M38/);
});

test("#1277: register totals are computed from the rows and agree with the coverage view's", async () => {
  const input = await fixture();
  const coverage = experimentCoverage(input);
  const register = await registerOf();
  for (const [field, value] of Object.entries(register.totals)) {
    if (field in coverage.totals) assert.equal(value, (coverage.totals as Record<string, unknown>)[field], field);
  }
  const { modelEvidenceRegister } = await import("../model-evidence-register.mts");
  const forged = { ...coverage, totals: { ...coverage.totals, experimentPassed: 2 } };
  assert.throws(() => modelEvidenceRegister({ catalogue, coverage: forged as never, discovery: { studies: [], studiesWithoutAttempts: [] } as never,
    referencePlans: [], declarationIssues: {}, ownerRecords: {}, routedVersions: [] }), /register_totals_mismatch:experimentPassed:1!=2/);
});

test("#1277: a study with retained but unread results is results_unread, never not run, and disagreements keep direction", async () => {
  const failed = studyOf("gfm38-stress", "GF-M38-ST", "failed"), unread = studyOf("gfm38-later", "GF-M38-LT", null);
  const register = await registerOf(input => ({ ...input, studies: [failed, unread] }),
    { studies: [failed, unread], studiesWithoutAttempts: [{ protocolFile: "gfm38-later-v1.json", studyId: "gfm38-later", experimentId: "GF-M38-LT",
      state: "results_unread", unread: ["gfm38-later/attempt-1/"] }] });
  const row = register.models.find(m => m.experimentId === "GF-M38")!;
  assert.deepEqual(row.registeredStudies.map(s => [s.studyId, s.discovery, s.outcome?.recordedStatus ?? null]),
    [["gfm38-later", "results_unread", null], ["gfm38-stress", "attempts_read", "failed"]]);
  assert.deepEqual(row.disagreements.map(d => [d.studyId, d.experimentStatus, d.studyStatus, d.direction]),
    [["gfm38-stress", "passed", "failed", "experiment_passed_study_failed"]]);
  assert.deepEqual([register.totals.studiesResultsUnread, register.totals.studyOutcomeDisagreementPairs], [1, 1]);
});

test("#1277: drift names the stale model and field, and regeneration is byte-identical", async () => {
  const { registerDrift } = await import("../model-evidence-register.mts");
  const committed = JSON.parse(JSON.stringify(await registerOf()));
  assert.equal(JSON.stringify(await registerOf()), JSON.stringify(await registerOf()), "two builds are byte-identical");
  assert.equal(registerDrift(committed, await registerOf()), null);
  // One added declaration.
  const declared = await registerOf(input => ({ ...input, declarations: [{ file: "runway-1.0.0.json", sha256: "a".repeat(64), kind: "model-version-declaration",
    experimentId: "GF-M38", modelDefinitionId: runway.id, version: "runway-1.0.0", modelVersionId: "runway-1_0_0",
    producer: { module: "gefi_quant.runway", path: PRODUCER.path, pin: "pinned" }, closure: { complete: true, missing: [], extra: [] },
    relation: "admitted_version", admittedModelVersionId: "runway-1_0_0", revision: null, verifiedFiles: 2 }] }));
  assert.equal(registerDrift(committed, declared), `${runway.id}:declaredVersions`);
  // One changed study outcome.
  const before = await registerOf(input => ({ ...input, studies: [studyOf("gfm38-stress", "GF-M38-ST", "passed")] }),
    { studies: [studyOf("gfm38-stress", "GF-M38-ST", "passed")], studiesWithoutAttempts: [] });
  const after = await registerOf(input => ({ ...input, studies: [studyOf("gfm38-stress", "GF-M38-ST", "failed")] }),
    { studies: [studyOf("gfm38-stress", "GF-M38-ST", "failed")], studiesWithoutAttempts: [] });
  assert.equal(registerDrift(JSON.parse(JSON.stringify(before)), after), `${runway.id}:registeredStudies`);
  assert.equal(registerDrift(null, after), "register:view");
});

test("#1277: the lane's check fails with the stale model and field, the regenerated file and the command", async () => {
  const { mkdtempSync, rmSync, readFileSync: read } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { checkModelEvidenceRegister, REGISTER_PATH } = await import("../model-evidence-register.mts");
  const platform = new URL("../..", import.meta.url).pathname;
  const output = mkdtempSync(join(tmpdir(), "gefi-register-"));
  try {
    // The fixture's coverage (one admitted experiment) is not main's, so the committed register is stale against it.
    const coverage = experimentCoverage(await fixture());
    assert.throws(() => checkModelEvidenceRegister({ root: platform, output, catalogue, coverage,
      discovery: { studies: [], studiesWithoutAttempts: [] } as never, declarationFiles: [], declarationsDir: join(platform, "services/quant-engine/declarations") }),
      (error: Error) => /^model_evidence_register_stale:[a-z0-9-]+:[a-zA-Z]+: /.test(error.message)
        && error.message.includes(REGISTER_PATH) && error.message.includes("ci-results/financial-conformance/model-evidence-register.json")
        && error.message.includes("python ci/run.py financial"));
    assert.equal(JSON.parse(read(join(output, "model-evidence-register.json"), "utf8")).models.length, 92);
  } finally { rmSync(output, { recursive: true, force: true }); }
});

// #2324: ownership comes from the #1278 record of the exact version and its exact bytes.
const ownerOf = (owner: unknown, change: object = {}) => ({ path: "accountability/pilot-1.0.0.json", version: "pilot-1.0.0", declarationSha256: "a".repeat(64), owner, ...change });
const pilot = { version: "pilot-1.0.0", sha256: "a".repeat(64) };

test("#2324: an owner counts only for its own version and bytes, and a placeholder names nobody", async () => {
  const { versionOwnership } = await import("../model-evidence-register.mts");
  const state = (...records: ReturnType<typeof ownerOf>[]) => { const { ownership, owner } = versionOwnership(pilot, records); return [ownership, owner]; };
  assert.deepEqual(state(ownerOf("Founder")), ["assigned", "Founder"]);
  assert.deepEqual(state(ownerOf("Founder"), ownerOf(" Founder ", { path: "pilot-1.0.0.json" })), ["assigned", "Founder"]);
  assert.deepEqual(state(), ["unassigned", null]);
  for (const nobody of ["unassigned: no accountable owner is recorded until the #1255 model-owner decision", "Unassigned, pending #1255", "pending", "TBD", "", "  ", null, undefined, 7]) {
    assert.deepEqual(state(ownerOf(nobody)), ["unassigned", null], String(nobody));
  }
  // A role whose name only starts like a placeholder is an owner.
  assert.deepEqual(state(ownerOf("Pendingtown office")), ["assigned", "Pendingtown office"]);
  // A changed declaration, or a record written for the version beside it.
  assert.deepEqual(state(ownerOf("Founder", { declarationSha256: "b".repeat(64) })), ["stale", null]);
  assert.deepEqual(state(ownerOf("Founder", { version: "pilot-1.0.1" })), ["stale", null]);
  // Two records that disagree, also when only one of them names somebody. No order decides.
  for (const other of ["Quant research", "unassigned: nobody"]) {
    assert.deepEqual(state(ownerOf("Founder"), ownerOf(other)), ["conflicting", null]);
    assert.deepEqual(state(ownerOf(other), ownerOf("Founder")), ["conflicting", null]);
  }
});

test("#2324: a model has an owner only when every declared version has the same one", async () => {
  const { modelOwner } = await import("../model-evidence-register.mts");
  const versions = (...owners: (string | null)[]) => owners.map(owner => ({ owner }));
  assert.equal(modelOwner(versions("Founder", "Founder")), "Founder");
  for (const owners of [[], [null], ["Founder", null], ["Founder", "Quant research"]]) assert.equal(modelOwner(versions(...owners)), "unassigned");
});

test("#2324: the committed register gives the pilot versions their owner, computes the counts and spreads no owner", async () => {
  const { readFileSync, cpSync, mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { ownerRecordsFrom, versionOwnership } = await import("../model-evidence-register.mts");
  const platform = new URL("../..", import.meta.url).pathname, source = `${platform}services/quant-engine/declarations`;
  const committed = JSON.parse(readFileSync(`${platform}docs/financial/model-evidence-register.json`, "utf8")) as Awaited<ReturnType<typeof registerOf>>;
  const versions = committed.models.flatMap(m => m.declaredVersions), files = versions.map(v => v.file);
  const states = (directory: string) => {
    const records = ownerRecordsFrom(directory, files);
    return new Map(versions.map(v => [v.file, versionOwnership(v, records[v.file])]));
  };
  const now = states(source);
  for (const v of versions) assert.deepEqual({ ownership: v.ownership, owner: v.owner, ownerRecords: v.ownerRecords }, now.get(v.file), v.file);
  for (const file of ["startup-1.0.0.json", "vc-valuation-1.0.0.json", "runway-1.0.0.json"]) assert.deepEqual([now.get(file)!.ownership, now.get(file)!.owner], ["assigned", "Founder"], file);
  const placeholder = now.get("fund-cash-model-1.0.0.json")!;
  assert.deepEqual([placeholder.ownership, placeholder.owner, placeholder.ownerRecords], ["unassigned", null, ["accountability/fund-cash-model-1.0.0.json"]]);
  // The other versions of a model with one owned version stay unassigned, and so does the model.
  for (const experimentId of ["GF-M31", "GF-M32"]) {
    const row = committed.models.find(m => m.experimentId === experimentId)!;
    assert.deepEqual([row.owner, row.declaredVersions.filter(v => v.owner !== null).length], ["unassigned", 1], experimentId);
    assert.ok(row.declaredVersions.length > 1);
  }
  const count = (state: string) => versions.filter(v => v.ownership === state).length;
  assert.deepEqual([committed.totals.versionsOwnerAssigned, committed.totals.versionsOwnerUnassigned, committed.totals.versionsOwnerConflicting, committed.totals.versionsOwnerStale],
    ["assigned", "unassigned", "conflicting", "stale"].map(count));
  assert.equal(count("assigned") + count("unassigned") + count("conflicting") + count("stale"), committed.totals.declaredVersions);

  // Controls on a copy of the real records: remove one, contradict one, change one declaration.
  const copy = mkdtempSync(`${tmpdir()}/owners-`);
  try {
    cpSync(source, copy, { recursive: true });
    rmSync(`${copy}/accountability/startup-1.0.0.json`);
    const digest = versions.find(v => v.version === "fund-performance-1.0.1")!.sha256;
    writeFileSync(`${copy}/accountability/fund-performance-1.0.1.json`, JSON.stringify({ version: "fund-performance-1.0.1", declarationSha256: digest, owner: "Quant research" }));
    const record = JSON.parse(readFileSync(`${copy}/accountability/runway-1.0.0.json`, "utf8"));
    writeFileSync(`${copy}/accountability/runway-1.0.0.json`, JSON.stringify({ ...record, declarationSha256: "0".repeat(64) }));
    const changed = states(copy);
    const edited = ["startup-1.0.0.json", "fund-performance-1.0.1.json", "runway-1.0.0.json"];
    assert.deepEqual(edited.map(v => [changed.get(v)!.ownership, changed.get(v)!.owner]),
      [["unassigned", null], ["conflicting", null], ["stale", null]]);
    // Nothing else moved.
    for (const [file, before] of now) if (!edited.includes(file)) assert.deepEqual(changed.get(file), before, file);
  } finally { rmSync(copy, { recursive: true, force: true }); }
});
