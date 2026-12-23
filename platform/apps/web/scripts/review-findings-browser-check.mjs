// #98: the review packet leads with outcome, first shortfall and the unresolved decision; findings cite their source
// and say where each statement came from; an unconnected AI review is stated; a conditional approval that ignores a
// critical finding is blocked; and a decision draft stays with its run when another run is reviewed.
//   WEB_TEST_URL=http://127.0.0.1:3217 node scripts/review-findings-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-review-findings";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const route = (run, compare) => `${base}/reviews?model=MDL-0007&source=demo&run=${run}&compare=${compare}`;
const observations = [];

try {
  for (const width of [1440, 1024, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    await page.goto(route("RUN-2292", "RUN-2291"), { waitUntil: "networkidle" });
    const summary = page.getByTestId("review-summary");
    await summary.getByRole("heading", { name: "Review summary · RUN-2292" }).waitFor();
    const text = await summary.innerText();
    assert.match(text, /Outcome\s+Closes Dec 2028 at USD −1,446,713 · runway 19 months/);
    assert.match(text, /First shortfall\s+Aug 2028 \(USD −/);
    assert.match(text, /Decision\s+Unresolved · no decision draft and no recorded decision/);
    assert.match(text, /1 critical · 2 major · 1 note/);
    const box = await summary.boundingBox();
    observations.push({ width, summaryBottom: Math.round(box.y + box.height) });
    const doc = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(doc[0] <= doc[1] + 1, `${width}: no horizontal page scroll (${doc})`);
    await page.screenshot({ path: `${output}/summary-${width}.png`, fullPage: false });

    // Findings: each has implication, cited source, origin, remediation and uncertainty; AI review is not connected.
    await page.getByRole("heading", { name: "AI review provider not connected" }).waitFor();
    const f1 = page.locator("#finding-F-1");
    assert.match(await f1.innerText(), /F-1 · Critical Liquidity[\s\S]*Financial implication\s+Runway is 19 months[\s\S]*Cited source\s+RUN-2292\/D-05\/20[\s\S]*Statement from\s+Deterministic template[\s\S]*Remediation[\s\S]*Remaining uncertainty/);
    assert.match(await page.locator("#finding-F-A-03").innerText(), /2% per month from “Downside fixture override”, not 6% per month/);
    assert.doesNotMatch(await page.getByTestId("review-findings").innerText(), /0\.06|0\.72|0\.01/);

    // Blocked: conditional approval without naming F-1; focus lands on the error summary, and the alert links to F-1.
    await page.getByLabel("Draft outcome").selectOption("approved_with_conditions");
    await page.getByLabel("Reason and remaining conditions").fill("Acceptable for board planning.");
    await page.getByRole("button", { name: "Keep decision draft in this session" }).click();
    await page.getByRole("alert").filter({ hasText: "Conditional approval blocked: F-1 is critical and open" }).waitFor();
    // G02-S12.reason: focus lands on the error summary; its link moves focus to the reason field.
    await page.waitForFunction(() => document.activeElement?.dataset.testid === "decision-error-summary");
    await page.getByTestId("decision-error-summary").getByRole("link").click();
    assert.equal(await page.evaluate(() => document.activeElement?.id), "decision-reason");
    assert.equal(await page.getByLabel("Reason and remaining conditions").getAttribute("aria-invalid"), "true");
    await page.getByTestId("blocked-findings").getByRole("link", { name: "Read F-1" }).click();
    assert.equal(await page.evaluate(() => document.activeElement?.id), "finding-F-1");
    if (width === 390) await page.screenshot({ path: `${output}/blocked-${width}.png`, fullPage: false });

    // Follow the cited source and come back: run, outcome choice and typed reason are intact.
    await f1.getByRole("link", { name: "RUN-2292/D-05/20" }).click();
    await page.waitForURL(/\/models\/builder\?.*run=RUN-2292&compare=RUN-2291#period-20$/);
    await page.goBack();
    await page.waitForURL(/\/reviews\?.*run=RUN-2292/);
    await summary.waitFor();
    assert.equal(await page.getByLabel("Reason and remaining conditions").inputValue(), "Acceptable for board planning.");
    assert.equal(await page.getByLabel("Draft outcome").inputValue(), "approved_with_conditions");

    // Valid: name the condition for F-1 and keep the draft. Nothing is recorded as an approval.
    await page.getByLabel("Reason and remaining conditions").fill("Acceptable for board planning once F-1 is funded before Aug 2028.");
    await page.getByRole("button", { name: "Keep decision draft in this session" }).click();
    await page.getByRole("status").filter({ hasText: "Draft saved in this session for RUN-2292. Not submitted. No one was notified." }).waitFor();
    assert.match(await page.getByTestId("review-summary-decision").innerText(), /Draft kept in this session: approved with conditions · not recorded/);

    // A different run needs its own review; the RUN-2292 draft stays with RUN-2292.
    await page.getByRole("link", { name: "Swap base and comparison" }).click();
    await page.waitForURL(/run=RUN-2291&compare=RUN-2292/);
    await summary.getByRole("heading", { name: "Review summary · RUN-2291" }).waitFor();
    assert.match(await summary.innerText(), /First shortfall\s+None through Dec 2028[\s\S]*Unresolved/);
    assert.match(await page.getByTestId("earlier-decisions").innerText(), /The decision draft on RUN-2292 \(approved with conditions\) stays with that run\. RUN-2291 has different inputs and needs its own review\./);
    assert.equal(await page.locator("#finding-F-1").count(), 0);
    await page.close();
    console.log(`review findings verified at ${width}px`);
  }

  // Keyboard: the summary's findings link moves focus to the findings heading region.
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  await page.goto(route("RUN-2292", "RUN-2291"), { waitUntil: "networkidle" });
  const link = page.getByTestId("review-summary").getByRole("link", { name: /critical/ });
  await link.focus();
  assert.notEqual(await link.evaluate((el) => getComputedStyle(el).outlineStyle), "none");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "findings");
  console.log("summary-to-findings link reachable by keyboard with a focus outline");
  console.log(JSON.stringify({ summaryBottomAt900pxViewport: observations }));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
