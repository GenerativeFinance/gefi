// #98 review actions on /reviews/record against the real governance routes
// (in-memory repository). Run from platform/apps:
//   GEFI_GOVERNANCE_API_WORKTREE=<repo root> CHROMIUM_EXECUTABLE_PATH=... \
//     pnpm --dir api exec tsx ../web/scripts/governance-actions-browser-check.mjs
// Requires a prior `GEFI_MODE=demo next build` of apps/web.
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
const modelId = randomUUID();
const artifactId = randomUUID();
const artifact = JSON.stringify({ synthetic: "reviewed bytes" }) + "\n";
state.models.push({ id: modelId, organizationId, name: "Synthetic cash model", version: 1, status: "draft", contentHash: null, createdAt, updatedAt: createdAt });
const actors = Object.fromEntries(["developer", "reviewer", "viewer"].map((role, index) => {
  const id = randomUUID();
  const subject = "github|" + (200 + index);
  state.users.push({ id, email: `actions-${index}@example.test`, displayName: role, identitySubject: subject, disabledAt: null, createdAt });
  state.memberships.push({ id: randomUUID(), organizationId, userId: id, role, createdAt });
  return [role, { id, subject, token: "Bearer gho_Actions" + index }];
}));
state.artifacts.push({ id: artifactId, organizationId, modelId, kind: "export", modelVersion: 1, content: artifact, sha256: sha(artifact), mediaType: "application/json", createdBy: actors.developer.id, createdAt });
const observation = {
  supported: true, manifestDigest: sha("m"), datasetDigests: [sha("d")], policyDigest: sha("p"), monitoringPolicyDigest: sha("mon"),
  proof: { status: "passed", artifactDigest: sha("proof") }, evaluation: { status: "passed", artifactDigest: sha("eval") }, allowedEnvironments: ["research"],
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
  { inspect: () => structuredClone(observation) },
);
const reviewPath = "/v1/governance/reviews";
const call = (actor, path, body) => api.request(path, {
  method: body === undefined ? "GET" : "POST",
  headers: { authorization: actor.token, "content-type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
async function submitReview() {
  const response = await call(actors.developer, reviewPath, {
    modelId, artifactId, intendedUse: "Synthetic research", reviewerIds: [actors.reviewer.id], reason: "Actions fixture request",
  });
  assert.equal(response.status, 201, await response.clone().text());
  return (await response.json()).review.id;
}
const eventsOf = (id) => state.governanceEvents.filter((event) => event.reviewId === id);

// The upstream forwards method, headers and body. `loseNextPost` forwards the
// action to the owner and then fails the response, as a dropped reply would.
let loseNextPost = false;
// `holdNextPost` lets the owner record the action, then holds its reply until released.
let holdNextPost = null;
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
const posts = [];
const gets = [];
const upstream = createServer(async (request, response) => {
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    if (request.method === "POST") posts.push({ url: request.url, body: body?.toString() });
    else gets.push(request.url);
    const proxied = await api.request(request.url, { method: request.method, headers: request.headers, body });
    if (request.method === "POST" && holdNextPost) {
      const hold = holdNextPost;
      holdNextPost = null;
      hold.recorded.resolve();
      await hold.release.promise;
    }
    if (request.method === "POST" && loseNextPost) {
      loseNextPost = false;
      response.writeHead(502, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "upstream_reset" }));
      return;
    }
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
const next = spawn(process.execPath, [createRequire(import.meta.url).resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)], {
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
  for (let i = 0; i < 150 && next.exitCode === null; i++) {
    try { if ((await fetch(base + "/reviews/record", { signal: AbortSignal.timeout(700) })).ok) { ready = true; break; } } catch { /* starting */ }
    await wait(100);
  }
  assert.ok(ready, log);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

  for (const width of [1440, 1024, 390]) {
    const reviewId = await submitReview();
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let actor = actors.reviewer;
    await page.route(base + "/api/control/v1/governance/**", (route) =>
      route.continue({ headers: { ...route.request().headers(), authorization: actor.token } }));
    await page.goto(base + "/reviews/record");
    const idInput = page.getByLabel("Review ID");
    await page.waitForFunction(() => {
      const input = document.querySelector('input[name="reviewId"]');
      return !!input && Object.keys(input).some((key) => key.startsWith("__reactProps"));
    });
    const record = page.getByRole("region", { name: "Authorized review record" });
    const actions = page.getByRole("region", { name: "Act on this review" });
    const outcome = page.getByLabel("Review action outcome");

    // Keyboard only: focus the ID field, type, submit with Enter.
    await idInput.focus();
    await page.keyboard.type(reviewId);
    await page.keyboard.press("Enter");
    await record.getByRole("heading", { name: "Submitted · awaiting review" }).waitFor();
    const postsBefore = posts.length;

    /** Type a reason into one form and press its button by Tab + Enter. */
    async function act(form, reason, button) {
      const before = posts.length;
      await form.getByRole("textbox").focus();
      // A refused action keeps its reason for retry; clear it by keyboard before typing the next one.
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.press("Delete");
      await page.keyboard.type(reason);
      const target = form.getByRole("button", { name: button, exact: true });
      for (let i = 0; i < 6 && !(await target.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
      assert.ok(await target.evaluate((el) => el === document.activeElement), `${button} is reachable by Tab at ${width}`);
      await page.keyboard.press("Enter");
      for (let i = 0; i < 100 && posts.length === before; i++) await wait(50);
      await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]') &&
        !!document.querySelector('[aria-label="Review action outcome"] [role="status"] .st, [aria-label="Review action outcome"] [role="alert"] .st'));
      assert.equal(posts.length, before + 1, "exactly one POST per action");
      assert.ok(await outcome.evaluate((el) => el === document.activeElement), "focus moves to the action outcome");
      return (await outcome.textContent()) ?? "";
    }
    const newFinding = () => actions.getByRole("form", { name: "Record a finding" });
    const decision = () => actions.getByRole("form", { name: "Record a decision" });
    const openFinding = () => actions.getByRole("form", { name: "Open blocking finding" });

    // 0. #1551: the decision form says a condition is not enforced. Reading it sends nothing.
    assert.match(await decision().locator("#decision-limits").innerText(), /Approve is unconditional\. This service has no conditional approval: a condition written in the reason is kept as text and is not checked\..*blocking finding/s);
    assert.match(await decision().getByRole("textbox").getAttribute("aria-describedby"), /^decision-limits/, "the note is tied to the reason field");
    assert.equal(posts.length, postsBefore, "the note sends no request");

    // 1. The requester cannot record a finding.
    actor = actors.developer;
    let text = await act(newFinding(), "Requester tries to open a finding", "Record finding");
    assert.match(text, /refused · nothing was recorded/);
    assert.match(text, /Only a reviewer assigned to this review can record a finding/);
    assert.equal(eventsOf(reviewId).filter((e) => e.kind === "finding.opened").length, 0);

    // 2. A blocking finding lands from elsewhere while this page still offers approval.
    actor = actors.reviewer;
    const opened = await call(actors.reviewer, `${reviewPath}/${reviewId}/findings`, { severity: "blocking", reason: "Backtest window excludes 2020" });
    assert.equal(opened.status, 201);
    text = await act(decision(), "Approve the scoped use", "Record approval");
    assert.match(text, /Approval was refused because blocking findings are open/);
    assert.doesNotMatch(text, /Action recorded/);
    await record.getByRole("heading", { name: "Open blocking findings" }).waitFor();
    assert.equal(await decision().getByRole("button", { name: "Record approval" }).count(), 0, "approval is withdrawn while findings are open");
    assert.equal(await decision().locator("#decision-limits").count(), 0, "the approval note goes with the approval button");
    assert.match(await decision().getByRole("textbox").getAttribute("aria-describedby") ?? "", /^(decision-error)?$/);
    assert.ok(eventsOf(reviewId).some((e) => e.kind === "decision.blocked"), "the refusal is in the owner history");

    // 3. Remediation belongs to the requester; resolution to the finding owner.
    text = await act(openFinding(), "Reviewer tries to remediate", "Record remediation");
    assert.match(text, /Only the person who requested this review can record remediation/);
    actor = actors.developer;
    text = await act(openFinding(), "Developer tries to resolve", "Resolve finding");
    assert.match(text, /Only the reviewer who opened this finding can resolve it/);
    text = await act(openFinding(), "Window extended to include 2020", "Record remediation");
    assert.match(text, /Remediation recorded\. The finding stays open/);
    await openFinding().getByText(/remediation recorded 1 time; awaiting the owner/).waitFor();
    actor = actors.reviewer;
    text = await act(openFinding(), "Confirmed the extended window", "Resolve finding");
    assert.match(text, /Finding resolved by its owner/);
    await record.getByRole("heading", { name: "Submitted · awaiting review" }).waitFor();
    assert.equal(await openFinding().count(), 0);

    // 4. A lost reply is not shown as success; the re-read shows what the owner holds.
    loseNextPost = true;
    await newFinding().getByLabel(/Advisory/).check();
    text = await act(newFinding(), "Advisory: document the fee model", "Record finding");
    assert.match(text, /Outcome not confirmed/);
    assert.match(text, /check its history before submitting again/);
    assert.doesNotMatch(text, /Finding recorded/);
    assert.match((await record.textContent()) ?? "", /Advisory: document the fee model/, "the re-read record shows the owner did record it");

    // 5. The requester cannot decide; the assigned reviewer approves.
    actor = actors.developer;
    text = await act(decision(), "Requester approves own review", "Record approval");
    assert.match(text, /Only an assigned reviewer who did not request this review can record a decision/);
    actor = actors.reviewer;
    text = await act(decision(), "Independent approval for research", "Record approval");
    assert.match(text, /Approval recorded for the submitted scope/);
    await record.getByRole("heading", { name: "Approved by the assigned reviewers" }).waitFor();
    assert.equal(await decision().count(), 0, "no decision form after approval");
    const decided = eventsOf(reviewId).filter((e) => e.kind === "decision.recorded");
    assert.deepEqual(decided.map((e) => e.reason), ["Independent approval for research"], "the recorded reason is exactly what was typed");
    assert.ok(eventsOf(reviewId).some((e) => e.reason === "Advisory: document the fee model"));

    // 6. A reply that arrives after the selection changed (A→B, then A→B→A) is recorded by the
    //    owner but neither re-reads nor announces into the record now selected.
    const otherId = await submitReview();
    for (const sequence of [[otherId], [otherId, reviewId]]) {
      if ((await idInput.inputValue()) !== reviewId) {
        await idInput.focus();
        await page.keyboard.press("ControlOrMeta+A");
        await page.keyboard.type(reviewId);
        await page.keyboard.press("Enter");
        await record.getByRole("heading", { name: "Approved by the assigned reviewers" }).waitFor();
      }
      await newFinding().getByLabel(/Advisory/).check();
      const hold = { recorded: deferred(), release: deferred() };
      holdNextPost = hold;
      const reason = `Delayed finding ${sequence.length} at ${width}`;
      await newFinding().getByRole("textbox").focus();
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.press("Delete");
      await page.keyboard.type(reason);
      await newFinding().getByRole("button", { name: "Record finding" }).focus();
      await page.keyboard.press("Enter");
      await hold.recorded.promise;
      for (const id of sequence) {
        await idInput.focus();
        await page.keyboard.press("ControlOrMeta+A");
        await page.keyboard.type(id);
        await page.keyboard.press("Enter");
        await record.locator("code", { hasText: id }).first().waitFor({ state: "attached" });
      }
      const selectedId = sequence.at(-1);
      const staleReadsBefore = gets.filter((url) => url.endsWith("/" + reviewId)).length;
      hold.release.resolve();
      await wait(1500);
      assert.equal(await idInput.inputValue(), selectedId, "the selected Review ID is kept");
      assert.equal(await record.locator("code", { hasText: selectedId }).count() > 0, true, "the selected record stays displayed");
      assert.equal(await outcome.count() ? (await outcome.textContent()) ?? "" : "", "", "no notice from the earlier selection");
      if (sequence.length === 1)
        assert.equal(gets.filter((url) => url.endsWith("/" + reviewId)).length, staleReadsBefore, "no re-read of the earlier review");
      assert.ok(eventsOf(reviewId).some((event) => event.reason === reason), "the owner still recorded the delayed action");
    }
    await idInput.focus();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type(reviewId);
    await page.keyboard.press("Enter");
    await record.getByRole("heading", { name: "Approved by the assigned reviewers" }).waitFor();

    // 7. Layout: no horizontal overflow at this width.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `no horizontal overflow at ${width} (${overflow}px)`);
    await page.screenshot({ path: `/tmp/claude-0/s/168136186287/scratchpad/governance-actions-${width}.png`, fullPage: true });

    // 8. A reader outside the review cannot load it, so no forms appear.
    actor = actors.viewer;
    await idInput.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("alert").getByText(/does not permit access/).waitFor();
    assert.equal(await actions.count(), 0);
    assert.deepEqual(errors, []);
    checked.push(width);
    await page.close();
  }
  for (const { body } of posts) assert.ok(body && JSON.parse(body).reason, "every POST carried its body");
  console.log(`governance actions check passed at ${checked.join(", ")} (${posts.length} POSTs)`);
} finally {
  await browser?.close();
  next.kill();
  upstream.close();
}
