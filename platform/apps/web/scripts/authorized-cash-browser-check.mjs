// Browser check of the authorized cash result → review → approved export flow against the real
// owner API on PostgreSQL. Identity: FIXTURE bearer tokens injected per request (no provisioned login).
// 1. Create an empty database; 2. start the web app with API_INTERNAL_URL=http://127.0.0.1:$GEFI_CASH_API_PORT;
// 3. pnpm --dir platform/apps/api exec tsx platform/apps/web/scripts/authorized-cash-browser-check.mjs
//    with GEFI_CASH_DATABASE_URL, GEFI_CASH_PYTHON (absolute), GEFI_CASH_API_PORT and WEB_TEST_URL.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { burnInput, burnRequest, cashInput, ids, startAuthorizedCashApi, tokens } from "./authorized-cash-fixture.mjs";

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
    // The first read of the current inputs is held, so that its failure arrives while the owner is typing.
    let releaseInputs;
    const inputsHeld = new Promise((resolve) => { releaseInputs = resolve; });
    await page.route(base + "/api/control/**", async (route) => {
      if (new URL(route.request().url()).pathname.startsWith("/api/control/v1/artifacts/")) await inputsHeld;
      return route.continue({ headers: { ...route.request().headers(), authorization: tokens[actor][0] } });
    });
    const downloads = [];
    page.on("download", (download) => downloads.push(download));
    const actions = [];
    const region = () => page.getByRole("region", { name: "Authorized cash result review" });

    await page.goto(base + "/reviews");
    await page.getByRole("link", { name: "Review and export an authorized cash result" }).click();
    await page.waitForURL(/\/reviews\/cash$/);
    await page.getByText(/attests the exact recorded result bytes only\..*does not approve a report, memo or funding application\./s).waitFor();
    await region().getByLabel("Authorized project").selectOption(ids.project);
    await region().getByLabel("Returned model version").selectOption(ids.versionId);
    await region().getByRole("status").filter({ hasText: "Exact cash available" }).waitFor();
    actions.push("owner: chose project and returned model version (exactCash available)");
    const open = region().getByRole("button", { name: new RegExp(`^Open run ${run.runId}`) });
    await open.focus();
    await page.keyboard.press("Enter");
    assert.equal(await region().getByTestId("authorized-closing").textContent(), expectedClosing);
    assert.equal(await region().getByTestId("receipt-sha").textContent(), run.receipt.artifact.sha256);
    assert.equal(await region().getByRole("region", { name: "Cash result periods" }).locator("tbody tr").count(), 4);
    actions.push(`owner: opened run ${run.runId}; closing ${expectedClosing}; receipt digest verified`);

    await region().getByLabel(/Reviewer member IDs/).fill(`${ids.reviewerOne}, ${ids.reviewerTwo}`);
    await region().getByLabel("Reason for review").fill("Board pack check");
    await region().getByLabel("Reason for review").focus();
    releaseInputs();
    const unread = region().getByTestId("inputs-unread");
    await unread.waitFor();
    assert.match(await unread.innerText(), /^The current input snapshot is not in a form this page can read\./, "no raw validation error is shown");
    assert.equal(await region().getByLabel("Reason for review").evaluate((el) => el === document.activeElement), true, "a late read failure leaves focus in the field");
    await page.keyboard.press("Enter");
    await region().getByTestId("review-status").filter({ hasText: "Pending" }).waitFor();
    actions.push("owner: requested review from two independent reviewers");

    // Pending approval at download time.
    const downloadButton = region().getByRole("button", { name: "Download approved bytes" });
    await region().getByRole("button", { name: "Check approval for export" }).focus();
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
      if (index === 0) {
        await region().getByTestId("review-status").filter({ hasText: "Pending" }).waitFor();
        // #1551: the first approver loses project access while the second has not decided. The owner stops counting the approval.
        const listed = region().getByRole("list", { name: "Reviews of this run" }).getByRole("button");
        await api.revokeGrant(ids.reviewerOne);
        actor = "owner";
        await listed.click();
        await region().getByTestId("review-status").filter({ hasText: "Pending · an approval is recorded and not counted now, and 1 assigned reviewer has not decided" }).waitFor();
        const short = (await region().getByTestId("review-not-counted").innerText()).replace(/\s+/g, " ");
        assert.ok(short.includes(`The service does not count this reviewer now: ${ids.reviewerOne}. It does not say why.`), short);
        assert.match(short, /Approval cannot complete while a recorded decision is not counted.*so that the decision counts again, or request a new review\./);
        assert.match(await region().getByRole("list", { name: "Assigned reviewers" }).innerText(), /approve \(not counted: authority no longer current\) · \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC · Matches inputs \(reviewerOne\)/);
        // The undecided reviewer keeps the form, which says a condition is not enforced; leaving it with text asks first.
        const fieldset = region().getByRole("group", { name: /^Record your decision/ });
        assert.equal(await fieldset.getAttribute("aria-describedby"), "cash-decision-limits");
        assert.match(await region().locator("#cash-decision-limits").innerText(), /Approve is unconditional\. This service has no conditional approval.*do not approve yet\./s);
        await region().getByLabel("Decision reason").fill("Half a reason");
        await region().getByRole("button", { name: "Request a new review" }).click();
        const discard = page.getByRole("dialog", { name: "Discard the text you have not sent?" });
        await discard.waitFor();
        await page.keyboard.press("Escape");
        assert.equal(await region().getByLabel("Decision reason").inputValue(), "Half a reason");
        await region().getByLabel("Decision reason").fill("");
        // The state reverses when access is restored: the recorded approval counts again.
        await api.restoreGrant(ids.reviewerOne);
        await listed.click();
        await region().getByTestId("review-status").filter({ hasText: "Pending · awaiting assigned reviewers" }).waitFor();
        assert.equal(await region().getByTestId("review-not-counted").count(), 0);
        assert.equal(await region().getByRole("button", { name: "Request a new review" }).count(), 0);
        actions.push("reviewerOne: grant revoked after approving → approval named as not counted, decision form kept, new review offered; grant restored → counted again");
      }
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

  // Revision journey: a new scenario, a historical approved run across an assumption edit, recalculation,
  // approval pending on the recalculated run, and access revoked at download time.
  const journey = [];
  const execute = async (key, body) => {
    const response = await call("owner", "/v1/financial/cash-runs", { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(body) });
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  };
  const approve = async (runId, key) => {
    const created = await call("owner", `/v1/financial/cash-runs/${runId}/reviews`, { method: "POST", headers: { "Idempotency-Key": key },
      body: JSON.stringify({ reviewerIds: [ids.reviewerOne, ids.reviewerTwo], reason: "Burn plan for the board" }) });
    const review = await created.json();
    for (const who of ["reviewerOne", "reviewerTwo"]) {
      const decided = await call(who, `/v1/financial/cash-runs/${runId}/reviews/${review.reviewId}/decisions`, { method: "POST",
        body: JSON.stringify({ decision: "approve", reason: "Matches the plan" }) });
      assert.equal(decided.status, 200);
    }
    return review.reviewId;
  };
  const downside = await execute("downside", { ...cashInput, scenarioId: ids.downside,
    input: { ...cashInput.input, horizonMonths: 4, thresholdMinor: "1000000", monthlyReceiptsMinor: "3000000" } });
  const historical = await execute("burn-v1", burnRequest(1));
  const historicalReview = await approve(historical.runId, "burn-v1-review");
  const historicalSha = historical.receipt.artifact.sha256;

  const open = async (page, versionId, runId) => {
    await page.goto(base + "/reviews/cash");
    const region = page.getByRole("region", { name: "Authorized cash result review" });
    await region.getByLabel("Authorized project").selectOption(ids.project);
    await region.getByLabel("Returned model version").selectOption(versionId);
    await region.getByRole("button", { name: new RegExp(`^Open run ${runId}`) }).click();
    await region.getByTestId("receipt-sha").waitFor();
    return region;
  };
  const save = async (page, region, name) => {
    const [download] = await Promise.all([page.waitForEvent("download"),
      region.getByRole("button", { name: "Download approved bytes" }).click()]);
    const file = `${output}/${name}.json`;
    await download.saveAs(file);
    return { file, sha256: sha(readFileSync(file)) };
  };
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(String(error)));
    let actor = "owner";
    await page.route(base + "/api/control/**", (route) =>
      route.continue({ headers: { ...route.request().headers(), authorization: tokens[actor][0] } }));

    // New scenario: Downside, at the current revision, with a grounded first crossing.
    let region = await open(page, ids.versionId, downside.runId);
    await region.getByText(/Runway v1 · Downside · USD/).waitFor();
    await region.getByTestId("revision-status").filter({ hasText: "Current · calculated at model version 1" }).waitFor();
    assert.match(await region.getByTestId("changed-assumptions").textContent(), /^None/);
    const downsideStatement = await region.getByTestId("shortfall-statement").textContent();
    assert.match(downsideStatement, /below the 10000\.00 USD threshold/);
    await region.getByTestId("citation-first_shortfall_point").getByText("matches").waitFor();
    journey.push(`Downside ${downside.runId}: current at v1, no changed assumptions; "${downsideStatement}" with every citation matched in the verified bytes`);

    // Privacy and contents before export (#101): recorded facts, browser checks and explicit unknowns.
    const privacy = page.getByTestId("privacy-panel");
    const answer = (id) => privacy.getByTestId(`privacy-${id}`);
    await answer("applies").filter({ hasText: `Recorded by the owner` }).filter({ hasText: `Project ${ids.project} · run ${downside.runId}` }).waitFor();
    await answer("applies").getByText(`Output SHA-256 ${downside.receipt.artifact.sha256}`).waitFor();
    await answer("recipients").filter({ hasText: "Unknown · the service does not list who may download the approved bytes." }).waitFor();
    await answer("contents").filter({ hasText: "Checked in this browser" }).getByText("scope: your organization (tenant) ID and the project ID").waitFor();
    await answer("contents").getByText(/^result: the calculated result: 4 monthly periods/).waitFor();
    // #101 (3cd28b79): the binding is shown by the policy-terms reader; its terms stay unknown until read with current access.
    const inputUse = answer("input-use").filter({ hasText: "The run records a policy digest. Read the policy with current dataset access" });
    await inputUse.getByText(/^Dataset fixture-data · snapshot snapshot-1 · recorded policy [0-9a-f]{12}…$/).waitFor();
    await inputUse.getByText("Terms unknown until you read the owner's policy with your current access.").waitFor();
    await answer("protections").getByText("Recorded privacy assurance: not run · proof: not run.").waitFor();
    await answer("location").filter({ hasText: "Unknown · the run records a producer environment digest" }).waitFor();
    const inspect = privacy.getByRole("button", { name: "Inspect supporting evidence" });
    await inspect.focus();
    await page.keyboard.press("Enter");
    const supporting = privacy.getByTestId("supporting-evidence");
    await supporting.getByRole("heading", { name: "Supporting evidence matches this result" }).waitFor();
    assert.ok(await supporting.evaluate((node) => node === document.activeElement), "focus moves to the evidence");
    assert.equal(await supporting.getByText(/^Matches · /).count(), 4);
    await supporting.getByRole("button", { name: "Close evidence and return to the answers" }).press("Enter");
    assert.ok(await inspect.evaluate((node) => node === document.activeElement), "focus returns to the opener");
    await page.screenshot({ path: `${output}/privacy-1440.png`, fullPage: true });
    journey.push("privacy: project/run and output digest recorded; recipients, input-use terms and location Unknown with reasons; contents checked (tenant and project IDs included); evidence inspected by keyboard: 4 checks match, focus returned");
    await api.revokeGrant(ids.owner);
    await inspect.click();
    await supporting.getByRole("heading", { name: "Supporting evidence unavailable" }).waitFor();
    await supporting.getByText(/^The owner returned no evidence record for you\. It answers “not found” both when a record does not exist and when your access no longer covers it\./).waitFor();
    await api.restoreGrant(ids.owner);
    await inspect.click();
    await supporting.getByRole("heading", { name: "Supporting evidence matches this result" }).waitFor();
    journey.push("privacy: grant revoked → owner answers 404 not_found → 'Supporting evidence unavailable' explaining it cannot tell missing from no access, nothing exported; restored → matches again");

    // Historical approved run, before any edit.
    region = await open(page, ids.burnV1, historical.runId);
    await region.getByTestId("revision-status").filter({ hasText: "Current" }).waitFor();
    const before = await save(page, region, "burn-v1-before-edit");
    assert.equal(before.sha256, historicalSha);
    const beforeStatement = await region.getByTestId("shortfall-statement").textContent();
    assert.match(beforeStatement, /below the 4000\.00 USD threshold/);
    await page.getByTestId("privacy-contents").getByText("Checked in this browser: the bytes contain none of the review's reason, reviewer IDs or requester ID.").waitFor();
    await page.getByTestId("privacy-recipients").getByText(new RegExp(`requested by ${ids.owner} from ${ids.reviewerOne}, ${ids.reviewerTwo}`)).waitFor();
    journey.push(`Burn plan ${historical.runId} approved (review ${historicalReview}); privacy panel: bytes contain no review reason or identities; downloaded before the edit: ${before.sha256}`);

    // The assumption edit through propose → independent review → apply; the operator then admits version 2.
    const applied = await api.editBurnPlan();
    assert.equal(applied.version, 2);
    await api.admitBurnV2();
    journey.push("monthly_payments 250000 (Board plan v1) → 300000 (Board plan v2) applied via propose, admin review and apply; version 2 admitted");

    region = await open(page, ids.burnV2, historical.runId);
    await region.getByText(/Burn plan v1 · Plan · USD/).waitFor();
    await region.getByTestId("revision-status").filter({ hasText: "Stale · calculated at model version 1; the model is now at version 2" }).waitFor();
    const changed = region.getByTestId("changed-assumptions");
    await changed.getByRole("row", { name: /monthly_payments.*250000 currency · source: Board plan v1.*300000 currency · source: Board plan v2/ }).waitFor();
    await region.getByText("Recalculation required").waitFor();
    assert.equal(await region.getByTestId("shortfall-statement").textContent(), beforeStatement);
    await region.getByTestId("review-status").filter({ hasText: "Approved" }).waitFor();
    const after = await save(page, region, "burn-v1-after-edit");
    assert.equal(after.sha256, historicalSha, "the approved bytes keep their digest after the edit");
    assert.deepEqual(readFileSync(after.file), readFileSync(before.file));
    await page.getByRole("status").filter({ hasText: `produced by model version 1 (snapshot ${historical.revision.used.snapshotDigest}` }).waitFor();
    await page.getByRole("status").filter({ hasText: "the model's current version is 2" }).waitFor();
    await page.screenshot({ path: `${output}/revision-stale-1440.png`, fullPage: true });
    journey.push(`after the edit: run reports stale (v1 used, v2 current), changed assumption shown with both sources, same statement; approved download again ${after.sha256} (unchanged) naming model version 1`);

    // Revoked at download time: no file, values cleared.
    await api.revokeGrant(ids.owner);
    await region.getByRole("button", { name: "Download approved bytes" }).click();
    await page.getByRole("alert").filter({ hasText: "Access to this result is no longer granted" }).waitFor();
    assert.equal(await region.getByTestId("revision-status").count(), 0);
    await api.restoreGrant(ids.owner);
    journey.push("grant revoked at download → access recovery, revision and explanation panels cleared, no file; grant restored");

    // Recalculation at version 2: the stale run links to it; the new run is pending approval.
    const recalculated = await execute("burn-v2", burnRequest(2, { ...burnInput, monthlyPaymentsMinor: "300000" }));
    region = await open(page, ids.burnV2, historical.runId);
    // #1559: the original beside its recalculated run. The original stays open, with its own review and export.
    const artifactOf = async (runId) => (await (await call("owner", `/v1/financial/cash-runs/${runId}/artifact`)).json()).result.periods;
    const [periodsBefore, periodsAfter] = [await artifactOf(historical.runId), await artifactOf(recalculated.runId)];
    const compareButton = region.getByTestId("compare-recalculated");
    const comparison = region.getByTestId("run-comparison");
    const originalHeading = region.getByRole("heading", { name: `2 · Result of run ${historical.runId}` });
    await compareButton.focus();
    await page.keyboard.press("Enter");
    await comparison.getByRole("heading", { name: "This result beside its recalculated run" }).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === "comparison-heading");
    const byPeriod = comparison.getByRole("region", { name: "Closing cash by period, original and recalculated" });
    const comparedRows = await byPeriod.locator("tbody tr").evaluateAll((rows) => rows.map((row) => [...row.children].map((cell) => cell.textContent.trim())));
    assert.deepEqual(comparedRows, periodsBefore.map((period, index) => [period.startDate, format(period.closingMinor), format(periodsAfter[index].closingMinor),
      format((BigInt(periodsAfter[index].closingMinor) - BigInt(period.closingMinor)).toString())]));
    // Worked by hand: monthly payments go from 2,500.00 to 3,000.00, so the first month closes 500.00 lower.
    assert.equal(comparedRows[0][3], "-500.00 USD");
    await comparison.getByTestId("comparison-changes").getByText(/monthly_payments.*250000 currency · source: Board plan v1 → 300000 currency · source: Board plan v2/).waitFor();
    await comparison.getByText("This is a change in inputs between two calculations.").waitFor();
    await comparison.getByText(/The review and any approved export on this page still belong to the original run/).waitFor();
    await originalHeading.waitFor();
    await region.getByTestId("review-status").filter({ hasText: "Approved" }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true);
    await page.setViewportSize({ width: 320, height: 800 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true, "the comparison fits at 320 px");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: `${output}/run-comparison-1440.png`, fullPage: true });
    // The second read fails: the original stays and no figure of the other run is shown.
    const secondRead = `${base}/api/control/v1/financial/cash-runs/${recalculated.runId}/artifact`;
    await page.route(secondRead, (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "fixture_read_failed" }) }));
    await compareButton.click();
    await comparison.getByTestId("comparison-unavailable").filter({ hasText: "could not be read (fixture_read_failed). The result above is unchanged." }).waitFor();
    assert.equal(await byPeriod.count(), 0);
    await originalHeading.waitFor();
    await page.unroute(secondRead);
    await compareButton.click();
    await byPeriod.waitFor();
    // Access revoked before the second read: both results go.
    await api.revokeGrant(ids.owner);
    await compareButton.click();
    await page.getByRole("alert", { name: "Recovery" }).waitFor();
    assert.equal(await comparison.count(), 0);
    assert.equal(await originalHeading.count(), 0);
    assert.equal(await region.getByTestId("revision-status").count(), 0);
    await api.restoreGrant(ids.owner);
    journey.push(`compared ${historical.runId} with ${recalculated.runId}: ${comparedRows.length} periods, first difference ${comparedRows[0][3]}; original, its review and export stay; failed second read keeps the original; revoked access removes both`);
    region = await open(page, ids.burnV2, historical.runId);
    await region.getByRole("button", { name: `Open recalculated run ${recalculated.runId}` }).click();
    await region.getByTestId("revision-status").filter({ hasText: "Current · calculated at model version 2" }).waitFor();
    const laterStatement = await region.getByTestId("shortfall-statement").textContent();
    assert.notEqual(laterStatement, beforeStatement);
    await region.getByLabel(/Reviewer member IDs/).fill(`${ids.reviewerOne}, ${ids.reviewerTwo}`);
    await region.getByLabel("Reason for review").fill("Recalculated burn plan");
    await region.getByLabel("Reason for review").press("Enter");
    await region.getByTestId("review-status").filter({ hasText: "Pending" }).waitFor();
    await region.getByRole("button", { name: "Check approval for export" }).click();
    await page.getByRole("alert").filter({ hasText: "Approval pending" }).waitFor();
    journey.push(`recalculated ${recalculated.runId} at v2 (opened from the stale run's link): current, "${laterStatement}"; review requested, download → Approval pending, no file`);
    await context.close();

    // Phone width: the stale run's revision panels fit and the outcome reads first.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
    const small = await phone.newPage();
    small.on("pageerror", (error) => errors.push(String(error)));
    await small.route(base + "/api/control/**", (route) =>
      route.continue({ headers: { ...route.request().headers(), authorization: tokens.owner[0] } }));
    region = await open(small, ids.burnV2, historical.runId);
    await region.getByTestId("changed-assumptions").waitFor();
    assert.equal(await small.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true);
    await small.screenshot({ path: `${output}/revision-stale-390.png`, fullPage: true });
    journey.push("390 px: stale run, changed assumptions and first crossing fit without horizontal overflow");
    await phone.close();
    actor = "owner";

    // Unsent text, unchanged amounts, a lost review answer and several reviews, at desktop and phone widths.
    for (const width of [1440, 390, 320]) {
      const typing = await browser.newContext({ viewport: { width, height: 900 } });
      const tab = await typing.newPage();
      tab.on("pageerror", (error) => errors.push(String(error)));
      const proposals = [];
      const reviewPosts = [];
      let dropAnswer = false;
      await tab.route(base + "/api/control/**", async (route) => {
        const request = route.request();
        const headers = { ...request.headers(), authorization: tokens.owner[0] };
        if (request.url().endsWith("/add_assumption")) proposals.push(request.postDataJSON());
        if (request.method() === "POST" && request.url().endsWith("/reviews")) {
          reviewPosts.push(request.headers()["idempotency-key"]);
          if (dropAnswer) { dropAnswer = false; await route.fetch({ headers }); return route.abort(); }
        }
        return route.continue({ headers });
      });
      region = await open(tab, ids.burnV2, recalculated.runId);
      const dialog = tab.getByRole("dialog", { name: "Discard the text you have not sent?" });
      const version = region.getByLabel("Returned model version");
      const older = region.getByRole("button", { name: new RegExp(`^Open run ${historical.runId}`) });

      // The current amount is shown; an equal amount is named but may still be proposed; unreadable text stays.
      await region.getByTestId("current-amount").filter({ hasText: "3,000.00 USD" }).filter({ hasText: "recorded in model version 2" }).waitFor();
      const amount = region.getByLabel("New monthly amount (USD)");
      const state = region.getByTestId("amount-state");
      await amount.fill("3,000");
      await state.filter({ hasText: "Not read." }).waitFor();
      assert.equal(await amount.inputValue(), "3,000");
      await amount.fill("3000.0");
      await state.filter({ hasText: "Same as the current amount" }).waitFor();
      await amount.fill("3100");
      await state.filter({ hasText: "Different from the current amount" }).waitFor();
      assert.equal(proposals.length, 0);

      // A version change asks first. Escape keeps the selection, the text and the focus.
      await version.focus();
      await version.selectOption("");
      await dialog.waitFor();
      assert.ok(await dialog.getByRole("button", { name: "Keep my text" }).evaluate((element) => element === document.activeElement));
      await tab.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.equal(await version.inputValue(), ids.burnV2);
      assert.ok(await version.evaluate((element) => element === document.activeElement), "focus returns to the control used");
      assert.equal(await amount.inputValue(), "3100");
      // Another run asks too; discarding opens it.
      await older.focus();
      await tab.keyboard.press("Enter");
      await dialog.waitFor();
      assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true);
      await tab.keyboard.press("Tab");
      await tab.keyboard.press("Enter");
      await region.getByRole("heading", { name: `2 · Result of run ${historical.runId}` }).waitFor();
      // With no text there is no question.
      await region.getByRole("button", { name: new RegExp(`^Open run ${recalculated.runId}`) }).click();
      await region.getByRole("heading", { name: `2 · Result of run ${recalculated.runId}` }).waitFor();
      assert.equal(await dialog.isVisible(), false);

      // An equal amount is guidance only: a deliberate proposal posts once, and text that was sent does not ask again.
      await amount.fill("3000.00");
      await region.getByLabel("Assumption source").fill(`Source correction ${width}`);
      await region.getByRole("button", { name: "Propose input change" }).click();
      await region.getByTestId("input-change-id").waitFor();
      assert.equal(proposals.length, 1);
      assert.equal(proposals[0].value, 300000);
      await version.selectOption(ids.burnV1);
      assert.equal(await dialog.isVisible(), false);

      // The first answer to a review request is lost: the retry uses the same key and records one review.
      const fresh = await execute(`retry-${width}`, burnRequest(2, { ...burnInput, monthlyPaymentsMinor: "300000", thresholdMinor: String(400000 + width) }));
      region = await open(tab, ids.burnV2, fresh.runId);
      await region.getByLabel(/Reviewer member IDs/).fill(ids.reviewerOne);
      await region.getByLabel("Reason for review").fill("Lost answer");
      dropAnswer = true;
      const send = region.getByRole("button", { name: `Request review of run ${fresh.runId}` });
      await send.click();
      const lost = tab.getByRole("alert", { name: "Recovery" });
      await lost.getByText("The review request was not confirmed").waitFor();
      await lost.getByRole("button", { name: "Return to the request" }).press("Enter");
      assert.ok(await send.evaluate((element) => element === document.activeElement));
      assert.equal(await region.getByLabel("Reason for review").inputValue(), "Lost answer");
      await send.press("Enter");
      await region.getByTestId("review-status").filter({ hasText: "Pending" }).waitFor();
      assert.equal(reviewPosts.length, 2);
      assert.equal(reviewPosts[0], reviewPosts[1]);
      const list = async () => (await (await call("owner", `/v1/financial/cash-runs/${fresh.runId}/reviews`)).json()).reviews;
      const [first, ...more] = await list();
      assert.equal(more.length, 0, "the retry recorded no second review");

      // Every review is listed; the newest opens, and an older one opens on request and from its link.
      const second = await call("owner", `/v1/financial/cash-runs/${fresh.runId}/reviews`, { method: "POST", headers: { "Idempotency-Key": `second-${width}` },
        body: JSON.stringify({ reviewerIds: [ids.reviewerTwo], reason: "Second reviewer" }) });
      const secondId = (await second.json()).reviewId;
      region = await open(tab, ids.burnV2, fresh.runId);
      await region.getByTestId("review-status").filter({ hasText: secondId }).waitFor();
      const reviewButtons = region.getByRole("list", { name: "Reviews of this run" }).getByRole("button");
      assert.equal(await reviewButtons.count(), 2);
      // Opening a review replaces only the review form, so an input change in progress is kept without a question.
      await region.getByLabel("Assumption source").fill("Input change in progress");
      await reviewButtons.filter({ hasText: first.reviewId }).press("Enter");
      assert.equal(await dialog.isVisible(), false);
      const shownReview = region.getByTestId("review-status").filter({ hasText: first.reviewId });
      await shownReview.waitFor();
      assert.ok(await shownReview.evaluate((element) => element === document.activeElement), "focus moves to the opened review");
      assert.equal(await region.getByLabel("Assumption source").inputValue(), "Input change in progress");
      // A half-typed decision reason does ask before another review replaces its form.
      await region.getByLabel("Decision reason", { exact: true }).fill("Half a reason");
      await reviewButtons.filter({ hasText: secondId }).press("Enter");
      await dialog.waitFor();
      await tab.keyboard.press("Escape");
      assert.equal(await region.getByLabel("Decision reason", { exact: true }).inputValue(), "Half a reason");
      assert.equal(new URL(tab.url()).searchParams.get("review"), first.reviewId);
      await tab.reload();
      await region.getByTestId("review-status").filter({ hasText: first.reviewId }).waitFor();
      assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true);
      journey.push(`${width} px: unsent text asks before a version or run change; equal amount named, one deliberate proposal; lost review answer retried with one key and one review; older review opened and restored from its link`);
      await typing.close();
    }

    // #1559: the full record of an input change, an out-of-date change that stays usable, and cancellation.
    // This moves the model to version 3, so it runs last.
    {
      const record = await browser.newContext({ viewport: { width: 320, height: 800 } });
      const tab = await record.newPage();
      tab.on("pageerror", (error) => errors.push(String(error)));
      const posts = [];
      await tab.route(base + "/api/control/**", (route) => {
        const request = route.request();
        if (request.method() === "POST") posts.push(new URL(request.url()).pathname.replace("/api/control", ""));
        return route.continue({ headers: { ...request.headers(), authorization: tokens.owner[0] } });
      });
      const fits = () => tab.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
      const json = async (who, path, init) => {
        const response = await call(who, path, init);
        assert.ok(response.status < 300, `${path}: ${response.status} ${await response.clone().text()}`);
        return response.json();
      };
      const proposeByApi = (key, value, source) => json("owner", "/v1/ai/tools/add_assumption", { method: "POST",
        headers: { "Idempotency-Key": key, "X-GeFi-Tool-Source": source },
        body: JSON.stringify({ modelId: ids.burnModel, scenarioId: ids.burnScenario, key: "monthly_payments", value, unit: "currency" }) });
      const reviewByApi = (id, decision, reason) => json("modelAdmin", `/v1/ai/changes/${id}/review`, { method: "POST", body: JSON.stringify({ decision, reason }) });
      region = await open(tab, ids.burnV2, recalculated.runId);
      // "Calculate current version" sends one request and opens the run that comes back.
      const calculate = async (version) => {
        const answered = tab.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/v1/financial/cash-runs"));
        await region.getByRole("button", { name: `Calculate current version ${version}`, exact: true }).click();
        return answered;
      };
      const answer = await calculate(2), calculated = await answer.json();
      assert.ok(answer.ok(), `calculate: ${answer.status()}`);
      assert.equal(calculated.input.modelVersion, 2);
      await region.getByRole("heading", { name: `2 · Result of run ${calculated.runId}` }).waitFor();
      await region.getByTestId("revision-status").filter({ hasText: "Current · calculated at model version 2" }).waitFor();
      assert.deepEqual(posts.splice(0), ["/v1/financial/cash-runs"]);
      const amount = region.getByLabel("New monthly amount (USD)");
      const source = region.getByLabel("Assumption source");
      const changeField = region.getByLabel("Change ID");
      const openChange = async (id) => {
        await changeField.fill(id);
        await region.getByRole("button", { name: "Open input change" }).click();
        await region.getByTestId("input-change-id").filter({ hasText: id }).waitFor();
      };
      const shown = (name) => region.getByTestId(`input-change-${name}`);

      // Propose: the amount in force, the proposed amount and the exact difference are side by side.
      await amount.fill("3200.50");
      await source.fill("Lease renewal");
      await region.getByRole("button", { name: "Propose input change" }).click();
      await region.getByTestId("input-change-id").waitFor();
      const first = (await region.getByTestId("input-change-id").textContent()).trim();
      await shown("original").filter({ hasText: "3,000.00 USD" }).filter({ hasText: "recorded in model version 2" }).waitFor();
      assert.equal(await shown("proposed").textContent(), "3,200.50 USD");
      assert.equal(await shown("difference").textContent(), "200.50 USD");
      assert.equal(await shown("reason").textContent(), "No review has been recorded.");
      await region.getByTestId("input-change-record").getByText(/^by .+ · \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/).waitFor();
      await region.getByText(/The service does not record the kind of change/).waitFor();
      assert.equal(await region.getByRole("button", { name: "Use these values in a new proposal" }).count(), 0);
      assert.equal(await fits(), true);

      // A rejected change shows the reason recorded at its review, and does not claim more than the service records.
      const rejected = await proposeByApi("record-rejected", 310000, "Draft budget");
      await reviewByApi(rejected.id, "reject", "Not agreed with the landlord");
      await openChange(rejected.id);
      await shown("reason").filter({ hasText: "Not agreed with the landlord" }).filter({ hasText: "does not say whether that review rejected the change" }).waitFor();
      await region.getByText("This change was rejected or cancelled. It cannot be applied; propose a corrected change.").waitFor();
      assert.equal(await region.getByRole("button", { name: "Cancel this change" }).count(), 0);

      // The first change is approved, but another change is applied first, so the model moves to version 3.
      await reviewByApi(first, "approve", "Agreed with finance");
      const other = await proposeByApi("record-other", 330000, "Other change");
      await reviewByApi(other.id, "approve", "Agreed");
      assert.equal((await json("owner", `/v1/ai/changes/${other.id}/apply`, { method: "POST", body: "{}" })).version, 3);
      await openChange(first);
      await shown("reason").filter({ hasText: "Agreed with finance" }).waitFor();
      // The page still holds version 2, so apply is offered; the owner refuses it and the page reads the model again.
      await region.getByRole("button", { name: "Apply approved input change" }).click();
      const refusal = region.getByRole("alert").filter({ hasText: "Not applied. This change was written for version 2 and the model is now at version 3." });
      await refusal.waitFor();
      const outOfDate = shown("out-of-date");
      await outOfDate.filter({ hasText: "This change was written for version 2, and the model is now at version 3." }).waitFor();
      await region.getByTestId("input-change-id").filter({ hasText: first }).waitFor();
      assert.equal(await region.getByRole("button", { name: "Apply approved input change" }).count(), 0);
      await shown("apply-withheld").waitFor();
      await shown("original").filter({ hasText: "Not shown." }).waitFor();
      assert.equal(await fits(), true);

      // Version 3 has no admitted cash component, so the owner refuses to calculate it. The page says so and shows no new result.
      const refusedRun = await calculate(3);
      assert.ok(refusedRun.status() >= 400, `calculate version 3: ${refusedRun.status()}`);
      await region.getByRole("alert").filter({ hasText: "Recalculation did not return a usable result" }).filter({ hasText: "No new result is shown here." }).waitFor();
      await region.getByRole("heading", { name: `2 · Result of run ${calculated.runId}` }).waitFor();

      // Copy into the form: text typed there is kept, nothing is posted, and focus lands on the amount.
      const copy = region.getByRole("button", { name: "Use these values in a new proposal" });
      await amount.fill("1");
      await source.fill("");
      const before = posts.length;
      await copy.click();
      await region.getByRole("alert").filter({ hasText: "The proposal form already holds text you have not sent." }).waitFor();
      assert.equal(await amount.inputValue(), "1");
      await amount.fill("");
      await copy.focus();
      await tab.keyboard.press("Enter");
      await region.getByRole("status").filter({ hasText: "Nothing has been sent." }).waitFor();
      assert.deepEqual([await amount.inputValue(), await source.inputValue(), await region.locator('select[name="key"]').inputValue()],
        ["3200.50", "Lease renewal", "monthly_payments"]);
      assert.ok(await amount.evaluate((element) => element === document.activeElement), "focus moves to the amount");
      await region.getByTestId("amount-state").filter({ hasText: "Different from the current amount" }).waitFor();
      assert.equal(posts.length, before, "copying posts nothing");
      assert.equal(await fits(), true);

      // Cancel the out-of-date change with a reason. The reason is kept in the audit log, not shown.
      await region.getByLabel("Cancellation reason").fill("Superseded by version 3");
      await region.getByRole("button", { name: "Cancel this change" }).click();
      await region.getByRole("status").filter({ hasText: "Change cancelled." }).waitFor();
      assert.equal((await json("owner", `/v1/ai/changes/${first}`)).state, "cancelled");
      assert.equal(posts.at(-1), `/v1/ai/changes/${first}/cancel`);
      await shown("reason").filter({ hasText: "Agreed with finance" }).filter({ hasText: "approved it before a later cancellation" }).waitFor();
      assert.equal(await region.getByText("Superseded by version 3").count(), 0);
      assert.equal(await region.getByRole("button", { name: "Cancel this change" }).count(), 0);
      assert.equal(await fits(), true);
      await tab.screenshot({ path: `${output}/input-change-record-320.png`, fullPage: true });
      // The same values proposed again after the page's own proposal was cancelled make a new change, not the closed one.
      const send = region.getByRole("button", { name: "Propose input change" }), proposed = region.getByRole("status").filter({ hasText: "Change proposed." });
      const shownId = () => region.getByTestId("input-change-id").textContent();
      await send.click(); await proposed.waitFor();
      const second = await shownId();
      await region.getByLabel("Cancellation reason").fill("Wrong month");
      await region.getByRole("button", { name: "Cancel this change" }).click();
      await region.getByRole("status").filter({ hasText: "Change cancelled." }).waitFor();
      await region.getByRole("button", { name: "Use these values in a new proposal" }).click();
      await region.getByRole("status").filter({ hasText: "Nothing has been sent." }).waitFor();
      await send.click(); await proposed.waitFor();
      assert.notEqual(await shownId(), second, "a cancelled change is not returned as a new proposal");
      journey.push("320 px: proposal shows in force 3,000.00, proposed 3,200.50, difference 200.50; rejected change shows its review reason; approved change refused as out of date after another apply (v3), stays open, copied into the form with no POST and focus on the amount; cancelled with a reason");
      await record.close();
    }
  }
  assert.deepEqual(errors, []);
  writeFileSync(`${output}/results.json`, JSON.stringify({ identity: "fixture bearer tokens (no provisioned login)", evidence, journey }, null, 2));
  console.log(JSON.stringify({ widths: evidence.map((item) => item.width), identity: "fixture", pageErrors: errors.length, evidence: output }));
} finally {
  await browser.close();
  await api.close();
}
