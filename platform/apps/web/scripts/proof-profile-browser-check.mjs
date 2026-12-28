import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const copies = JSON.parse(
  readFileSync(
    new URL("../src/lib/m8/public-proof-records.json", import.meta.url),
  ),
);
for (const [key, path] of Object.entries({
  capability: "zk-prover/fzkml/capabilities.json",
  evidence: "zk-prover/fzkml/evidence/evidence.json",
  reconciliation: "zk-verifier/evidence/main-reconciliation/receipt.json",
})) {
  const source = JSON.parse(
    readFileSync(new URL("../../../services/" + path, import.meta.url)),
  );
  assert.deepEqual(copies[key], source);
}
const base = process.env.WEB_TEST_URL || "http://localhost:3238";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});
const page = await browser.newPage();
const apiRequests = [],
  errors = [];
page.on("request", (request) => {
  if (new URL(request.url()).pathname.startsWith("/v1/"))
    apiRequests.push(request.url());
});
page.on("pageerror", (error) => errors.push(String(error)));
try {
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/federations");
    // /federations leads with readiness; the workbench preflight (and this link) sits in a collapsed disclosure.
    const preflight = page.getByText("Inspect the selected dataset version and its separate preflight", { exact: true });
    // The streamed page holds the line hidden for a moment, and a hidden line takes no focus.
    await preflight.waitFor();
    if (!(await preflight.evaluate((node) => node.parentElement.open))) {
      await preflight.focus();
      await page.keyboard.press("Enter");
    }
    await page
      .getByRole("link", { name: "Inspect classifier proof capability" })
      .click();
    await page.getByRole("heading", { name: "Unsupported workload" }).waitFor();
    const workload = page.getByLabel("Workload");
    assert.equal(await workload.inputValue(), "classifier");
    // The server's page shows the form before it answers to a key.
    await workload.evaluate(async (el) => { while (!Object.keys(el).some((key) => key.startsWith("__react"))) await new Promise(requestAnimationFrame); });
    await workload.selectOption("cash");
    await page
      .getByRole("button", { name: "Inspect workload scope" })
      .press("Enter");
    await page.waitForURL("**/evidence/proof-profile?workload=cash");
    await page.getByText(/dated ledger and currency values/).waitFor();
    await workload.selectOption("scalar");
    await page.getByRole("button", { name: "Inspect workload scope" }).click();
    await page
      .getByRole("heading", { name: "Recorded research fixture" })
      .waitFor();
    await page.reload();
    await page
      .getByText(/v1 unavailable in the recorded reconciliation/)
      .waitFor();
    await page
      .getByText(copies.evidence.sourceRevision, { exact: true })
      .waitFor();
    for (const label of [
      "Training data privacy",
      "Differential privacy",
      "Secure aggregation",
      "Hardware attestation",
    ]) {
      await page.getByText(label, { exact: true }).waitFor();
    }
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await page.goto(base + "/evidence/proof-profile?workload=unknown");
  await page.getByRole("heading", { name: "Unknown workload" }).waitFor();
  await page
    .getByRole("link", { name: "Open the public scalar fixture" })
    .click();
  await page
    .getByRole("heading", { name: "Recorded research fixture" })
    .waitFor();
  assert.deepEqual(apiRequests, []);
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      browser: browser.version(),
      widths: [1440, 1024, 390],
      profile: "fzknum-1.0.0",
      evidence: copies.evidence.runId,
      checks: [
        "source parity",
        "classifier and cash blocked",
        "valid scalar scope",
        "reload",
        "unknown workload recovery",
      ],
      apiRequests,
      errors,
    }),
  );
} finally {
  await browser.close();
}
