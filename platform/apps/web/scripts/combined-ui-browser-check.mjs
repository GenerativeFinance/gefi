// Combined check for #424 + #431 + #434 (and the public pages from #435).
// Sequence: enter 3% -> run two scenarios -> compare -> swap -> type a private review
// rationale -> follow an assumption citation -> return -> export twice (default and opt-in).
// Reopens both files. Desktop and 390 px; keyboard for entry, calculation, swap and opt-in.
// WEB_TEST_URL may be a dev server or a unique Cloudflare Pages deployment URL.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3216").replace(/\/$/, "");
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s04-combined";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];
const errors = [];
// Amounts are written with a true minus sign (U+2212), never a hyphen (#96).
const amount = (text) => Number(text.replace(/\u2212/g, "-").replace(/[^0-9-]/g, ""));
const params = (page) => Object.fromEntries(new URL(page.url()).searchParams);
// A run calculated in the tab is called by its name in sentences; its exact ID stays in addresses and files.
const names = new Map();
const nameOf = (id) => names.get(id) ?? id;
async function delta(page) {
  const { run, compare } = params(page);
  await page.waitForFunction(
    ([r, c]) => {
      const t = document.querySelector('[data-testid="comparison-delta"]')?.textContent.replace(/\s+/g, " ") ?? "";
      return t.includes(`Base ${r} closes`) && t.includes(`comparison ${c} closes`);
    },
    [nameOf(run), nameOf(compare)],
  );
  return (await page.getByTestId("comparison-signed").first().innerText()).replace(/^USD\s*/, "");
}
async function noOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `${label}: horizontal overflow ${overflow}px`);
}
async function calculate(page, percent) {
  const field = page.getByLabel(/Revenue growth · A-03/);
  await field.focus();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type(percent);
  await page.getByTestId("reading-A-03").filter({ hasText: `Read as ${percent}% per month` }).waitFor();
  const before = params(page).run;
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.searchParams.get("run") !== before && /^LOCAL-RUN-/.test(url.searchParams.get("run") ?? ""));
  names.set(params(page).run, `Custom ${percent}% growth`);
  return params(page).run;
}
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    page.on("dialog", (dialog) => dialog.accept());
    const steps = [];

    // Public entry points render without overflow.
    for (const path of ["/", "/home"]) {
      const response = await page.goto(`${base}${path}`);
      assert.equal(response.status(), 200, path);
      await page.getByRole("main").waitFor();
      await noOverflow(page, `${width} ${path}`);
      await page.screenshot({ path: `${output}/${width}${path === "/" ? "-landing" : "-home"}.png` });
      steps.push(`${path}: 200, no horizontal overflow`);
    }

    // 1. Enter 3% and calculate; 2. a second scenario at 2.5%.
    await page.goto(`${base}/models/builder?model=MDL-0007&source=demo&run=RUN-2291`);
    const first = await calculate(page, "3");
    assert.equal(await page.getByTestId("selected-closing").innerText(), "−927,715");
    steps.push(`typed 3 (read as 3% per month · 0.03), Enter → ${first}, closing −927,715`);
    const second = await calculate(page, "2.5");
    steps.push(`typed 2.5, Enter → ${second}`);
    assert.notEqual(first, second);

    // 3. Compare the two local runs.
    await page.getByLabel("Compare with").selectOption(first);
    await page.waitForURL((url) => url.searchParams.get("run") === second && url.searchParams.get("compare") === first);
    const forward = await delta(page);
    assert.match(forward, /^−/, "2.5% ends below 3%");
    await page.getByTestId("differs-A-03").filter({ hasText: "2.5% per month" }).waitFor();
    steps.push(`compared ${second} with ${first}: ${forward}`);
    await noOverflow(page, `${width} comparison`);

    // 4. Swap with the keyboard; the signed difference reverses.
    await page.getByRole("button", { name: "Swap base and comparison" }).focus();
    await page.keyboard.press("Enter");
    await page.waitForURL((url) => url.searchParams.get("run") === first && url.searchParams.get("compare") === second);
    const swapped = await delta(page);
    assert.equal(amount(swapped), -amount(forward));
    steps.push(`swapped (keyboard): ${swapped}`);

    // 5. Private review rationale on the base run; 6. follow the A-03 citation; 7. return.
    await page.getByRole("navigation", { name: "Financial journey" }).getByRole("link", { name: "Review packet" }).click();
    await page.waitForURL(/\/reviews\?/);
    assert.equal(await delta(page), swapped);
    const rationale = `Private note ${width}: confirm the 3% growth source before release.`;
    await page.getByLabel("Reason and remaining conditions").fill(rationale);
    await page.getByRole("row", { name: /A-03.*Revenue growth/ }).getByRole("cell", { name: "3% per month", exact: true }).waitFor();
    await page.getByRole("link", { name: /A-03 Revenue growth: open/ }).click();
    await page.waitForURL(/\/models\/builder\?.*#draft-A-03/);
    await page.getByTestId("return-to-review").getByRole("link", { name: "Return to the review packet" }).click();
    await page.waitForURL(/\/reviews\?.*#decision-reason/);
    assert.equal(await page.getByLabel("Reason and remaining conditions").inputValue(), rationale);
    steps.push("typed rationale, followed A-03 citation to the builder, returned: text intact");
    await page.getByRole("button", { name: "Keep decision draft in this session" }).click();
    await page.getByRole("status").filter({ hasText: `Draft saved in this session for ${nameOf(first)}. Not submitted. No one was notified.` }).waitFor();

    // 8. Export twice: default (draft excluded) and opt-in (keyboard Space).
    await page.getByRole("navigation", { name: "Financial journey" }).getByRole("link", { name: "Reports" }).click();
    await page.waitForURL(/\/reports\?/);
    const exportFile = async (name, optIn) => {
      await page.getByRole("button", { name: "Preview JSON export" }).click();
      const dialog = page.getByRole("dialog", { name: "Export selected snapshot" });
      assert.equal(await dialog.getByTestId("export-run").textContent(), first);
      // G02-S14: the scope is an explicit choice; nothing is preselected.
      await dialog.getByRole("radio", { name: `This run compared with ${second}` }).check();
      assert.match(await dialog.getByTestId("export-comparison").textContent(), new RegExp(`${first} minus ${second} closing cash = USD \\${swapped[0]}`));
      const option = dialog.getByRole("checkbox", { name: `Include my unsubmitted review draft for ${first}` });
      assert.equal(await option.isChecked(), false, "opt-in starts off");
      if (optIn) {
        await option.focus();
        await page.keyboard.press("Space");
        await dialog.getByTestId("export-draft-state").filter({ hasText: "Included" }).waitFor();
      }
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        dialog.getByRole("button", { name: "Download selected demo report (JSON)" }).click(),
      ]);
      const file = `${output}/${width}-${name}.json`;
      await download.saveAs(file);
      return file;
    };
    const defaultFile = await exportFile("default", false);
    const optInFile = await exportFile("opt-in", true);
    await noOverflow(page, `${width} reports`);

    // Reopen both files.
    const defaultText = readFileSync(defaultFile, "utf8");
    const optInText = readFileSync(optInFile, "utf8");
    const off = JSON.parse(defaultText);
    const on = JSON.parse(optInText);
    assert.ok(!defaultText.includes(rationale), "default export omits the draft text");
    assert.equal(off.unsubmittedDecisionDraft, null);
    assert.equal(off.unsubmittedDecisionDraftInclusion, "excluded");
    assert.equal(on.unsubmittedDecisionDraft.reason, rationale);
    assert.equal(on.unsubmittedDecisionDraft.runId, first);
    for (const file of [off, on]) {
      assert.equal(file.runId, first);
      assert.equal(file.comparison.baseRunId, first);
      assert.equal(file.comparison.comparisonRunId, second);
      assert.equal(Math.round(file.comparison.closingDifference), amount(swapped));
      assert.equal(Math.sign(file.comparison.closingDifference), -Math.sign(amount(forward)));
      const growth = file.assumptions.find((a) => a.id === "A-03");
      assert.equal(growth.value, 0.03);
      assert.equal(growth.display, "3% per month");
      assert.equal(Math.round(file.summary.closing), -927715);
    }
    steps.push(`exported default and opt-in for ${first} vs ${second}; reopened: draft absent / present, difference ${off.comparison.closingDifference.toFixed(2)}`);
    results.push({ width, first, second, forward, swapped, steps });
    await context.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ base, results }, null, 2));
  console.log(JSON.stringify({ base, widths: results.map((r) => r.width), steps: results[0].steps.length, pageErrors: 0, evidence: output }));
} finally {
  await browser.close();
}
