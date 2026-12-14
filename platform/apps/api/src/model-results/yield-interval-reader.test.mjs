// Existing web-reader integration, collected by the normal API Vitest harness.
// All transport IDs, timestamps and permissions below concern a new synthetic
// serialization control. Nothing admits #729 or executes its forecaster.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, test } from "vitest";
import { DOMAIN_VERSION, bytesDigest, digest } from "@gefi/schemas/domain/common";
import { ManifestRepository, buildManifest } from "@gefi/schemas/domain/manifests";
import { admission, manifestBody } from "@gefi/schemas/domain/fixtures";
import { checkExperimentReceipt } from "../../../web/src/lib/m8/experiment-receipt.ts";
import { comparisonIssue } from "../../../web/src/lib/m8/experiment-comparison.ts";
import { discoverRegisteredStudies } from "../../../../ci/registered-studies.mts";

const platform = new URL("../../../../", import.meta.url);
const bytes = readFileSync(new URL("evaluation/fixtures/gfm04-interval-reader-v1.json", platform));
const fixture = JSON.parse(bytes);
let exported;
beforeAll(() => {
  exported = JSON.parse(execFileSync(process.env.TEST_YIELD_READER_PYTHON ?? "python3", [
    "-B", new URL("evaluation/gfm04_interval_reader_fixture.py", platform).pathname,
  ], { encoding: "utf8", timeout: 15000 }));
});
const sha = value => createHash("sha256").update(value).digest("hex");
const copy = value => JSON.parse(JSON.stringify(value));
const metric = (record, id) => record.result.metrics.find(m => m.id === id);

async function bundle() {
  const manifest = await buildManifest({ ...manifestBody,
    modelDefinitionId: "model-yield-curve-forecaster", modelVersionId: "yield-curve-reader-fixture-v1",
    sourceRevision: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    sourceDigest: sha(bytes), environmentDigest: await digest("fixture-runtime", { python: exported.python, node: process.version }),
    engine: { id: "authored-interval-reader-fixture", sha256: sha(bytes), bytes: bytes.length, mediaType: "application/json" },
    numericalSemanticsId: "yield-interval-reader-fixture-v1", datasets: [],
    parameters: { scope: fixture.scope, tenorsMonths: fixture.tenorsMonths, horizonsMonths: fixture.horizonsMonths,
      cells: fixture.cells, predictiveBandMeaning: fixture.intervalMeaning, coverageRule: fixture.coverageRule,
      missingOriginalFields: exported.acceptedAudit.missingFields },
    ceilings: { ...manifestBody.ceilings, artifactBytes: 1048576 },
  });
  const runs = new ManifestRepository();
  await runs.admit(admission, manifest);
  const attempt = runs.attempt(admission, { id: "yield-reader-fixture-attempt", runId: "yield-reader-fixture-run",
    manifestId: manifest.manifestId, parentAttemptId: null, createdAt: exported.startedAt });
  const artifactBytes = Buffer.from(JSON.stringify(exported));
  const receipt = await runs.recordOutput(admission, { id: "yield-reader-fixture-receipt", scope: manifest.body.scope,
    runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId, modelVersionId: manifest.body.modelVersionId,
    createdAt: exported.completedAt, artifact: { id: "yield-reader-fixture-report", sha256: sha(artifactBytes),
      bytes: artifactBytes.length, mediaType: "application/json" },
  }, artifactBytes);
  const plan = { schemaVersion: DOMAIN_VERSION, id: "GF-M04-INTERVAL-READER", version: "v1", scope: manifest.body.scope,
    manifestId: manifest.manifestId, criteria: fixture.criteria, requiredArtifactRoles: ["reader-fixture-report"], requiredSuite: false };
  const result = { schemaVersion: DOMAIN_VERSION, id: "yield-reader-fixture-result", experimentId: plan.id, experimentVersion: plan.version,
    scope: manifest.body.scope, manifestId: manifest.manifestId, attemptId: attempt.id, parentAttemptId: null,
    wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, sourceRevision: manifest.body.sourceRevision, status: "passed" },
    environmentDigest: manifest.body.environmentDigest, dataVersions: [],
    configurationDigest: await digest("configuration", manifest.body.parameters), criteriaDigest: await digest("criteria", plan.criteria),
    metrics: exported.metrics, artifacts: [{ role: "reader-fixture-report", receiptId: receipt.id }], suite: null, processExitCode: 0,
    startedAt: exported.startedAt, completedAt: exported.completedAt,
    states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
    limitations: ["Authored synthetic reader control only: no forecast accuracy, empirical result, source authorization, durable adoption or model activation.",
      "Predictive-band80 intervals are supplied forecast bands in each stated rate unit, not confidence intervals for coverage.",
      "Observed-coverage80 is a proportion of nonmissing fixture targets; its uncertainty interval is unmeasured/null.",
      "tenor120m-horizon3m has no observed targets: coverage null, denominator null, sample-size 0 and missing-targets 2.",
      "Three-month fixture cells do not come from the one-month #729 experiment; no second-horizon model evidence exists."],
  };
  return { manifest, plan, result, attempt, receipts: [receipt] };
}

test("three tenors and two horizons retain distinct coverage, sample counts and missing targets through the actual reader", async () => {
  const record = await checkExperimentReceipt(copy(await bundle()));
  assert.deepEqual(record.result.metrics, exported.metrics);
  for (const [key, coverage, n, missing] of [
    ["tenor12m-horizon1m", .75, 4, 1], ["tenor60m-horizon1m", .6, 5, 1], ["tenor120m-horizon1m", .5, 2, 1],
    ["tenor12m-horizon3m", 1, 3, 2], ["tenor60m-horizon3m", 1, 1, 2], ["tenor120m-horizon3m", null, 0, 2],
  ]) {
    assert.deepEqual(metric(record, `observed-coverage80-${key}`), {
      id: `observed-coverage80-${key}`, value: coverage, unit: "proportion", denominator: n || null, interval: null,
    });
    assert.equal(metric(record, `sample-size-${key}`).value, n);
    assert.equal(metric(record, `missing-targets-${key}`).value, missing);
  }
});

test("negative, zero-width and mixed-unit predictive bands are not pooled or converted", async () => {
  const record = await checkExperimentReceipt(copy(await bundle()));
  for (const [key, unit, value, interval] of [
    ["tenor12m-horizon1m", "basis points", -30, [-40, -20]],
    ["tenor60m-horizon1m", "percent", .25, [0, .5]],
    ["tenor120m-horizon1m", "basis points", 0, [0, 0]],
    ["tenor60m-horizon3m", "percent", -.125, [-.25, 0]],
  ]) {
    assert.deepEqual(metric(record, `predictive-band80-${key}`), {
      id: `predictive-band80-${key}`, unit, value, interval, denominator: null,
    });
  }
  assert.equal(metric(record, "observed-coverage80-tenor120m-horizon3m").value, null);
  assert.equal(metric(record, "predictive-band80-tenor120m-horizon3m").value, 0);
});

test("all-missing sample size uses a separate zero count because shared metric denominators must be positive or null", async () => {
  const good = await bundle();
  assert.equal(metric(good, "sample-size-tenor120m-horizon3m").value, 0);
  const bad = copy(good);
  metric(bad, "observed-coverage80-tenor120m-horizon3m").denominator = 0;
  await assert.rejects(checkExperimentReceipt(bad));
});

test("duplicate tenor/horizon metric identities, reversed bands and absent units are refused", async () => {
  for (const mutate of [
    b => { b.result.metrics.push(copy(b.result.metrics[1])); },
    b => { metric(b, "predictive-band80-tenor12m-horizon1m").interval = [-20, -40]; },
    b => { delete metric(b, "predictive-band80-tenor60m-horizon1m").unit; },
  ]) {
    const bad = copy(await bundle()); mutate(bad);
    await assert.rejects(checkExperimentReceipt(bad));
  }
});

test("existing comparison reader refuses a shared metric with different units", async () => {
  const left = await checkExperimentReceipt(await bundle()), raw = copy(await bundle());
  raw.result.id = "second-fixture-result";
  raw.attempt.id = "second-fixture-attempt"; raw.result.attemptId = raw.attempt.id;
  raw.receipts[0].attemptId = raw.attempt.id;
  metric(raw, "predictive-band80-tenor60m-horizon1m").unit = "basis points";
  const right = await checkExperimentReceipt(raw);
  assert.equal(comparisonIssue(left, right), "A shared metric uses different units.");
});

test("missing receipts, wrong model/result provenance and contradictory outcome cannot silently read as this fixture", async () => {
  for (const mutate of [
    b => { b.receipts = []; },
    b => { b.receipts[0].modelVersionId = "another-version"; },
    b => { b.result.environmentDigest = "0".repeat(64); },
    b => { b.result.wire.status = "inconclusive"; b.result.states.computation = "inconclusive"; },
  ]) {
    const bad = copy(await bundle()); mutate(bad);
    await assert.rejects(checkExperimentReceipt(bad));
  }
});

test("accepted #729 shared contract remains aggregate and one-horizon; its original outcome is preserved", () => {
  const root = platform.pathname;
  const found = discoverRegisteredStudies({ protocols: join(root, "evaluation/protocols"), results: join(root, "evaluation/results") })
    .studies.find(s => s.experimentId === "GF-M04-JS");
  assert.equal(found.outcome.recordedStatus, "passed");
  assert.equal(found.admission, "not_admitted");
  assert.deepEqual(exported.acceptedAudit.sharedContractMetricIds, ["curve-domain-violations", "joint-energy-difference"]);
  assert.equal(exported.acceptedAudit.newForecastScores, 0);
  assert.ok(exported.acceptedAudit.cells.filter(c => c.horizonMonths === 3).every(c => c.recordedSummary === null));
});

test("retains a full inspectable fixture bundle and exact source/metric identities without mutating the inputs", async () => {
  const raw = await bundle(), before = copy(raw);
  const record = await checkExperimentReceipt(copy(raw));
  assert.deepEqual(raw, before);
  assert.ok(Buffer.byteLength(JSON.stringify(record)) < 1048576);
  const dir = process.env.TEST_YIELD_READER_EVIDENCE_DIR;
  if (dir) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "reader-bundle.json"), JSON.stringify(record, null, 2)+"\n", { flag: "wx" });
    writeFileSync(join(dir, "fixture-export.json"), JSON.stringify(exported, null, 2)+"\n", { flag: "wx" });
    const paths = ["evaluation/fixtures/gfm04-interval-reader-v1.json", "evaluation/gfm04_interval_reader_fixture.py",
      "evaluation/tests/test_gfm04_interval_reader_fixture.py", "apps/api/src/model-results/yield-interval-reader.test.mjs"];
    writeFileSync(join(dir, "validation-source.json"), JSON.stringify({ sourceRevision: record.result.wire.sourceRevision,
      node: process.version, sources: paths.map(path => ({ path, sha256: sha(readFileSync(new URL(path, platform))) })),
    }, null, 2)+"\n", { flag: "wx" });
  }
});
