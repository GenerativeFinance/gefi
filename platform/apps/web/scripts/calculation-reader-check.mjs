import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { chromium } from "playwright";

const id = process.env.CALCULATION_ID;
assert.ok(id, "Supply the UUID of a calculation in your disposable local API");
const base = process.env.WEB_TEST_URL || "http://localhost:3000";
const endpoint = new URL(
  "/v1/calculations/" + id,
  process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8787",
).href;
const response = await fetch(endpoint);
assert.equal(response.status, 200);
const row = await response.json();
assert.equal(row.id, id);
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-receipts";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});
const page = await browser.newPage();
const mutations = [],
  errors = [];
page.on("request", (request) => {
  if (
    new URL(request.url()).pathname.startsWith("/v1/") &&
    request.method() !== "GET"
  )
    mutations.push(request.method());
});
page.on("pageerror", (error) => errors.push(String(error)));
try {
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/workspace");
    await page.getByLabel("Calculation UUID").fill(id);
    await page.getByRole("button", { name: "Retrieve calculation" }).click();
    await page.getByRole("status").filter({ hasText: id }).waitFor();
    for (const value of [row.modelId, row.scenarioId]) {
      await page.getByText(value, { exact: true }).waitFor();
    }
    if (row.runway) {
      const { staticEstimate, zeroCashCrossing, horizonMonths } = row.runway;
      assert.equal(await page.getByTestId("demo-static-runway").textContent(),
        staticEstimate.status === "unbounded" ? "Unbounded under flat net burn"
          : `${staticEstimate.months.toLocaleString("en-US", { maximumFractionDigits: 1 })} months`);
      assert.equal(await page.getByTestId("demo-zero-cash").textContent(),
        zeroCashCrossing.status === "not_reached" ? `Not reached within ${horizonMonths} months`
          : zeroCashCrossing.period === 0 ? "At opening" : `Month ${zeroCashCrossing.period}`);
    }
    const downloading = page.waitForEvent("download");
    await page
      .getByRole("link", { name: "Download retrieved calculation (JSON)" })
      .click();
    const file = await downloading;
    assert.equal(file.suggestedFilename(), id + "-api-result.json");
    const packet = JSON.parse(readFileSync(await file.path(), "utf8"));
    assert.deepEqual(packet.result.series, row.series);
    assert.deepEqual(packet.result.metrics, row.metrics);
    assert.deepEqual(packet.result.runway, row.runway);
    assert.equal(packet.result.calculationId, id);
    assert.equal(packet.source, "/workspace?calculation=" + id);
    await page.reload();
    await page.getByRole("status").filter({ hasText: id }).waitFor();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      true,
    );
    await page.screenshot({ path: output + "/lookup-" + width + ".png" });
  }
  // Hold an old request while the same mounted app navigates to a missing UUID.
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route(endpoint, async route => {
    await held;
    await route.fulfill({json:row}).catch(() => {});
  });
  const started = page.waitForRequest(endpoint);
  await page.reload();
  await started;
  await page.getByRole("status").filter({hasText:"Retrieving calculation"}).waitFor();
  await page.getByLabel("Calculation UUID").fill(crypto.randomUUID());
  await page.getByRole("button",{name:"Retrieve calculation"}).click();
  await page.getByRole("alert").filter({hasText:"Calculation missing"}).waitFor();
  release();
  await page.unrouteAll({behavior:"wait"});
  assert.equal(await page.getByText(row.modelId,{exact:true}).count(),0);
  await page.goto(base + "/workspace?calculation=" + id);
  for (const [code, body, message] of [
    [401, {}, "sign-in required"],
    [403, {}, "denied"],
    [503, {}, "unavailable"],
    [200, { ...row, id: crypto.randomUUID() }, "mismatched"],
    [200, { ...row, modelId: "invalid" }, "schema validation"],
  ]) {
    await page.route(endpoint, (route) =>
      route.fulfill({ status: code, json: body }),
    );
    await page.reload();
    await page.getByRole("alert").filter({ hasText: message }).waitFor();
    assert.equal(await page.getByText(row.modelId, { exact: true }).count(), 0);
    await page.unroute(endpoint);
    await page.getByRole("button", { name: "Retry lookup" }).click();
    await page.getByRole("status").filter({ hasText: id }).waitFor();
  }
  await page.route(endpoint, (route) => route.abort());
  await page.reload();
  await page
    .getByRole("alert")
    .filter({ hasText: "Could not reach" })
    .waitFor();
  await page.unroute(endpoint);
  await page.goto(base + "/workspace?calculation=" + crypto.randomUUID());
  await page
    .getByRole("alert")
    .filter({ hasText: "Calculation missing" })
    .waitFor();
  await page.goto(base + "/workspace?calculation=invalid");
  await page
    .getByRole("alert")
    .filter({ hasText: "full calculation UUID" })
    .waitFor();
  await page.goto(base + "/federation");
  await page.waitForURL("**/federations");
  assert.deepEqual(mutations, []);
  assert.deepEqual(errors, []);
  writeFileSync(
    output + "/calculation-check.json",
    JSON.stringify(
      {
        calculation: id,
        model: row.modelId,
        scenario: row.scenarioId,
        metrics: row.metrics,
        widths: [1440, 1024, 390],
        real: ["retrieval", "reload", "404"],
        injected: [
          "401",
          "403",
          "503",
          "identity mismatch",
          "invalid schema",
          "network interruption",
          "superseded request",
        ],
        browserApiMutations: mutations,
        pageErrors: errors,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
