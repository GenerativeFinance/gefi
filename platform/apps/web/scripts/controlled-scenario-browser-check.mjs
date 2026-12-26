import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const origin = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3218";
const asset = "/scenario-stress-worked-pair.json";
const bytes = readFileSync(new URL(`../public${asset}`, import.meta.url));
const fixtureSha = createHash("sha256").update(bytes).digest("hex");
assert.equal(fixtureSha, "62e3f110d278d6543bb7d37311d0302852219e34693ff56a8ef0b060cc6a302e");
const fixture = JSON.parse(bytes);
const names = { normal: "No stress", stress: "Stress every month" };
const cumulativeFields = ["0.05", "0.5", "0.95"];
const pathFields = ["receiptsMinor", "paymentsMinor", "closingCashMinor"];
const currency = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = minor => currency.format(Number(minor) / 100).replace("-", "−") + " USD";

const monthQuantiles = {};
for (const condition of ["normal", "stress"]) {
  const { output } = fixture.variants[condition];
  monthQuantiles[condition] = output.horizonMonths.map((_, i) => {
    const values = output.paths.map(row => Number(row.closingCashMinor[i])).sort((a, b) => a - b);
    assert.equal(values.length, 40);
    return [values[1], values[19], values[37]];
  });
}
const maxCash = Math.max(...Object.values(monthQuantiles).flat(2));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const observations = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    const ownerRequests = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => {
      if (new URL(request.url()).pathname.startsWith("/api/") || request.method() !== "GET")
        ownerRequests.push(request.method() + " " + request.url());
    });
    const panel = page.locator("#controlled-stress-comparison");
    const chart = panel.getByRole("region", { name: "Controlled synthetic closing-cash quantile chart" });
    const detail = panel.locator("details").filter({ has: page.locator("summary", { hasText: "Matched inputs, output identities and execution provenance" }) });
    const monthly = panel.getByRole("region", { name: "Monthly matched-condition closing cash" });
    const cumulative = panel.getByRole("region", { name: "Controlled stress comparison quantiles" });
    const exactPaths = panel.getByRole("region", { name: "Exact paired synthetic cash paths" });
    const pathChoice = panel.getByRole("combobox", { name: "Paired trajectory to inspect" });
    const swap = panel.getByRole("button", { name: "Swap recorded stress comparison" });
    const delta = panel.getByRole("status").filter({ hasText: "Median cumulative operating net difference" });
    const readRows = region => region.locator("tbody tr").evaluateAll(rows =>
      rows.map(row => Array.from(row.cells, cell => cell.innerText)));
    const press = async locator => { await locator.focus(); await page.keyboard.press("Enter"); };
    const checked = [];

    async function verifyPair(base, path, stage) {
      const comparison = base === "stress" ? "normal" : "stress";
      const order = [base, comparison];
      const roleLabels = [`Base · ${names[base]}`, `Comparison · ${names[comparison]}`];
      const months = fixture.variants[base].output.horizonMonths;
      const net = BigInt(fixture.variants[base].output.cumulativeNetMinorQuantiles["0.5"])
        - BigInt(fixture.variants[comparison].output.cumulativeNetMinorQuantiles["0.5"]);
      await delta.filter({ hasText: `base minus comparison: ${money(net)}` }).waitFor();
      assert.equal(await pathChoice.inputValue(), String(path));

      assert.deepEqual(await readRows(cumulative), order.map((condition, i) => {
        const { output } = fixture.variants[condition];
        return [roleLabels[i], ...cumulativeFields.map(field => money(output.cumulativeNetMinorQuantiles[field])),
          `${output.projectedZeroCash.pathsCrossing} of 40 retained synthetic paths`];
      }));
      for (const region of [monthly, exactPaths]) {
        assert.deepEqual(await region.locator("thead tr").first().getByRole("columnheader").allTextContents(),
          ["Month", ...roleLabels]);
      }
      assert.deepEqual(await readRows(monthly), months.map((month, i) =>
        [month, ...order.flatMap(condition => monthQuantiles[condition][i].map(money))]));
      assert.deepEqual(await readRows(exactPaths), months.map((month, i) =>
        [month, ...order.flatMap(condition => pathFields.map(field => money(fixture.variants[condition].output.paths[path - 1][field][i])))]));
      assert.deepEqual(await chart.locator("g[data-condition]").evaluateAll(groups =>
        groups.map(group => [group.getAttribute("data-condition"), group.getAttribute("aria-label")])),
        order.map((condition, i) => [condition, roleLabels[i]]));
      for (const condition of order) {
        const group = chart.locator(`g[data-condition="${condition}"]`);
        for (const [shape, samples] of [
          ["polyline", monthQuantiles[condition].map((values, i) => [i, values[1]])],
          ["polygon", [...monthQuantiles[condition].map((values, i) => [i, values[0]]),
            ...monthQuantiles[condition].map((values, i) => [i, values[2]]).reverse()]],
        ]) {
          const points = (await group.locator(shape).getAttribute("points")).split(" ").map(point => point.split(",").map(Number));
          assert.equal(points.length, samples.length);
          samples.forEach(([month, minor], i) => {
            assert.equal(points[i][0], 70 + month * 104);
            assert.ok(Math.abs(points[i][1] - (185 - minor / maxCash * 160)) < 1e-10);
          });
        }
      }
      if (!(await detail.evaluate(node => node.open))) await press(detail.locator("summary"));
      assert.deepEqual(await detail.locator("dl div").evaluateAll(items => items.map(item =>
        [item.querySelector("dt").innerText, item.querySelector("dd").innerText.split("\n")[0], ...Array.from(item.querySelectorAll("code"), code => code.innerText)])),
        order.map((condition, i) => {
          const item = fixture.variants[condition];
          return [`${roleLabels[i]} · assumptions and digests`, `Stress flags: ${item.input.condition.join(", ")}`,
            item.output.configurationSha256, item.outputSha256];
        }));
      const source = detail.getByRole("link", { name: "Existing synthetic unit-test fixture" });
      assert.ok((await source.getAttribute("href")).includes(`/${fixture.sourceRevision}/`));
      const input = fixture.variants[base].input;
      await detail.getByText(`${input.history.length} history months · ${input.origin} origin · ${input.method} · ${input.paths} paths per condition · seed ${input.seed} · opening cash ${money(input.openingCashMinor)}`, { exact: true }).waitFor();
      assert.ok((await detail.innerText()).includes(fixture.sharedHistorySha256));
      assert.ok((await detail.innerText()).includes(fixtureSha));
      checked.push(stage);
    }

    async function withheld(message) {
      const notice = panel.getByRole("alert").filter({ hasText: message });
      await notice.waitFor();
      // The notice takes focus once the page is live; a key pressed before that would be lost.
      await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "alert");
      assert.equal(await chart.count(), 0);
      assert.equal(await monthly.count(), 0);
      assert.equal(await exactPaths.count(), 0);
      assert.equal(await panel.getByRole("link", { name: /Download/ }).count(), 0);
    }

    try {
      await page.goto(origin + "/scenarios?run=RUN-2291&compare=RUN-2292#controlled-stress-comparison");
      await verifyPair("stress", 1, "default selection");
      await pathChoice.selectOption("40");
      await press(swap);
      await verifyPair("normal", 40, "swapped roles");
      assert.equal(new URL(page.url()).searchParams.get("compare"), "RUN-2292");
      await press(page.getByRole("link", { name: "Compare recorded cash scenarios" }));
      await page.waitForURL("**/scenarios/observed");
      await page.goBack();
      await verifyPair("normal", 40, "Back from related route");
      await page.goBack();
      await verifyPair("stress", 40, "Back to earlier order");
      await page.goForward();
      await verifyPair("normal", 40, "Forward to swapped order");
      await page.reload();
      await verifyPair("normal", 40, "reload");

      const data = page.getByRole("combobox", { name: "Input data and compatibility" });
      const review = page.getByRole("button", { name: "Review configuration request" });
      await data.selectOption("incompatible");
      await press(review);
      await page.getByText("No compatible monthly USD history is attached. This screen cannot grant data rights.").waitFor();
      assert.equal(await data.getAttribute("aria-invalid"), "true");
      assert.ok(await data.evaluate(node => document.activeElement === node));
      await data.selectOption("eng28_summary");
      await press(review);
      await page.getByRole("heading", { name: "Review request · no execution" }).waitFor();
      assert.ok(await page.getByRole("button", { name: "Run new generation · unavailable" }).isDisabled());
      await press(page.getByRole("button", { name: "Keep configuration request · this tab" }));
      await page.getByText(/^Kept .+ in this tab\. The request was not submitted\.$/).waitFor();
      await verifyPair("normal", 40, "unsubmitted request leaves recorded selection");

      await page.goto(origin + "/scenarios?workedBase=normal");
      await withheld(/choose both recorded conditions/i);
      await press(panel.getByRole("button", { name: "Restore the recorded matched pair" }));
      await verifyPair("stress", 1, "incomplete selection recovery");

      await page.goto(origin + "/scenarios?workedBase=normal&workedCompare=normal");
      await withheld(/incompatible comparison/i);
      await press(panel.getByRole("button", { name: "Restore the recorded matched pair" }));
      await verifyPair("stress", 1, "incompatible selection recovery");

      let mode = "truncated";
      await page.route(`**${asset}`, route => {
        if (mode === "truncated") return route.fulfill({ status: 200, contentType: "application/json", body: bytes.subarray(0, 150) });
        if (mode === "missing") return route.fulfill({ status: 503, body: "fixture outage" });
        return route.continue();
      });
      await page.reload();
      await withheld(/bytes do not match/i);
      mode = "missing";
      await press(panel.getByRole("button", { name: "Retry recorded stress comparison" }));
      await withheld(/could not be loaded/i);
      mode = "valid";
      await press(panel.getByRole("button", { name: "Retry recorded stress comparison" }));
      await verifyPair("stress", 1, "recorded transport and integrity recovery");

      assert.deepEqual(errors, []);
      assert.deepEqual(ownerRequests, []);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      observations.push({ width, checked });
    } finally {
      await page.close();
    }
  }
  console.log(JSON.stringify({ fixtureSha, observations }, null, 2));
} finally {
  await browser.close();
}
