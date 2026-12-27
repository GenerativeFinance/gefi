// Consumer acceptance using local synthetic envelopes, not authorized executions.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import "./ts-extension-hook.mjs";

// Loaded after the hook, which resolves the extensionless imports of @gefi/schemas on plain Node.
const { bundle, archivedBundle, curveHash } = await import("./irrbb-receipt-fixture.mjs");

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3244";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s14-194-receipt-browser";
mkdirSync(output, { recursive: true });
const initial = await archivedBundle();
const refreshedCurveDigest = await curveHash([60000, 60000, 60000]);
const refresh = await bundle((b) => {
  b.parameters.irrbbReceiptContext.valuationDate = "2026-12-08";
  b.parameters.irrbbReceiptContext.curveSnapshotId = "curve-r2";
  b.datasets[0].snapshotId = "curve-r2";
  b.datasets[0].snapshotDigest = refreshedCurveDigest;
  b.parameters.irrbbReceiptContext.curveDigest = refreshedCurveDigest;
  b.parameters.input.baseCurvePpm = [60000, 60000, 60000];
});
const unsupported = await bundle((b) => { b.parameters.irrbbReceiptContext.behavioralPolicyProfile = "unsupported-optional-policy"; });
const missingHorizon = await bundle((b) => { delete b.parameters.input.niiHorizonPeriods; });
const legacy = await bundle((b) => { delete b.parameters.irrbbReceiptContext; });
const tampered = structuredClone(initial);
tampered.manifest.body.parameters.irrbbReceiptContext.valuationDate = "2026-12-08";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(String(error)));
const upload = (name, value) => ({ name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(value)) });
const baseline = page.getByRole("region", { name: "Baseline receipt", exact: true });
async function inspect(value, comparison) {
  await page.getByLabel("Baseline evidence bundle", { exact: true }).setInputFiles(upload("synthetic-alm.json", value));
  await page.getByLabel("Comparison evidence bundle (optional)", { exact: true }).setInputFiles(comparison ? upload("refresh-not-run.json", comparison) : []);
  await page.getByRole("button", { name: "Inspect evidence", exact: true }).click();
}
try {
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/evidence/experiment", { waitUntil: "networkidle" });
    await inspect(initial, refresh);
    await baseline.getByRole("region", { name: "Retained ALM input binding" }).getByText("curve-r1", { exact: false }).waitFor();
    assert.ok((await baseline.innerText()).includes("2026-12-01"));
    assert.ok((await baseline.innerText()).includes("777,750 USD minor"));
    assert.ok((await baseline.innerText()).includes("77,000 USD minor"));
    assert.ok(!(await baseline.innerText()).includes("curve-r2"));
    assert.ok((await page.getByRole("region", { name: "Comparison receipt", exact: true }).innerText()).includes("curve-r2"));
    assert.ok((await baseline.innerText()).includes("3-period curve grid"));
    assert.ok((await baseline.innerText()).includes("1 periods · run off"));
    const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(scroll <= client + 1, `${width}: no page overflow (${scroll}/${client})`);
    await page.screenshot({ path: `${output}/retained-refresh-${width}.png`, fullPage: true });
  }
  await inspect(unsupported);
  await baseline.getByText("Unsupported behavioral policy", { exact: true }).waitFor();
  assert.equal(await baseline.getByText("Unavailable: unsupported behavioral policy", { exact: false }).count(), 2);
  await inspect(missingHorizon);
  await baseline.getByText("Unavailable: NII horizon not recorded or outside the supplied curve", { exact: true }).waitFor();
  await baseline.getByText("Full runoff on a 3-period curve grid", { exact: false }).waitFor();
  await inspect(legacy);
  await baseline.getByRole("status").getByText(/lacks a complete versioned ALM input binding/).waitFor();
  await inspect(tampered);
  await page.getByRole("alert").getByText("manifest_digest_mismatch", { exact: true }).waitFor();
  assert.equal(await baseline.count(), 0, "failed read clears previous financial context");
  await inspect(initial);
  await baseline.getByRole("region", { name: "Retained ALM input binding" }).getByText("curve-r1", { exact: false }).waitFor();
  const file = page.getByLabel("Baseline evidence bundle", { exact: true });
  await file.focus();
  await page.keyboard.press("Tab");
  assert.equal(await page.getByLabel("Comparison evidence bundle (optional)", { exact: true }).evaluate((el) => el === document.activeElement), true);
  await page.keyboard.press("Tab");
  assert.equal(await page.getByRole("button", { name: "Inspect evidence", exact: true }).evaluate((el) => el === document.activeElement), true);
  await page.keyboard.press("Enter");
  await baseline.getByRole("region", { name: "Retained ALM input binding" }).getByText("curve-r1", { exact: false }).waitFor();
  assert.deepEqual(errors, []);
  const summary = { scope: "synthetic_local_receipt_consumer_only", widths: [1440, 1024, 390],
    cases: ["retained-versus-refreshed", "unsupported-policy", "unavailable-nii-horizon", "legacy-unbound", "tampered-date-rejected", "recovery", "keyboard-submit"],
    pageErrors: errors, browser: browser.version() };
  writeFileSync(`${output}/summary.json`, JSON.stringify(summary, null, 2) + "\n");
  console.log(JSON.stringify(summary));
} finally { await browser.close(); }
