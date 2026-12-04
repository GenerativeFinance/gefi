import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { canonical } from "../../packages/schemas/src/domain/common.ts";
import { BUNDLE_MEANING, projectAdmission, verifyAdmissionBundle, type AdmissionBundle } from "../gfm-admission-bundle.mts";

// The GF-M38 bundle exported by the financial tier at the revision it names (see the PostgreSQL activation test).
const original = JSON.parse(readFileSync(new URL("../../packages/db/tests/fixtures/gfm-admission-GF-M38.json", import.meta.url), "utf8")) as AdmissionBundle;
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
  ];
  for (const [reason, mutate] of cases) {
    const bundle = fresh();
    mutate(bundle);
    await assert.rejects(verifyAdmissionBundle(bundle), new RegExp(`^Error: gfm_bundle_${reason}$`), reason);
  }
});

test("project admission changes only the scope and keeps every content identity", async () => {
  const scope = { tenantId: "c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1", projectId: "runway-planning" };
  const admission = await projectAdmission(fresh(), scope);
  assert.notEqual(admission.manifest.manifestId, original.manifest.manifestId);
  assert.equal(canonical({ ...admission.manifest.body, scope: original.manifest.body.scope }), canonical(original.manifest.body));
  for (const row of [admission.plan, admission.attempt, admission.receipt, admission.result]) assert.equal(row.manifestId, admission.manifest.manifestId);
  assert.deepEqual([admission.plan.scope, admission.receipt.scope, admission.result.scope], [scope, scope, scope]);
  assert.equal(admission.result.configurationDigest, original.result.configurationDigest);
  assert.deepEqual(admission.result.metrics, original.result.metrics);
  assert.equal(admission.report.toString("utf8"), original.report.content);
  // A tampered bundle cannot be imported.
  const tampered = fresh();
  tampered.result.metrics[0].value = 0;
  await assert.rejects(projectAdmission(tampered, scope), /gfm_bundle_outcome/);
});
