import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const { WORKSPACE_URL, TRANSACTION_BROWSER_FIXTURE, CHROMIUM_EXECUTABLE_PATH } = process.env;
assert.ok(WORKSPACE_URL && TRANSACTION_BROWSER_FIXTURE);
const fixture = JSON.parse(readFileSync(TRANSACTION_BROWSER_FIXTURE, "utf8"));
const browser = await chromium.launch({ executablePath: CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
page.setDefaultTimeout(7_000);
const errors = [];
page.on("pageerror", error => errors.push(String(error)));
const project = fixture.project;
const transactionKey = fixture.experiment === "GF-M21" ? "merger" : "accretion";
let attemptKey = fixture.experiment;
await page.route("**/api/control/v1/projects/**", async route => {
  const headers = { ...route.request().headers(), authorization: "Bearer gho_valuationOwner" };
  if (route.request().method() === "POST") headers["idempotency-key"] = attemptKey;
  return route.continue({ headers });
});
try {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(new URL("/models/builder?transaction=1", WORKSPACE_URL).href);
    const area = page.getByRole("region", { name: "Transaction calculations" });
    const result = area.getByRole("region", { name: "Retained transaction result" });
    await area.getByLabel("Project ID").fill(project);
    await area.getByLabel("Calculation", { exact: true }).selectOption(transactionKey);
    await area.getByRole("button", { name: "Check project version" }).click();
    await result.getByText("Execution available for this project").waitFor();
    assert.match(await result.getByRole("heading").textContent(), new RegExp(fixture.tag));
    await result.getByRole("link", { name: `${fixture.experiment} experiment protocol` }).waitFor();
    await result.getByRole("link", { name: `Project evidence ${fixture.evidenceId}` }).waitFor();
    await area.getByLabel("Saved model UUID").fill(fixture.modelId);
    await area.getByLabel("Saved model revision").fill("1");
    for (const scenario of fixture.scenarios) {
      attemptKey = scenario.key;
      await area.getByLabel("Transaction inputs (JSON)").fill(JSON.stringify(scenario.input));
      await area.getByLabel("Require proof").setChecked(scenario.proofRequired === true);
      await area.getByRole("button", { name: "Run calculation" }).click();
      await result.getByRole("status").filter({ hasText: `Attempt ${scenario.status}` }).waitFor();
      for (const expected of scenario.text) await result.getByText(expected, { exact: true }).first().waitFor();
      if (scenario.proofRequired) {
        assert.equal(await result.getByRole("link", { name: "Retained output · verified SHA-256" }).count(), 0);
      } else {
        await result.getByRole("link", { name: "Retained output · verified SHA-256" }).waitFor();
      }
    }
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ experiment:fixture.experiment, browser:browser.version(), widths:[1440,390], scenarios:fixture.scenarios.map(scenario=>scenario.key), errors }));
} catch (error) {
  const visible = await page.getByRole("region", { name: "Transaction calculations" }).innerText({ timeout: 1000 }).catch(() => "");
  console.error(visible);
  throw error;
} finally {
  await browser.close();
}
