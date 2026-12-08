// #157: WEB_TEST_URL=http://127.0.0.1:3290 node scripts/development-assumption-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.env.WEB_TEST_URL || "http://127.0.0.1:3290";
const model = "/models/re-development-modeler";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const writes = [];
    const errors = [];
    page.on("request", (request) => { if (request.method() !== "GET") writes.push(request.url()); });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(origin + model, { waitUntil: "networkidle" });
    await page.getByRole("link", { name: "Compare recorded development assumptions" }).press("Enter");
    const region = page.getByRole("region", { name: "Development assumption comparison" });
    const differences = region.getByTestId("development-assumption-differences");
    const original = region.getByRole("article", { name: "Left: Original retained scenario" });
    const delayed = region.getByRole("article", { name: "Right: Retained completion delay" });
    const draft = region.getByRole("article", { name: "Right: Extended horizon draft" });
    const right = region.getByRole("navigation", { name: "Right scenario" });
    const selected = right.locator('a[aria-current="true"]');
    const link = (record) => record.getByRole("link", { name: "Open retained result receipt" });
    const version = async (record) => record.locator("dl").first().locator("dd code").getAttribute("title");
    await delayed.waitFor();
    const baseVersion = await version(original);
    const delayedVersion = await version(delayed);
    assert.notEqual(baseVersion, delayedVersion);
    assert.match(await original.innerText(), /Phase A · planned completion 2026-02-01/);
    assert.match(await delayed.innerText(), /Phase A · planned completion 2026-03-01/);
    assert.match(await delayed.innerText(), /1 month completion delay and 1 month absorption delay/);
    assert.match(await delayed.innerText(), /Planned horizon[\s\S]*2026-04-01 \(exclusive\)[\s\S]*Last observed financing boundary[\s\S]*2026-02-01/);
    assert.match(await differences.innerText(), /Distinct assumption versions.*Phase schedule differs.*Sales assumptions differ.*Funding policy and schedule match.*Planned horizon matches/);
    assert.match(await link(original).getAttribute("href"), /6625746095e8f4ce96f0085d9c2d002ed41f4d4f\/.*re-development-2026-12-04-observed\.json$/);
    assert.match(await link(delayed).getAttribute("href"), /re-development-phase-stress-2026-12-07-observed\.json$/);
    await delayed.locator("summary").press("Enter");
    assert.ok(await delayed.locator("details").evaluate((node) => node.open));
    assert.match(await delayed.innerText(), /a1 · Phase A · 2026-02-01/);

    await right.getByRole("link", { name: "Extended horizon draft" }).press("Enter");
    await page.waitForURL((url) => url.searchParams.get("developmentRight") === "extended-horizon-draft");
    await draft.waitFor();
    const draftVersion = await version(draft);
    assert.notEqual(delayedVersion, draftVersion);
    assert.match(await draft.innerText(), /Draft assumptions · no retained run[\s\S]*2026-05-01 \(exclusive\)[\s\S]*Unavailable until a run is recorded/);
    assert.equal(await link(draft).count(), 0);
    assert.equal(await version(original), baseVersion);
    assert.match(await differences.innerText(), /Planned horizon differs/);
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await selected.innerText(), "Extended horizon draft");
    assert.equal(await version(draft), draftVersion);
    assert.equal(await version(original), baseVersion);
    await page.goBack();
    await page.waitForURL((url) => !url.searchParams.has("developmentRight"));
    await delayed.waitFor();
    assert.equal(await version(delayed), delayedVersion);
    assert.equal(await selected.innerText(), "Retained completion delay");

    const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(scroll <= client + 1, `Horizontal overflow at ${width}px: ${scroll}/${client}`);
    await page.goto(origin + model + "/compare?developmentRight=unknown", { waitUntil: "networkidle" });
    await region.getByRole("heading", { name: "Recorded scenario unavailable" }).waitFor();
    assert.equal(await delayed.count(), 0);
    assert.equal(await draft.count(), 0);
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    results.push({ width, baseVersion, delayedVersion, draftVersion, completionMoved: true,
      extendedHorizonHasRun: false, oldRunUnchanged: true, reloadAndBack: "passed", writes: 0 });
    await page.close();
  }
  console.log(JSON.stringify({ results }, null, 2));
} finally {
  await browser.close();
}
