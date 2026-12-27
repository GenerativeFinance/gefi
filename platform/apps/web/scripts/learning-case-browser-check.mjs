// #1532: the cash-timing lesson against the built web app at WEB_TEST_URL, by keyboard, at four widths. Needs no API.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { base, checkLayout, output, pressKey, WIDTHS } from "./pack-browser.mjs";

mkdirSync(output, { recursive: true });
const errors = [], browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const at = "/learn/cash-timing";

async function toCase(page) {
  assert.ok(await page.getByRole("button", { name: "Show the balances" }).isDisabled(), "a prediction comes first");
  assert.equal(await page.getByRole("heading", { name: /^2\./ }).count(), 0, "no answer before the prediction");
  await page.getByRole("radio", { name: "Yes, it ends with cash" }).focus();
  await page.keyboard.press("Space");
  await pressKey(page, page.getByRole("button", { name: "Show the balances" }));
  await page.waitForFunction(() => document.activeElement?.id === "evidence");
  await page.getByText("The company needs $400.00 by 2027-02-12", { exact: false }).waitFor();
}
async function fill(page, { amount = "0.01", decision = /^Arrange cash/ } = {}) {
  for (const name of [/^Opening cash/, /^Payroll/, /^Supplier payment/, /^Customer payment/]) await page.getByRole("checkbox", { name }).check();
  await page.getByLabel("Smallest amount needed to stay at or above zero").fill(amount);
  await page.getByLabel("Unit").selectOption("dollars");
  await page.getByRole("radio", { name: decision }).check();
  await page.getByRole("radio", { name: /^It covers only these dated amounts/ }).check();
}
const outcome = (page) => page.getByTestId("lesson-result").getAttribute("data-outcome");

async function run(width) {
  const context = await browser.newContext({ viewport: { width, height: 900 } }), page = await context.newPage();
  context.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
  const writes = [];
  page.on("request", (request) => { if (request.method() !== "GET") writes.push(`${request.method()} ${request.url()}`); });

  // First try, no help: independent.
  await page.goto(base + at);
  await toCase(page);
  await pressKey(page, page.getByRole("button", { name: "Check my answer" }));
  await page.getByText(/^Still to answer: which amounts count, amount and unit, decision, limit/).waitFor();
  assert.equal(await page.getByTestId("lesson-result").count(), 0, "an unfinished answer is not an attempt");
  await fill(page);
  await pressKey(page, page.getByRole("button", { name: "Check my answer" }));
  await page.waitForFunction(() => document.activeElement?.id === "marks");
  assert.equal(await outcome(page), "independent");
  await checkLayout(page, `independent ${width}`);
  if (width === 1440 || width === 390) await page.screenshot({ path: `${output}/learning-case-${width}.png`, fullPage: true });

  // A reload forgets it. A serious mistake is named, and the corrected retry counts as assisted.
  await page.reload();
  assert.equal(await page.getByTestId("lesson-state").count(), 0);
  await toCase(page);
  await fill(page, { decision: /^Nothing/ });
  await pressKey(page, page.getByRole("button", { name: "Check my answer" }));
  await page.getByText("A later receipt does not undo an earlier shortfall.").waitFor();
  assert.equal(await outcome(page), "not_yet");
  await page.getByRole("radio", { name: /^Arrange cash/ }).check();
  await pressKey(page, page.getByRole("button", { name: "Check again" }));
  await page.getByText("4 of 4 parts right").waitFor();
  assert.equal(await outcome(page), "assisted");

  await page.goto(`${base}${at}`);
  await toCase(page);
  await pressKey(page, page.getByRole("button", { name: /^Show a hint/ }));
  await fill(page);
  await pressKey(page, page.getByRole("button", { name: "Check my answer" }));
  await page.getByText("4 of 4 parts right").waitFor();
  assert.equal(await outcome(page), "assisted", "a hint is help");

  for (const [state, text] of [["changed", "This lesson changed since you did it."], ["unavailable", "Your practice history is unavailable."]]) {
    await page.goto(`${base}${at}?state=${state}`);
    await page.getByTestId("lesson-state").getByText(text).waitFor();
    await checkLayout(page, `${state} ${width}`);
  }
  assert.deepEqual(writes, [], "the lesson sends nothing");
  await context.close();
}

/** A reader who came from their own changed run gets the same run, comparison and figure back. */
async function wayBack() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }), page = await context.newPage();
  context.setDefaultTimeout(10_000);
  await page.goto(`${base}/models/builder?model=MDL-0007&source=demo&run=RUN-2291`);
  const demo = page.getByRole("region", { name: "Connected financial demo" }), growth = demo.getByLabel(/Revenue growth · A-03/);
  await growth.fill("3");
  await growth.press("Enter");
  await page.waitForURL(/run=LOCAL-RUN-/);
  await pressKey(page, demo.getByRole("link", { name: "Scenarios", exact: true }));
  await page.waitForURL(/\/scenarios\?.*run=LOCAL-RUN-/);
  const start = new URL(page.url()), run = start.searchParams.get("run"), closing = await page.getByTestId("selected-closing").textContent();
  await pressKey(page, page.getByRole("link", { name: "How runway is calculated for Custom 3% growth" }));
  await pressKey(page, page.getByRole("link", { name: "Practice: when cash runs short" }));
  await page.waitForURL((url) => url.pathname === at);
  await toCase(page);
  await fill(page);
  await pressKey(page, page.getByRole("button", { name: "Check my answer" }));
  await page.getByText("4 of 4 parts right").waitFor();
  await pressKey(page, page.getByRole("link", { name: `Back to your run ${run}` }));
  await page.waitForURL(/\/scenarios\?/);
  assert.equal(await page.getByTestId("selected-closing").textContent(), closing);
  const back = new URL(page.url()).searchParams;
  assert.deepEqual([back.get("run"), back.get("compare")], [run, start.searchParams.get("compare")]);
  // The outcome is remembered while the session lasts.
  await pressKey(page, page.getByRole("link", { name: "How runway is calculated for Custom 3% growth" }));
  await pressKey(page, page.getByRole("link", { name: "Practice: when cash runs short" }));
  await page.getByTestId("lesson-state").getByText("Earlier in this session: All four parts right on the first try").waitFor();
  await context.close();
}

try {
  await Promise.all([...WIDTHS.map(run), wayBack()]);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ check: "learning-case", result: "passed", widths: WIDTHS }));
} finally { await browser.close(); }
