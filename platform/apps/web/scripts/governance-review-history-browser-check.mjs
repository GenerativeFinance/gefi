// #83 reviewer-facing withdrawal and restart on /reviews/record against the real governance
// routes (in-memory repository, synthetic identities, scripted fixture deployment adapter).
// Nothing here reaches a real environment. Run from platform/apps:
//   GEFI_GOVERNANCE_API_WORKTREE=<repo root> CHROMIUM_EXECUTABLE_PATH=... \
//     pnpm --dir api exec tsx ../web/scripts/governance-review-history-browser-check.mjs
// Requires a prior `GEFI_MODE=demo next build` of apps/web, or GEFI_NEXT_COMMAND=dev.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "playwright";

assert.ok(process.env.GEFI_GOVERNANCE_API_WORKTREE, "Set GEFI_GOVERNANCE_API_WORKTREE to the repository root");
const owner = resolve(process.env.GEFI_GOVERNANCE_API_WORKTREE, "platform");
const apiModule = (path) => import(pathToFileURL(resolve(owner, path)).href);
const { createApp } = await apiModule("apps/api/src/index.ts");
const { createMemoryStore } = await apiModule("packages/db/src/index.ts");
const { memoryRepository } = await apiModule("packages/db/src/repository.ts");

const sha = (value) => createHash("sha256").update(value).digest("hex");
const state = createMemoryStore();
const memory = memoryRepository(state);
const organizationId = randomUUID();
const createdAt = new Date();
const actors = Object.fromEntries([["developer", "developer"], ["reviewer", "reviewer"], ["releaser", "admin"], ["viewer", "viewer"], ["support", "support"], ["reviewerTwo", "reviewer"]].map(([name, role], index) => {
  const id = randomUUID();
  const subject = "github|" + (500 + index);
  state.users.push({ id, email: `history-${index}@example.test`, displayName: name, identitySubject: subject, disabledAt: null, createdAt });
  state.memberships.push({ id: randomUUID(), organizationId, userId: id, role, createdAt });
  return [name, { id, subject, token: "Bearer gho_History" + index }];
}));
const observations = new Map();
const freshObservation = () => ({
  supported: true, evidenceIdentity: sha("identity"), manifestDigest: sha("m"), datasetDigests: [sha("d")], policyDigest: sha("p"), monitoringPolicyDigest: sha("mon"),
  proof: { status: "passed", artifactDigest: sha("proof") }, evaluation: { status: "passed", artifactDigest: sha("eval") }, allowedEnvironments: ["research", "paper"],
});
const deployed = [];
const adapter = {
  inspect: (_state, subject) => structuredClone(observations.get(subject.modelId)),
  async deploy(request) {
    deployed.push(request);
    // The report echoes the whole request identity and confirms monitoring, as deploymentReportSchema requires.
    return { ...request, state: "completed", deploymentRef: "fixture/research/history", monitoring: { state: request.action === "retire" ? "retired" : "active", evidenceRef: "fixture/monitoring/history" }, detailCode: "deployed" };
  },
};
const api = createApp(
  { kind: "memory", transaction: (tenant, work) => memory.transaction(null, work), close: () => memory.close() },
  organizationId,
  {
    mode: "authenticated", identityEnvironment: "dev",
    audience: "fixture-only",
    async verifyIdentity(request) {
      const actor = Object.values(actors).find((candidate) => candidate.token === request.headers.get("authorization"));
      if (!actor) return { active: false };
      const now = Math.floor(Date.now() / 1000);
      return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: actor.subject, aud: "fixture-only", iat: now - 1, exp: now + 60 } };
    },
  },
  undefined,
  adapter,
);
async function call(actor, path, body, headers = {}) {
  const response = await api.request(path, {
    method: body === undefined && !path.endsWith("/executions") ? "GET" : "POST",
    headers: { authorization: actor.token, "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}
function addArtifact(modelId, version) {
  const id = randomUUID();
  const content = JSON.stringify({ synthetic: "history fixture", modelId, version }) + "\n";
  state.artifacts.push({ id, organizationId, modelId, kind: "export", modelVersion: version, content, sha256: sha(content), mediaType: "application/json", createdBy: actors.developer.id, createdAt });
  return id;
}
async function request(modelId, artifactId, reason) {
  const submitted = await call(actors.developer, "/v1/governance/reviews", { modelId, artifactId, intendedUse: "Synthetic research only", reviewerIds: [actors.reviewer.id], reason });
  assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
  return submitted.body.review.id;
}
/** An approved review whose research promotion was authorized and executed through the ordinary routes. */
async function executedReview(kind) {
  const modelId = randomUUID();
  state.models.push({ id: modelId, organizationId, name: "Synthetic history " + kind, version: 1, status: "draft", contentHash: null, createdAt, updatedAt: createdAt });
  observations.set(modelId, freshObservation());
  const artifactId = addArtifact(modelId, 1);
  const id = await request(modelId, artifactId, `Release before ${kind} drift`);
  assert.equal((await call(actors.reviewer, `/v1/governance/reviews/${id}/decisions`, { decision: "approve", reason: "Independent check of the submitted research scope" })).status, 200);
  const authorized = await call(actors.releaser, "/v1/governance/releases", { reviewId: id, action: "promote", environment: "research", targetId: null, reason: "Promote the approved artifact to research" }, { "idempotency-key": "history-" + kind });
  assert.equal(authorized.status, 202, JSON.stringify(authorized.body));
  const executed = await call(actors.releaser, `/v1/governance/releases/${authorized.body.authorization.id}/executions`);
  assert.equal(executed.status, 201, JSON.stringify(executed.body));
  return { id, modelId, releaseId: authorized.body.authorization.id };
}
const drift = {
  policy: (subject) => { observations.get(subject.modelId).policyDigest = sha("policy v2"); },
  dataset: (subject) => { observations.get(subject.modelId).datasetDigests = [sha("dataset v2")]; },
  model: (subject) => { state.models.find((model) => model.id === subject.modelId).version = 2; },
};
const changeText = { policy: /Policy changed/, dataset: /Dataset evidence changed/, model: /model or artifact revision changed/ };

const upstream = createServer(async (incoming, response) => {
  try {
    const chunks = [];
    for await (const chunk of incoming) chunks.push(chunk);
    const proxied = await api.request(incoming.url, { method: incoming.method, headers: incoming.headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
    response.writeHead(proxied.status, Object.fromEntries(proxied.headers));
    response.end(Buffer.from(await proxied.arrayBuffer()));
  } catch (error) {
    response.destroy(error);
  }
});
async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}
const upstreamPort = await listen(upstream);
const reservation = createServer();
const port = await listen(reservation);
await new Promise((done) => reservation.close(done));
const base = "http://127.0.0.1:" + port;
const mode = process.env.GEFI_NEXT_COMMAND === "dev" ? "dev" : "start";
const next = spawn(process.execPath, [createRequire(import.meta.url).resolve("next/dist/bin/next"), mode, "-H", "127.0.0.1", "-p", String(port)], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  env: { ...process.env, GEFI_MODE: "demo", API_INTERNAL_URL: "http://127.0.0.1:" + upstreamPort },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
next.stdout.on("data", (chunk) => { log += chunk; });
next.stderr.on("data", (chunk) => { log += chunk; });

const checked = [];
let browser;
try {
  let ready = false;
  for (let i = 0; i < 600 && next.exitCode === null; i++) {
    try { if ((await fetch(base + "/reviews/record", { signal: AbortSignal.timeout(5000) })).ok) { ready = true; break; } } catch { /* starting */ }
    await wait(200);
  }
  assert.ok(ready, log);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

  for (const [width, kind] of [[1440, "policy"], [1024, "dataset"], [390, "model"]]) {
    const first = await executedReview(kind);
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let actor = actors.reviewer;
    await page.route(base + "/api/control/v1/governance/**", (route) =>
      route.continue({ headers: { ...route.request().headers(), authorization: actor.token } }));
    await page.goto(base + "/reviews/record");
    await page.waitForFunction(() => {
      const input = document.querySelector('input[name="reviewId"]');
      return !!input && Object.keys(input).some((key) => key.startsWith("__reactProps"));
    });
    const record = page.getByRole("region", { name: "Authorized review record" });
    const effective = page.getByRole("region", { name: /^Effective decision/ });
    const historyList = page.getByRole("list", { name: "Recorded review history" });
    async function open(id) {
      const input = page.getByLabel("Review ID");
      await input.focus();
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.press("Delete");
      await page.keyboard.type(id);
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => !document.body.innerText.includes("Reading the current review state"));
    }
    const recordedIds = async () => historyList.locator("li").evaluateAll((items) => items.map((item) => item.dataset.entryId));

    // 1. Role visibility: a viewer and a support member without review scope see no record and no identities.
    for (const restricted of [actors.viewer, actors.support]) {
      actor = restricted;
      await open(first.id);
      await page.getByRole("alert").filter({ hasText: "does not permit access" }).waitFor();
      assert.equal(await record.count(), 0, "no record for " + restricted.subject);
      assert.ok(!(await page.content()).includes(first.releaseId), "no release identity leaks");
    }

    // 2. The assigned reviewer sees the effective approval and its executed promotion.
    actor = actors.reviewer;
    await open(first.id);
    await record.getByRole("heading", { name: "Approved by the assigned reviewers" }).waitFor();
    assert.match(await effective.textContent(), /Approval is effective for the submitted scope.*Currently effective release: promote to research/);
    await record.getByRole("heading", { name: "Execution reported completed" }).waitFor();
    const before = await recordedIds();
    // 2b. A rejected review shows the decision, its reason and who acts next; it offers no decision control.
    {
      const rejectedModel = randomUUID();
      state.models.push({ id: rejectedModel, organizationId, name: "Synthetic rejection " + kind, version: 1, status: "draft", contentHash: null, createdAt, updatedAt: createdAt });
      observations.set(rejectedModel, freshObservation());
      const rejectedId = await request(rejectedModel, addArtifact(rejectedModel, 1), "Reject path " + kind);
      assert.equal((await call(actors.reviewer, `/v1/governance/reviews/${rejectedId}/decisions`, { decision: "reject", reason: "Synthetic rejection: source date missing" })).status, 200);
      await open(rejectedId);
      await record.getByRole("heading", { name: "Rejected", exact: true }).waitFor();
      const text = (await record.innerText()).replace(/\s+/g, " ");
      assert.match(text, /Rejected — Synthetic rejection: source date missing/);
      assert.match(text, /Who acts next ?Model author: address the recorded reasons and request a new review\./);
      assert.match((await effective.innerText()).replace(/\s+/g, " "), /Effective decision · Rejected A recorded rejection governs this review\. A new request is needed after the reasons are addressed\./);
      assert.deepEqual((await page.getByRole("button").allInnerTexts()).filter((t) => /approve|reject|decision/i.test(t)), [], "no decision control after a rejection");
      checked.push(`${width}: rejected review shows decision, reason and next actor`);
      await open(first.id);
      await record.getByRole("heading", { name: "Approved by the assigned reviewers" }).waitFor();
    }
    assert.deepEqual(await historyList.locator("li > b").allTextContents(), ["Review requested", "Approval recorded", "Release authorized · promote to research", "Release dispatched", "Execution outcome · completed"], before.join());
    assert.ok(!before.includes(first.releaseId), "the release appears once, through its logged event");

    // 3. Drift withdraws the executed promotion. The reader names the change and keeps every entry.
    drift[kind](first);
    await open(first.id);
    await record.getByRole("heading", { name: "Stale · a new review is required" }).waitFor();
    assert.match(await effective.textContent(), /Withdrawn · no decision is currently effective.*promote to research was authorized and executed.*not a current release permission/);
    assert.match(await page.getByRole("list", { name: "Changes since submission" }).textContent(), changeText[kind]);
    await record.getByRole("heading", { name: "Executed, then withdrawn" }).waitFor();
    assert.equal(await record.getByRole("heading", { name: "Execution reported completed" }).count(), 0);
    assert.deepEqual(await recordedIds(), before, "history unchanged by the withdrawal");
    assert.equal(await page.getByRole("button", { name: "Record approval" }).count(), 0, "no approval offered on a stale review");
    assert.match(await record.textContent(), /Current assessment at this read: Stale · a new review is required\. This line is derived/);

    // 4. An admin outside the assignment can read the same withdrawn record.
    actor = actors.releaser;
    await open(first.id);
    await record.getByRole("heading", { name: "Executed, then withdrawn" }).waitFor();
    assert.deepEqual(await recordedIds(), before);

    // 5. Restart: a new request for the current scope, sent from the page form (#1551). The reviewer approves it by keyboard.
    let artifactId = state.artifacts.find((row) => row.modelId === first.modelId).id;
    if (kind === "model") {
      const refused = await call(actors.developer, "/v1/governance/reviews", { modelId: first.modelId, artifactId, intendedUse: "Synthetic research only", reviewerIds: [actors.reviewer.id], reason: "Restart with the earlier artifact" });
      assert.equal(refused.status, 409);
    }
    const newReview = page.getByRole("region", { name: "Request a new review" });
    const requestOutcome = page.getByLabel("New review request outcome");
    const reviewsNow = () => state.governanceReviews.filter((row) => row.modelId === first.modelId).length;
    const restartReason = `Restart review after ${kind} drift`;
    const send = async () => {
      await newReview.getByRole("button", { name: "Request new review" }).focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => !document.querySelector('[aria-labelledby="new-review-heading"][aria-busy="true"]'));
    };
    // The stale record is still open as the admin. Nothing is prefilled except the earlier artifact, and nobody is reassigned.
    assert.equal(await newReview.getByLabel("Artifact ID").inputValue(), artifactId);
    assert.equal(await newReview.getByLabel(/^Reviewer member IDs/).inputValue(), "");
    assert.equal(await newReview.getByLabel("Reason for the new review").inputValue(), "");
    assert.match(await newReview.innerText(), /No earlier decision is copied, and this record stays unchanged\..*cannot review it/s);
    assert.match(await newReview.locator("#new-review-reviewers-help").innerText(), /can read the new review record/);
    assert.match(await newReview.getByLabel(/^Reviewer member IDs/).getAttribute("aria-describedby"), /new-review-reviewers-help/);
    // An empty form sends nothing and names the field.
    await send();
    await newReview.getByRole("alert").filter({ hasText: "Enter at least one reviewer member ID." }).waitFor();
    assert.ok(await newReview.getByLabel(/^Reviewer member IDs/).evaluate((el) => el === document.activeElement), "focus moves to the field to correct");
    assert.equal(reviewsNow(), 1);
    await newReview.getByLabel(/^Reviewer member IDs/).fill(actors.reviewer.id);
    await newReview.getByLabel("Reason for the new review").fill(restartReason);
    await newReview.getByRole("button", { name: "Add the earlier review ID to the reason" }).click();
    assert.equal(await newReview.getByLabel("Reason for the new review").inputValue(), `${restartReason} Earlier review: ${first.id}.`);
    // A member whose role cannot submit is refused by the service; nothing is recorded and the text is kept.
    actor = actors.reviewer;
    await send();
    await requestOutcome.getByText(/Request refused/).waitFor();
    assert.match(await requestOutcome.innerText(), /role cannot request a review.*No review was requested/s);
    assert.ok(await requestOutcome.evaluate((el) => el === document.activeElement), "focus moves to the request outcome");
    assert.equal(reviewsNow(), 1);
    actor = actors.developer;
    if (kind === "model") {
      // The earlier artifact belongs to version 1: a definite refusal, then the artifact of the current version.
      await send();
      await requestOutcome.getByText(/earlier version of the model/).waitFor();
      assert.equal(reviewsNow(), 1);
      artifactId = addArtifact(first.modelId, 2);
      await newReview.getByLabel("Artifact ID").fill(artifactId);
    }
    if (kind === "dataset") {
      // The owner records the review but its answer is lost: never shown as done, and the text is kept.
      await page.route(base + "/api/control/v1/governance/reviews", async (route) => {
        await route.fetch({ headers: { ...route.request().headers(), authorization: actor.token } });
        return route.abort();
      }, { times: 1 });
      await send();
      await requestOutcome.getByText(/Outcome not confirmed/).waitFor();
      assert.match(await requestOutcome.innerText(), /may or may not have been recorded.*no list of reviews.*can create a second review/s);
      assert.equal(await newReview.getByLabel("Reason for the new review").inputValue(), `${restartReason} Earlier review: ${first.id}.`);
      await record.getByRole("heading", { name: "Stale · a new review is required" }).waitFor();
      assert.equal(reviewsNow(), 2, "the owner did record the request whose answer was lost");
    } else {
      await send();
      await page.getByLabel("Review read outcome").getByText(/New review recorded/).waitFor();
      await record.getByRole("heading", { name: "Submitted · awaiting review" }).waitFor();
      assert.equal(reviewsNow(), 2, "exactly one new review");
    }
    const created = state.governanceReviews.filter((row) => row.modelId === first.modelId).at(-1);
    const restarted = created.id;
    assert.deepEqual([created.artifactId, created.reviewerIds, created.reason, created.requestedBy],
      [artifactId, [actors.reviewer.id], `${restartReason} Earlier review: ${first.id}.`, actors.developer.id]);
    if (kind !== "dataset") {
      assert.equal(new URL(page.url()).searchParams.get("review"), restarted, "the new record is opened by its own ID");
      assert.match(await page.getByLabel("Review read outcome").innerText(), new RegExp(`recorded review ${restarted}\\. No earlier decision was copied, and review ${first.id} is unchanged`));
      assert.equal(await newReview.count(), 0, "a pending review offers no new request");
    }
    actor = actors.reviewer;
    await open(restarted);
    await record.getByRole("heading", { name: "Submitted · awaiting review" }).waitFor();
    assert.match(await effective.textContent(), /No decision yet/);
    assert.equal((await recordedIds()).length, 1);
    await page.getByLabel("Decision reason").focus();
    await page.keyboard.type(`Restarted scope examined after ${kind} drift`);
    const approve = page.getByRole("button", { name: "Record approval" });
    for (let i = 0; i < 4 && !(await approve.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    assert.ok(await approve.evaluate((el) => el === document.activeElement), `approval reachable by Tab at ${width}`);
    await page.keyboard.press("Enter");
    await record.getByRole("heading", { name: "Approved by the assigned reviewers" }).waitFor();
    assert.match(await effective.textContent(), /Approval is effective.*No release authorization is currently effective/);

    // 6. The original stays withdrawn with exactly the same recorded entries after the restart.
    await open(first.id);
    await record.getByRole("heading", { name: "Executed, then withdrawn" }).waitFor();
    assert.deepEqual(await recordedIds(), before, "history unchanged by the restart");
    const original = state.governanceEvents.filter((event) => event.reviewId === first.id).map((event) => event.id);
    assert.deepEqual([...original].sort(), [...before].sort());

    // 6b. #1551: both assigned reviewers approve, then one loses membership. The service reports "pending";
    //     the page says why, offers no decision, keeps the finding form and offers a new review.
    {
      const modelId = randomUUID();
      state.models.push({ id: modelId, organizationId, name: "Synthetic quorum " + kind, version: 1, status: "draft", contentHash: null, createdAt, updatedAt: createdAt });
      observations.set(modelId, freshObservation());
      const submitted = await call(actors.developer, "/v1/governance/reviews", { modelId, artifactId: addArtifact(modelId, 1), intendedUse: "Synthetic research only", reviewerIds: [actors.reviewer.id, actors.reviewerTwo.id], reason: "Two reviewers " + kind });
      assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
      const quorumId = submitted.body.review.id;
      assert.equal((await call(actors.reviewer, `/v1/governance/reviews/${quorumId}/decisions`, { decision: "approve", reason: "First independent check" })).status, 200);
      actor = actors.releaser;
      await open(quorumId);
      await record.getByRole("heading", { name: "Submitted · awaiting review" }).waitFor();
      await record.getByRole("heading", { name: "Assigned reviewers · 1 of 2 recorded an approval" }).waitFor();
      const assigned = record.getByRole("list", { name: "Assigned reviewers" });
      assert.match(await assigned.innerText(), new RegExp(`${actors.reviewer.id} · approved · .* UTC\\s+${actors.reviewerTwo.id} · no decision yet`));
      const decisionForm = page.getByRole("form", { name: "Record a decision" });
      assert.match(await decisionForm.locator("#decision-limits").innerText(), /Approve is unconditional\..*not checked\..*blocking finding/s);
      assert.match(await decisionForm.getByLabel("Decision reason").getAttribute("aria-describedby"), /^decision-limits/);
      assert.equal((await call(actors.reviewerTwo, `/v1/governance/reviews/${quorumId}/decisions`, { decision: "approve", reason: "Second independent check" })).status, 200);
      await open(quorumId);
      await record.getByRole("heading", { name: "Approved by the assigned reviewers" }).waitFor();
      const membership = state.memberships.findIndex((row) => row.userId === actors.reviewerTwo.id);
      const [removed] = state.memberships.splice(membership, 1);
      await open(quorumId);
      await record.getByRole("heading", { name: "Submitted · recorded approvals are not all counted now" }).waitFor();
      await record.getByRole("heading", { name: "Assigned reviewers · 2 of 2 recorded an approval" }).waitFor();
      assert.match(await effective.innerText(), /Every assigned reviewer approved, but the service does not count all of them now.*does not say which reviewer/s);
      assert.match((await record.innerText()).replace(/\s+/g, " "), /Who acts next ?Organization administrator: .*Otherwise, request a new review\./);
      assert.equal(await page.getByRole("button", { name: /^Record (approval|rejection)$/ }).count(), 0, "no decision is offered once everyone has decided");
      await page.getByRole("heading", { name: "No further decision can be recorded" }).waitFor();
      await page.getByRole("form", { name: "Record a finding" }).waitFor();
      await newReview.waitFor();
      assert.equal(await newReview.getByLabel(/^Reviewer member IDs/).inputValue(), "", "earlier reviewers are shown, never prefilled");
      assert.equal((await recordedIds()).length, 3);
      // The state reverses when the reviewer counts again.
      state.memberships.splice(membership, 0, removed);
      await open(quorumId);
      await record.getByRole("heading", { name: "Approved by the assigned reviewers" }).waitFor();
      assert.equal(await newReview.count(), 0);
      checked.push(`${width}: uncounted approval explained, no decision offered, reversible`);
    }

    // 7. A viewer still cannot reach either review.
    actor = actors.viewer;
    await open(restarted);
    await page.getByRole("alert").filter({ hasText: "does not permit access" }).waitFor();
    assert.equal(await record.count(), 0);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `no horizontal overflow at ${width} (${overflow}px)`);
    actor = actors.reviewer;
    await open(first.id);
    await record.getByRole("heading", { name: "Executed, then withdrawn" }).waitFor();
    if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/review-history-${width}.png`, fullPage: true });
    if (width === 390) {
      // The request form on the stale record fits a 320 px screen and keeps 44 px targets.
      await page.setViewportSize({ width: 320, height: 800 });
      const narrow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(narrow <= 0, `no horizontal overflow at 320 (${narrow}px)`);
      for (const control of await page.getByRole("region", { name: "Request a new review" }).locator("input, textarea, button").all())
        assert.ok((await control.boundingBox()).height >= 44, "44 px target: " + await control.evaluate((el) => el.name || el.textContent));
      checked.push("320: new review form fits");
    }
    assert.deepEqual(errors, []);
    checked.push(`${width}/${kind}`);
    await page.close();
  }
  assert.equal(deployed.length, 3, "one fixture execution per original review; restarts were not executed");
  console.log(`governance review history check passed at ${checked.join(", ")}`);
} finally {
  await browser?.close();
  next.kill();
  upstream.close();
}
