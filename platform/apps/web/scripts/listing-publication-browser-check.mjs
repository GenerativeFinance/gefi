// #106 publisher review and demo publication on /marketplace: per-version checks derived from
// fixture records (expired permission, stale evidence, unsupported runtime), refusals that change
// nothing, publisher → reviewer → demo-published → withdrawn. 1440, 1024, 390 and 320 px.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-listing-publication";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const results = [];
const flow = page.locator('[data-testid="listing-publication"]');
const result = flow.locator('[data-testid="publication-result"]');
const failingChecks = () => flow.locator('[data-check][data-passed="false"]').evaluateAll((l) => l.map((e) => e.dataset.check));
const check = async (key) => (await flow.locator(`[data-check="${key}"]`).innerText()).replace(/\s+/g, " ");
const actAs = (name) => flow.getByLabel("Act as (demo person)").selectOption({ label: name });
const press = (name) => flow.getByRole("button", { name, exact: true }).click();

try {
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await page.goto(base + "/marketplace");
    await flow.scrollIntoViewIfNeeded();
    assert.match(await flow.locator('[data-version-state="0.4"]').innerText(), /Blocked by its records: data permission in force/);
    assert.match(await flow.locator('[data-version-state="0.5"]').innerText(), /all hold/);
    assert.match(await flow.locator('[data-version-state="0.6"]').innerText(), /approved review for this version; evaluation of this exact version; runtime buyers can use/);
    assert.deepEqual(await failingChecks(), ["claims", "disclosure"]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `page overflow ${overflow}px at ${width}`);
    const inner = await flow.evaluate((s) => s.scrollWidth - s.clientWidth);
    assert.ok(inner <= 0, `section overflow ${inner}px at ${width}`);
    await flow.screenshot({ path: `${output}/publication-${width}.png` });
    results.push({ width, height, overflow, inner, failing: await failingChecks() });
  }

  // Keyboard-led journey at 390.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + "/marketplace");
  const submit = flow.getByRole("button", { name: "Submit for review", exact: true });
  await submit.focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.dataset.testid === "publication-result");
  assert.equal(await result.getAttribute("data-outcome"), "refused");
  assert.match(await result.innerText(), /Not submitted: 2 checks must pass first/);
  assert.match(await flow.locator('[data-testid="publication-status"]').innerText(), /Draft · not submitted/);
  results.push({ step: "submit while blocked", result: await result.innerText() });

  // No permission: an analyst's edit is refused and changes nothing.
  await actAs("Lena Park (demo)");
  await flow.locator('[data-testid="disclose"]').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="publication-result"]')?.textContent.includes("only the publisher"));
  assert.equal(await flow.locator('[data-testid="disclose"]').isChecked(), false);
  results.push({ step: "analyst edits", result: await result.innerText() });

  // Version states derived from records.
  await actAs("Priya Nair (demo)");
  await flow.getByRole("radio", { name: /v0\.6/ }).check();
  assert.deepEqual(await failingChecks(), ["review", "evaluation", "runtime", "claims"]);
  assert.match(await check("evaluation"), /Stale evidence: EVAL-0440 evaluates v0\.5, not v0\.6/);
  assert.match(await check("runtime"), /Unsupported runtime: GPU runtime \(planned\)/);
  await flow.screenshot({ path: `${output}/v06-390.png` });
  await flow.getByRole("radio", { name: /v0\.4/ }).check();
  assert.match(await check("permission"), /Expired permission: GR-0031 for DS-0112 ended 30 Nov 2026/);
  await flow.getByRole("radio", { name: /v0\.5/ }).check();

  // Recover: remove the unsupported claim, disclose the condition, using the keyboard.
  const c3 = flow.locator('[data-claim="C-3"]');
  await c3.focus();
  await page.keyboard.press("Space");
  const disclose = flow.locator('[data-testid="disclose"]');
  await disclose.focus();
  await page.keyboard.press("Space");
  assert.deepEqual(await failingChecks(), []);
  assert.match(await flow.locator("#lp-checks").textContent(), /all 6 pass/);
  await submit.focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector('[data-testid="publication-result"]')?.dataset.outcome === "done");
  assert.match(await flow.locator('[data-testid="publication-status"]').innerText(), /Submitted · waiting for review/);
  assert.equal(await flow.getByRole("radio", { name: /v0\.5/ }).isDisabled(), true, "version locked in review");

  // The publisher cannot approve; the reviewer must give a reason to request changes.
  await press("Approve and publish (demo)");
  assert.match(await result.innerText(), /only the reviewer can/);
  await actAs("Tomás Weber (demo)");
  await press("Request changes");
  assert.match(await result.innerText(), /Say what must change/);
  await flow.getByLabel("Change request (reviewer)").fill("Name the fixture split in the evaluation claim.");
  await press("Request changes");
  assert.match(await flow.locator('[data-testid="publication-status"]').innerText(), /Changes requested · reviewer: Name the fixture split/);
  await actAs("Priya Nair (demo)");
  await press("Submit for review");
  await actAs("Tomás Weber (demo)");
  await press("Approve and publish (demo)");
  const preview = flow.locator('[data-testid="listing-preview"]');
  assert.equal(await preview.getAttribute("data-status"), "published");
  const previewText = (await preview.innerText()).replace(/\s+/g, " ");
  assert.match(previewText, /MDL-0012 v0\.5/);
  assert.match(previewText, /AUC 0\.781 on a fixture split \(EVAL-0440\)/);
  assert.doesNotMatch(previewText, /Outperforms/);
  assert.match(previewText, /DS-0115 is excluded from training/);
  assert.match(previewText, /no price or term has been approved/);
  await flow.screenshot({ path: `${output}/published-390.png` });
  results.push({ step: "published", preview: previewText.slice(0, 200) });

  await actAs("Priya Nair (demo)");
  await press("Withdraw the listing");
  assert.equal(await preview.getAttribute("data-status"), "withdrawn");
  assert.match(await result.innerText(), /existing demo licences keep read access/);
  assert.deepEqual(await flow.getByRole("group", { name: "Simulated actions" }).getByRole("button").allInnerTexts(), ["Start a new draft", "Restart the simulation"]);
  const log = flow.locator('[data-testid="publication-log"] li');
  assert.equal(await log.count(), 9);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, `overflow after journey ${overflow}`);
  await flow.screenshot({ path: `${output}/withdrawn-390.png` });
  results.push({ step: "withdrawn", logSteps: await log.count(), result: await result.innerText() });

  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ base, results }, null, 2));
  console.log(JSON.stringify(results, null, 1));
} finally {
  await browser.close();
}
