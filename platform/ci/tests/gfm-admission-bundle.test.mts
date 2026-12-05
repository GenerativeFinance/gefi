import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { BUNDLE_MEANING, adoptionInput, verifyAdmissionBundle, type AdmissionBundle } from "../gfm-admission-bundle.mts";

// The GF-M38 bundle exported by the financial tier at the revision it names.
const original = JSON.parse(readFileSync(new URL("../fixtures/gfm-admission-GF-M38.json", import.meta.url), "utf8")) as AdmissionBundle;
const producer = readFileSync(new URL("../../services/quant-engine/gefi_quant/runway.py", import.meta.url));
const fresh = () => structuredClone(original);

test("the exported GF-M38 bundle verifies and names runway-1.0.0 as an experiment result, not an authorization", async () => {
  const bundle = await verifyAdmissionBundle(fresh());
  assert.equal(bundle.meaning, BUNDLE_MEANING);
  assert.deepEqual([bundle.experimentId, bundle.status, bundle.producer.modelVersionId, bundle.producer.version],
    ["GF-M38", "passed", "runway-1_0_0", "runway-1.0.0"]);
  assert.equal(bundle.manifest.body.engine.id, "gefi_quant-runway");
  assert.deepEqual(bundle.coverage?.availability, { catalogue: "planned", catalogueExperimentStatus: "not_run", effective: "unavailable",
    reason: "model_not_activated" });
});

test("each substituted identity fails verification for its own reason", async () => {
  const cases: [string, (b: AdmissionBundle) => void][] = [
    ["view", b => { (b as { meaning: string }).meaning = "project_authorization"; }],
    ["manifest_digest", b => { b.manifest.body.environmentDigest = "e".repeat(64); }],
    ["manifest_digest", b => { b.manifest.body.modelVersionId = "runway-1_0_1"; }],
    ["report_digest", b => { b.report.content = b.report.content.replace('"passed"', '"failed"'); }],
    ["report_digest", b => { b.receipt.artifact.sha256 = "0".repeat(64); }],
    ["producer_identity", b => { b.producer.version = "runway-1.0.1"; }],
    ["producer_identity", b => { b.producer.engine = { ...b.producer.engine, sha256: "0".repeat(64) }; }],
    ["source_environment", b => { b.source.digest = "d".repeat(64); }],
    ["criteria_digest", b => { b.plan.criteria[0].threshold = 23; }],
    ["lineage", b => { b.receipt.attemptId = "GF-M38-attempt-2"; }],
    ["lineage", b => { b.attempt.parentAttemptId = "GF-M38-attempt-0"; }],
    ["outcome", b => { b.result.metrics.find(m => m.id === "reference-check-agreement")!.value = 23; }],
    ["outcome", b => { b.status = "failed"; }],
    ["publication", b => { b.publication.metrics = b.publication.metrics.map(m => ({ ...m, value: m.value === 0 ? 1 : m.value })); }],
    ["publication", b => { b.publication.artifacts = [{ role: "gfm-experiment-report", sha256: "0".repeat(64) }]; }],
    ["publication", b => { b.publication.status = "failed"; }],
  ];
  for (const [reason, mutate] of cases) {
    const bundle = fresh();
    mutate(bundle);
    await assert.rejects(verifyAdmissionBundle(bundle), new RegExp(`^Error: gfm_bundle_${reason}$`), reason);
  }
});

test("the adoption input is the tier's manifest, publication and report bytes, with the producer the manifest names", async () => {
  const input = await adoptionInput(fresh(), producer);
  assert.deepEqual(input.manifest, original.manifest);
  assert.deepEqual(input.result, original.publication);
  assert.equal(input.report.toString("utf8"), original.report.content);
  assert.deepEqual([input.result.artifacts[0].sha256, input.result.status], [original.report.sha256, "passed"]);
  // Other producer bytes, or a tampered bundle, give no input.
  await assert.rejects(adoptionInput(fresh(), Buffer.from("print(1)\n")), /gfm_bundle_producer_bytes/);
  const tampered = fresh();
  tampered.result.metrics[0].value = 0;
  await assert.rejects(adoptionInput(tampered, producer), /gfm_bundle_outcome/);
});
