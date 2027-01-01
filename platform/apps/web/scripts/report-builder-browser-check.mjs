// #108 report builder on /reports. Success: a model-evidence report for named recipients is
// generated and downloaded with pinned versions. Failure and recovery: a portfolio scenario
// report blocked by a missing source (RB-0012) until it is removed; staleness after a source
// change withholds the download until regenerated; VaR totals refused. 1440, 1024, 390, 320 px.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { answers } from "./page-ready.mjs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-report-builder";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage({ acceptDownloads: true });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const results = [];
const rb = page.getByTestId("report-builder");
const exportState = () => rb.getByTestId("rb-export").getAttribute("data-state");
const download = rb.getByRole("button", { name: "Download preview (JSON)" });
const active = () => page.evaluate(() => document.activeElement?.closest("[data-testid]")?.dataset.testid ?? document.activeElement?.tagName);
const previewFields = () => rb.getByTestId("rb-preview").locator("dl dt").evaluateAll((terms) =>
  Object.fromEntries(terms.map((term) => [
    term.textContent, term.nextElementSibling.textContent,
  ])),
);
async function savedReport(name) {
  const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
  const saved = `${output}/${name}.json`;
  await file.saveAs(saved);
  return JSON.parse(readFileSync(saved, "utf8"));
}
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

try {
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await page.goto(base + "/reports?run=RUN-2291");
    await rb.scrollIntoViewIfNeeded();

    // The form starts on the runs selected on the page and says what is missing before anything is attempted.
    assert.equal(await rb.getByRole("radio", { name: /Scenario comparison report/ }).isChecked(), true);
    assert.equal(await exportState(), "blocked");
    assert.match(await rb.getByTestId("rb-export").innerText(), /Not generated · no file exists yet · Still needed: a purpose\.$/);
    assert.equal(await page.locator("#rb-field-purpose").evaluate((el) => document.getElementById(el.getAttribute("aria-describedby")).textContent),
      "Needed before a preview can be made. It is printed on the report.");

    // Model-evidence report: blocked without a purpose; named recipients need a person.
    await rb.getByRole("radio", { name: /Model evidence report/ }).check();
    assert.equal(await exportState(), "blocked");
    assert.doesNotMatch(await rb.getByTestId("rb-export").innerText(), /Blocked/, "nothing is called blocked before the first attempt");
    assert.equal(await download.count(), 0, "no download before a preview exists");
    await rb.getByRole("radio", { name: /Named recipients/ }).check();
    await rb.getByRole("button", { name: "Generate preview" }).click();
    const issues = rb.getByTestId("rb-issues");
    assert.match(await issues.innerText(), /2 items need attention/);
    assert.match(await issues.innerText(), /Say what decision or audience/);
    assert.match(await issues.innerText(), /Choose at least one named recipient/);
    assert.equal(await active(), "rb-issues", "focus moves to the issue summary");
    assert.match(await rb.getByTestId("rb-export").innerText(), /Blocked · fix the items above · no download is offered\.$/);
    assert.equal(await rb.getByLabel("Purpose (required)").getAttribute("aria-invalid"), "true");

    // Each summary item is a link to its field; the same correction sits beside the field.
    const title = await rb.getByLabel("Title").inputValue();
    const describedText = (field) => page.locator(`#rb-field-${field}`).evaluate((el) =>
      document.getElementById(el.getAttribute("aria-describedby"))?.textContent ?? "");
    const links = issues.getByRole("link");
    assert.equal(await links.count(), 2);
    for (const link of await links.all()) assert.ok((await link.boundingBox()).height >= 43.5, "issue link height");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    assert.equal(await page.evaluate(() => document.activeElement.id), "rb-field-purpose", "the first link opens Purpose");
    assert.equal(await describedText("purpose"), "Say what decision or audience this report is for.");
    await links.nth(1).focus();
    await page.keyboard.press("Enter");
    assert.ok(await page.evaluate(() => document.activeElement.matches("#rb-field-recipients input[type=checkbox]")), "the second link opens the recipients");
    assert.equal(await describedText("recipients"), "Choose at least one named recipient, or pick another visibility.");
    assert.ok(await rb.getByRole("radio", { name: /Named recipients/ }).isChecked(), "the visibility is kept");
    assert.equal(await rb.getByLabel("Title").inputValue(), title, "the title is kept");
    assert.ok(!page.url().includes("#"), "the links do not change the address");
    assert.ok(await overflow() <= 0, `page overflow with errors at ${width}`);

    // A required source that is not cited: the link opens that source, not the first one. Re-cited in the original order.
    const cite = (id) => rb.locator(`[data-source="${id}"] input`);
    await cite("EVAL-0440").uncheck();
    await issues.getByRole("link", { name: /requires both MDL-0012 and its evaluation EVAL-0440/ }).press("Enter");
    assert.ok(await cite("EVAL-0440").evaluate((el) => el === document.activeElement), "the link opens the source that is not cited");
    await cite("REV-0058").uncheck();
    await cite("EVAL-0440").check();
    await cite("REV-0058").check();

    // Public is shown but refused.
    await rb.getByRole("radio", { name: /Public link/ }).check();
    await rb.getByRole("button", { name: "Generate preview" }).click();
    assert.match(await issues.innerText(), /A public link is not available/);
    await issues.getByRole("link", { name: /A public link is not available/ }).press("Enter");
    assert.equal(await page.evaluate(() => document.activeElement.value), "public", "the link opens the current visibility choice");

    // Success.
    await rb.getByRole("radio", { name: /Named recipients/ }).check();
    await rb.getByRole("checkbox", { name: "Tomás Weber" }).check();
    await rb.getByLabel("Purpose (required)").fill("Brief the credit committee on readiness");
    await rb.getByRole("button", { name: "Generate preview" }).click();
    await rb.getByTestId("rb-preview").waitFor();
    assert.equal(await exportState(), "ready");
    assert.equal(await active(), "rb-preview", "focus moves to the preview heading");
    const preview = (await rb.getByTestId("rb-preview").innerText()).replace(/\s+/g, " ");
    assert.match(preview, /Named recipients: Tomás Weber · not sent/);
    assert.match(preview, /MDL-0012 · Model · v0\.5 · sha256:7d1a…3c/);
    assert.match(preview, /EVAL-0440 · Evaluation · run 1 · evaluates MDL-0012 v0\.5/);
    assert.match(preview, /demo fixture data · simulated compute · not reviewed · no proof/i);
    const json = await savedReport(`model-evidence-${width}`);
    const displayed = await previewFields();
    assert.equal(json.period, displayed.Period);
    assert.equal(json.methodology, displayed.Methodology);
    assert.equal(json.purpose, displayed.Purpose);
    for (const source of json.sources) assert.ok(displayed.Sources.includes(`${source.id} · ${source.kind} · ${source.version}`));
    assert.equal(json.sourceStatus, "as_recorded");
    assert.deepEqual(json.sourceWarnings, []);
    assert.equal(json.format, "gefi.local-report-draft.v1");
    assert.deepEqual(json.audience, { visibility: "named", recipients: ["Tomás Weber"], delivered: false });
    assert.deepEqual(json.sources.map((s) => s.id), ["MDL-0012", "EVAL-0440", "REV-0058"]);
    await rb.screenshot({ path: `${output}/model-ready-${width}.png` });
    await rb.getByRole("radio", { name: /Public link/ }).check();
    assert.equal(await exportState(), "blocked", "switching a ready report to denied delivery withdraws the file");
    assert.equal(await download.count(), 0);
    assert.equal(await rb.getByTestId("rb-preview").count(), 0);
    await rb.getByRole("radio", { name: /Named recipients/ }).check();
    assert.equal(await exportState(), "ready");

    // Staleness after change: the download is withdrawn until regenerated.
    await rb.getByRole("button", { name: "Simulate a source change" }).click();
    assert.equal(await exportState(), "stale");
    assert.equal(await download.count(), 0, "a stale preview cannot be downloaded");
    assert.match(await rb.getByTestId("rb-stale").innerText(), /MDL-0012 v0\.6-draft was registered/);
    assert.match(await rb.locator("#rb-preview-h").innerText(), /· superseded$/);
    assert.equal(await active(), "rb-note");
    await rb.getByRole("button", { name: "Generate historical preview" }).click();
    assert.equal(await exportState(), "ready");
    assert.equal(await rb.getByTestId("rb-stale").count(), 0);
    assert.match(await rb.locator("#rb-preview-h").innerText(), /· historical sources$/);
    const historical = await savedReport(`model-historical-${width}`);
    assert.deepEqual(historical.sources, json.sources);
    assert.equal(historical.sourceStatus, "historical");
    assert.match(historical.sourceWarnings[0], /v0\.6-draft was registered.*v0\.5 only/);
    assert.match(await rb.getByTestId("rb-preview").innerText(), /v0\.6-draft was registered.*v0\.5 only/s);

    // An edit after generation means no file exists until generated again.
    await rb.getByLabel("Title").fill("MDL-0012 v0.5 evidence summary, revised");
    assert.equal(await exportState(), "not_generated");
    assert.equal(await download.count(), 0);
    assert.equal(await rb.getByTestId("rb-preview").count(), 0, "an outdated preview is not shown as this draft");

    // Portfolio scenario: missing source blocks; removing it recovers.
    await rb.getByRole("radio", { name: /Portfolio scenario report/ }).check();
    assert.equal(await rb.locator('[data-source="RB-0012"]').getAttribute("data-exists"), "false");
    await rb.getByLabel("Purpose (required)").fill("Scenario note for the investment committee");
    await rb.getByRole("button", { name: "Generate preview" }).click();
    assert.match(await issues.innerText(), /^The preview was not generated\. One item needs attention:\s+RB-0012 \(rebalance proposal\) no longer exists/);
    assert.equal(await exportState(), "blocked");
    await issues.getByRole("link", { name: /^RB-0012/ }).press("Enter");
    assert.ok(await page.evaluate(() => document.activeElement.matches('[data-source="RB-0012"] input')), "the link opens the missing source");
    assert.match(await describedText("sources"), /^RB-0012 \(rebalance proposal\) no longer exists/);
    await rb.locator('[data-source="RB-0012"] input').uncheck();
    assert.equal(await page.locator("#rb-field-sources").getAttribute("aria-describedby"), null, "a corrected field has no error");
    for (const id of ["VAR-10D-99", "VAR-1D-95-NVDA", "VAR-1D-95-VTI"]) await rb.locator(`[data-figure="${id}"]`).check();
    await rb.getByRole("button", { name: "Add a total of the selected figures" }).click();
    assert.match(await rb.getByTestId("rb-note").innerText(), /^Not added: these figures use different horizons or confidence levels \(1-day, 95% and 10-day, 99%\)/);
    await rb.getByRole("button", { name: "Generate preview" }).click();
    assert.equal(await exportState(), "ready");
    const tables = await rb.getByTestId("rb-preview").locator("table").evaluateAll((ts) => ts.map((t) => [t.dataset.basis, t.querySelectorAll("tbody tr").length, /total/i.test(t.querySelector("tbody").textContent)]));
    assert.deepEqual(tables, [["1-day, 95%", 3, false], ["10-day, 99%", 1, false]]);
    assert.deepEqual(await rb.getByTestId("rb-preview").locator("tbody td").allTextContents(), ["1,742", "905", "611", "7,615"]);
    const portfolio = await savedReport(`portfolio-${width}`);
    const portfolioView = await previewFields();
    assert.equal(portfolio.period, portfolioView.Period);
    assert.equal(portfolio.methodology, portfolioView.Methodology);
    assert.doesNotMatch(portfolio.methodology, /rebalance/i, "the excluded proposal cannot appear in the methodology");
    assert.deepEqual(portfolio.sources.map((source) => source.id), ["PF-01"]);
    assert.deepEqual(portfolio.riskFigures.map(({ horizonDays, confidence, figures, total }) =>
      [horizonDays, confidence, figures.map(({ valueUsd }) => valueUsd), total]), [
      [1, 0.95, [1742, 905, 611], null],
      [10, 0.99, [7615], null],
    ]);
    await rb.locator('[data-figure="VAR-10D-99"]').uncheck();
    await rb.getByRole("button", { name: "Add a total of the selected figures" }).click();
    assert.match(await rb.getByTestId("rb-note").innerText(), /already covers its positions.*double count/);
    assert.equal(await download.count(), 0, "edited figures require a new preview");
    await rb.locator('[data-figure="VAR-10D-99"]').check();
    const o = await overflow();
    assert.ok(o <= 0, `page overflow ${o}px at ${width}`);
    const inner = await rb.evaluate((s) => s.scrollWidth - s.clientWidth);
    assert.ok(inner <= 0, `builder overflow ${inner}px at ${width}`);
    await rb.screenshot({ path: `${output}/portfolio-ready-${width}.png` });
    results.push({ width, height, overflow: o, inner, tables });
  }

  // Keyboard-only success at 390: reach Generate by Tab and press Enter.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + "/reports?run=RUN-2291");
  await answers(page, "[data-testid=report-builder] :is(input, textarea)");
  await rb.getByLabel("Purpose (required)").focus();
  await page.keyboard.type("Keyboard-only brief");
  let steps = 0;
  while (!(await page.evaluate(() => document.activeElement?.textContent === "Generate preview")) && steps++ < 40) await page.keyboard.press("Tab");
  const ring = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  assert.notEqual(ring, "none", "visible focus on Generate preview");
  await page.keyboard.press("Enter");
  assert.equal(await exportState(), "ready");
  results.push({ keyboard: `Tab ×${steps} to Generate preview, Enter`, ring, state: "ready" });

  assert.deepEqual(errors, []);
  writeFileSync(`${output}/report-builder.json`, JSON.stringify({ base, results }, null, 2));
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
