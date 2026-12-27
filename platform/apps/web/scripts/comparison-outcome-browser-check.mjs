// #99: Scenario Studio states each compared run's outcome (USD, Jan 2027–Dec 2028) and when cash first goes below
// zero before the delta, swaps roles with the facts intact, and refuses to present a run compared with itself.
// Every chart on the page is read without its table, and on a phone no table splits a number, an ID or a word.
//   WEB_TEST_URL=http://127.0.0.1:3217 node scripts/comparison-outcome-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { chartLabelFaults } from "./chart-labels.mjs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-comparison-outcome";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
/** For page.evaluate(): words of table cells printed over two lines. A digest cell (.any) and a hyphenated word without a digit may break. */
function splitWords() {
  const range = document.createRange();
  return [...document.querySelectorAll("#workspace-main :is(th, td):not(.any)")].flatMap((cell) => {
    const found = [], texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    for (let node; (node = texts.nextNode());) for (const word of node.data.matchAll(/\S+/g)) {
      if (/[-–/]/.test(word[0]) && !/\d/.test(word[0])) continue;
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      if (new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size > 1) found.push(word[0]);
    }
    return found;
  });
}
const route = (run, compare) => `${base}/scenarios?model=MDL-0007&source=demo&run=${run}&compare=${compare}`;

try {
  for (const width of [1440, 1024, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    await page.goto(route("RUN-2291", "RUN-2292"), { waitUntil: "networkidle" });
    const outcome = page.getByTestId("comparison-outcome");
    await outcome.getByRole("heading", { name: "Outcome of each run · USD · Jan 2027–Dec 2028" }).waitFor();
    assert.match(await outcome.getByTestId("outcome-base").innerText(), /Base\s+RUN-2291 · Baseline\s+1,196,313\s+24\+\s+None through Dec 2028/);
    assert.match(await outcome.getByTestId("outcome-comparison").innerText(), /Comparison\s+RUN-2292 · Downside \(user-defined\)\s+−1,446,713\s+19\s+Aug 2028/);
    assert.equal(
      await page.getByTestId("comparison-shortfall").innerText(),
      "Cash first goes below zero in Aug 2028 under RUN-2292 (comparison) only; RUN-2291 stays at or above zero through Dec 2028. The only inputs that differ: A-03 Revenue growth.",
    );
    // The outcome comes before the signed delta sentence.
    const order = await page.evaluate(() => {
      const a = document.querySelector('[data-testid="comparison-outcome"]');
      const b = document.querySelector('[data-testid="comparison-delta"]');
      return !!(a && b && a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    assert.ok(order, "outcome precedes the delta");
    const doc = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(doc[0] <= doc[1] + 1, `${width}: no horizontal page scroll (${doc})`);
    await outcome.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${output}/outcome-${width}.png`, fullPage: false });
    // The month-end chart names its quantity, unit, period and runs, and the month each run first closes below zero.
    await page.getByRole("button", { name: "Chart", exact: true }).click();
    await page.getByRole("heading", { name: "Month-end cash, USD · Jan 2027–Dec 2028 · RUN-2291 · RUN-2292" }).waitFor();
    const key = await page.getByRole("list", { name: "Chart key" }).first().innerText();
    assert.match(key, /Base · RUN-2291 · never below zero\s+Comparison · RUN-2292 · first below zero Aug 2028 \(ringed\)/);
    assert.equal(await page.locator("#workspace-main svg[role=img]").count(), 4, "month-end cash and the three reference charts are drawn");
    assert.deepEqual(await page.evaluate(chartLabelFaults), [], `${width}: chart labels at 12 px or more, none on another`);
    // On paper the four charts are whole and drawn for the sheet, also from a phone; then they fit the screen again.
    const drawn = () => page.locator("#workspace-main svg[role=img]").evaluateAll((charts) => charts.map((svg) => svg.viewBox.baseVal.width));
    const onScreen = await drawn();
    await page.evaluate(() => matchMedia("print").addEventListener("change", (event) => {
      if (event.matches) window.printed = [...document.querySelectorAll("#workspace-main svg[role=img]")]
        .map((svg) => [svg.viewBox.baseVal.width, svg.getBoundingClientRect().width - svg.parentElement.getBoundingClientRect().width]);
    }));
    await page.pdf({ format: "A4" });
    const printed = await page.evaluate(() => window.printed);
    assert.equal(printed.length, 4);
    assert.ok(printed.every(([size, beyond]) => size >= 640 && beyond <= 1), `${width}: printed charts ${JSON.stringify(printed)}`);
    await page.waitForFunction((width) => document.querySelector("#workspace-main svg[role=img]").viewBox.baseVal.width === width, onScreen[0]);
    assert.deepEqual(await drawn(), onScreen);

    // Swap: roles exchange, the shortfall now belongs to the base, and the facts are unchanged.
    await page.getByRole("button", { name: "Swap base and comparison" }).click();
    await page.waitForURL(/run=RUN-2292&compare=RUN-2291/);
    await page.getByTestId("comparison-shortfall").filter({ hasText: "under RUN-2292 (base) only" }).waitFor();
    assert.match(await outcome.getByTestId("outcome-base").innerText(), /RUN-2292[\s\S]*Aug 2028/);

    // Failure/recovery: the same run on both sides is stated, and choosing another run restores the comparison.
    await page.goto(route("RUN-2291", "RUN-2291"), { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Same run selected twice" }).waitFor();
    assert.equal(await page.getByTestId("comparison-outcome").count(), 0);
    await page.getByLabel("Compare with").selectOption("RUN-2292");
    await page.waitForURL(/run=RUN-2291&compare=RUN-2292/);
    await page.getByTestId("comparison-outcome").waitFor();

    // Every entry of the page list has its target, also when the run in the address cannot be opened. The header then
    // names no data and no calculation, also for a run calculated in this browser and cleared by a reload.
    for (const [run, data, compute] of [["RUN-2292", "Demo fixture", "Local calculation"],
      ["RUN-9999", "Run not resolved", "None"], ["LOCAL-RUN-cleared", "Run not resolved", "None"]]) {
      await page.goto(`${base}/scenarios?model=MDL-0007&source=demo&run=${run}`);
      const list = page.getByRole("navigation", { name: "On this page" });
      await list.waitFor();
      const targets = await list.locator("a").evaluateAll((links) => links.map((link) => [link.hash, !!document.querySelector(link.hash)]));
      assert.ok(targets.length > 0 && targets.every(([, found]) => found), `${width} ${run}: ${JSON.stringify(targets)}`);
      assert.deepEqual(await page.locator(".scope-wide .ax").allTextContents(),
        [`Data${data}`, `Compute${compute}`, "VerificationNot integrated", "EnvironmentResearch"], `${width} ${run}: header labels`);
    }

    // On a phone the tables scroll in their own region; no cell is squeezed until a number, an ID or a word breaks.
    for (const path of width < 700 ? ["/scenarios", "/models/builder", "/evaluation"] : []) {
      await page.goto(`${base}${path}?model=MDL-0007&source=demo&run=RUN-2292&compare=RUN-2291`, { waitUntil: "networkidle" });
      assert.deepEqual(await page.evaluate(splitWords), [], `${width} ${path}: whole words in table cells`);
    }
    await page.close();
    console.log(`comparison outcome verified at ${width}px`);
  }

  // Keyboard: the outcome table is a named, focusable region with a visible focus outline.
  const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
  await page.goto(route("RUN-2291", "RUN-2292"), { waitUntil: "networkidle" });
  const region = page.getByRole("region", { name: "Outcome of each run · USD · Jan 2027–Dec 2028" });
  await region.focus();
  assert.ok(await region.evaluate((el) => el === document.activeElement && getComputedStyle(el).outlineStyle !== "none"));
  console.log("outcome table region focusable with visible outline at 320px");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
