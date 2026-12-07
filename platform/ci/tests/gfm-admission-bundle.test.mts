import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { bytesDigest } from "../../packages/schemas/src/domain/common.ts";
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

// Exact hosted GF-M48 bundle from financial-conformance-summary, artifact 16084495632.
const debtArchive = readFileSync(new URL("../fixtures/gfm-admission-GF-M48.json", import.meta.url));
const debtV1 = () => JSON.parse(debtArchive.toString("utf8")) as AdmissionBundle;
const quantFile = (relative: string) => readFileSync(new URL(`../../services/quant-engine/${relative}`, import.meta.url));

test("the retained GF-M48 v1 bundle reopens with its original protocol, producer and result receipt", async () => {
  assert.equal(await bytesDigest(debtArchive), "68b4c2ff8b33667ba4e14570bdb3133ec03c709d9dde752dbefdc4a23fa1be33");
  const { manifest, result, report, bundle } = await adoptionInput(debtV1(), quantFile("gefi_quant/debt.py"));
  const protocol = readFileSync(new URL("../../evaluation/gfm_protocols/GF-M48.json", import.meta.url));
  assert.deepEqual([bundle.experimentId, bundle.experimentVersion, result.status], ["GF-M48", "v1", "passed"]);
  assert.equal(manifest.body.parameters.protocolSha256, await bytesDigest(protocol));
  assert.equal(manifest.body.modelVersionId, "debt-1_0_0");
  assert.equal(bundle.producer.version, "debt-1.0.0");
  assert.equal(bundle.producer.entry, "gefi_quant.debt.debt_schedule");
  assert.equal(bundle.source.revision, "cc5f7841a2d9cd4e408045b7ad8e97bcfce83871");
  assert.equal(manifest.manifestId, "a090de0dcfe84ee05712148fd7c93f8223ebb69f2e42b307b515abea1bde8b98");
  assert.deepEqual([result.attemptId, bundle.receipt.id, bundle.receipt.modelVersionId],
    ["GF-M48-attempt-1", "GF-M48-receipt-1", "debt-1_0_0"]);
  assert.equal(await bytesDigest(report), "4a6cc2b22f88fca779f577f3ac0f17cf11cb43a03e380e6210b3c72d559acbd9");
});

test("the GF-M48 v1 readback rejects the pinned construction producer, version and output substitutions", async () => {
  // Exact final #692 head f9b4154aaf1976b9aa2febe84cc2c5592dc233f2.
  const constructionProducer = quantFile("gefi_quant/debt_construction.py");
  const constructionArchive = quantFile("tests/reference_studies/debt-construction-capitalization-2026-12-07-observed.json");
  assert.equal(await bytesDigest(constructionProducer), "230183f76f1dcbe349478ad783cc4ee548b4ff358d07ab876f9b42eececa2865");
  assert.equal(await bytesDigest(constructionArchive), "46e3eec2db70dad408453ff681f9d1f73a7bbe3f20d800d9be08793bde5f02fe");
  await assert.rejects(adoptionInput(debtV1(), constructionProducer), /gfm_bundle_producer_bytes/);

  const swappedVersion = debtV1();
  swappedVersion.producer.version = "debt-construction-capitalization-1.0.0";
  swappedVersion.producer.modelVersionId = "debt-construction-capitalization-1_0_0";
  await assert.rejects(verifyAdmissionBundle(swappedVersion), /gfm_bundle_producer_identity/);

  const currentOutput = JSON.parse(constructionArchive.toString("utf8")).cases[0].observed;
  assert.equal(currentOutput.modelVersion, "debt-construction-capitalization-1.0.0");
  const swappedReport = debtV1();
  const content = JSON.stringify(currentOutput);
  const bytes = Buffer.byteLength(content);
  const sha256 = await bytesDigest(Buffer.from(content));
  Object.assign(swappedReport.report, { content, bytes, sha256 });
  Object.assign(swappedReport.receipt.artifact, { bytes, sha256 });
  // Even consistently updated byte references cannot turn a computation into the original experiment report.
  await assert.rejects(verifyAdmissionBundle(swappedReport), /gfm_bundle_report_identity/);
});
