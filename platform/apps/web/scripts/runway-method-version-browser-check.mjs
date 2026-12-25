// Run against a built preview in demo mode. All results used here are synthetic.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const origin = process.env.WEB_TEST_URL;
if (!origin) throw new Error("Set WEB_TEST_URL to the local preview origin.");
const output = process.env.WEB_TEST_EVIDENCE;
if (output) mkdirSync(output, { recursive: true });
const methodPath = "/resources/methods/runway-calculation";
const version = "mdl-0007-v1-3";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const observations = [];

async function openWithKeyboard(link) {
  await link.focus();
  await link.press("Enter");
}

async function noOverflow(page) {
  const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
  assert.equal(overflow, 0);
}

try {
  for (const width of [1440, 1024, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(new URL("/explore/models/cash-flow-runway", origin).href);
    await openWithKeyboard(page.getByRole("link", { name: "Model guide for MDL-0007 v1.3" }));
    await page.waitForURL(new URL(`${methodPath}#${version}`, origin).href);
    await page.getByRole("heading", { name: "How the runway calculation works" }).waitFor();
    await page.getByText(/January 2027 closes at −170,400 USD.*0 months.*December 2027/).waitFor();
    await page.getByRole("table").getByRole("columnheader", { name: "Cash at month end" }).waitFor();
    await noOverflow(page);
    if (output && width === 390) {
      await page.locator(`#${version}-m2`).evaluate(element => element.scrollIntoView({ block: "start" }));
      await page.screenshot({ path: join(output, "runway-method-390.jpg"), type: "jpeg", quality: 74 });
    }
    await page.goto(new URL("/learn?doc=runway#learning-reference-heading", origin).href);
    const reference = page.getByRole("article", { name: "Read a cash-flow calculation" });
    assert.equal(await reference.getByRole("link", { name: "Read every runway formula and input convention" }).getAttribute("href"), `${methodPath}#${version}`);

    await page.goto(new URL("/models/builder?model=MDL-0007&source=demo&run=RUN-2291", origin).href);
    const draft = page.locator("#draft-A-03");
    await draft.fill("3");
    await draft.press("Enter");
    await page.waitForURL(/run=LOCAL-RUN-/);
    const savedRun = new URL(page.url()).searchParams.get("run");
    const result = await page.getByTestId("result-sentence").textContent();
    await openWithKeyboard(page.getByRole("link", { name: "How runway is calculated for Custom 3% growth" }));
    await page.waitForURL(/\/learn\?guide=runway&from-run=LOCAL-RUN-/);
    const help = page.getByTestId("origin-help");
    const link = help.getByRole("link", { name: "Read the full runway method" });
    assert.equal(await link.getAttribute("href"), `${methodPath}#${version}-m2`);
    await openWithKeyboard(link);
    await page.waitForURL(new URL(`${methodPath}#${version}-m2`, origin).href);
    await page.goBack();
    await link.waitFor();
    const choice = page.getByTestId("runway-choice");
    await openWithKeyboard(choice.getByRole("link", { name: /Return to your analysis/ }));
    await page.waitForURL(url => url.searchParams.get("run") === savedRun && url.pathname === "/models/builder");
    assert.equal(await page.getByTestId("result-sentence").textContent(), result);
    assert.equal(await draft.inputValue(), "3");
    await page.getByTestId("result-sentence").waitFor();
    await noOverflow(page);
    assert.deepEqual(errors, []);
    observations.push({ width, guideRevision: "MDL-0007 v1.3", publicGuide: true, learningDeepLink: true, metricAnchor: true, returnedToSameResultAndDraft: true, pageErrors: errors.length, overflow: 0 });
    await page.close();
  }
} finally {
  await browser.close();
}

const evidence = JSON.stringify(observations, null, 2) + "\n";
if (output) writeFileSync(join(output, "runway-method-browser.json"), evidence);
process.stdout.write(evidence);
