// Browser check for #95/#98/#99: base and comparison run IDs survive navigation,
// Back/Forward, review and export; swapping reverses the signed delta; typed review
// rationale survives following an assumption citation; an expired local run offers
// available runs. Run against `GEFI_MODE=demo next dev`.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3216";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s04-comparison";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});
const results = [];
const errors = [];
// Amounts are written with a true minus sign (U+2212), never a hyphen (#96).
const amount = (text) => Number(text.replace(/\u2212/g, "-").replace(/[^0-9-]/g, ""));
async function readDelta(page) {
  const { run, compare } = query(page);
  if (run && compare)
    await page.waitForFunction(
      ([r, c]) => {
        const node = document.querySelector('[data-testid="comparison-delta"]');
        return node && node.textContent.replace(/\s+/g, " ").includes(`Base ${r} closes`) && node.textContent.includes(`comparison ${c} closes`);
      },
      [run, compare],
    );
  const text = await page.getByTestId("comparison-delta").first().innerText();
  const match =
    /Base (\S+) closes Dec 2028 at USD (−?[\d,]+); comparison (\S+) closes at USD (−?[\d,]+)\. Signed difference \(base minus comparison\): USD ([+−]?[\d,]+)/.exec(
      text.replace(/\s+/g, " "),
    );
  assert.ok(match, `unexpected comparison text: ${text}`);
  const [, baseId, baseClosing, compareId, compareClosing, signed] = match;
  const delta = {
    baseId,
    compareId,
    baseClosing: amount(baseClosing),
    compareClosing: amount(compareClosing),
    signed,
  };
  // Each figure is rounded to whole USD independently, so allow one dollar of rounding.
  assert.ok(Math.abs(amount(signed) - (delta.baseClosing - delta.compareClosing)) <= 1, "signed delta is base minus comparison");
  if (delta.baseClosing !== delta.compareClosing) assert.match(signed, /^[+−]/);
  return delta;
}
function query(page) {
  const url = new URL(page.url());
  return { path: url.pathname, run: url.searchParams.get("run"), compare: url.searchParams.get("compare") };
}
async function noOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `${label}: horizontal overflow ${overflow}px`);
}
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    page.on("dialog", (dialog) => dialog.accept());
    const actions = [];

    // 1. Open an explicit pair.
    await page.goto(`${base}/scenarios?model=MDL-0007&source=demo&run=RUN-2291&compare=RUN-2292`);
    const forward = await readDelta(page);
    assert.deepEqual([forward.baseId, forward.compareId], ["RUN-2291", "RUN-2292"]);
    assert.equal(forward.compareClosing, -1446713);
    assert.match(forward.signed, /^\+/);
    actions.push(`opened RUN-2291 vs RUN-2292: ${forward.signed}`);
    await noOverflow(page, `${width} scenarios`);

    // 2. Swap with the keyboard.
    const swap = page.getByRole("button", { name: "Swap base and comparison" });
    await swap.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/run=RUN-2292&compare=RUN-2291/);
    const swapped = await readDelta(page);
    assert.deepEqual([swapped.baseId, swapped.compareId], ["RUN-2292", "RUN-2291"]);
    assert.equal(amount(swapped.signed), -amount(forward.signed));
    assert.match(swapped.signed, /^−/);
    actions.push(`swapped with keyboard: ${swapped.signed}`);

    // 3. Back / Forward restore each pair and sign.
    await page.goBack();
    await page.waitForURL(/run=RUN-2291&compare=RUN-2292/);
    assert.equal((await readDelta(page)).signed, forward.signed);
    await page.goForward();
    await page.waitForURL(/run=RUN-2292&compare=RUN-2291/);
    assert.equal((await readDelta(page)).signed, swapped.signed);
    actions.push("Back restored the original pair; Forward restored the swapped pair");

    // 4. Choose another comparison from the select (pushes history).
    await page.getByLabel("Compare with").selectOption("DEMO-UPSIDE-08");
    await page.waitForURL(/run=RUN-2292&compare=DEMO-UPSIDE-08/);
    await page.goBack();
    await page.waitForURL(/run=RUN-2292&compare=RUN-2291/);
    // The address changes a moment before the page renders the restored pair; the next link is read from that render.
    await page.waitForFunction(() => [...document.querySelectorAll("select")].some((s) => s.labels?.[0]?.textContent.includes("Compare with") && s.value === "RUN-2291"));
    assert.equal((await readDelta(page)).signed, swapped.signed);
    actions.push("changed comparison to DEMO-UPSIDE-08 and returned with Back");

    // 5. Journey navigation carries both IDs into review.
    await page.getByRole("navigation", { name: "Financial journey" }).getByRole("link", { name: "Review packet" }).click();
    await page.waitForURL(/\/reviews\?.*run=RUN-2292&compare=RUN-2291/);
    const reviewDelta = await readDelta(page);
    assert.equal(reviewDelta.signed, swapped.signed);
    actions.push(`review packet shows ${reviewDelta.baseId} vs ${reviewDelta.compareId}: ${reviewDelta.signed}`);

    // 6. Typed rationale survives following an assumption citation and returning.
    const rationale = `Downside closes at USD ${swapped.baseClosing}; check A-03 source before approval (${width}px).`;
    await page.getByLabel("Reason and remaining conditions").fill(rationale);
    await page.getByLabel("Draft outcome").selectOption("approved_with_conditions");
    await page.getByRole("link", { name: /A-03 Revenue growth: open this assumption's source/ }).click();
    await page.waitForURL(/\/models\/builder\?.*run=RUN-2292&compare=RUN-2291#draft-A-03/);
    await page.locator("#draft-A-03").waitFor();
    assert.ok(await page.locator("#draft-A-03").isVisible());
    await page.getByTestId("return-to-review").waitFor();
    actions.push("followed the A-03 citation to the builder field");
    await page.goBack();
    await page.waitForURL(/\/reviews\?.*run=RUN-2292&compare=RUN-2291/);
    await readDelta(page);
    assert.equal(await page.getByLabel("Reason and remaining conditions").inputValue(), rationale);
    assert.equal(await page.getByLabel("Draft outcome").inputValue(), "approved_with_conditions");
    actions.push("Back to review: rationale and outcome intact");
    await page.getByRole("link", { name: /A-03 Revenue growth: open/ }).click();
    await page.waitForURL(/#draft-A-03/);
    await page.getByTestId("return-to-review").getByRole("link", { name: "Return to the review packet" }).click();
    await page.waitForURL(/\/reviews\?.*run=RUN-2292&compare=RUN-2291#decision-reason/);
    assert.equal(await page.getByLabel("Reason and remaining conditions").inputValue(), rationale);
    actions.push("Return link to review: rationale intact");
    // The draft is per run: the other run starts empty.
    await page.getByRole("link", { name: "Swap base and comparison" }).click();
    await page.waitForURL(/\/reviews\?.*run=RUN-2291&compare=RUN-2292/);
    await readDelta(page);
    assert.equal(await page.getByLabel("Reason and remaining conditions").inputValue(), "");
    await page.goBack();
    await page.waitForURL(/run=RUN-2292&compare=RUN-2291/);
    await readDelta(page);
    assert.equal(await page.getByLabel("Reason and remaining conditions").inputValue(), rationale);
    // #98: a conditional approval that does not name the open critical finding is blocked, with focus on the reason.
    await page.getByRole("button", { name: "Keep decision draft in this session" }).click();
    await page.getByRole("alert").filter({ hasText: "Conditional approval blocked: F-1 is critical and open" }).waitFor();
    await page.waitForFunction(() => document.activeElement?.dataset.testid === "decision-error-summary");
    await page.getByLabel("Reason and remaining conditions").fill(`${rationale} Condition: F-1 funded before Aug 2028.`);
    await page.getByRole("button", { name: "Keep decision draft in this session" }).click();
    await page.getByRole("status").filter({ hasText: "Draft saved in this session for RUN-2292. Not submitted. No one was notified." }).waitFor();
    actions.push("kept the decision draft for RUN-2292");

    // 7. Reports keeps the pair, and the export contains it.
    await page.getByRole("navigation", { name: "Financial journey" }).getByRole("link", { name: "Reports" }).click();
    await page.waitForURL(/\/reports\?.*run=RUN-2292&compare=RUN-2291/);
    await page.getByRole("button", { name: "Preview JSON export" }).click();
    await page.getByRole("radio", { name: "This run compared with RUN-2291" }).check();
    const exportLine = await page.getByTestId("export-comparison").innerText();
    assert.ok(exportLine.includes(`RUN-2292 minus RUN-2291 closing cash = USD ${swapped.signed}`), exportLine);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download selected demo report (JSON)" }).click(),
    ]);
    const file = `${output}/${width}-${download.suggestedFilename()}`;
    await download.saveAs(file);
    const report = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(report.runId, "RUN-2292");
    assert.equal(report.comparison.baseRunId, "RUN-2292");
    assert.equal(report.comparison.comparisonRunId, "RUN-2291");
    assert.equal(Math.round(report.comparison.closingDifference), amount(swapped.signed));
    assert.equal(Math.round(report.comparison.baseClosing), swapped.baseClosing);
    assert.equal(Math.round(report.summary.closing), swapped.baseClosing);
    actions.push(`downloaded ${download.suggestedFilename()}: comparison ${report.comparison.baseRunId} vs ${report.comparison.comparisonRunId}, ${report.comparison.closingDifference}`);
    await noOverflow(page, `${width} reports`);

    // 8. Expired local-only run: show available runs and keep the comparison.
    await page.goto(`${base}/reviews?model=MDL-0007&source=demo&run=LOCAL-RUN-1&compare=RUN-2292`);
    const chooser = page.getByTestId("run-unavailable");
    await chooser.getByRole("heading", { name: "Run LOCAL-RUN-1 is not available in this session" }).waitFor();
    await noOverflow(page, `${width} expired run`);
    await chooser.getByRole("link", { name: /^Open RUN-2291/ }).click();
    await page.waitForURL(/\/reviews\?.*run=RUN-2291&compare=RUN-2292/);
    assert.equal((await readDelta(page)).signed, forward.signed);
    actions.push("expired LOCAL-RUN-1: chose RUN-2291 from the available list; comparison RUN-2292 kept");

    // 9. Expired comparison run: nothing substituted; choose one.
    await page.goto(`${base}/scenarios?model=MDL-0007&source=demo&run=RUN-2291&compare=LOCAL-RUN-7`);
    await page.getByRole("heading", { name: "Comparison run LOCAL-RUN-7 is not available" }).first().waitFor();
    assert.equal(await page.getByTestId("comparison-delta").count(), 0);
    assert.ok(await page.getByRole("button", { name: "Swap base and comparison" }).isDisabled());
    await page.getByLabel("Compare with").selectOption("RUN-2292");
    await page.waitForURL(/run=RUN-2291&compare=RUN-2292/);
    assert.equal((await readDelta(page)).signed, forward.signed);
    actions.push("expired comparison LOCAL-RUN-7: chose RUN-2292 from the select");

    await page.screenshot({ path: `${output}/${width}-scenarios.png`, fullPage: false });
    results.push({ width, actions });
    await context.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ base, results }, null, 2));
  console.log(JSON.stringify({ widths: results.map((r) => r.width), actions: results[0].actions.length, pageErrors: errors.length, evidence: output }));
} finally {
  await browser.close();
}
