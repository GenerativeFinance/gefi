// Browser check of /evaluation/evidence (#103): published study evidence vs the selected run, checks on a changed
// result, phone ordering (outcome and limitation before raw data), keyboard run selection, 1440 / 1024 / 390 px.
//   WEB_TEST_URL=http://127.0.0.1:3216 node scripts/evaluation-evidence-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3216").replace(/\/$/, "");
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-evaluation-evidence";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const results = [];
const top = async (locator) => (await locator.boundingBox()).y;
try {
  for (const width of [1440, 1024, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    page.on("dialog", (dialog) => dialog.accept());
    const steps = [];
    const response = await page.goto(`${base}/evaluation/evidence`);
    assert.equal(response.status(), 200);
    await page.getByTestId("selected-outcome").waitFor();
    if (width === 390) await page.screenshot({ path: `${output}/evidence-390-first-screen.png` });
    const selected = page.getByTestId("selected-run");
    await selected.getByRole("heading", { name: "Your selected run · Atlas Runway Plan · RUN-2291" }).waitFor();
    assert.match(await page.getByTestId("checks-summary").textContent(), /^Only the reconciliation below has run on RUN-2291; no published study check has run on it\.$/);
    await page.getByTestId("check-reconciliation").getByText("Passed on this run").waitFor();
    await page.getByTestId("check-gf-m38").getByText("Not run on this run").waitFor();
    await page.getByTestId("check-eng-28").getByText("Does not apply to this run").waitFor();
    steps.push("RUN-2291: reconciliation passed in this browser; GF-M38 checks not run on it; ENG-28 does not apply");

    // Published evidence is a separate region whose heading says it was not computed from the run.
    const published = page.getByRole("region", { name: "Published study evidence · not computed from your run" });
    await published.waitFor();
    assert.equal(await selected.evaluate((node, other) => !!(node.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING),
      await published.elementHandle()), true);
    // Outcome and limitation come before raw data at every width (checked on the phone layout too).
    const order = [await top(page.getByTestId("selected-outcome")), await top(page.getByTestId("selected-limitation")),
      await top(page.getByTestId("m38-outcome")), await top(page.getByTestId("m38-limitation")),
      await top(page.getByRole("region", { name: "GF-M38 registered criteria" })),
      await top(page.getByTestId("eng28-outcome")), await top(page.getByTestId("eng28-limitation")),
      await top(page.getByRole("region", { name: "ENG-28 registered criteria" }))];
    assert.deepEqual(order, [...order].sort((a, b) => a - b), `vertical order at ${width}: ${order}`);
    steps.push("order: selected outcome → its limitation → GF-M38 outcome → limitation → criteria table → ENG-28 outcome → limitation → criteria table");

    // GF-M38: the 24 checks and the cases they covered.
    await page.getByTestId("m38-outcome").getByText("24 of 24 hand-derived checks match the recorded engine output across 7 cases").waitFor();
    await page.getByTestId("m38-checks").locator("summary").first().click();
    assert.equal(await page.getByTestId("m38-checks").locator(".chip.ok").count(), 24);
    await page.getByTestId("m38-check-reference-hires-and-seed-projection.periods.0.closingMinor")
      .getByText("expected 64000 (640.00 USD) · observed 64000 (640.00 USD)").waitFor();
    await page.getByRole("region", { name: "Case stale-blocked" }).getByRole("heading", { name: /stale-blocked · refused: / }).waitFor();
    steps.push("GF-M38: expanded 24 checks across 7 cases, all matching; refused cases are labelled");

    // ENG-28: population, baseline, units, interval, exclusions, unavailable reasons, earlier attempts.
    const eng = page.getByTestId("study-eng-28");
    await eng.getByText(/976 scored units from 153 entities at 7 origins \(2025-01 to 2026-07\)/).waitFor();
    await eng.getByText(/seasonal_naive_bootstrap/).first().waitFor();
    await page.getByTestId("eng28-outcome").getByText(/−0\.195 months of receipts .*−0\.220 to −0\.172, 153 entities/).waitFor();
    await page.getByTestId("eng28-unavailable").getByText(/7 of 976 units; the rule is scored on 969\. Recorded reason last_month_unreported/).waitFor();
    const attempts = page.getByTestId("eng28-attempts");
    await attempts.getByTestId("eng28-attempt-1").filter({ hasText: /cashflow-generator-1\.0\.0 incomplete[\s\S]*singular_design/ }).waitFor();
    await attempts.getByTestId("eng28-attempt-2").filter({ hasText: /Failed criteria: coverage-50 failed, coverage-90 failed/ }).waitFor();
    await page.getByTestId("eng28-excluded").locator("summary").click();
    assert.equal(await page.getByTestId("eng28-excluded").locator("li").count(), 144);
    steps.push("ENG-28: population, baseline, unit and interval shown; 7 missing static runways with recorded reason; attempts 1–4 with failed criteria; 144 exclusions listed");

    const spin = published.getByRole("region", { name: /GF-M25 Spin-Off Model/ });
    const openCase = async (name) => {
      const summary = spin.getByText(name, { exact: true });
      await summary.click();
      return summary.locator("..");
    };
    const expectRow = async (section, label, value) => {
      const row = section.getByRole("row").filter({ has: page.getByRole("rowheader", { name: label, exact: true }) });
      await row.getByRole("cell", { name: value, exact: true }).waitFor();
    };
    const worked = await openCase("Worked separation · revenue allocation");
    const usage = await openCase("Usage allocation · same standalone assumptions");
    const shortened = await openCase("Shorter transition services");
    for (const [view, parent, spinCo] of [[worked, "USD 2.45", "USD 1.15"], [usage, "USD 2.45", "USD 1.15"], [shortened, "USD 2.35", "USD 1.25"]]) {
      for (const [label, value] of [
        ["Original perimeter", "USD 4.00"], ["Net separation adjustment", "USD −0.40"],
        ["Parent operating cash", parent], ["SpinCo operating cash", spinCo],
        ["Reconciliation residual", "USD 0.00"], ["Stranded within Parent cost", "USD 0.10"],
      ]) await expectRow(view, label, value);
    }
    await expectRow(worked, "it", "USD 0.60");
    await expectRow(worked, "it", "USD 0.40");
    await expectRow(usage, "it", "USD 0.33");
    await expectRow(usage, "it", "USD 0.67");
    await expectRow(shortened, "Transition fee from SpinCo to Parent", "USD 0.10");
    const deficit = await openCase("SpinCo funding shortfall");
    await expectRow(deficit, "SpinCo funding gap", "USD 1.55");
    const excess = await openCase("Rejected · shared pool overallocated");
    const delayed = await openCase("Delayed separation · standalone costs unresolved");
    for (const [view, code] of [[excess, "POOL_OUTCOME_CONSERVATION"], [delayed, "MISSING_POOL_OUTCOME"]]) {
      await view.getByText(code, { exact: true }).waitFor();
      assert.equal(await view.getByRole("table").count(), 0);
    }
    steps.push("GF-M25: allocation basis, both entities, adjustment, stranded costs, cash bridge, funding shortfall, rejected over-allocation and unresolved delay");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `${width}: horizontal overflow ${overflow}px`);
    await page.screenshot({ path: `${output}/evidence-${width}.png`, fullPage: width !== 1440 });

    // Apply all three published-study filters and reconcile the count with exact rendered rows.
    const form = published.getByRole("form", { name: "Filter published studies" });
    const family = form.getByLabel("Model family");
    const outcome = form.getByLabel("Recorded outcome");
    const period = form.getByLabel("Forecast origin year");
    const submit = form.getByRole("button", { name: "Apply filters" });
    async function expectRows(ids) {
      await published.getByRole("status").getByText(`Showing ${ids.length} of 4 published studies`, { exact: true }).waitFor();
      assert.deepEqual(await published.locator("[data-study-id]").evaluateAll((rows) => rows.map((row) => row.dataset.studyId)), ids);
    }
    const allStudies = ["GF-M38", "ENG-28", "GF-M49-FA", "GF-M50-SC"];
    await expectRows(allStudies);
    await page.goto(`${base}/evaluation/evidence?run=RUN-2291`);
    await family.selectOption("Treasury");
    await outcome.selectOption("failed");
    await period.selectOption("2026");
    await submit.focus();
    await page.keyboard.press("Enter");
    await expectRows(["GF-M49-FA"]);
    const filtered = new URL(page.url());
    assert.deepEqual(Object.fromEntries(filtered.searchParams), { run: "RUN-2291", family: "Treasury", outcome: "failed", period: "2026" });
    await published.getByTestId("gf-m49-fa-study").getByText("failed", { exact: true }).first().waitFor();
    // #1550: cash gaps missed and false alarms, counted from the stored rows, sit under the failed criteria.
    const m49 = published.getByTestId("gf-m49-fa-study");
    const gapCounts = m49.getByTestId("gf-m49-fa-cash-gap-counts");
    await gapCounts.getByText("Counted later from the stored rows. Not a registered criterion, and it does not change the failed result.", { exact: true }).waitFor();
    const gapTable = gapCounts.getByRole("region", { name: "GF-M49-FA cash gaps missed and false alarms" });
    const gapRow = async (name) => (await gapTable.getByRole("row", { name: new RegExp(`^${name}`) }).getByRole("cell").allInnerTexts()).map((text) => text.trim());
    assert.deepEqual(await gapRow("Model under study"), ["169 of 426", "119 of 1,682"]);
    assert.deepEqual(await gapRow("Due-date baseline"), ["316 of 426", "3 of 1,682"]);
    assert.ok((await gapCounts.boundingBox()).y > (await m49.getByRole("region", { name: "GF-M49-FA criteria" }).boundingBox()).y);
    assert.equal(await published.getByTestId("gf-m50-sc-cash-gap-counts").count(), 0);
    await gapTable.focus();
    assert.ok(await gapTable.evaluate((element) => element === document.activeElement));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
    await page.reload();
    await expectRows(["GF-M49-FA"]);
    await period.selectOption("no-dated-origins");
    await submit.focus();
    await page.keyboard.press("Enter");
    await expectRows([]);
    await published.getByText(/No published studies match these filters/).waitFor();
    await page.goBack();
    await expectRows(["GF-M49-FA"]);
    assert.equal(page.url(), filtered.href);
    assert.deepEqual(await Promise.all([family.inputValue(), outcome.inputValue(), period.inputValue()]), ["Treasury", "failed", "2026"]);
    await form.getByRole("link", { name: "Clear filters" }).focus();
    await page.keyboard.press("Enter");
    await expectRows(allStudies);
    assert.equal(new URL(page.url()).search, "?run=RUN-2291");
    await selected.getByRole("heading", { name: /RUN-2291/ }).waitFor();
    steps.push("published filters: 4/4 → Treasury + failed + 2026 = GF-M49-FA (1/4), with 169/426 and 316/426 gaps missed and 119/1,682 and 3/1,682 false alarms; reload; no dated origins (0/4); browser Back restores row and controls; keyboard clear restores 4/4 and RUN-2291");

    // Change an assumption; the new result says which checks have run on it.
    if (width === 1440 || width === 390) {
      await page.goto(`${base}/models/builder?model=MDL-0007&source=demo&run=RUN-2291`);
      await page.getByLabel(/· A-03/).fill("0.03");
      await page.getByRole("button", { name: "Calculate local snapshot" }).click();
      await page.waitForURL((url) => /^LOCAL-RUN-/.test(url.searchParams.get("run") ?? ""));
      const local = new URL(page.url()).searchParams.get("run");
      await page.getByRole("navigation", { name: "Financial journey" }).getByRole("link", { name: "Evaluation" }).click();
      await page.waitForURL(/\/evaluation\?/);
      await page.getByRole("link", { name: "Evidence and checks for the selected run" }).click();
      await page.waitForURL((url) => url.pathname === "/evaluation/evidence" && url.searchParams.get("run") === local);
      await page.getByTestId("checks-summary").filter({ hasText: `You changed assumptions (ASM-0007 session revision` }).waitFor();
      // The run is named by its changed input; its exact ID is on the page once, with a button to copy it.
      await page.getByRole("heading", { name: "Your selected run · Atlas Runway Plan · Custom 0.03% growth" }).waitFor();
      assert.equal((await page.locator("#workspace-main").innerText()).split(local).length, 2);
      await page.getByRole("button", { name: `Copy ID ${local}` }).waitFor();
      assert.match(await page.getByTestId("checks-summary").textContent(), /Only the reconciliation below has run on Custom 0\.03% growth; no published study check has run on it/);
      await page.getByTestId("check-reconciliation").getByText("Recomputed in this browser for Custom 0.03% growth").waitFor();
      await page.getByTestId("check-gf-m38").getByText("Not run on this run").waitFor();
      steps.push(`changed A-03 to 0.03 → ${local}; evidence page states only the browser reconciliation ran on it`);

      // Keyboard: choose another run in this session; the summary updates (polite live region).
      const chooser = page.getByLabel("Run in this session");
      await chooser.focus();
      await page.keyboard.press("Home");
      await page.waitForURL((url) => url.searchParams.get("run") === "RUN-2291");
      await page.getByTestId("checks-summary").filter({ hasText: "run on RUN-2291" }).waitFor();
      steps.push("keyboard: run chooser Home → RUN-2291; checks summary updated");
      await page.screenshot({ path: `${output}/evidence-changed-${width}.png` });
    }
    results.push({ width, steps });
    await context.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ base, results }, null, 2));
  console.log(JSON.stringify({ base, widths: results.map((r) => r.width), pageErrors: 0, evidence: output }));
} finally {
  await browser.close();
}
