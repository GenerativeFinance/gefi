import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://localhost:3000";
const fixtures = JSON.parse(
  readFileSync(
    new URL("fixtures/experiment-receipt-comparison.json", import.meta.url),
    "utf8",
  ),
);
const evaluation = JSON.parse(readFileSync(new URL("../src/lib/m8/evaluation-evidence.json", import.meta.url), "utf8"));
// #2313: the stored history of one experiment, answered by this check in place of the service.
const historyScope = { tenantId: "org-1", projectId: "PRJ-014" }, stored = "2026-12-29T01:00:00.000Z";
const historyResult = (name, extra = {}) => {
  const { status = "failed", ...rest } = extra;
  return { ...fixtures.baseline.result, id: `result-${name}`, experimentId: "exp-1", experimentVersion: "v1", scope: historyScope,
    wire: { schemaVersion: "gefi.contracts.v1", runId: `run-${name}`, status, reason: `fixture_${status}`, sourceRevision: "b".repeat(40) },
    attemptId: `attempt-${name}`, parentAttemptId: null, suite: null, artifacts: [], processExitCode: 0, startedAt: stored, completedAt: stored,
    metrics: [{ id: "error", value: 2, unit: "EUR", denominator: 10, interval: null }],
    states: { computation: status, proof: "not_run", privacy: "not_run", review: "unreviewed" }, limitations: ["Synthetic fixture."], ...rest };
};
const newest = [historyResult("same", { metrics: [{ id: "error", value: 1.7, unit: "EUR", denominator: 10, interval: null }] }),
  historyResult("version", { experimentVersion: "v2" }), historyResult("label", { criteriaDigest: "f".repeat(64) }),
  historyResult("currency", { metrics: [{ id: "error", value: 1, unit: "USD", denominator: 10, interval: null }] }),
  historyResult("horizon", { configurationDigest: "f".repeat(64) }), historyResult("blocked", { status: "blocked", metrics: [] }),
  historyResult("unsettled", { status: "inconclusive", metrics: [{ id: "error", value: null, unit: "EUR", denominator: 10, interval: null }] })];
const opened = historyResult("opened"), oldest = historyResult("oldest");

/** Answers the three reads. `mode.closed` ends the reader's access, and `mode.forged` puts another project's row in the list. */
async function answerHistory(page, mode) {
  await page.route("**/api/control/**", async (route) => {
    const url = new URL(route.request().url()), path = url.pathname.replace("/api/control/v1/projects", "");
    assert.equal(route.request().method(), "GET");
    const json = (body, status = 200) => route.fulfill({ status, json: body }).catch(() => {});
    if (path === "") return json({ organizationId: "org-1", projectIds: ["PRJ-014"] });
    if (mode.closed) return json({ error: "not_found" }, 404);
    const byId = [...newest, opened, oldest].find((row) => path === `/PRJ-014/evidence/${row.id}`);
    if (byId) return json(byId);
    if (path !== "/PRJ-014/experiments/exp-1") return json({ error: "not_found" }, 404);
    if (mode.hold) await mode.hold;
    if (url.searchParams.get("after")) return json({ results: [oldest], next: null });
    const rows = [...newest, opened];
    if (mode.forged) rows[0] = { ...rows[0], scope: { ...historyScope, projectId: "PRJ-001" } };
    return json({ results: rows, next: opened.id });
  });
}

async function checkHistory(browser, width, zoom = 1) {
  const page = await browser.newPage({ viewport: { width: Math.round(width / zoom), height: Math.round(900 / zoom) } });
  const errors = [], mode = {}, view = page.getByTestId("experiment-history"), section = page.locator("#experiment-history");
  page.on("pageerror", (error) => errors.push(error.message));
  await answerHistory(page, mode);
  const link = (id) => `${base}/evidence/experiment?project=PRJ-014&result=${id}`;
  await page.goto(link("result-opened"));
  await view.waitFor();
  const names = () => view.getByRole("table").first().locator("tbody th").allInnerTexts();
  assert.deepEqual(await names(), [...newest, opened].map((row) => row.attemptId));
  assert.match(await view.innerText(), /Older ones exist/);
  assert.doesNotMatch(await section.innerText(), /\bbest\b/i);
  // The offline receipt reader is still below it.
  assert.ok(await page.getByRole("button", { name: "Inspect evidence" }).isVisible());
  const comparison = page.getByTestId("history-comparison");
  const choose = async (name) => {
    const button = view.getByRole("button", { name: `Compare attempt attempt-${name} with the opened one` });
    await button.focus();
    await page.keyboard.press("Enter");
    await comparison.getByRole("heading", { name: `Opened attempt and attempt-${name}` }).waitFor();
    assert.match(await page.evaluate(() => document.activeElement?.textContent ?? ""), new RegExp(`attempt-${name}`));
  };
  await choose("same");
  assert.deepEqual(await comparison.locator("tbody tr").allInnerTexts(), ["error (EUR, n=10)\t2\t1.7\t-0.3"]);
  for (const [name, reason] of [["version", /versions differ/], ["label", /although the version has the same name/], ["currency", /different units/],
    ["horizon", /Currency, horizon/], ["blocked", /no measurements/], ["unsettled", /no value/]]) {
    await choose(name);
    assert.match(await comparison.innerText(), reason);
    assert.equal(await comparison.getByRole("table").count(), 0, `${name}: a difference is shown`);
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${width}: the page scrolls sideways`);
  if (process.env.WEB_TEST_EVIDENCE) await page.screenshot({ path: `${process.env.WEB_TEST_EVIDENCE}/experiment-history-${width}-${zoom}.png`, fullPage: false });
  const older = view.getByRole("button", { name: "Show older results" });
  await older.focus();
  await page.keyboard.press("Enter");
  await view.getByText("All 9 stored results are listed, newest first.").waitFor();
  assert.equal((await names()).at(-1), "attempt-oldest");
  // A row opens its own attempt.
  await view.getByRole("link", { name: "Open attempt attempt-oldest" }).click();
  await page.getByTestId("opened-result").getByText("run-oldest").waitFor();
  assert.equal(new URL(page.url()).searchParams.get("result"), "result-oldest");
  // Access ends while the page waits for the list, and while the tab is in the background.
  let release;
  mode.hold = new Promise((resolve) => { release = resolve; });
  await page.goto(link("result-opened"));
  await section.getByText("Loading the experiment history…").waitFor();
  assert.equal(await view.count(), 0);
  mode.closed = true;
  release();
  mode.hold = null;
  await page.reload();
  await section.getByText("Not found or not shared with you.").waitFor();
  mode.closed = false;
  await page.goto(link("result-opened"));
  await view.waitFor();
  mode.closed = true;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await section.getByText("Not found or not shared with you.").waitFor();
  assert.equal(await view.count(), 0);
  mode.closed = false;
  mode.forged = true;
  await page.goto(link("result-opened"));
  await section.getByText("history_identity_mismatch").waitFor();
  assert.equal(await view.count(), 0);
  await page.goto(`${base}/evidence/experiment?project=PRJ-014`);
  await section.getByRole("alert").waitFor();
  assert.deepEqual(errors, []);
  await page.close();
}

const metricCases = [
  ["GF-M50-SC", "stress-exercised", "94.6% of deals · n=240"],
  ["GF-M50-SC", "completeness", "0 model and stress calls · n=720"],
  ["GF-M49-FA", "memory", "379,404,288 bytes · population not supplied"],
];
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    const apiRequests = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/control"))
        apiRequests.push(request.url());
    });
    await page.goto(base + "/evidence");
    await page
      .getByRole("link", { name: "Inspect experiment evidence" })
      .click();
    const example = page.getByRole("button", {
      name: "Open the shared synthetic example",
    });
    const inspect = page.getByRole("button", { name: "Inspect evidence" });
    const baseline = page.getByRole("region", {
      name: "Baseline receipt",
      exact: true,
    });
    const comparison = page.getByRole("region", {
      name: "Comparison receipt",
      exact: true,
    });
    const metrics = page.getByRole("region", {
      name: "Comparable recorded metrics",
    });
    await inspect.focus();
    await page.keyboard.press("Tab");
    assert.ok(
      await example.evaluate((element) => document.activeElement === element),
    );
    await page.keyboard.press("Enter");
    await baseline
      .getByRole("heading", { name: "Baseline receipt · not run" })
      .waitFor();
    await baseline
      .getByText("No execution measurements are recorded.")
      .waitFor();
    async function setBundle(label, record) {
      await page.getByLabel(label, { exact: true }).setInputFiles({
        name: "receipt.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(record)),
      });
    }
    const selection = "Comparison evidence bundle (optional)";
    await setBundle("Baseline evidence bundle", fixtures.baseline);
    assert.equal(await baseline.count(), 0);
    await setBundle(selection, fixtures.comparison);
    await inspect.click();
    await baseline
      .getByRole("heading", { name: "Baseline receipt · passed" })
      .waitFor();
    await comparison
      .getByRole("heading", { name: "Comparison receipt · failed" })
      .waitFor();
    const comparisonPanel = page.getByRole("region", { name: "Experiment comparison", exact: true });
    await comparisonPanel.getByText(/benchmark baseline and evaluation window are not specified/).waitFor();
    await comparisonPanel.getByText("Recorded observations by attempt", { exact: true }).waitFor();
    await comparisonPanel.getByRole("link", { name: "Open baseline run baseline-run · passed" }).press("Enter");
    await page.waitForURL("**#baseline-receipt");
    await page.locator("#baseline-receipt:focus").waitFor();
    await comparisonPanel.getByRole("link", { name: "Open comparison run changed-run · failed" }).press("Enter");
    await page.waitForURL("**#comparison-receipt");
    await page.locator("#comparison-receipt:focus").waitFor();
    await comparison.getByText("13 to 17", { exact: true }).waitFor();
    assert.match(
      await metrics.getByRole("row", { name: /latency/ }).innerText(),
      /5 ms · n=10\s+15 ms · n=10/,
    );
    await page
      .getByText("Configuration changed · Data versions data-v1 → data-v2")
      .waitFor();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await metrics.focus();
    assert.ok(
      await metrics.evaluate((element) => document.activeElement === element),
    );
    if (process.env.WEB_SCREENSHOT_DIR && width !== 1024)
      await page.screenshot({
        path:
          process.env.WEB_SCREENSHOT_DIR +
          "/experiment-receipt-" +
          width +
          ".png",
      });
    if (width === 390) {
      await setBundle(selection, fixtures.foreign);
      await inspect.click();
      await page
        .getByRole("status")
        .getByText(/different recorded projects/)
        .waitFor();
      assert.equal(await metrics.count(), 0);
      await comparisonPanel.getByRole("link", { name: "Open comparison run foreign-run · failed" }).press("Enter");
      await page.locator("#comparison-receipt:focus").waitFor();
      const wrong = structuredClone(fixtures.comparison);
      wrong.receipts[0].runId = "substituted-run";
      await setBundle(selection, wrong);
      await inspect.click();
      await page
        .getByRole("alert")
        .getByText(/artifact receipts do not match/)
        .waitFor();
      assert.equal(await comparison.count(), 0);
      const fabricated = structuredClone(fixtures.comparison);
      fabricated.result.wire.status = "passed";
      fabricated.result.states.computation = "passed";
      await setBundle(selection, fabricated);
      await inspect.click();
      await page
        .getByRole("alert")
        .getByText(/outcome disagrees with the plan/)
        .waitFor();
      await setBundle(selection, fixtures.comparison);
      await inspect.click();
      await metrics.waitFor();
    }
    // Use the same retained observations on both surfaces. The development
    // upload augments a synthetic fixture without modifying its acceptance rule.
    await page.goto(base + "/evaluation/evidence");
    const observed = metricCases.map(([studyId, id]) => {
      const { value, unit, denominator } = evaluation.supplemental.find(
        (study) => study.experimentId === studyId,
      ).criteria.find((criterion) => criterion.id === id);
      return { id, value, unit, denominator, interval: null };
    });
    for (const [studyId, id, text] of metricCases) {
      const study = page.getByTestId(`${studyId.toLowerCase()}-study`);
      const row = study.getByRole("row").filter({ has: page.getByRole("rowheader", { name: id, exact: true }) });
      await row.getByText(text, { exact: true }).waitFor();
    }
    await page.goto(base + "/evidence/experiment");
    const recorded = structuredClone(fixtures.baseline);
    recorded.result.metrics.push(...observed, { id: "unmeasured", value: null, unit: "share of deals", denominator: null, interval: null });
    await setBundle("Baseline evidence bundle", recorded);
    await inspect.click();
    for (const [, id, text] of [...metricCases, ["", "unmeasured", "Unavailable · population not supplied"]]) {
      const row = baseline.getByRole("row").filter({ has: page.getByRole("rowheader", { name: id, exact: true }) });
      await row.getByText(text, { exact: true }).waitFor();
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(apiRequests, []);
    await page.close();
    console.log("Experiment receipt evidence verified at " + width + "px");
  }
  for (const [width, zoom] of [[1440, 1], [1440, 2], [1024, 1], [390, 1], [320, 1]]) {
    await checkHistory(browser, width, zoom);
    console.log(`Experiment history verified at ${width}px, ${zoom * 100}%`);
  }
} finally {
  await browser.close();
}
