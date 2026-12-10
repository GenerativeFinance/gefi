// #100 revocation impact on /data. DS-0124 v1 was created under LIC-D-0124 v1; the synthetic catalogue later
// records LIC-D-0124 v2, which revokes it. With the browser date pinned before and after that notice:
// before, the next action proceeds to readiness; after, the version is blocked, the revocation is named and the
// result that used it (FR-121) shows its unchanged binding and the quarantine action. Keyboard: the version is
// chosen from the dataset selector and the review link is followed with Enter. 1440, 1024 and 390 px.
//   WEB_TEST_URL=http://127.0.0.1:3217 node scripts/dataset-revocation-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3217").replace(/\/$/, "");
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-dataset-revocation";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const text = async (locator) => (await locator.innerText()).replace(/\s+/g, " ").trim();
const answer = (page, question) => text(page.locator(`dd[data-question="${question}"]`));
const results = [];

try {
  for (const width of [1440, 1024, 390]) {
    // Before the revocation was recorded (Dec 3, 2026).
    {
      const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 } });
      const page = await context.newPage();
      await page.clock.setFixedTime(new Date("2026-12-01T12:00:00Z"));
      await page.goto(base + "/data?dataset=DS-0124%401");
      await page.getByRole("heading", { level: 2, name: "DS-0124 v1 · Cedar merchant receivables" }).waitFor();
      await page.getByRole("link", { name: "Check MDL-0012 v0.5 readiness with DS-0124 v1" }).waitFor();
      assert.equal(await page.getByTestId("policy-revocation").count(), 0, "no revocation before its notice date");
      await context.close();
    }

    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.clock.setFixedTime(new Date("2026-12-09T12:00:00Z"));
    await page.goto(base + "/data");
    await page.getByRole("heading", { level: 2, name: /^DS-0102 v3/ }).waitFor();

    // Choose the version from the selector with the keyboard.
    const select = page.locator('select[name="dataset"]');
    assert.ok((await select.locator("option").allTextContents()).some((o) => /DS-0124 v1/.test(o)), "DS-0124 v1 is offered");
    await select.focus();
    await select.selectOption("DS-0124@1");
    const submit = page.locator("form").filter({ has: select }).getByRole("button").first();
    if (await submit.count()) await submit.press("Enter");
    await page.waitForURL(/dataset=DS-0124%401/);
    await page.getByRole("heading", { level: 2, name: "DS-0124 v1 · Cedar merchant receivables" }).waitFor();

    // The recorded terms are unchanged; the later policy revokes them.
    const evaluated = await answer(page, "evaluated");
    assert.match(evaluated, /Recorded policy: permitted when the snapshot was created \(2026-10-20\); still permitted by those terms on 2026-12-09/);
    assert.match(evaluated, /Later policy: Revoked LIC-D-0124 v2, recorded 2026-12-03 in this synthetic catalogue\. Cedar Merchant Services withdrew the evaluation and training permission for this snapshot\. Existing outputs that used this version now need: quarantine\./);
    assert.match(evaluated, /Current authorization .* Not evaluated/);
    const next = await answer(page, "next");
    assert.match(next, /^No\. A new calculation cannot use this version\. Revoked: LIC-D-0124 v2 revokes the terms this snapshot was created under \(recorded 2026-12-03\)/);
    assert.equal(await page.getByRole("link", { name: /readiness with DS-0124 v1/ }).count(), 0, "no readiness link for a revoked version");

    // Follow the review link to the result that used it.
    const review = page.getByRole("link", { name: "Review results that used DS-0124" });
    await review.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/#results-DS-0124$/);
    const row = page.locator("tr").filter({ has: page.getByText("FR-121", { exact: true }) });
    const cells = await row.locator("th, td").evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ").trim()));
    assert.match(cells[0], /^FR-121 MDL-0012 v0\.5 evaluation · completed 2026-11-12$/);
    assert.match(cells[1], /^DS-0124 v1 /);
    assert.match(cells[2], /^permitted \(evaluation, summary metrics \(aggregate\)\)$/);
    assert.match(cells[3], /^No Revoked: LIC-D-0124 v2 .* Under the revocation \(LIC-D-0124 v2\), FR-121's outputs now need: quarantine\. FR-121 completed while the recorded terms permitted it; the result's binding is unchanged\.$/);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `no horizontal page overflow at ${width}px (${overflow})`);
    await page.screenshot({ path: `${output}/revocation-${width}.png`, fullPage: true });
    assert.deepEqual(errors, [], "no page or console errors");
    results.push({ width, ok: true });
    await context.close();
  }

  // The static reference no longer counts a downloadable dataset or marks a disabled option as supported.
  const page = await browser.newPage();
  await page.goto(base + "/data");
  const reference = page.locator("details").filter({ hasText: "Original static M8 reference example" });
  await reference.locator("summary").click();
  const ref = await text(reference);
  assert.match(ref, /Registered datasets 4 4 compute-only · none downloadable/);
  assert.doesNotMatch(ref, /1 downloadable|Supported in demo/);
  assert.match(ref, /Connect data in place Not connected/);
  console.log(JSON.stringify({ ok: true, results, output }, null, 2));
} finally {
  await browser.close();
}
