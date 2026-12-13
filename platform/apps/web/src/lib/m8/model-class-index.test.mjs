import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MODEL_CLASSES, modelClassIndex, unclassified } from "./model-class-index.ts";

const evidence = JSON.parse(readFileSync(new URL("./evaluation-evidence.json", import.meta.url), "utf8"));
const index = modelClassIndex(evidence);
const byId = Object.fromEntries(index.classes.map((c) => [c.id, c]));

test("every recorded study is classified exactly once", () => {
  assert.equal(index.state, "available");
  assert.deepEqual(unclassified(evidence), []);
  const listed = index.classes.flatMap((c) => c.studies.map((s) => s.experimentId));
  const recorded = [evidence.runway.experiment.experimentId, evidence.generator.experimentId, ...evidence.supplemental.map((s) => s.experimentId)];
  assert.deepEqual([...listed].sort(), [...recorded].sort());
  assert.equal(new Set(listed).size, listed.length);
  assert.deepEqual(index.classes.map((c) => c.id), MODEL_CLASSES.map((c) => c.id));
});

test("statuses are copied, including the failed forecast study", () => {
  const forecast = byId.predictive_evaluation.studies.find((s) => s.experimentId === "GF-M49-FA");
  assert.equal(forecast.status, evidence.supplemental.find((s) => s.experimentId === "GF-M49-FA").status);
  assert.equal(forecast.status, "failed");
  assert.equal(byId.financial_reconciliation.studies.map((s) => s.experimentId).join(","), "GF-M38,GF-M50-SC");
  assert.equal(byId.generative_diagnostics.studies[0].experimentId, "ENG-28");
});

test("result links point at the evidence page sections and protocols carry their identity", () => {
  const all = index.classes.flatMap((c) => c.studies);
  assert.deepEqual(all.map((s) => s.resultHref).sort(), [
    "/evaluation/evidence#eng28-heading", "/evaluation/evidence#gf-m49-fa-heading",
    "/evaluation/evidence#gf-m50-sc-heading", "/evaluation/evidence#m38-heading"]);
  for (const s of all) assert.match(s.protocol, /(sha256|commit) [0-9a-f]{12}$/, s.experimentId);
});

test("each study links its protocol file at the recorded commit, which exists with the recorded SHA-256", async () => {
  const { createHash } = await import("node:crypto");
  const root = new URL("../../../../../../", import.meta.url);
  const recorded = Object.fromEntries([evidence.runway.experiment, evidence.generator, ...evidence.supplemental]
    .map((s) => [s.experimentId, Object.values(s.source).find((f) => /^platform\/evaluation\/(gfm_)?protocols\//.test(f.path))]));
  const commits = Object.fromEntries([evidence.generator, ...evidence.supplemental].map((s) => [s.experimentId, s.protocolCommit]));
  for (const s of index.classes.flatMap((c) => c.studies)) {
    const pinned = recorded[s.experimentId];
    // Frozen at the recorded protocol commit where one exists (GF-M38 records only a SHA-256).
    assert.equal(s.protocolHref, `https://github.com/GenerativeFinance/gefi/blob/${commits[s.experimentId] ?? "main"}/${pinned.path}`);
    assert.equal(s.protocolFile, pinned.path.replace(/^platform\//, ""));
    const bytes = readFileSync(new URL(pinned.path, root));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), pinned.sha256, s.experimentId);
  }
});

test("strategy backtesting is empty on main and names, but does not link, the open PRs", () => {
  const backtest = byId.strategy_backtesting;
  assert.equal(backtest.studies.length, 0);
  assert.match(backtest.emptyNote, /#949 \(GF-M67\) and #927 \(GF-M68\); they are not linked until they merge/);
});

test("a malformed extract makes the whole index unavailable, never partial", () => {
  for (const broken of [null, {}, { ...evidence, schema: "v0" }, { ...evidence, supplemental: [{ experimentId: "X" }] },
    { ...evidence, generator: { ...evidence.generator, protocolCommit: "not-a-digest" } },
    { ...evidence, generator: { ...evidence.generator, source: { results: evidence.generator.source.generatorFinal } } }]) {
    const result = modelClassIndex(broken);
    assert.equal(result.state, "unavailable");
    assert.equal("classes" in result, false);
  }
});

test("a newly added study is reported as unclassified rather than dropped silently", () => {
  const extra = { ...evidence, supplemental: [...evidence.supplemental, { ...evidence.supplemental[0], experimentId: "GF-M99-NEW", protocolId: "gfm99-new" }] };
  assert.deepEqual(unclassified(extra), ["gfm99-new"]);
});
