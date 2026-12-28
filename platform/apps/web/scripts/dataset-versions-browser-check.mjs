// Session 11 (#100): dataset input selection on /data. Desktop, 390 px and keyboard; four version journeys;
// the exact version is carried into the next action and restored on Back.
//   WEB_TEST_URL=http://127.0.0.1:3217 node scripts/dataset-versions-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3217").replace(/\/$/, "");
const output = process.env.WEB_TEST_EVIDENCE || "docs/evidence/session11-data";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const observations = [];
const note = (width, check, detail) => observations.push({ width, check, detail });
const QUESTIONS = ["Which version am I viewing?", "What financial task does it support?", "Which output is permitted?",
  "Can I download raw records?", "When was permission evaluated?", "What can I do next?"];

async function answer(page, question) {
  return (await page.locator(`dd[data-question="${question}"]`).innerText()).replace(/\s+/g, " ").trim();
}
async function noOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
}
async function selectedOption(page) {
  return page.locator('select[name="dataset"]').inputValue();
}

try {
  for (const width of [1440, 1024, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

    // 1. First screen for the default DS-0102 v3.
    await page.goto(base + "/data");
    const heading = page.getByRole("heading", { level: 2, name: "DS-0102 v3 · SME repayment ledger" });
    await heading.waitFor();
    for (const q of QUESTIONS) await page.getByText(q, { exact: true }).waitFor();
    // Wait for hydration: the next action depends on the browser date, set after mount.
    await page.getByRole("link", { name: "Check MDL-0012 v0.5 readiness with DS-0102 v3" }).waitFor();
    const version = await answer(page, "version");
    assert.match(version, /DS-0102 v3 · as of 2026-11-18 · corrects DS-0102 v2/);
    await page.getByText("Inspect snapshot identity", { exact: true }).click();
    const identity = page.locator('dd[data-question="version"] details');
    assert.match(await identity.innerText(), /Snapshot ID\s+DS-0102-v3/);
    assert.match(await identity.innerText(), /Snapshot SHA-256\s+[0-9a-f]{64}/);
    await page.getByText("Inspect snapshot identity", { exact: true }).click();
    assert.match(await answer(page, "task"), /SME credit-risk classifier .*MDL-0012 v0\.5/);
    assert.match(await answer(page, "output"), /Summary metrics \(aggregate\) only.*LIC-D-0102 v1.*Raw records stay with the provider/);
    assert.match(await answer(page, "download"), /^Unavailable\. Raw records stay with the provider/);
    assert.equal(await page.locator('dd[data-question="download"] :is(a,button)').count(), 0);
    const evaluated = await answer(page, "evaluated");
    assert.match(evaluated, /Recorded policy: permitted when the snapshot was created \(2026-11-18\); still permitted by those terms on \d{4}-\d\d-\d\d \(browser date\)/);
    assert.match(evaluated, /Current authorization for SME Credit Pilot · evaluation · summary metrics \(aggregate\): Not evaluated/);
    await page.getByText("Why current authorization is unavailable").click();
    await page.getByText(/owner API can check an exact snapshot.*this demo does not call it/).waitFor();
    const next = page.getByRole("link", { name: "Check MDL-0012 v0.5 readiness with DS-0102 v3" });
    assert.equal(await next.getAttribute("href"), "/federations?dataset=DS-0102%403");
    const box = await page.locator('dd[data-question="next"]').boundingBox();
    note(width, "first screen", { version, evaluated, nextActionTop: Math.round(box.y), viewportHeight: page.viewportSize().height,
      nextActionInFirstViewport: box.y < page.viewportSize().height });
    if (width === 1440) assert.ok(box.y < page.viewportSize().height, "version answers fit the first desktop viewport");
    assert.ok(await noOverflow(page), "no horizontal overflow on the first screen");
    await page.screenshot({ path: `${output}/data-ds0102-v3-${width}.png`, fullPage: false });

    // 2. Carry the exact version into the next action; Back restores it.
    await next.click();
    await page.waitForURL(/\/federations\?dataset=DS-0102%403$/);
    assert.equal(await selectedOption(page), "DS-0102@3");
    await page.goBack();
    await page.waitForURL(/\/data$/);
    await heading.waitFor();
    note(width, "next action and Back", "federations opened with DS-0102@3; Back returned to /data showing DS-0102 v3");

    // 3. Journey: a corrected version replaces an earlier one.
    await page.getByRole("link", { name: /A corrected version replaces an earlier one/ }).click();
    await page.waitForURL(/dataset=DS-0102%402/);
    await page.getByRole("heading", { level: 2, name: "DS-0102 v2 · SME repayment ledger" }).waitFor();
    await page.getByRole("link", { name: "Open the current version, DS-0102 v3" }).waitFor();
    assert.equal(await selectedOption(page), "DS-0102@2");
    assert.match(await answer(page, "next"), /No\. A new calculation cannot use this version\..*Superseded by DS-0102 v3/);
    const evalRow = page.getByRole("row", { name: /EVAL-0431/ });
    assert.match(await evalRow.innerText(), /DS-0102 v2[\s\S]*permitted[\s\S]*No[\s\S]*Superseded by DS-0102 v3/);
    await page.getByRole("link", { name: "Open the current version, DS-0102 v3" }).click();
    await page.waitForURL(/dataset=DS-0102%403&compare=DS-0102%402/);
    await page.getByRole("cell", { name: /Provider corrected 312 historical repayment dates/ }).waitFor();
    await page.getByRole("cell", { name: /results on the two versions are not comparable/ }).waitFor();
    await page.goBack();
    await page.waitForURL(/dataset=DS-0102%402$/);
    await page.getByRole("heading", { level: 2, name: "DS-0102 v2 · SME repayment ledger" }).waitFor();
    assert.equal(await selectedOption(page), "DS-0102@2", "Back restores the superseded selection");
    note(width, "corrected version", "v2 blocked as superseded; EVAL-0431 shows it consumed v2; v3 vs v2 comparison names the correction; Back restored v2");
    await page.screenshot({ path: `${output}/journey-corrected-${width}.png`, fullPage: true });

    // 4. Journey: permission expires after a completed run.
    await page.goto(base + "/data?dataset=DS-0108%405");
    await page.getByRole("heading", { level: 2, name: /DS-0108 v5/ }).waitFor();
    const review = page.getByRole("link", { name: "Review results that used DS-0108" });
    await review.waitFor();
    assert.equal(await review.getAttribute("href"), "/data?dataset=DS-0108%405#results-DS-0108");
    assert.match(await answer(page, "download"), /^Unavailable\./);
    assert.match(await answer(page, "next"), /A new calculation cannot use this version.*expired 2026-12-01/);
    assert.equal(await page.locator('dd[data-question="next"]').getByRole("link", { name: /readiness/ }).count(), 0);
    assert.match(await answer(page, "evaluated"), /blocked on \d{4}-\d\d-\d\d: the recorded policy expired 2026-12-01/);
    const fr112 = await page.getByRole("row", { name: /FR-112/ }).innerText();
    assert.match(fr112, /completed 2026-11-24[\s\S]*DS-0108 v5[\s\S]*permitted[\s\S]*No[\s\S]*expired 2026-12-01[\s\S]*require review/);
    const lastCell = await page.getByRole("row", { name: /FR-112/ }).locator("td").last().boundingBox();
    assert.ok(lastCell.x + lastCell.width <= width + 1, "the 'today' answer is visible without horizontal scrolling");
    note(width, "expired permission", fr112.replace(/\s+/g, " "));
    await page.screenshot({ path: `${output}/journey-expired-${width}.png`, fullPage: true });

    // 5. Journey: a schema mismatch prevents a new calculation.
    await page.goto(base + "/data?dataset=DS-0111%402");
    await page.getByRole("heading", { level: 2, name: /DS-0111 v2/ }).waitFor();
    await page.getByRole("link", { name: "Review results that used DS-0111" }).waitFor();
    assert.match(await answer(page, "task"), /missing loan_status_12m/);
    assert.match(await answer(page, "next"), /Schema mismatch: MDL-0012 v0\.5 needs loan_status_12m/);
    await page.getByRole("cell", { name: /loan_status_12m \(repaid \| default \| open\)/ }).waitFor();
    const fr104 = await page.getByRole("row", { name: /FR-104/ }).innerText();
    assert.match(fr104, /DS-0111 v1/);
    note(width, "schema mismatch", { task: await answer(page, "task"), fr104: fr104.replace(/\s+/g, " ") });
    await page.screenshot({ path: `${output}/journey-schema-${width}.png`, fullPage: true });

    // 6. Withhold a comparison whose exact predecessor is outside this project.
    await page.goto(base + "/data?dataset=DS-0120%402&compare=DS-0120%401");
    await page.getByText("The requested comparison is unavailable for this dataset and project.").waitFor();
    assert.equal(await page.getByRole("region", { name: "Dataset version comparison" }).count(), 0);
    await page.goto(base + "/data?dataset=DS-0120%402");
    await page.getByText(/The predecessor DS-0120 v1 belongs to another project/).waitFor();
    const fr117 = page.getByRole("row", { name: /FR-117/ });
    await fr117.getByRole("link", { name: "DS-0120 v1" }).waitFor();
    await fr117.getByText(/Not accessible to SME Credit Pilot/).waitFor(); // the row reads its rights after the page draws
    assert.match(await fr117.innerText(), /DS-0120 v1[\s\S]*Not readable by SME Credit Pilot[\s\S]*Not accessible to SME Credit Pilot/);
    await fr117.getByRole("link", { name: "DS-0120 v1" }).click();
    await page.waitForURL(/dataset=DS-0120%401/);
    assert.match(await answer(page, "version"), /cannot read this snapshot/);
    assert.equal(await answer(page, "output"), "No recorded terms are available to this project.");
    assert.equal(await answer(page, "download"), "Unavailable. This project cannot read the selected snapshot.");
    await page.getByText("Why current authorization is unavailable", { exact: true }).click();
    assert.match(await answer(page, "evaluated"), /outside this demo project's readable scope/);
    assert.doesNotMatch(await answer(page, "evaluated"), /recorded policy v\d/);
    assert.equal(await selectedOption(page), "DS-0120@1");
    assert.equal(await page.locator("dd").filter({ hasText: "LIC-D-0120-ATLAS" }).count(), 0, "no Atlas terms are rendered");
    note(width, "inaccessible predecessor", await answer(page, "version"));
    await page.screenshot({ path: `${output}/journey-inaccessible-${width}.png`, fullPage: true });

    // 7. Metadata draft: retained fields, raw-record reading, session-local values, steps before use.
    await page.goto(base + "/data");
    await page.getByText(/Reads raw records:/).first().waitFor();
    for (const [label, value] of [["Dataset name", "Session 11 draft ledger"], ["Metadata owner", "Demo custodian"],
      ["Typed schema (name:type:unit, comma-separated)", "amount:number:USD,loan_status_12m:string:status"], ["Location description", "Participant-local"],
      ["Rights / license reference", "Pending review"], ["Artifact origin reference", "provider-batch-1130"],
      ["Proposed publication time (ISO UTC)", "2026-12-03T00:00:00Z"]])
      await page.getByLabel(label, { exact: true }).fill(value);
    await page.getByLabel("Proposed storage boundary", { exact: true }).selectOption("participant_local");
    await page.getByLabel("Requested purpose", { exact: true }).selectOption("evaluation");
    await page.getByRole("button", { name: "Keep unregistered metadata draft" }).click();
    await page.getByRole("link", { name: /LOCAL-DATA-[a-f0-9-]+ v1 · Session 11 draft ledger/ }).click();
    await page.getByRole("heading", { name: "This draft is not a usable dataset version" }).waitFor();
    const draft = (await page.getByRole("region", { name: "This draft is not a usable dataset version" }).innerText()).replace(/\s+/g, " ");
    assert.match(draft, /Reads raw records: no/);
    assert.match(draft, /Owner API dataset detail with snapshot, use and output/);
    note(width, "metadata draft", draft.slice(0, 400));
    await page.screenshot({ path: `${output}/draft-${width}.png`, fullPage: true });

    assert.deepEqual(errors, []);
    await context.close();
  }

  // 8. Tab/Enter navigation at desktop width. macOS native option menus require
  // selectOption in automation: https://github.com/microsoft/playwright/issues/28860
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(base + "/data");
  await page.getByRole("heading", { level: 2, name: "DS-0102 v3 · SME repayment ledger" }).waitFor();
  // This dated action appears after hydration; do not race its focus effects.
  await page.getByRole("link", { name: "Check MDL-0012 v0.5 readiness with DS-0102 v3" }).waitFor();
  let reached = false;
  for (let i = 0; i < 80 && !reached; i++) {
    await page.keyboard.press("Tab");
    reached = await page.evaluate(() => document.activeElement?.getAttribute("name") === "dataset");
  }
  assert.ok(reached, "the version selector is reachable by Tab");
  const keyboardBefore = await page.evaluate(() => ({ tag: document.activeElement?.tagName,
    id: document.activeElement?.id, name: document.activeElement?.getAttribute("name") }));
  const selectionMethod = process.platform === "darwin" ? "selectOption (macOS native-menu limitation)" : "ArrowUp";
  if (process.platform === "darwin") await page.locator('select[name="dataset"]').selectOption("DS-0102@2");
  else await page.keyboard.press("ArrowUp"); // v3 -> v2 (options are ordered v1, v2, v3)
  writeFileSync(`${output}/keyboard-observation.json`, JSON.stringify({ before: keyboardBefore,
    after: await page.evaluate(() => ({ tag: document.activeElement?.tagName, id: document.activeElement?.id,
      name: document.activeElement?.getAttribute("name"), selected: document.querySelector('select[name="dataset"]')?.value })) }, null, 2) + "\n");
  assert.equal(await selectedOption(page), "DS-0102@2");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Open dataset version");
  await page.keyboard.press("Enter");
  await page.waitForURL(/dataset=DS-0102%402/);
  await page.getByRole("heading", { level: 2, name: "DS-0102 v2 · SME repayment ledger" }).waitFor();
  const link = page.getByRole("link", { name: "Open the current version, DS-0102 v3" });
  await link.focus();
  const focusVisible = await link.evaluate((el) => getComputedStyle(el).outlineStyle !== "none" || getComputedStyle(el).boxShadow !== "none");
  await page.keyboard.press("Enter");
  await page.waitForURL(/dataset=DS-0102%403&compare=DS-0102%402/);
  await page.goBack();
  await page.waitForURL(/dataset=DS-0102%402$/);
  // The history URL can update before React commits the restored page.
  await page.getByRole("heading", { level: 2, name: "DS-0102 v2 · SME repayment ledger" }).waitFor();
  await page.locator("#h-selected-version:focus").waitFor();
  assert.equal(await selectedOption(page), "DS-0102@2");
  observations.push({ width: 1440, check: "keyboard", detail: { selectorReachable: true, selectionMethod,
    focusIndicatorOnNextAction: focusVisible,
    flow: "Tab to selector, choose v2, Tab+Enter to open, Enter on next action, Back restored v2" } });
  await context.close();
} finally {
  await browser.close();
}
const result = { base, testedAt: new Date().toISOString(), platform: process.platform, browserVersion: browser.version(),
  browserExecutable: process.env.CHROMIUM_EXECUTABLE_PATH || "Playwright managed Chromium", observations };
writeFileSync(`${output}/browser-results-${new URL(base).hostname}.json`, JSON.stringify(result, null, 1) + "\n");
console.log(JSON.stringify({ base, checks: observations.length }, null, 1));
