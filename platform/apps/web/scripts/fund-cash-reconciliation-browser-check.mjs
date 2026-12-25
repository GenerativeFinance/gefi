import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

// Start the disposable serve-fund-cash-fixture.mts and point the production build at its API.
const destination = process.env.WEB_TEST_EVIDENCE;
if (!destination) throw new Error("Set WEB_TEST_EVIDENCE to a new output directory");
const directory = resolve(destination);
await mkdir(directory, { recursive: true });
const example = await readFile(new URL("../src/lib/m8/fund-cash-example.json", import.meta.url), "utf8");
const input = JSON.parse(example);
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const project = "fund151-fixture";
const api = "http://127.0.0.1:4789/v1/projects/" + project;
const registryVersion = "fund-cash-model-1_0_0";
const fixtureIdentity = { Authorization: "Bearer gho_valuationOwner" };

input.plan.lps[0].commitmentMinor = "60000";
input.plan.lps.push({ id: "LP-B", commitmentMinor: "40000", callFulfillmentPpm: 1000000 });
input.plan.recyclingLimitMinor = "1000";
input.plan.investmentPeriodEndExclusive = "2028-01-01";
input.plan.recyclingEndExclusive = "2028-01-01";
const exit = input.plan.periods[1];
Object.assign(exit, { lpDistributionsMinor: "9500", retainedForRecyclingMinor: "2000" });
input.plan.periods.push({ ...exit, startDate: "2027-01-01", endExclusive: "2028-01-01", lpDistributionsMinor: "0",
  portfolioDistributionsMinor: "0", retainedForRecyclingMinor: "0" });
input.investmentDetails.push({ id: "follow-A", companyId: "A", kind: "follow_on", periodIndex: 2, amountMinor: "1000", recycledMinor: "1000" });
input.feeTerms.amountsMinor.push("0");
input.minimumLiquidityMinor.push("0");
input.postingDates.push("2027-01-01");
Object.assign(input.valuation, { date: "2028-01-01", portfolioNavMinor: "600", otherAssetsMinor: "200",
  accruedLiabilitiesMinor: "100", accruedCarryMinor: "50" });
const delayed = structuredClone(input);
for (const key of ["portfolioDistributionsMinor", "lpDistributionsMinor", "retainedForRecyclingMinor"]) {
  delayed.plan.periods[2][key] = delayed.plan.periods[1][key];
  delayed.plan.periods[1][key] = "0";
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const checks = [];
const same = (actual, expected) => { assert.deepEqual(actual, expected); checks.push(true); };
const apiRead = async path => {
  const response = await fetch(api + path, { headers: fixtureIdentity });
  same(response.status, 200);
  return response;
};
const totals = (rows, key) => rows.reduce((sum, row) => sum + BigInt(row[key]), 0n);
const records = [];
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 }, acceptDownloads: true });
    const errors = [];
    page.on("pageerror", error => errors.push(String(error)));
    await page.goto("http://127.0.0.1:4891/workspace/models?project=" + project + "&version=" + registryVersion);
    const runner = page.getByTestId("fund-cash-runner");
    const form = runner.getByRole("textbox", { name: "Fund assumptions (JSON)" });
    await runner.getByRole("button", { name: "Run fund forecast" }).waitFor();
    same(await page.getByRole("note").getByText(/Local synthetic owner identity fixture/).count(), 1);
    for (const [key, assumptions] of [["baseline", input], ["delayed-exit", delayed], ["seeded-late-exit", null]]) {
      if (assumptions) await form.fill(JSON.stringify(assumptions));
      else {
        const published = JSON.parse(example);
        await form.fill(JSON.stringify(published));
        await runner.getByRole("button", { name: "Assume one-period late exits" }).click();
      }
      const pendingRun = page.waitForResponse(res => res.url().endsWith("/runs") && res.request().method() === "POST");
      await runner.getByRole("button", { name: "Run fund forecast" }).click();
      const runResponse = await pendingRun;
      same(runResponse.status(), 201);
      const run = await runResponse.json();
      same(run.manifest.body.parameters.input, JSON.parse(await form.inputValue()));
      same(run.manifest.body.datasets, []);
      same(run.manifest.body.modelVersionId, registryVersion);
      const title = key === "delayed-exit" ? "Funding shortfall in the forecast" : "No period-close funding gap under these assumptions";
      await runner.getByRole("heading", { name: title, exact: true }).waitFor();
      const pending = page.waitForEvent("download");
      await runner.getByRole("button", { name: "Download this result JSON" }).click();
      const download = await pending;
      const path = resolve(directory, `${width}-${key}.json`);
      await download.saveAs(path);
      const bytes = await readFile(path);
      const artifact = JSON.parse(bytes);
      same(bytes.length, run.receipt.artifact.bytes);
      same(digest(bytes), run.receipt.artifact.sha256);
      same(artifact.runId, run.runId);
      same(artifact.attemptId, run.attempt.id);
      same(artifact.manifestId, run.manifest.manifestId);
      same(artifact.modelVersionId, registryVersion);
      same(await (await apiRead("/receipts/" + run.receipt.id)).json(), run.receipt);
      const downloadResponse = await apiRead("/receipts/" + run.receipt.id + "/artifact");
      const reopened = Buffer.from(await downloadResponse.arrayBuffer());
      same(bytes, reopened);
      const attempt = await (await apiRead("/attempts/" + run.attempt.id)).json();
      same(attempt.attempt.id, artifact.attemptId);
      same(attempt.attempt.manifestId, artifact.manifestId);
      same(attempt.receipts[0], run.receipt);
      same(attempt.evidence.status, "passed");
      const output = artifact.output;
      same(output.forecastError.status, "unavailable");
      if (assumptions) {
        const isDelayed = key === "delayed-exit";
        const cash = isDelayed ? ["0", "-500", "1000"] : ["0", "2000", "1000"];
        const reserve = isDelayed ? ["0", "0", "1000"] : ["0", "2000", "1000"];
        const distributions = isDelayed ? [["0", "0"], ["0", "0"], ["5700", "3800"]] : [["0", "0"], ["5700", "3800"], ["0", "0"]];
        same(output.cashFlowTable.map(row => row.closingCashMinor), cash);
        same(output.cashFlowTable.map(row => row.recyclingReserveMinor), reserve);
        same(output.cashFlowTable.map(row => row.recycledInvestmentMinor), ["0", "0", "1000"]);
        same(output.cashFlowTable.map(row => row.fundingGapMinor), isDelayed ? ["0", "500", "0"] : ["0", "0", "0"]);
        same(output.liquidity.firstFundingGapDate, isDelayed ? "2027-01-01" : null);
        same(output.lpPlan.periods[0].lps.map(lp => lp.actualContributionMinor), ["6300", "4200"]);
        same(output.lpPlan.periods.map(row => row.lps.map(lp => lp.distributionMinor)), distributions);
        same(output.lpPlan.periods.at(-1).lps.map(lp => lp.unfundedOriginalCommitmentMinor), ["53700", "35800"]);
        same(totals(output.cashFlowTable, "paidCallsMinor"), 10500n);
        same(totals(output.cashFlowTable, "portfolioDistributionsMinor"), 12000n);
        same(totals(output.cashFlowTable, "lpDistributionsMinor"), 9500n);
        same(totals(output.cashFlowTable, "investmentsMinor"), 11000n);
        same(totals(output.cashFlowTable, "feesMinor"), 1000n);
        same(output.lpPlan.periods.at(-1).cumulativeRecycledInvestmentMinor, "1000");
        same(output.navBridge.netAssetValueMinor, "1650");
        same(output.navBridge.residualMinor, "0");
        same(BigInt(output.navBridge.portfolioNavMinor) + BigInt(output.navBridge.closingFundCashMinor) +
          BigInt(output.navBridge.otherAssetsMinor) - BigInt(output.navBridge.accruedLiabilitiesMinor) -
          BigInt(output.navBridge.accruedCarryMinor), 1650n);
      } else {
        same(output.scenarios.length, 4);
        for (const scenario of output.scenarios) {
          same(scenario.liquidity.maxFundingGapMinor, "500");
          same(scenario.liquidity.firstFundingGapDate, "2027-01-01");
          same(scenario.returns.status, "unavailable");
        }
        same(output.timing.callDateDistributions[0].outcomes[0].count, 4);
      }
      const view = await runner.innerText();
      const cashTable = runner.getByRole("region", { name: "Fund cash-flow table; scroll horizontally for all columns" });
      same(await cashTable.getByRole("columnheader", { name: "Recycling reserve" }).count(), 1);
      if (assumptions) {
        const closingRow = cashTable.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "2027-01-01" }) });
        const headers = await cashTable.getByRole("columnheader").allTextContents();
        for (const column of ["Recycled investment", "Recycling reserve"]) {
          const index = headers.indexOf(column) - 1; // The posting-date cell is a row header.
          assert.ok(index >= 0);
          same(await closingRow.getByRole("cell").nth(index).innerText(), "USD 10.00");
        }
      }
      const visibleLPs = runner.getByRole("region", { name: "LP allocation table; scroll for all investors and columns" });
      if (!await visibleLPs.isVisible()) await runner.getByText("Inspect LP calls, distributions and commitments", { exact: true }).click();
      await visibleLPs.waitFor();
      if (assumptions) {
        same(await visibleLPs.getByRole("row").filter({ hasText: "LP-A" }).first().getByText("USD 63.00").count(), 2);
        same(await visibleLPs.getByRole("row").filter({ hasText: "LP-B" }).first().getByText("USD 42.00").count(), 2);
        const nav = runner.getByText("NAV bridge", { exact: true });
        if (!await nav.locator("..").getByText("Portfolio NAV", { exact: true }).isVisible()) await nav.click();
        const bridge = await nav.locator("..").innerText();
        for (const amount of ["USD 6.00", "USD 10.00", "USD 2.00", "USD 1.00", "USD 0.50", "USD 16.50"]) same(bridge.includes(amount), true);
        same(view.includes("First period-end funding gap 2027-01-01"), key === "delayed-exit");
      } else {
        same((view.match(/First period-end funding gap 2027-01-01/g) ?? []).length, 4);
      }
      const identity = runner.getByText("Inspect run identity, assumptions and limitations", { exact: true });
      if (!await identity.locator("..").getByText(run.receipt.id, { exact: true }).isVisible()) await identity.click();
      same(await identity.locator("..").getByText(run.receipt.id, { exact: true }).isVisible(), true);
      const viewport = await page.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }));
      same(viewport.scrollWidth <= viewport.clientWidth, true);
      records.push({ key, width, run: run.runId, attempt: run.attempt.id, manifest: run.manifest.manifestId,
        receipt: run.receipt.id, bytes: bytes.length, sha256: digest(bytes),
        firstGapBoundary: output.liquidity.firstFundingGapDate, gap: output.liquidity.maxFundingGapMinor,
        draws: output.scenarios.map(s => s.liquidity?.firstFundingGapDate), nav: output.navBridge.netAssetValueMinor });
    }
    same(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
await writeFile(resolve(directory, "browser.json"), JSON.stringify({ assertions: checks.length, records }, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify({ assertions: checks.length, records }, null, 2));
