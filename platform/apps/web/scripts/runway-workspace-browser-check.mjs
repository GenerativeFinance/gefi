// Run against the built workspace and a disposable authorized #726 fixture project.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { fixture, scope, sha, versionId } from "./fixtures/gfm38-workspace-runway.mjs";

const base = process.env.WEB_TEST_URL;
const evidence = process.env.TEST_RUNWAY_EVIDENCE;
if (!base || !evidence) throw new Error("WEB_TEST_URL and TEST_RUNWAY_EVIDENCE are required");
const token = process.env.TEST_RUNWAY_BEARER ?? "Bearer gho_runwayFixture";
const stored = JSON.parse(readFileSync(evidence, "utf8")).receipt;
const historicalBytes = readFileSync(evidence + ".artifact.json");
const url = new URL("/workspace/models", base);
url.searchParams.set("project", scope.projectId);
url.searchParams.set("version", versionId);
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];
try {
  for (const width of [1440, 1024, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 960 } });
    await context.route(/\/api\/(workspace\/access|control\/)/, route => route.continue({
      headers: { ...route.request().headers(), authorization: token },
    }));
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const snapshot = page.getByTestId("runway-result");
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    const request = page.getByRole("textbox", { name: "Run request JSON" });
    const button = page.getByRole("button", { name: "Run runway projection" });
    async function submit(name) {
      await request.fill(JSON.stringify(fixture(name).request));
      await button.focus();
      await page.keyboard.press("Enter");
    }

    await page.goto(url.href);
    await page.getByText("Alert delivery unavailable", { exact: false }).waitFor();
    await submit("delayed");
    await snapshot.getByText("New run result", { exact: true }).waitFor();
    await snapshot.getByRole("row", { name: /2026-01-01.*1,000\.00 USD.*0\.00 USD.*460\.00 USD.*540\.00 USD/ }).waitFor();
    await snapshot.getByText("2026-03-31", { exact: true }).first().waitFor();
    await snapshot.getByText("Dated cash postings", { exact: true }).click();
    await snapshot.getByRole("row", { name: /2026-02-15.*100\.00 USD/ }).waitFor();
    const currentOverflow = await overflow();
    const receiptLink = page.getByRole("link", { name: "Reopen this exact receipt" });
    const currentId = new URL(await receiptLink.getAttribute("href"), base).searchParams.get("runwayReceipt");
    assert.notEqual(currentId, stored.id);
    await receiptLink.click();
    await snapshot.getByText("Reopened historical result").waitFor();
    await snapshot.getByText(currentId, { exact: true }).waitFor();
    const historicalOverflow = await overflow();

    if (width === 390) {
      const history = new URL(url);
      history.searchParams.set("runwayReceipt", stored.id);
      await page.goto(history.href);
      await snapshot.getByText(stored.runId, { exact: true }).waitFor();
      await snapshot.getByText(stored.artifact.sha256, { exact: true }).waitFor();
      const content = await context.request.get(new URL(
        `/api/control/v1/projects/${scope.projectId}/receipts/${stored.id}/artifact`, base,
      ).href, { headers: { Authorization: token } });
      assert.equal(content.status(), 200);
      assert.deepEqual(await content.body(), historicalBytes);
      assert.equal(sha(historicalBytes), stored.artifact.sha256);
      await page.goto(url.href);
      await submit("zeroBurn");
      await snapshot.getByText("No current net burn. Uses base recurring inputs.", { exact: false }).waitFor();
      assert.equal(await snapshot.getByText("Not reached within the horizon", { exact: true }).count(), 2);
      await submit("firstExactZero");
      await snapshot.getByText("2026-01-31", { exact: true }).first().waitFor();
      await snapshot.getByText("2026-02-28", { exact: true }).first().waitFor();
      await submit("staleAllowed");
      await snapshot.getByText(/Stale at projection start.*31 days old/).waitFor();
      const warnings = page.getByTestId("runway-warnings").getByText("stale_source_observation", { exact: true });
      await warnings.waitFor();
      await receiptLink.click();
      await snapshot.getByText("Reopened historical result").waitFor();
      await warnings.waitFor(); // the stored receipt keeps the warning
      await page.goto(url.href);
      await submit("staleBlocked");
      await page.getByText("Run refused because the supplied source observation is stale.", { exact: true }).waitFor();
      assert.equal(await snapshot.count(), 0);
      await page.getByText("STALE_INPUT", { exact: true }).waitFor();
    }
    assert.deepEqual(errors, []);
    const documentOverflow = Math.max(currentOverflow, historicalOverflow, await overflow());
    assert.ok(documentOverflow <= 0, `document overflow at ${width}: ${documentOverflow}`);
    results.push({ width, currentId, previousReceipt: stored.id, historicalSha256: stored.artifact.sha256,
      documentOverflow, pageErrors: errors.length, edgeCases: width === 390 });
    await context.close();
  }
} finally {
  await browser.close();
}
const observed = JSON.stringify(results, null, 2) + "\n";
if (process.env.WEB_TEST_EVIDENCE) {
  mkdirSync(process.env.WEB_TEST_EVIDENCE, { recursive: true });
  writeFileSync(join(process.env.WEB_TEST_EVIDENCE, "runway-workspace.json"), observed);
}
process.stdout.write(observed);
