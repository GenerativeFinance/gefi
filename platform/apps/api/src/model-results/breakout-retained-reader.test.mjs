// Consumer-only readback for #165: the retained GF-M53 event-replay study read through the existing shared
// discovery and coverage readers at its exact protocol and attempt bytes. Nothing here admits a result, edits the
// shared reader or rewrites the retained attempt; the temporary copies below are byte-identical or deliberately changed.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { admission } from "@gefi/schemas/domain/fixtures";
import { discoverRegisteredStudies } from "../../../../ci/registered-studies.mts";
import { experimentCoverage } from "../../../../ci/experiment-coverage.mts";

const platform = new URL("../../../../", import.meta.url);
const load = path => readFileSync(new URL(path, platform));
const sha = raw => createHash("sha256").update(raw).digest("hex");
const PROTOCOL = "gfm53-event-replay-v1.json";
const STUDY = "gfm53-event-replay";
const PROTOCOL_SHA256 = "943ab8414447d43d833a5013b854444e9c26ce04de42d69a31d6f6fe5c699eda";
const ATTEMPT_SHA256 = "b6ee1acea3ad0644f056b5edc84564f04703b2e11c51da7efd0faa78d8af399e";
const protocolBytes = load(`evaluation/protocols/${PROTOCOL}`);
const attemptBytes = load(`evaluation/results/${STUDY}/attempt-1.json`);
const declaration = JSON.parse(load("services/quant-engine/declarations/breakout-1.0.0.json"));

function discovery(protocol = protocolBytes, attempt = attemptBytes) {
  const root = mkdtempSync(join(tmpdir(), "gefi-m53-reader-"));
  try {
    mkdirSync(join(root, "protocols"));
    mkdirSync(join(root, "results", STUDY), { recursive: true });
    writeFileSync(join(root, "protocols", PROTOCOL), protocol);
    writeFileSync(join(root, "results", STUDY, "attempt-1.json"), attempt);
    return discoverRegisteredStudies({ protocols: join(root, "protocols"), results: join(root, "results") }).studies[0];
  } finally { rmSync(root, { recursive: true, force: true }); }
}

test("GF-M53 event replay reads back through shared discovery at its exact bytes as passed, not admitted", () => {
  assert.deepEqual([sha(protocolBytes), sha(attemptBytes)], [PROTOCOL_SHA256, ATTEMPT_SHA256]);
  // The declaration pins the same bytes the shared reader sees.
  assert.deepEqual([declaration.evidence.protocol.sha256, declaration.evidence.finalAttempt.sha256], [PROTOCOL_SHA256, ATTEMPT_SHA256]);
  for (const study of [discovery(),
    discoverRegisteredStudies({ protocols: new URL("evaluation/protocols", platform).pathname,
      results: new URL("evaluation/results", platform).pathname }).studies.find(s => s.studyId === STUDY)]) {
    assert.deepEqual([study.experimentId, study.catalogueExperimentId, study.protocolSha256, study.resultsFolder, study.admission],
      ["GF-M53-EVENT", "GF-M53", PROTOCOL_SHA256, STUDY, "not_admitted"]);
    assert.deepEqual(study.attempts.map(a => [a.file, a.sha256, a.recordedStatus, a.protocolBinding, a.protocolDigest, a.contract]),
      [["attempt-1.json", ATTEMPT_SHA256, "passed", "bound", "bytes", null]]);
    assert.deepEqual(study.outcome, { attempt: "attempt-1.json", recordedStatus: "passed", kind: "single" });
  }
});

test("GF-M53 coverage shows the mechanical study without implying an experiment, admission or availability", () => {
  const study = discovery();
  const retained = JSON.parse(attemptBytes);
  // The attempt records mechanical criteria only; the full model experiment stays not_run.
  assert.deepEqual([retained.status, retained.admission, retained.fullModelExperimentStatus], ["passed", "not_admitted", "not_run"]);
  for (const id of ["timing-errors", "duplicate-errors", "prior-level-errors"]) {
    assert.equal(retained.criterionOutcomes[id], "passed", id);
    assert.equal(retained.metrics.find(m => m.id === id).value, 0, id);
  }
  const coverage = experimentCoverage({
    catalogue: JSON.parse(load("packages/schemas/src/domain/catalogue.v1.json")),
    context: admission, runs: null, evidence: null, sourceRevision: retained.sourceRevision,
    referenceResultIds: [], experimentResultIds: [], protocols: {}, studies: [study],
  });
  const model = coverage.models.find(m => m.experimentId === "GF-M53");
  assert.equal(model.registeredStudies.length, 1);
  assert.deepEqual([model.registeredStudies[0].outcome.recordedStatus, model.registeredStudies[0].admission], ["passed", "not_admitted"]);
  assert.equal(model.experiment, null);
  assert.equal(model.availability.effective, "unavailable");
});

test("GF-M53 shared discovery refuses a changed protocol or a re-identified attempt", () => {
  assert.throws(() => discovery(Buffer.concat([protocolBytes, Buffer.from(" ")])), /study_protocol_changed/);
  const changed = JSON.parse(attemptBytes);
  changed.experimentId = "GF-M54-PURGED";
  assert.throws(() => discovery(protocolBytes, JSON.stringify(changed)), /study_identity_mismatch/);
  const rebound = JSON.parse(attemptBytes);
  rebound.protocolSha256 = "0".repeat(64);
  assert.throws(() => discovery(protocolBytes, JSON.stringify(rebound)), /study_protocol_changed/);
});
