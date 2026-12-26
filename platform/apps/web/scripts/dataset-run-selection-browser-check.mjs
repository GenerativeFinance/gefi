import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

// The #734 PostgreSQL valuation fixture supplies two permitted synthetic real-options snapshots and a participant-local source.
const base = process.env.WEB_TEST_URL || "http://localhost:3000";
const authorization = process.env.DATASET_BROWSER_FIXTURE_AUTHORIZATION;
const deniedAuthorization = process.env.DATASET_BROWSER_DENIED_AUTHORIZATION;
assert.ok(authorization, "Set DATASET_BROWSER_FIXTURE_AUTHORIZATION for the disposable owner fixture");
const fixture = JSON.parse(readFileSync(new URL(
  "../../../docs/financial/examples/valuation-api/GF-M20-request.json", import.meta.url,
)));
const input = fixture.input;
const corrected = { ...input, assetValueMinor: String(Number(input.assetValueMinor) + 2500) };
const project = "valuation-fixture";
const version = "real-options-1_0_0";
const ownerPath = `/api/control/v1/projects/${project}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    await context.route(base + "/api/**", route => route.continue({
      headers: { ...route.request().headers(), authorization },
    }));
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const read = async (path) => {
      const response = await page.request.get(base + ownerPath + path, { headers: { authorization } });
      assert.equal(response.status(), 200, path);
      return response.json();
    };
    async function reopen(run, snapshot) {
      const history = await read(`/model-registry/${version}/runs?modelId=${fixture.modelId}`);
      const row = history.runs.find(item => item.runId === run);
      assert.ok(row, "The recorded run appears in project history");
      const detail = await read("/runs/" + run);
      assert.equal(detail.manifestId, row.manifestId);
      const retained = await read("/attempts/" + row.attemptId);
      const evidence = await read("/evidence/" + retained.evidence.id);
      assert.deepEqual(evidence.dataVersions, [snapshot]);
      const [receipt] = retained.receipts;
      assert.equal(receipt.manifestId, row.manifestId);
      const result = await page.request.get(base + ownerPath + "/receipts/" + receipt.id + "/artifact", { headers: { authorization } });
      assert.equal(result.status(), 200);
      const bytes = await result.body();
      assert.equal(bytes.length, receipt.artifact.bytes);
      assert.equal(createHash("sha256").update(bytes).digest("hex"), receipt.artifact.sha256);
      return { run, manifest: row.manifestId, attempt: row.attemptId, receipt: receipt.id, hash: receipt.artifact.sha256,
        scope: receipt.scope, definitionId: detail.modelDefinitionId, revision: row.revision.used.modelVersion,
        bytes: bytes.length, assetValue: JSON.parse(bytes).output.underlyingStaticNpvMinor };
    }

    await page.goto(base + "/workspace/access");
    await page.getByRole("link", { name: "Select a dataset snapshot for a new run" }).click();
    await page.getByRole("combobox", { name: "Project" }).selectOption(project);
    await page.getByRole("combobox", { name: "Registry version" }).selectOption(version);
    await page.getByRole("combobox", { name: "Workspace model" }).selectOption(fixture.modelId);
    const dataset = page.getByRole("combobox", { name: "Dataset", exact: true });
    const snapshot = page.getByRole("combobox", { name: "Snapshot", exact: true });
    const body = page.getByLabel("Committed valuation input (JSON)");
    const run = page.getByRole("button", { name: "Run this snapshot" });
    const rows = page.getByRole("region", { name: "Runs recorded in this workspace visit" });
    const runLinks = rows.getByRole("link", { name: /^Open run / });

    function savedRow(opened) {
      return rows.getByRole("listitem").filter({ has: page.getByRole("link", { name: `Open run ${opened.run}`, exact: true }) });
    }

    async function checkProvenance(opened, snapshotId, predecessor) {
      const source = await read(`/datasets/scenario-valuation-input?snapshotId=${snapshotId}&use=derived_artifact&output=derived_artifact`);
      const saved = savedRow(opened);
      const button = saved.getByRole("button", { name: "Download dataset provenance" });
      const pending = page.waitForEvent("download");
      await button.focus();
      await page.keyboard.press("Enter");
      const download = await pending;
      assert.equal(download.suggestedFilename(), `${opened.run}-dataset-provenance.json`);
      const bytes = readFileSync(await download.path());
      assert.deepEqual(JSON.parse(bytes), {
        schemaVersion: "gefi.domain.v1", kind: "dataset_run_provenance", scope: opened.scope,
        run: {
          runId: opened.run, attemptId: opened.attempt, manifestId: opened.manifest, receiptId: opened.receipt,
          modelDefinitionId: opened.definitionId, modelVersionId: version, workspaceModelId: fixture.modelId,
          workspaceModelVersion: opened.revision, artifactSha256: opened.hash,
        },
        snapshot: {
          ...source.decision.binding, providerId: source.dataset.providerId, parentSnapshotId: predecessor,
          asOf: source.snapshot.asOf, interval: source.snapshot.interval,
        },
        permittedUse: { use: "derived_artifact", output: "derived_artifact",
          policyVersion: source.policy.version, expiresAt: source.policy.expiresAt },
      });
      return { bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
    }

    async function submit(value) {
      await body.fill(JSON.stringify(value));
      await body.focus();
      await page.keyboard.press("Tab");
      assert.ok(await run.evaluate(element => element === document.activeElement));
      await page.keyboard.press("Enter");
    }

    await dataset.selectOption("scenario-valuation-input");
    await snapshot.selectOption("real-options-input-v2");
    await submit(input);
    await page.getByText(/Run recorded\. Open its history/).waitFor();
    const oldHref = await runLinks.nth(0).getAttribute("href");
    const old = await reopen(new URL(oldHref, base).searchParams.get("run"), "real-options-input-v2");
    assert.equal(old.assetValue, Number(input.assetValueMinor));

    await snapshot.selectOption("real-options-input-v3");
    await page.getByText(/real-options-input-v2 · Approved revised input/).waitFor();
    assert.equal(await body.inputValue(), "");
    await submit(corrected);
    await page.getByText(/Run recorded\. Open its history/).waitFor();
    assert.equal(await runLinks.count(), 2);
    assert.equal(await runLinks.nth(1).getAttribute("href"), oldHref);
    const newHref = await runLinks.nth(0).getAttribute("href");
    const current = await reopen(new URL(newHref, base).searchParams.get("run"), "real-options-input-v3");
    assert.equal(current.assetValue, Number(corrected.assetValueMinor));
    assert.notEqual(current.manifest, old.manifest);
    assert.deepEqual(await reopen(old.run, "real-options-input-v2"), old);
    const originalProvenance = await checkProvenance(old, "real-options-input-v2", null);
    if (deniedAuthorization) {
      const artifactUrl = base + ownerPath + `/receipts/${current.receipt}/artifact`;
      await page.route(artifactUrl, route => route.continue({
        headers: { ...route.request().headers(), authorization: deniedAuthorization },
      }));
      const downloads = [];
      const record = download => downloads.push(download);
      page.on("download", record);
      const denied = page.waitForResponse(artifactUrl);
      const saved = savedRow(current);
      await saved.getByRole("button", { name: "Download dataset provenance" }).click();
      assert.equal((await denied).status(), 403);
      await saved.getByText("Current workspace access was denied.").waitFor();
      assert.equal(downloads.length, 0);
      page.off("download", record);
      await page.unroute(artifactUrl);
    }
    const correctedProvenance = await checkProvenance(current, "real-options-input-v3", "real-options-input-v2");
    assert.notEqual(originalProvenance.sha256, correctedProvenance.sha256);

    await snapshot.selectOption("real-options-input-v2");
    await submit(corrected);
    await page.getByRole("alert").getByText(/does not match this snapshot’s commitment/).waitFor();
    assert.equal(await runLinks.count(), 2);
    await dataset.selectOption("participant-input");
    await snapshot.selectOption("participant-v1");
    await page.getByText(/Records stay in the participant environment/).waitFor();
    assert.equal(await body.count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    // Source, policy and timing of a tenant snapshot. Every expected value is what the owner fixture answers now.
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    await dataset.selectOption("scenario-valuation-input");
    const listed = await read("/datasets/scenario-valuation-input");
    const timing = page.getByRole("region", { name: "Snapshots on this page and the valuation date" });
    await timing.getByLabel("Valuation date to pre-check (UTC)").fill(input.valuationDate);
    for (const row of listed.snapshots) {
      const item = timing.locator(`li:has(> code:first-child:text-is("${row.id}"))`);
      const available = new Date(row.asOf).toISOString().slice(0, 10) <= input.valuationDate;
      const future = Date.parse(row.asOf) > Date.now();
      await item.getByText(future ? /later than this device’s clock/ : available ? /Available by / : /Not yet available on /).waitFor();
      const later = listed.snapshots.filter(other => other.parentSnapshotId === row.id);
      assert.equal(await item.getByText(/Corrected later by/).count(), later.length, row.id);
    }
    await snapshot.selectOption("real-options-input-v3");
    const reported = await read("/datasets/scenario-valuation-input?snapshotId=real-options-input-v3&use=derived_artifact&output=derived_artifact");
    const details = page.locator('[aria-label="Selected snapshot rights"]');
    await details.getByText("Period covered").waitFor();
    const shown = await details.innerText();
    const expectText = (text) => assert.ok(shown.includes(text), `The selected snapshot shows: ${text}`);
    expectText(`${reported.snapshot.interval.start} to ${reported.snapshot.interval.end} (exclusive)`);
    expectText(reported.snapshot.asOf);
    const source = reported.snapshot.source;
    if (!source) expectText("The service did not report a source.");
    else if (source.status === "recorded") {
      for (const value of [source.sourceId, source.termsVersion, source.retrievedAt, source.sha256]) expectText(value);
    } else expectText("Source not recorded: this snapshot was admitted before sources were recorded.");
    if (reported.policy) {
      expectText(reported.policy.validFrom);
      for (const value of [...reported.policy.permittedUses, ...reported.policy.permittedOutputs]) expectText(`(${value})`);
    } else expectText("No current policy.");

    // A question about another use and output: the page's first word is the owner's answer, and no run form comes from it.
    const question = page.getByRole("form", { name: "Ask about another use and output" });
    const runForms = await page.getByRole("form", { name: "Run the selected snapshot" }).count();
    const asked = [];
    for (const [use, output] of [["evaluation", "aggregate_metrics"], ["marketplace_redistribution", "raw_records"]]) {
      const owner = await read(`/datasets/scenario-valuation-input?snapshotId=real-options-input-v3&use=${use}&output=${output}`);
      await question.getByLabel("Use", { exact: true }).selectOption(use);
      await question.getByLabel("Output", { exact: true }).selectOption(output);
      await question.getByLabel("Output", { exact: true }).focus();
      await page.keyboard.press("Tab");
      assert.ok(await question.getByRole("button", { name: "Ask the owner service" }).evaluate(element => element === document.activeElement));
      await page.keyboard.press("Enter");
      const answer = question.getByRole("status");
      await answer.getByText(owner.decision.status === "permitted" ? /^Yes\. / : /^No\. /).waitFor();
      await answer.getByText(`(${use})`).waitFor();
      await question.getByText(/This page sends, exports and shares nothing/).waitFor();
      assert.equal(await page.getByRole("form", { name: "Run the selected snapshot" }).count(), runForms);
      assert.equal(await run.count(), runForms);
      asked.push({ use, output, owner: owner.decision.status });
    }
    assert.ok(await fits());
    await page.setViewportSize({ width: 320, height: 900 });
    assert.ok(await fits(), "The selector, snapshot facts and answer fit a 320 px screen");

    // Recorded dated-input cases: server-rendered, chosen by the keyboard through a plain GET form.
    const recorded = JSON.parse(readFileSync(new URL("../src/lib/m8/dated-input-observed.json", import.meta.url)));
    const digestOf = id => recorded.cases.find(item => item.id === id).expected.viewSha256;
    await page.goto(base + "/workspace/datasets?datedCase=no-such-case");
    const cases = page.locator("#dated-input-cases");
    await cases.getByText("Invented test rows, replayed from a recording.").waitFor();
    await cases.getByTestId(`dated-case-${recorded.cases[0].id}`).waitFor();
    assert.ok(await fits(), "The recorded cases fit a 320 px screen");
    const choice = cases.getByLabel("Test case");
    await choice.selectOption("correction-after-the-cutoff-keeps-the-original");
    await choice.focus();
    await page.keyboard.press("Tab");
    assert.ok(await cases.getByRole("button", { name: "Show this case" }).evaluate(element => element === document.activeElement));
    await page.keyboard.press("Enter");
    await page.waitForURL(/datedCase=correction-after-the-cutoff-keeps-the-original/);
    for (const id of ["correction-after-the-cutoff-keeps-the-original", "later-view-of-the-same-tape-takes-the-correction"]) {
      // The digests of a case are in its closed technical details.
      const digest = cases.getByTestId(`dated-case-${id}-digest`);
      assert.equal(await digest.isVisible(), false);
      await cases.getByTestId(`dated-case-${id}`).getByText("Technical details of this case").click();
      assert.equal(await digest.innerText(), digestOf(id));
    }
    await page.goto(base + "/workspace/datasets?datedCase=skipped-local-hour");
    await cases.getByText("Refused.", { exact: true }).waitFor();
    assert.equal(await cases.getByText(/^View SHA-256/).count(), 0);
    assert.ok(await fits());
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await fits());
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ width, old, current, originalProvenance, correctedProvenance, deniedExportChecked: Boolean(deniedAuthorization),
      incompatibleInputRefused: true, participantInputHidden: true, sourceReported: source?.status ?? "not_reported", asked,
      narrowScreenChecked: 320, datedCasesChecked: true }));
    await context.close();
  }
} finally {
  await browser.close();
}
