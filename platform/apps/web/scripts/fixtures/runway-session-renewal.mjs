// Compose #891's admitted synthetic assumption evidence with the #61 session handoff.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sha } from "./gfm38-workspace-runway.mjs";

export function readRunwayHandoff(evidence) {
  const saved = JSON.parse(readFileSync(evidence + ".assumptions.json", "utf8"));
  assert.equal(saved.runs.length, 2);
  const [original, corrected] = saved.runs;
  const { receipt, manifest, selection } = corrected;
  const first = original.selection;
  assert.notEqual(first.binding.snapshotId, selection.binding.snapshotId);
  assert.equal(first.binding.datasetId, selection.binding.datasetId);
  assert.equal(original.receipt.scope.projectId, receipt.scope.projectId);
  assert.equal(receipt.modelVersionId, "runway-1_0_0");
  const projectScope = receipt.scope;
  const projectPath = "/api/control/v1/projects/" + projectScope.projectId;
  return {
    githubUserId: 8438, // The subject populated by the existing live runway fixture.
    projectScope,
    projectPath,
    runPath: projectPath + "/model-registry/" + receipt.modelVersionId + "/runs",
    original,
    corrected,
    originalBytes: readFileSync(evidence + ".assumptions-v1.artifact.json"),
    request: {
      modelId: manifest.body.parameters.modelId,
      modelVersion: manifest.body.parameters.modelVersion,
      input: manifest.body.parameters.input,
    },
  };
}

export async function verifyRunwayRenewal({
  browser, origin, width, runway, cookieName, userSession, renewedSession, expireSession, providerChecks,
}) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  try {
    const url = new URL("/workspace/models", origin);
    url.search = new URLSearchParams({ project: runway.projectScope.projectId, version: runway.corrected.receipt.modelVersionId });
    const setSession = value => context.addCookies([{ name: cookieName, value, url: origin, httpOnly: true, sameSite: "Strict" }]);
    const result = page.getByTestId("runway-result");
    const errors = [];
    const browserRequests = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => {
      if (new URL(request.url()).pathname.startsWith("/api/")) browserRequests.push(request);
    });
    const responseFor = (path, method = "GET") => page.waitForResponse(response =>
      new URL(response.url()).pathname === path && response.request().method() === method);

    async function expectIdentity(receipt) {
      for (const value of [receipt.id, receipt.runId, receipt.attemptId, receipt.manifestId, receipt.artifact.sha256]) {
        await result.getByText(value, { exact: true }).waitFor();
      }
    }

    async function expectBytes(response, receipt) {
      assert.equal(response.status(), 200);
      const bytes = await response.body();
      assert.equal(bytes.length, receipt.artifact.bytes);
      assert.equal(response.headers()["x-content-sha256"], receipt.artifact.sha256);
      assert.equal(sha(bytes), receipt.artifact.sha256);
      return bytes;
    }

    async function expectAssumptions(fundingDate, februaryClose) {
      await result.getByText(/2025-12-28.*4 days old/).waitFor();
      await result.getByText("2026-01-01 to 2026-04-01 (end excluded)", { exact: true }).waitFor();
      const february = result.getByRole("row", { name: /^2026-02-01 / });
      await february.getByRole("cell", { name: februaryClose, exact: true }).waitFor();
      await result.getByText("Dated cash postings", { exact: true }).click();
      await result.getByRole("row", { name: new RegExp("^" + fundingDate + " ") })
        .getByRole("cell", { name: "500.00 USD", exact: true }).waitFor();
    }

    await setSession(userSession);
    assert.equal(await context.cookies(origin).then(cookies => cookies.find(cookie => cookie.name === cookieName)?.httpOnly), true);
    const originalAccess = responseFor("/api/workspace/access");
    await page.goto(url.href);
    const originalSession = await originalAccess;
    assert.equal(originalSession.status(), 200);
    const originalPrincipal = await originalSession.json();
    assert.equal(originalPrincipal.organizationId, runway.projectScope.tenantId);
    await page.getByRole("textbox", { name: "Run request JSON" }).fill(JSON.stringify(runway.request));
    const runReply = responseFor(runway.runPath, "POST");
    await page.getByRole("button", { name: "Run runway projection" }).press("Enter");
    const created = await runReply;
    assert.equal(created.status(), 201);
    const { receipt, manifest, replayed } = await created.json();
    assert.equal(replayed, false);
    assert.equal(manifest.body.parameters.modelSnapshotDigest, runway.corrected.manifest.body.parameters.modelSnapshotDigest);
    assert.deepEqual(manifest.body.parameters.input, runway.request.input);
    assert.equal(receipt.manifestId, manifest.manifestId);
    await result.getByText("New run result", { exact: true }).waitFor();
    await expectIdentity(receipt);
    const artifactPath = runway.projectPath + "/receipts/" + receipt.id + "/artifact";
    const historicalBytes = responseFor(artifactPath);
    await page.getByRole("link", { name: "Reopen this exact receipt" }).click();
    await result.getByText("Reopened historical result", { exact: true }).waitFor();
    const bytesBefore = await expectBytes(await historicalBytes, receipt);
    const historicalUrl = page.url();
    assert.equal(new URL(historicalUrl).searchParams.get("runwayReceipt"), receipt.id);

    await page.goto(origin + "/workspace/access");
    assert.equal(await result.count(), 0);
    expireSession();
    const previousRequests = browserRequests.length;
    const expiredAccess = responseFor("/api/workspace/access");
    await page.goto(historicalUrl);
    assert.equal((await expiredAccess).status(), 401);
    await page.getByTestId("registry-access-status").filter({ hasText: /Sign in/i }).waitFor();
    assert.equal(await result.count(), 0);
    assert.ok(!browserRequests.slice(previousRequests).some(request => request.url().includes("/receipts/")));

    await setSession(renewedSession);
    const providerBefore = providerChecks();
    const freshAccess = responseFor("/api/workspace/access");
    const renewedMetadata = responseFor(runway.projectPath + "/receipts/" + receipt.id);
    const renewedBytes = responseFor(artifactPath);
    await page.getByRole("button", { name: "Check access again" }).press("Enter");
    const access = await freshAccess;
    assert.equal(access.status(), 200);
    assert.equal(access.headers()["cache-control"], "private, no-store");
    assert.deepEqual(await access.json(), originalPrincipal);
    const metadata = await renewedMetadata;
    assert.equal(metadata.status(), 200);
    assert.deepEqual(await metadata.json(), receipt);
    assert.deepEqual(await expectBytes(await renewedBytes, receipt), bytesBefore);
    await result.getByText("Reopened historical result", { exact: true }).waitFor();
    await expectIdentity(receipt);
    await expectAssumptions("2026-03-10", "-32.00 USD");
    assert.equal(page.url(), historicalUrl);
    assert.ok(providerChecks() > providerBefore);

    const archivedUrl = new URL(historicalUrl);
    archivedUrl.searchParams.set("runwayReceipt", runway.original.receipt.id);
    const originalBytes = responseFor(runway.projectPath + "/receipts/" + runway.original.receipt.id + "/artifact");
    await page.goto(archivedUrl.href);
    await expectIdentity(runway.original.receipt);
    assert.deepEqual(await expectBytes(await originalBytes, runway.original.receipt), runway.originalBytes);
    await expectAssumptions("2026-02-10", "468.00 USD");
    assert.equal(browserRequests.filter(request => request.method() === "POST").length, 1);
    assert.ok(browserRequests.every(request => !request.headers().authorization));
    assert.deepEqual(errors, []);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    return {
      width, expiredAccess: 401, renewedAccess: 200, runId: receipt.runId, attemptId: receipt.attemptId,
      manifestId: receipt.manifestId, receiptId: receipt.id, bytes: receipt.artifact.bytes, sha256: receipt.artifact.sha256,
      correctedSnapshotId: runway.corrected.selection.binding.snapshotId, originalReceiptId: runway.original.receipt.id,
    };
  } finally {
    await context.close();
  }
}
