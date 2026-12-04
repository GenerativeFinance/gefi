// Browser check of the authorized cash result → review → approved export flow against the real
// owner API on PostgreSQL. Identity: FIXTURE bearer tokens injected per request (no provisioned login).
// 1. Create an empty database; 2. start the web app with API_INTERNAL_URL=http://127.0.0.1:$GEFI_CASH_API_PORT;
// 3. pnpm --dir platform/apps/api exec tsx platform/apps/web/scripts/authorized-cash-browser-check.mjs
//    with GEFI_CASH_DATABASE_URL, GEFI_CASH_PYTHON (absolute), GEFI_CASH_API_PORT and WEB_TEST_URL.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { cashInput, ids, startAuthorizedCashApi, tokens } from "./authorized-cash-fixture.mjs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-authorized-cash";
mkdirSync(output, { recursive: true });
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const api = await startAuthorizedCashApi({ databaseUrl: process.env.GEFI_CASH_DATABASE_URL, python: process.env.GEFI_CASH_PYTHON });
const call = async (who, path, init = {}) => api.app.request(path, { ...init,
  headers: { authorization: tokens[who][0], "content-type": "application/json", ...(init.headers ?? {}) } });
const format = (minor) => {
  const negative = minor.startsWith("-");
  const digits = (negative ? minor.slice(1) : minor).padStart(3, "0");
  return `${negative ? "-" : ""}${digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${digits.slice(-2)} USD`;
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const evidence = [];
const errors = [];
try {
  for (const width of [1440, 390]) {
    // A four-month horizon ends below zero, so the sign is exercised end to end.
    const created = await call("owner", "/v1/financial/cash-runs", { method: "POST", headers: { "Idempotency-Key": `browser-${width}` },
      body: JSON.stringify({ ...cashInput, input: { ...cashInput.input, horizonMonths: 4 } }) });
    assert.equal(created.status, 200, await created.clone().text());
    const run = await created.json();
    const artifactBytes = Buffer.from(await (await call("owner", `/v1/financial/cash-runs/${run.runId}/artifact`)).arrayBuffer());
    const artifact = JSON.parse(artifactBytes.toString("utf8"));
    const expectedClosing = format(artifact.result.periods.at(-1).closingMinor);
    assert.ok(expectedClosing.startsWith("-"));

    const context = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(String(error)));
    let actor = "owner";
    await page.route(base + "/api/control/**", (route) =>
      route.continue({ headers: { ...route.request().headers(), authorization: tokens[actor][0] } }));
    const downloads = [];
    page.on("download", (download) => downloads.push(download));
    const actions = [];
    const region = () => page.getByRole("region", { name: "Authorized cash result review" });

    await page.goto(base + "/reviews");
    await page.getByRole("link", { name: "Review and export an authorized cash result" }).click();
    await page.waitForURL(/\/reviews\/cash$/);
    await region().getByLabel("Authorized project").selectOption(ids.project);
    await region().getByLabel("Returned model version").selectOption(ids.versionId);
    await region().getByRole("status").filter({ hasText: "Exact cash available" }).waitFor();
    actions.push("owner: chose project and returned model version (exactCash available)");
    const open = region().getByRole("button", { name: new RegExp(`^Open run ${run.runId}`) });
    await open.focus();
    await page.keyboard.press("Enter");
    assert.equal(await region().getByTestId("authorized-closing").textContent(), expectedClosing);
    assert.equal(await region().getByTestId("receipt-sha").textContent(), run.receipt.artifact.sha256);
    assert.equal(await region().getByRole("table").locator("tbody tr").count(), 4);
    actions.push(`owner: opened run ${run.runId}; closing ${expectedClosing}; receipt digest verified`);

    await region().getByLabel(/Reviewer member IDs/).fill(`${ids.reviewerOne}, ${ids.reviewerTwo}`);
    await region().getByLabel("Reason for review").fill("Board pack check");
    await region().getByLabel("Reason for review").press("Enter");
    await region().getByTestId("review-status").filter({ hasText: "Pending" }).waitFor();
    actions.push("owner: requested review from two independent reviewers");

    // Pending approval at download time.
    const downloadButton = region().getByRole("button", { name: "Download approved bytes" });
    await downloadButton.focus();
    await page.keyboard.press("Enter");
    const alert = page.getByRole("alert").filter({ hasText: "Approval pending" });
    await alert.waitFor();
    assert.ok(await alert.evaluate((element) => element === document.activeElement));
    await alert.getByText("0 of 2 assigned reviewers").waitFor();
    assert.equal(downloads.length, 0);
    actions.push("owner: download while pending → 'Approval pending · nothing was downloaded', focus on recovery, no file");

    for (const [index, who] of ["reviewerOne", "reviewerTwo"].entries()) {
      actor = who;
      await region().getByRole("radio", { name: "Approve this exact result" }).check();
      await region().getByLabel("Decision reason").fill(`Matches inputs (${who})`);
      await region().getByRole("button", { name: "Record decision" }).click();
      await page.getByRole("status").filter({ hasText: "Decision recorded" }).waitFor();
      actions.push(`${who}: approved (fixture identity)`);
      if (index === 0) await region().getByTestId("review-status").filter({ hasText: "Pending" }).waitFor();
    }
    await region().getByTestId("review-status").filter({ hasText: "Approved" }).waitFor();

    actor = "owner";
    const [download] = await Promise.all([page.waitForEvent("download"), downloadButton.click()]);
    const saved = `${output}/approved-${width}.json`;
    await download.saveAs(saved);
    const bytes = readFileSync(saved);
    const reviews = await (await call("owner", `/v1/financial/cash-runs/${run.runId}/reviews`)).json();
    const reviewId = reviews.reviews[0].reviewId;
    const reviewed = await (await call("owner", `/v1/financial/cash-runs/${run.runId}/reviews/${reviewId}`)).json();
    assert.equal(sha(bytes), reviewed.export.sha256);
    assert.equal(sha(bytes), run.receipt.artifact.sha256);
    assert.deepEqual(bytes, artifactBytes);
    await page.getByRole("status").filter({ hasText: sha(bytes) }).waitFor();
    actions.push(`owner: downloaded approved bytes; SHA-256 ${sha(bytes)} equals review export and receipt`);

    // Access revoked at download time.
    await api.revokeGrant(ids.owner);
    await downloadButton.click();
    const revoked = page.getByRole("alert").filter({ hasText: "Access to this result is no longer granted" });
    await revoked.waitFor();
    assert.equal(await region().getByTestId("authorized-closing").count(), 0);
    assert.equal(downloads.length, 1);
    await revoked.getByRole("button", { name: "Retry after access is restored" }).click();
    await page.getByRole("status").filter({ hasText: `Project ${ids.project} is no longer among your authorized projects.` }).waitFor();
    await region().getByText("No authorized cash project").waitFor();
    actions.push("owner: grant revoked before download → access recovery, values cleared, no file; retry shows project no longer authorized");
    await api.restoreGrant(ids.owner);
    await page.reload();
    await region().getByLabel("Authorized project").selectOption(ids.project);
    await region().getByLabel("Returned model version").selectOption(ids.versionId);
    await region().getByRole("button", { name: new RegExp(`^Open run ${run.runId}`) }).click();
    await region().getByTestId("review-status").filter({ hasText: "Approved" }).waitFor();
    const [again] = await Promise.all([page.waitForEvent("download"), downloadButton.click()]);
    await again.saveAs(`${output}/approved-again-${width}.json`);
    assert.equal(sha(readFileSync(`${output}/approved-again-${width}.json`)), sha(bytes));
    actions.push("owner: grant restored → reopened run, approved review still current, same bytes downloaded");

    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true);
    await page.screenshot({ path: `${output}/authorized-cash-${width}.png`, fullPage: true });
    evidence.push({ width, runId: run.runId, reviewId, closing: expectedClosing, sha256: sha(bytes), actions });
    await context.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ identity: "fixture bearer tokens (no provisioned login)", evidence }, null, 2));
  console.log(JSON.stringify({ widths: evidence.map((item) => item.width), identity: "fixture", pageErrors: errors.length, evidence: output }));
} finally {
  await browser.close();
  await api.close();
}
