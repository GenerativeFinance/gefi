// Run against the existing governance-case-fixture-server and a built web app
// configured with API_INTERNAL_URL pointing to that local fixture.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const owner = process.env.GEFI_GOVERNANCE_FIXTURE_URL || "http://127.0.0.1:3867";
const reviewId = process.env.GEFI_GOVERNANCE_APPROVED_REVIEW_ID;
assert.ok(reviewId, "Use the authorized review ID printed by governance-case-fixture-server.");
const response = await fetch(`${owner}/v1/governance/reviews/${reviewId}`);
assert.equal(response.status, 200);
const approved = await response.json();
assert.equal(approved.effectiveStatus, "approved");
const evidence = approved.review.scope.observation;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const observations = [];

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(8000);
    const errors = [];
    const outOfScopeRequests = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith("/api/control/") && (request.method() !== "GET" || path.endsWith("/v1/audit"))) outOfScopeRequests.push(path);
    });
    await page.goto(`${base}/admin`);
    const queue = page.getByRole("region", { name: "Content moderation" });
    const modelLink = queue.getByRole("link", { name: "open a submitted model review" });
    const rightsLink = queue.getByRole("link", { name: "Governance", exact: true });
    assert.equal(await modelLink.getAttribute("href"), "/reviews/record");
    assert.equal(await rightsLink.getAttribute("href"), "/governance");
    await modelLink.focus();
    assert.notEqual(await modelLink.evaluate(node => getComputedStyle(node).outlineStyle), "none");
    await modelLink.press("Enter");
    await page.waitForURL("**/reviews/record");
    const input = page.getByLabel("Review ID");
    await input.fill(reviewId);
    await input.press("Enter");
    const record = page.getByRole("region", { name: "Authorized review record" });
    await record.getByRole("heading", { name: "Approved by the assigned reviewers" }).waitFor();
    await record.getByText(approved.review.artifactId, { exact: true }).waitFor();
    await record.getByText("Inspect submitted identities and evidence", { exact: true }).press("Enter");
    for (const value of [reviewId, approved.review.modelId, approved.review.scope.artifactDigest, evidence.evaluation.artifactDigest]) {
      await record.getByText(value, { exact: true }).first().waitFor({ state: "visible" });
    }
    assert.match(await record.innerText(), /Independent review of the synthetic research scope/);
    assert.doesNotMatch(await record.innerText(), /POST-0412|MOD-0031/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

    // An opened record has its own address, so Back closes the record first and then returns to Administration.
    assert.equal(new URL(page.url()).searchParams.get("review"), reviewId);
    await page.goBack();
    await page.waitForURL("**/reviews/record");
    await record.waitFor({ state: "hidden" });
    await page.goBack();
    await page.waitForURL("**/admin");
    // Wait for the practice controls to hydrate on return.
    await page.waitForFunction(() => {
      const actor = document.getElementById("ac-actor");
      return actor && Object.keys(actor).some(key => key.startsWith("__reactProps"));
    });
    const moderation = page.getByTestId("case-MOD-0031");
    const status = moderation.getByTestId("status-MOD-0031");
    const result = moderation.getByTestId("result-MOD-0031");
    const decision = moderation.getByTestId("moderation-decision-MOD-0031");
    const actor = page.getByLabel("Act as (demo perspective)");
    await moderation.getByLabel("Reason shown to the author").selectOption("performance_claim");
    await moderation.getByRole("button", { name: "Hide with reason" }).press("Enter");
    await status.getByText(/Hidden · author may appeal/).waitFor();
    assert.match(await moderation.innerText(), /POST-0412[\s\S]*Reported by 2 members/);
    assert.match(await decision.innerText(), /MOD-0031-D1[\s\S]*POST-0412[\s\S]*Kenji Mori · Unsupported performance claim/);
    await actor.selectOption("author");
    await moderation.getByRole("button", { name: "Appeal the decision" }).press("Enter");
    await status.getByText(/Appealed · awaiting a different moderator/).waitFor();
    const original = decision.getByRole("link", { name: "Original decision MOD-0031-D1" });
    await original.press("Enter");
    await page.waitForFunction(() => document.activeElement?.id === "decision-MOD-0031-D1");
    assert.match(await decision.innerText(), /Pending appeal[\s\S]*MOD-0031-D1 · POST-0412/);
    assert.doesNotMatch(await moderation.innerText(), new RegExp(approved.review.artifactId));
    await actor.selectOption("kenji");
    await moderation.getByRole("button", { name: "Restore the post" }).press("Enter");
    await result.getByText(/needs a different moderator/).waitFor();
    assert.match(await decision.innerText(), /Pending appeal[\s\S]*MOD-0031-D1/);
    assert.ok(await result.evaluate(node => node === document.activeElement));
    await actor.selectOption("ana");
    await moderation.getByRole("button", { name: "Restore the post" }).press("Enter");
    await status.getByText("Restored after appeal", { exact: false }).waitFor();
    assert.match(await decision.innerText(), /Reviewed appeal[\s\S]*MOD-0031-D1/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.deepEqual(errors, []);
    assert.deepEqual(outOfScopeRequests, []);
    observations.push({ width, moderationResource: "POST-0412", appealOf: "MOD-0031-D1", reviewId,
      modelId: approved.review.modelId, artifactId: approved.review.artifactId, modelState: approved.effectiveStatus });
    await page.close();
  }
  console.log(JSON.stringify(observations));
} finally {
  await browser.close();
}
