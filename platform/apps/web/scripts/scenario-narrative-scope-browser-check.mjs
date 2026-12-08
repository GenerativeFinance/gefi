// Run through the existing Hono fixture and the built workspace reader.
// From platform/apps/web: pnpm --dir ../api exec tsx ../web/scripts/scenario-narrative-scope-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { scenarioLifecycleFixture } from "../../api/src/generative/scenario-lifecycle.fixture.ts";

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3278";
const fixture = await scenarioLifecycleFixture();
const records = new Map();
const registers = [["board", "Board"], ["specialist", "Specialist"]];

for (const [register] of registers) {
  const input = structuredClone(fixture.inputs[0]);
  input.context.configuration.register = register;
  const attempt = await fixture.call("attempts", input);
  assert.equal(attempt.status, 200);
  assert.equal(attempt.body.wire.status, "blocked");
  assert.equal(attempt.body.wire.reason, "language_generation_and_permitted_evaluation_unavailable");
  assert.equal(typeof attempt.body.draftId, "string");
  const filed = await fixture.call("drafts/" + attempt.body.draftId);
  assert.equal(filed.status, 200);
  assert.equal(filed.body.context.configuration.register, register);
  records.set(register, filed.body);
}
const history = await fixture.call("attempts?projectId=" + fixture.project);
assert.equal(history.status, 200);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [], methods = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/api/workspace/access", route => route.fulfill({
      json: { organizationId: fixture.tenant, userId: crypto.randomUUID(), roles: ["analyst"], projectIds: [fixture.project] },
    }));
    await page.route("**/api/control/v1/generative/**", route => {
      const request = route.request();
      methods.push(request.method());
      const path = new URL(request.url()).pathname;
      if (path.endsWith("/attempts")) return route.fulfill({ json: history.body });
      const record = [...records.values()].find(item => path.endsWith("/" + item.id));
      return record ? route.fulfill({ json: record }) : route.fulfill({ status: 403, json: { error: "source_not_authorized" } });
    });

    await page.goto(base + "/reports");
    await page.getByRole("link", { name: "Inspect retained scenario narratives" }).press("Enter");
    const reader = page.getByRole("region", { name: "Scenario narrative lifecycle" });
    await reader.getByLabel("Authorized project").selectOption(fixture.project);
    const views = [];
    for (const [register, audience] of registers) {
      const record = records.get(register), { comparisonId, comparisonManifestDigest } = record.context.configuration;
      await reader.getByLabel("Saved narrative UUID").fill(record.id);
      await reader.getByRole("button", { name: "Open retained narrative", exact: true }).press("Enter");
      const context = reader.locator('dl[aria-label="Audience and scenario"]');
      await context.getByText(audience, { exact: true }).waitFor();
      await context.getByText(comparisonId, { exact: true }).waitFor();
      await context.getByText(comparisonManifestDigest, { exact: true }).waitFor();
      await context.getByText("run-base · projection run run-baseline-v1", { exact: true }).waitFor();
      await context.getByText("run-adverse · projection run run-scenario-v1", { exact: true }).waitFor();
      await reader.getByText(record.digest, { exact: true }).waitFor();

      const warnings = reader.getByRole("region", { name: "Source-linked warnings" });
      const threshold = warnings.getByRole("listitem").filter({ hasText: /Threshold breached in the scenario/ }).first();
      await threshold.getByText(/Threshold breached in the scenario.*12 percent/).waitFor();
      await threshold.getByText(/Scenario projection · scenario-v1 · 2026-01-01 to 2026-12-31/).waitFor();
      await threshold.getByText("This source manifest explicitly declares publicSynthetic: true.", { exact: true }).waitFor();
      await threshold.getByText("Warning citation · threshold-cet1-floor", { exact: true }).press("Enter");
      const fact = record.draft.facts.find(row => row.id === "threshold-cet1-floor");
      await threshold.getByText(fact.receiptId, { exact: true }).waitFor();
      await threshold.getByText(fact.artifactDigest, { exact: true }).waitFor();
      await reader.getByRole("region", { name: "Retained narrative quantities" }).getByText("11.7 percent", { exact: true }).waitFor();

      assert.equal(await reader.getByRole("button", { name: "Regenerate narrative", exact: true }).isDisabled(), true);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 1, `${width}px ${register} viewport overflowed by ${overflow}px`);
      views.push({ register, comparisonManifestDigest, warningArtifactSha256: fact.artifactDigest, overflow });
    }
    assert.equal(views[0].comparisonManifestDigest, views[1].comparisonManifestDigest);
    assert.equal(views[0].warningArtifactSha256, views[1].warningArtifactSha256);
    assert.deepEqual([...new Set(methods)], ["GET"]);
    assert.deepEqual(errors, []);
    results.push({ width, views, readerMethods: ["GET"] });
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(JSON.stringify(results));
