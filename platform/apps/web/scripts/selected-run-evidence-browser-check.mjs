import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { buildManifest } from "@gefi/schemas/domain/manifests";
import { canonical } from "@gefi/schemas/domain/common";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://localhost:3236";
const fixture = (name) => readFileSync(new URL(`fixtures/cash-receipt/${name}.json`, import.meta.url));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const original = {
  ...JSON.parse(fixture("baseline-run")), evidenceId: "9ac9a76b-e897-48f2-8fe1-c810d20e6f01",
};
const projectId = original.input.projectId;
const scope = original.receipt.scope;

// Keep the retained inputs intact. The simulated readback is a separate fixture
// built from the alternate synthetic output, with its own manifest and bytes.
const originalBytes = fixture("baseline-artifact");
const alternate = JSON.parse(fixture("alternate-run"));
const simulatedManifest = await buildManifest({ ...alternate.manifest.body, scope, requestedAssurance: "simulation" });
const simulatedBytes = Buffer.from(canonical({
  ...JSON.parse(fixture("alternate-artifact")), scope, manifestId: simulatedManifest.manifestId,
}));
const simulatedArtifact = { ...alternate.receipt.artifact, sha256: sha(simulatedBytes), bytes: simulatedBytes.length };
const simulated = {
  ...alternate, evidenceId: "9ac9a76b-e897-48f2-8fe1-c810d20e6f02", input: { ...alternate.input, projectId }, manifest: simulatedManifest,
  attempt: { ...alternate.attempt, manifestId: simulatedManifest.manifestId },
  receipt: { ...alternate.receipt, scope, manifestId: simulatedManifest.manifestId, artifact: simulatedArtifact },
  artifact: simulatedArtifact,
};
assert.equal(sha(originalBytes), original.receipt.artifact.sha256);
assert.equal(originalBytes.length, original.receipt.artifact.bytes);
const fixtures = [{ run: original, bytes: originalBytes }, { run: simulated, bytes: simulatedBytes }];
const snapshot = { modelVersion: 1, snapshotDigest: "1".repeat(64), snapshotArtifactId: "fixture", inputDigest: "2".repeat(64) };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
page.setDefaultTimeout(8_000);
const errors = [];
page.on("pageerror", (error) => errors.push(String(error)));
let mode = "current";
let hold;
await page.route("**/api/control/v1/**", async (route) => {
  const url = new URL(route.request().url());
  const path = url.pathname.replace("/api/control", "");
  assert.equal(route.request().method(), "GET", "inspecting evidence must remain read-only");
  const send = (json, status = 200) => route.fulfill({ json, status });
  if (path === "/v1/financial/cash-projects") return send({ projectIds: [projectId] });
  if (path.endsWith("/model-registry")) return send({ versions: [], definitions: [] });
  if (path.endsWith("/contexts")) return send({ contexts: [] });
  if (path.endsWith("/cash-runs")) return send({ runs: fixtures.map(({ run }) => ({
    runId: run.runId, modelId: run.input.modelId, scenarioId: run.input.scenarioId, status: run.wire.status,
  })) });
  for (const { run, bytes } of fixtures) {
    const ref = `/v1/financial/cash-runs/${run.runId}`;
    if (path === ref) return send({ ...run, artifact: run.receipt.artifact, revision: {
      status: mode === "stale" ? "stale" : "current", used: snapshot,
      current: mode === "stale" ? { ...snapshot, modelVersion: 2 } : snapshot,
      changedAssumptions: null, recalculation: null,
    } });
    if (path === `${ref}/artifact`) return route.fulfill({ contentType: "application/json", body: bytes });
    if (path === `${ref}/reviews`) return send({ reviews: [] });
    if (path.endsWith(`/receipts/${run.receipt.id}`)) return send(run.receipt);
    if (path.endsWith(`/evidence/${run.evidenceId}`)) {
      if (mode === "missing") return send({ error: "not_found" }, 404);
      if (mode === "malformed") return send({ id: run.evidenceId });
      if (hold && run === original) {
        const pending = hold;
        pending.started();
        await pending.wait;
        if (route.request().failure()) return;
      }
      return send({
        id: run.evidenceId, scope, manifestId: run.manifest.manifestId, attemptId: run.attempt.id,
        wire: run.wire, dataVersions: [], states: run.assurance,
        artifacts: [{ role: mode === "mismatch" ? "diagnostic" : "cash_result", receiptId: run.receipt.id }],
      });
    }
  }
  return send({ error: "not_found" }, 404);
});

const panel = page.getByTestId("privacy-panel");
const supporting = panel.getByTestId("supporting-evidence");
const outcomes = supporting.getByTestId("supporting-outcomes");
const inspect = panel.getByRole("button", { name: "Inspect supporting evidence" });
const open = async (run) => {
  await page.getByRole("button", { name: new RegExp(`^Open run ${run.runId}`) }).click();
  await panel.getByTestId("privacy-applies").getByText(`Artifact ${run.receipt.artifact.id}`, { exact: true }).waitFor();
};
const heading = (name) => supporting.getByRole("heading", { name, exact: true }).waitFor();
try {
  for (const width of [1440, 1024, 390]) {
    mode = "current";
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}/reviews/cash`);
    const project = page.getByLabel("Authorized project");
    await project.locator("option", { hasText: projectId }).waitFor({ state: "attached" });
    await project.selectOption(projectId);
    await open(original);
    await inspect.press("Enter");
    await heading("Supporting evidence matches this result");
    assert.equal(await supporting.getByText(/^Matches · /).count(), 4);
    assert.match(await outcomes.textContent(), /computation passed,\s*proof not run,\s*privacy not run,\s*review unreviewed/);
    assert.ok(await supporting.evaluate((node) => node === document.activeElement));
    await panel.getByTestId("privacy-recipients").getByText("Who has access to the export?", { exact: true }).waitFor();
    assert.match(await panel.getByTestId("privacy-location").textContent(), /Unknown .* processing location or region/);

    for (const [condition, title, detail] of [
      ["missing", "Supporting evidence unavailable", /when a record does not exist/],
      ["malformed", "Supporting evidence unavailable", /malformed or incomplete evidence/],
      ["mismatch", "Supporting evidence does not match this result", /returned outcomes were withheld/],
    ]) {
      mode = condition;
      await inspect.click();
      await heading(title);
      await supporting.getByText(detail).waitFor();
      assert.equal(await outcomes.count(), 0);
    }

    mode = "stale";
    await open(original);
    assert.equal(await supporting.count(), 0);
    await inspect.click();
    await heading("Supporting evidence matches this historical result");
    assert.match(await outcomes.textContent(), /model revision is stale/);
    await supporting.getByRole("button", { name: "Close evidence and return to the answers" }).press("Enter");
    assert.ok(await inspect.evaluate((node) => node === document.activeElement));

    mode = "current";
    const requested = Promise.withResolvers();
    const delayed = Promise.withResolvers();
    hold = { started: requested.resolve, wait: delayed.promise };
    await inspect.click();
    await requested.promise;
    const cancelled = page.waitForEvent("requestfailed", { predicate: (r) => r.url().endsWith(original.evidenceId) });
    await open(simulated);
    await cancelled;
    delayed.resolve();
    hold = undefined;
    assert.equal(await supporting.count(), 0);
    assert.match(await panel.getByTestId("privacy-protections").textContent(), /Simulation requested/);
    await inspect.click();
    await heading("Simulated assurance context");
    assert.equal(await outcomes.count(), 0);
    assert.ok(await supporting.getByText(simulated.runId, { exact: true }).isVisible());
    assert.equal(await supporting.getByText(original.runId, { exact: true }).count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    console.log(`PASS ${width}px: current, missing, malformed, mismatched, stale, simulated and in-flight run switch; keyboard focus and reflow`);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
