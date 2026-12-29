// #98 release authorization and execution on /reviews/record against the real
// governance routes (in-memory repository, scripted deployment adapter)
// (in-memory repository). Run from platform/apps:
//   GEFI_GOVERNANCE_API_WORKTREE=<repo root> CHROMIUM_EXECUTABLE_PATH=... \
//     pnpm --dir api exec tsx ../web/scripts/governance-release-browser-check.mjs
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
const actors = Object.fromEntries([["developer", "developer"], ["reviewer", "admin"], ["releaser", "owner"]].map(([name, role], index) => {
  const id = randomUUID();
  const subject = "github|" + (300 + index);
  state.users.push({ id, email: `release-${index}@example.test`, displayName: name, identitySubject: subject, disabledAt: null, createdAt });
  state.memberships.push({ id: randomUUID(), organizationId, userId: id, role, createdAt });
  return [name, { id, subject, token: "Bearer gho_Release" + index }];
}));
state.artifacts.push({ id: artifactId, organizationId, modelId, kind: "export", modelVersion: 1, content: artifact, sha256: sha(artifact), mediaType: "application/json", createdBy: actors.developer.id, createdAt });
const observation = {
  supported: true, manifestDigest: sha("m"), datasetDigests: [sha("d")], policyDigest: sha("p"), monitoringPolicyDigest: sha("mon"),
  proof: { status: "passed", artifactDigest: sha("proof") }, evaluation: { status: "passed", artifactDigest: sha("eval") }, allowedEnvironments: ["research", "paper"],
};
// The deployment adapter is read at request time, so the check can remove it or script its reply. A report echoes the
// request's whole identity (organization, authorization, monitoring policy, target) and confirms monitoring, as the
// API's deploymentReportSchema has required since 58738273; without that every execution is recorded as outcome unknown.
const confirmed = (request) => ({ state: request.action === "retire" ? "retired" : "active", evidenceRef: "fixture/monitoring/" + request.environment });
let deployMode = "throw";
const deployRequests = [];
const adapter = {
  inspect: () => structuredClone(observation),
  async deploy(request) {
    deployRequests.push(request);
    if (deployMode === "throw") throw new Error("adapter reply lost");
    if (deployMode === "fail")
      return { ...request, state: "failed", deploymentRef: null, monitoring: null, detailCode: "quota_exceeded" };
    if (deployMode === "mismatch")
      return { ...request, artifactDigest: sha("other artifact"), state: "completed", deploymentRef: "fixture/other", monitoring: confirmed(request), detailCode: "deployed" };
    return { ...request, state: "completed", deploymentRef: "fixture/research/1", monitoring: confirmed(request), detailCode: "deployed" };
  },
};
const deploy = adapter.deploy;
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
  const id = (await response.json()).review.id;
  const approved = await call(actors.reviewer, `${reviewPath}/${id}/decisions`, { decision: "approve", reason: "Fixture approval" });
  assert.equal(approved.status, 200, await approved.clone().text());
  return id;
}

// The upstream forwards method, headers and body. `loseNextPost` forwards the
// action to the owner and then fails the response, as a dropped reply would.
let loseNextPost = false;
const posts = [];
const upstream = createServer(async (request, response) => {
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    if (request.method === "POST") posts.push({ url: request.url, body: body?.toString() });
    const proxied = await api.request(request.url, { method: request.method, headers: request.headers, body });
    if (request.method === "POST") posts.at(-1).key = request.headers["idempotency-key"];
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
    const releasesOf = () => state.releaseAuthorizations.filter((row) => row.reviewId === reviewId);
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let actor = actors.releaser;
    await page.route(base + "/api/control/v1/governance/**", (route) =>
      route.continue({ headers: { ...route.request().headers(), authorization: actor.token } }));
    await page.goto(base + "/reviews/record");
    await page.waitForFunction(() => {
      const input = document.querySelector('input[name="reviewId"]');
      return !!input && Object.keys(input).some((key) => key.startsWith("__reactProps"));
    });
    const record = page.getByRole("region", { name: "Authorized review record" });
    const outcome = page.getByLabel("Review action outcome");
    await page.getByLabel("Review ID").focus();
    await page.keyboard.type(reviewId);
    await page.keyboard.press("Enter");
    await record.getByRole("heading", { name: "Approved by the assigned reviewers" }).waitFor();

    async function press(button, reason) {
      const before = posts.length;
      if (reason !== undefined) {
        await page.getByLabel("Authorization reason").focus();
        await page.keyboard.press("ControlOrMeta+A");
        await page.keyboard.press("Delete");
        await page.keyboard.type(reason);
      } else {
        await button.focus();
      }
      for (let i = 0; i < 6 && !(await button.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
      assert.ok(await button.evaluate((el) => el === document.activeElement), `button reachable by Tab at ${width}`);
      await page.keyboard.press("Enter");
      for (let i = 0; i < 100 && posts.length === before; i++) await wait(50);
      await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]') &&
        !!document.querySelector('[aria-label="Review action outcome"] .st'));
      assert.equal(posts.length, before + 1, "exactly one POST per press");
      assert.ok(await outcome.evaluate((el) => el === document.activeElement), "focus moves to the outcome");
      return (await outcome.textContent()) ?? "";
    }
    const authorizeButton = () => page.getByRole("button", { name: "Authorize release", exact: true });
    const reason = "Promote the approved artifact to research";

    // 1. Role and independence refusals record nothing.
    actor = actors.developer;
    let text = await press(authorizeButton(), reason);
    assert.match(text, /Only an organization owner or admin can authorize a release/);
    actor = actors.reviewer;
    text = await press(authorizeButton(), reason);
    assert.match(text, /requester and its assigned reviewers cannot authorize/);
    assert.equal(releasesOf().length, 0);

    // 2. A lost reply is unconfirmed; resubmitting the same details replays the same key, so one authorization exists.
    actor = actors.releaser;
    loseNextPost = true;
    text = await press(authorizeButton(), reason);
    assert.match(text, /Outcome not confirmed/);
    assert.doesNotMatch(text, /awaiting execution:/);
    assert.equal(releasesOf().length, 1, "the owner did record it");
    await record.getByRole("heading", { name: "Authorized, awaiting execution" }).waitFor();
    text = await press(authorizeButton(), reason);
    assert.match(text, /Authorized, awaiting execution: promote to research\. Nothing has been deployed/);
    assert.equal(releasesOf().length, 1, "the retry replayed the same attempt");
    const keysSent = posts.slice(-2).map((post) => post.key);
    assert.ok(keysSent[0] && keysSent[0] === keysSent[1], "the retry reused the attempt's Idempotency-Key");

    // 3. Execution without an adapter is refused and dispatches nothing.
    adapter.deploy = undefined;
    const executeButton = () => page.getByRole("button", { name: "Execute release", exact: true });
    const executionsBefore = state.releaseExecutions.length;
    const callsBefore = deployRequests.length;
    text = await press(executeButton());
    assert.match(text, /No runtime deployment adapter is configured\. Nothing was dispatched/);
    assert.equal(state.releaseExecutions.length, executionsBefore, "nothing dispatched");
    assert.equal(deployRequests.length, callsBefore, "the adapter was not called");

    // 4. The adapter's reply is lost: dispatched, outcome unknown, then continued under the same execution id.
    adapter.deploy = deploy;
    deployMode = "throw";
    text = await press(executeButton());
    assert.match(text, /Dispatched · outcome unknown/);
    assert.doesNotMatch(text, /reported completion/);
    await record.getByRole("heading", { name: "Execution outcome unknown" }).waitFor();
    const firstExecution = deployRequests.at(-1).executionId;
    deployMode = "complete";
    text = await press(page.getByRole("button", { name: "Continue execution", exact: true }));
    assert.match(text, /Execution reported completed/);
    assert.match(text, /fixture\/research\/1.*Monitoring confirmation is separate/);
    assert.equal(deployRequests.at(-1).executionId, firstExecution, "continuation reused the execution identity");
    await record.getByRole("heading", { name: "Execution reported completed" }).waitFor();
    assert.equal(await page.getByRole("button", { name: /Execute release|Continue execution/ }).count(), 0);

    // 5. Targets, gates and recorded failures. Selects are set with selectOption; buttons by keyboard.
    const first = releasesOf()[0];
    const targetLabel = `promote · research · ${first.id.slice(0, 8)}`;
    async function authorizeWith(action, environment, target, why) {
      await page.getByRole("combobox", { name: /^Action/ }).selectOption(action);
      await page.getByRole("combobox", { name: /^Environment/ }).selectOption(environment);
      await page.getByRole("combobox", { name: /^Target authorization/ }).selectOption({ label: target });
      return press(authorizeButton(), why);
    }
    // 5a. Retiring a paper release that does not exist is gated: recorded as blocked, not authorized.
    text = await authorizeWith("retire", "paper", targetLabel, "Retire paper");
    assert.match(text, /Release blocked · the blocked request was recorded/);
    assert.match(text, /environment paper; the target authorization does not fit this action/);
    assert.doesNotMatch(text, /awaiting execution:/);
    assert.equal(releasesOf().filter((row) => row.status === "blocked").length, 1);
    await record.getByRole("heading", { name: "Release blocked", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Execute release", exact: true }).count(), 0, "a blocked authorization cannot be executed");

    // 5b. Promotion to paper names the research release; a reported failure is recorded, not deployed.
    text = await authorizeWith("promote", "paper", targetLabel, "Promote to paper");
    assert.match(text, /Authorized, awaiting execution: promote to paper/);
    deployMode = "fail";
    text = await press(executeButton());
    assert.match(text, /Execution failed · outcome recorded/);
    assert.match(text, /quota_exceeded.*not deployed/);
    assert.doesNotMatch(text, /reported completion/);
    await record.getByRole("heading", { name: "Execution failed", exact: true }).waitFor();

    // 5c. A rollback whose adapter reports another artifact is an identity mismatch, not a deployment.
    text = await authorizeWith("rollback", "research", targetLabel, "Roll back research");
    assert.match(text, /Authorized, awaiting execution: rollback to research/);
    deployMode = "mismatch";
    text = await press(executeButton());
    assert.match(text, /Execution identity mismatch · outcome recorded/);
    assert.doesNotMatch(text, /reported completion/);
    await record.getByRole("heading", { name: "Execution identity mismatch", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: /Execute release|Continue execution/ }).count(), 0);
    const kinds = state.releaseExecutions.filter((row) => releasesOf().some((release) => release.id === row.authorizationId)).map((row) => row.kind);
    assert.deepEqual(kinds.filter((kind) => kind !== "dispatched").sort(), ["completed", "failed", "identity_mismatch"]);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `no horizontal overflow at ${width} (${overflow}px)`);
    await page.screenshot({ path: `/tmp/claude-0/s/168136186287/scratchpad/governance-release-${width}.png`, fullPage: true });
    assert.deepEqual(errors, []);
    checked.push(width);
    await page.close();
  }
  console.log(`governance release check passed at ${checked.join(", ")} (${posts.length} POSTs, ${deployRequests.length} adapter calls)`);
} finally {
  await browser?.close();
  next.kill();
  upstream.close();
}
