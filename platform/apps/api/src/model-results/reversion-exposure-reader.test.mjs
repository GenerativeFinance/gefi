// Model-specific output/consumer references; transport IDs are synthetic.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { beforeAll, test, vi } from "vitest";
import { DOMAIN_VERSION, digest } from "@gefi/schemas/domain/common";
import { ManifestRepository, buildManifest } from "@gefi/schemas/domain/manifests";
import { admission, manifestBody } from "@gefi/schemas/domain/fixtures";
import { checkExperimentReceipt } from "../../../web/src/lib/m8/experiment-receipt.ts";
import { ReceiptSummary } from "../../../web/src/components/m8/experiment-receipt-reader.tsx";

const webRequire = createRequire(new URL("../../../web/package.json", import.meta.url));
const React = webRequire("react");
const { renderToStaticMarkup } = webRequire("react-dom/server");
// Vitest's classic JSX transform needs the same React runtime as Next's
// automatic JSX transform. No component or model behavior is mocked.
vi.stubGlobal("React", React);
const root = new URL("../../../../", import.meta.url);
const fixtureBytes = readFileSync(new URL("evaluation/fixtures/gfm52-exposure-check-v1.json", root));
const copy = (x) => JSON.parse(JSON.stringify(x));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
let exported;
beforeAll(() => {
  exported = JSON.parse(execFileSync(process.env.TEST_EXPOSURE_PYTHON ?? "python3", ["-B",
    new URL("evaluation/gfm52_exposure_check.py", root).pathname], {
    encoding: "utf8", timeout: 15000,
    env: { ...process.env, PYTHONPATH: new URL("services/quant-engine", root).pathname },
  }));
});
const find = (name, stage = "formation") => exported.records.find(r => r.case === name && r.stage === stage);
const metric = (record, id) => record.result.metrics.find(m => m.id === id);
const html = (receipt) => renderToStaticMarkup(React.createElement(ReceiptSummary, { receipt, label: "Exposure diagnostic" }));

async function bundle(record) {
  const manifest = await buildManifest({ ...manifestBody,
    modelDefinitionId: "model-cross-sectional-mean-reversion", modelVersionId: "reversion-exposure-fixture-v1",
    sourceRevision: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    sourceDigest: sha(fixtureBytes), environmentDigest: await digest("fixture-environment", { python: exported.python, node: process.version }),
    engine: { id: "reversion-exposure-reference", sha256: sha(fixtureBytes), bytes: fixtureBytes.length, mediaType: "application/json" },
    numericalSemanticsId: "reversion-exposure-check-v1", datasets: [],
    parameters: { scope: exported.scope, case: record.case, stage: record.stage, exactProfile: record.profile,
      policy: record.policy, fixtureSha256: exported.fixtureSha256,
      formationDate: record.formationDate, tradeDate: record.tradeDate, constraintScope: record.constraintScope },
    ceilings: { ...manifestBody.ceilings, artifactBytes: 1048576 },
  });
  const runs = new ManifestRepository();
  await runs.admit(admission, manifest);
  const suffix = record.case + "-" + record.stage;
  const attempt = runs.attempt(admission, { id: "exposure-attempt-" + suffix, runId: "exposure-run-" + suffix,
    manifestId: manifest.manifestId, parentAttemptId: null, createdAt: exported.startedAt });
  const artifactBytes = Buffer.from(JSON.stringify({ fixtureSha256: exported.fixtureSha256, record }));
  const receipt = await runs.recordOutput(admission, { id: "exposure-receipt-" + suffix,
    scope: manifest.body.scope, runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId,
    modelVersionId: manifest.body.modelVersionId, createdAt: exported.completedAt,
    artifact: { id: "exposure-artifact-" + suffix, sha256: sha(artifactBytes), bytes: artifactBytes.length, mediaType: "application/json" },
  }, artifactBytes);
  const plan = { schemaVersion: DOMAIN_VERSION, id: "GF-M52-EXPOSURE-CHECK", version: "v1", scope: manifest.body.scope,
    manifestId: manifest.manifestId, criteria: exported.criteria, requiredArtifactRoles: ["exposure-reference"], requiredSuite: false };
  const result = { schemaVersion: DOMAIN_VERSION, id: "exposure-result-" + suffix,
    experimentId: plan.id, experimentVersion: plan.version, scope: manifest.body.scope,
    manifestId: manifest.manifestId, attemptId: attempt.id, parentAttemptId: null,
    wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, sourceRevision: manifest.body.sourceRevision,
      status: record.readerStatus, reason: record.readerReason },
    environmentDigest: manifest.body.environmentDigest, dataVersions: [],
    configurationDigest: await digest("configuration", manifest.body.parameters), criteriaDigest: await digest("criteria", plan.criteria),
    metrics: record.readerMetrics, artifacts: [{ role: "exposure-reference", receiptId: receipt.id }],
    suite: null, processExitCode: 0, startedAt: exported.startedAt, completedAt: exported.completedAt,
    states: { computation: record.readerStatus, proof: "not_run", privacy: "not_run", review: "unreviewed" },
    limitations: [...exported.limits,
      "Synthetic in-memory transport only: no durable admission, source authorization, activation or executable portfolio.",
      "Exact remaining-gross share=" + record.profile.maxGrossShare + "; HHI=" + record.profile.hhiGross,
      ...Object.entries(record.profile.factors).map(([f, p]) => `${f}: exact full=${p.full ?? "unavailable"}; known partial=${p.knownPartial}; missing=${p.missing.join(",") || "none"}`)],
  };
  return { manifest, plan, result, attempt, receipts: [receipt] };
}

test("all ten exact output states round-trip through the existing reader and actual summary", async () => {
  for (const source of exported.records) {
    const read = await checkExperimentReceipt(copy(await bundle(source)));
    assert.deepEqual(read.result.metrics, source.readerMetrics);
    assert.equal(read.result.wire.status, source.readerStatus);
    const rendered = html(read);
    assert.ok(rendered.includes(source.readerReason.replaceAll("&", "&amp;")));
    assert.ok(rendered.includes("Exposure diagnostic"));
  }
});
test("caps display signed residuals and concentration on remaining gross", async () => {
  const read = await checkExperimentReceipt(await bundle(find("balanced-and-clipped", "capped")));
  assert.equal(metric(read, "net-residual-exposure").value, -.125);
  assert.equal(metric(read, "factor-residual-style").value, -.125);
  assert.equal(metric(read, "max-name-weight").value, .25);
  assert.equal(metric(read, "name-concentration-HHI").value, 13 / 49);
  const rendered = html(read);
  assert.match(rendered, /Residual exposure remains/);
  assert.match(rendered, /net-residual-exposure/);
  assert.match(rendered, /-0.125/);
  assert.match(rendered, /HHI=13\/49/);
});
test("formation borrow balancing does not masquerade as full factor neutrality", async () => {
  const read = await checkExperimentReceipt(await bundle(find("formation-borrow-exclusion")));
  assert.equal(metric(read, "net-residual-exposure").value, 0);
  assert.equal(metric(read, "factor-residual-style").value, .25);
  assert.equal(metric(read, "max-name-weight").value, .5);
  assert.equal(read.result.wire.status, "failed");
  assert.match(html(read), /style=1\/4/);
});
test("one retained side exposes unattainable positive-gross neutrality", async () => {
  const read = await checkExperimentReceipt(await bundle(find("balanced-and-clipped", "capped-all-shorts-recalled")));
  assert.equal(metric(read, "net-residual-exposure").value, .375);
  assert.equal(metric(read, "max-name-share-of-gross").value, 2 / 3);
  assert.match(html(read), /cannot be attained with only the retained side/);
});
test("empty portfolio stays blocked and undefined concentration stays unavailable", async () => {
  const read = await checkExperimentReceipt(await bundle(find("no-neutral-pair")));
  assert.equal(read.result.wire.status, "blocked");
  assert.equal(metric(read, "gross-exposure").value, 0);
  assert.equal(metric(read, "name-concentration-HHI").value, null);
  assert.match(html(read), /Zero gross is not an active neutral strategy/);
  assert.match(html(read), /Unavailable/);
  read.result.wire.status = "passed";
  read.result.states.computation = "passed";
  await assert.rejects(() => checkExperimentReceipt(read), /outcome disagrees/);
});
test("partial and wholly omitted factor evidence stay distinct from measured zero", async () => {
  for (const name of ["missing-one-style", "style-not-supplied"]) {
    const read = await checkExperimentReceipt(await bundle(find(name)));
    assert.equal(metric(read, "factor-residual-style").value, null);
    assert.equal(metric(read, "known-partial-style").value, name === "missing-one-style" ? .25 : 0);
    assert.equal(read.result.wire.status, "inconclusive");
    assert.match(html(read), /Full factor exposure unavailable/);
  }
});
test("sub-display exact residual survives and cannot be promoted to a neutral pass", async () => {
  const original = await bundle(find("sub-display-residual"));
  const read = await checkExperimentReceipt(copy(original));
  assert.equal(metric(read, "factor-residual-style").value, -2.5e-13);
  // The shared recorded-metric formatter prints the full decimal, never 0 or a rounded value.
  assert.match(html(read), /<th scope="row">factor-residual-style<\/th><td><span>-0\.00000000000025 signed_loading_weight /);
  assert.match(html(read), /-1\/4000000000000/);
  original.result.wire.status = "passed";
  original.result.states.computation = "passed";
  await assert.rejects(() => checkExperimentReceipt(original), /outcome disagrees/);
});
test("identity mismatches refuse and retain reusable upload bundles when requested", async () => {
  const source = find("balanced-and-clipped", "capped");
  const original = await bundle(source);
  const bad = copy(original); bad.result.configurationDigest = "0".repeat(64);
  await assert.rejects(() => checkExperimentReceipt(bad), /identities do not match/);
  const receipt = copy(original); receipt.receipts[0].modelVersionId = "wrong-model";
  await assert.rejects(() => checkExperimentReceipt(receipt), /artifact receipts/);
  if (process.env.GEFI_EXPOSURE_EVIDENCE_DIR) {
    mkdirSync(process.env.GEFI_EXPOSURE_EVIDENCE_DIR, { recursive: true });
    for (const record of exported.records) {
      const result = await bundle(record);
      await checkExperimentReceipt(result);
      writeFileSync(join(process.env.GEFI_EXPOSURE_EVIDENCE_DIR, `${record.case}-${record.stage}.json`), JSON.stringify(result, null, 2) + "\n");
    }
  }
});
