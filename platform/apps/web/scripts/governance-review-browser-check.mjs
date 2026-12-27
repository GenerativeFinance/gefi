import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "playwright";

assert.ok(
  process.env.GEFI_GOVERNANCE_API_WORKTREE,
  "Set GEFI_GOVERNANCE_API_WORKTREE to the repository root",
);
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
state.models.push({
  id: modelId,
  organizationId,
  name: "Synthetic cash model",
  version: 1,
  status: "draft",
  contentHash: null,
  createdAt,
  updatedAt: createdAt,
});
const actors = ["developer", "reviewer", "viewer"].map((role, index) => {
  const id = randomUUID();
  const subject = "github|" + (100 + index);
  const token = "Bearer gho_Fixture" + index;
  const membership = {
    id: randomUUID(),
    organizationId,
    userId: id,
    role,
    createdAt,
  };
  state.users.push({
    id,
    email: "fixture-" + index + "@example.test",
    displayName: role,
    identitySubject: subject,
    disabledAt: null,
    createdAt,
  });
  state.memberships.push(membership);
  return { id, subject, token, membership };
});
state.artifacts.push({
  id: artifactId,
  organizationId,
  modelId,
  kind: "export",
  modelVersion: 1,
  content: artifact,
  sha256: sha(artifact),
  mediaType: "application/json",
  createdBy: actors[0].id,
  createdAt,
});

const baseObservation = {
  supported: true,
  manifestDigest: sha("fixture-manifest"),
  datasetDigests: [sha("fixture-data")],
  policyDigest: sha("fixture-policy"),
  monitoringPolicyDigest: sha("fixture-monitoring"),
  proof: { status: "passed", artifactDigest: sha("fixture-proof") },
  evaluation: { status: "passed", artifactDigest: sha("fixture-evaluation") },
  allowedEnvironments: ["research"],
};
let observation = structuredClone(baseObservation);
let expiredToken;
const api = createApp(
  {
    kind: "memory",
    transaction(tenantId, work) {
      assert.equal(tenantId, organizationId);
      return memory.transaction(null, work);
    },
    close: () => memory.close(),
  },
  organizationId,
  {
    mode: "authenticated", identityEnvironment: "dev",
    audience: "fixture-only",
    async verifyIdentity(request) {
      const token = request.headers.get("authorization");
      const actor = actors.find((candidate) => candidate.token === token);
      if (!actor) return { active: false };
      const now = Math.floor(Date.now() / 1000);
      return {
        active: true,
        credential_type: "user",
        claims: {
          iss: "https://github.com",
          sub: actor.subject,
          aud: "fixture-only",
          iat: token === expiredToken ? now - 120 : now - 1,
          exp: token === expiredToken ? now - 60 : now + 60,
        },
      };
    },
  },
  undefined,
  { inspect: () => structuredClone(observation) },
);

const reviewPath = "/v1/governance/reviews";
const input = {
  modelId,
  artifactId,
  intendedUse: "Synthetic research",
  reviewerIds: [actors[1].id],
  reason: "Fixture review request",
};
const approve = { decision: "approve", reason: "Independent fixture approval" };
async function call(actor, path, body) {
  return api.request(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: actor.token, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function submit(overrides) {
  const response = await call(actors[0], reviewPath, { ...input, ...overrides });
  assert.equal(response.status, 201, await response.clone().text());
  return (await response.json()).review.id;
}
assert.equal(
  (await call(actors[0], reviewPath, { ...input, reviewerIds: [actors[0].id] }))
    .status,
  403,
);
const approvedId = await submit();
const pendingId = await submit();
const findingsId = await submit();
const finding = await call(actors[1], reviewPath + "/" + findingsId + "/findings", {
  severity: "blocking", reason: "Reconcile the submitted source before approval",
});
assert.equal(finding.status, 201, await finding.clone().text());
const findingId = (await finding.json()).finding.id;
const advisory = await call(actors[1], reviewPath + "/" + approvedId + "/findings", {
  severity: "advisory", reason: "Document optional sensitivity",
});
assert.equal(advisory.status, 201, await advisory.clone().text());
const decisionPath = reviewPath + "/" + approvedId + "/decisions";
assert.equal((await call(actors[0], decisionPath, approve)).status, 403);
assert.equal((await call(actors[1], decisionPath, approve)).status, 200);
assert.equal(
  (
    await call(actors[1], decisionPath, {
      decision: "reject",
      reason: "Overwriting is forbidden",
    })
  ).status,
  409,
);

const downloaded = await call(
  actors[1],
  reviewPath + "/" + approvedId + "/artifacts/" + artifactId,
);
assert.equal(downloaded.status, 200);
assert.equal(sha(Buffer.from(await downloaded.arrayBuffer())), sha(artifact));
assert.equal(downloaded.headers.get("x-content-sha256"), sha(artifact));

let delayNext;
let alterNextScope = false;
let nextArtifactResponse;
const submittedArtifactPath = reviewPath + "/" + findingsId + "/artifacts/" + artifactId;
const upstream = createServer(async (request, response) => {
  let delayed;
  try {
    if (delayNext && request.url === reviewPath + "/" + approvedId) {
      delayed = delayNext;
      delayNext = undefined;
      delayed.seen.resolve();
      await delayed.release.promise;
    }
    const proxied = await api.request(request.url, {
      method: request.method,
      headers: request.headers,
    });
    if (nextArtifactResponse && request.url === submittedArtifactPath && proxied.ok) {
      const kind = nextArtifactResponse;
      nextArtifactResponse = undefined;
      if (kind === "missing") {
        response.writeHead(404);
        response.end();
      } else {
        response.writeHead(proxied.status, Object.fromEntries(proxied.headers));
        response.end('{"synthetic":"substituted bytes"}');
      }
      return;
    }
    response.writeHead(proxied.status, Object.fromEntries(proxied.headers));
    if (
      alterNextScope &&
      proxied.ok &&
      request.url === reviewPath + "/" + approvedId
    ) {
      alterNextScope = false;
      const packet = await proxied.json();
      packet.review.scope.artifactDigest = sha("altered");
      response.end(JSON.stringify(packet));
    } else {
      response.end(Buffer.from(await proxied.arrayBuffer()));
    }
  } catch (error) {
    response.destroy(error);
  } finally {
    // The delayed reply for the earlier selection has now been answered or dropped.
    delayed?.answered.resolve();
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
await new Promise((resolve) => reservation.close(resolve));
const base = "http://127.0.0.1:" + port;
const next = spawn(
  process.execPath,
  [
    createRequire(import.meta.url).resolve("next/dist/bin/next"),
    "start",
    "-H",
    "127.0.0.1",
    "-p",
    String(port),
  ],
  {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: {
      ...process.env,
      GEFI_MODE: "demo",
      API_INTERNAL_URL: "http://127.0.0.1:" + upstreamPort,
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let log = "";
next.stdout.on("data", (chunk) => {
  log += chunk;
});
next.stderr.on("data", (chunk) => {
  log += chunk;
});

async function configure(page, token) {
  await page.route(base + "/api/control/v1/governance/**", (route) =>
    route.continue({
      headers: {
        ...route.request().headers(),
        ...(token() ? { authorization: token() } : {}),
      },
    }),
  );
}

let browser;
let zoomContext;
let extension;
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (next.exitCode !== null) break;
    try {
      if (
        (
          await fetch(base + "/reviews/record", {
            signal: AbortSignal.timeout(700),
          })
        ).ok
      ) {
        ready = true;
        break;
      }
    } catch {
      /* Wait for the local preview listener. */
    }
    await wait(100);
  }
  assert.ok(ready, log);
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
  });
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let actor = actors[1];
    await configure(page, () => actor?.token);
    await page.goto(base + "/reviews?run=RUN-2292");
    const assumptions = page.getByRole("table", { name: /RUN-2292.*MDL-0007/ });
    await assumptions.getByRole("row", { name: /A-03.*2% per month.*Downside fixture override/ }).waitFor();
    await page.getByTestId("review-summary-decision").getByText(/no recorded decision/).waitFor();
    await page.getByText("M8 review prototype · separate fixture", { exact: true }).click();
    await page.getByText("Sample test reference T-14", { exact: true }).waitFor();
    assert.ok(await page.getByRole("button", { name: "Recording unavailable in prototype" }).isDisabled());
    await page.getByText("M8 review prototype · separate fixture", { exact: true }).click();
    await page.getByRole("navigation", { name: "Other review records" }).getByRole("link", { name: "Read a submitted review" }).click();
    const reader = page.getByLabel("Review ID");
    const read = page.getByRole("button", { name: "Read or refresh review record" });
    const packet = page.getByRole("region", {
      name: "Authorized review record",
    });
    // Decisions are listed inside the packet, under "Recorded decisions · original scope".
    const decisions = packet;
    const outcome = page.getByLabel("Review read outcome");
    await reader.fill(approvedId);
    await page.keyboard.press("Tab");
    assert.ok(
      await read.evaluate((element) => element === document.activeElement),
    );
    await page.keyboard.press("Enter");
    await packet.getByRole("heading", { name: /Approved by/ }).waitFor();
    await packet.getByRole("heading", { name: "Open advisory finding" }).waitFor();
    await packet.getByRole("heading", { name: "Recorded decisions · original scope" }).waitFor();
    await decisions.getByText("Independent fixture approval").first().waitFor();
    assert.ok(
      await outcome.evaluate((element) => element === document.activeElement),
      "the read outcome receives focus",
    );
    // The submitted manifest digest is inspectable from the keyboard: open the evidence disclosure.
    const evidence = packet.getByText("Inspect submitted identities and evidence");
    await evidence.focus();
    await page.keyboard.press("Enter");
    await packet.getByText(baseObservation.manifestDigest, { exact: true }).first().waitFor();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );

    const loadReview = async (id) => {
      await reader.fill(id);
      await read.click();
    };
    await loadReview(findingsId);
    const blocker = packet.getByRole("article").filter({
      has: page.getByRole("heading", { name: "Open blocking finding", exact: true }),
    });
    await blocker.getByText(findingId, { exact: true }).waitFor();
    await packet.getByText("Open blocking findings: 1.", { exact: true }).waitFor();
    await packet.getByText("No recorded decisions for this request.", { exact: true }).waitFor();
    assert.equal(await packet.getByText(/Document optional sensitivity/).count(), 0);
    const findingLink = blocker.getByRole("link", { name: "Open submitted artifact" });
    const artifactPanel = blocker.getByRole("region", { name: "Submitted artifact evidence" });
    const artifactTitle = artifactPanel.getByRole("heading", { name: "Submitted artifact · Model v1" });
    const findingSearch = `?review=${findingsId}&finding=${findingId}`;
    const assertFocus = locator => locator.evaluate(element => element === document.activeElement);
    await findingLink.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(base + "/reviews/record" + findingSearch + "&evidence=submitted");
    await artifactPanel.locator("pre").waitFor();
    assert.equal(await artifactPanel.locator("pre").textContent(), artifact);
    assert.ok(await assertFocus(artifactTitle));
    await page.reload();
    await artifactPanel.locator("pre").waitFor();
    assert.ok(await assertFocus(artifactTitle));
    await page.goBack();
    await page.waitForURL(base + "/reviews/record" + findingSearch);
    await findingLink.waitFor();
    assert.ok(await assertFocus(findingLink));
    await page.reload();
    await findingLink.waitFor();
    await page.waitForFunction(id => document.activeElement?.id === id, "review-finding-artifact-" + findingId);
    assert.equal(await reader.inputValue(), findingsId);

    nextArtifactResponse = "missing";
    await page.keyboard.press("Enter");
    await artifactPanel.getByText("The submitted artifact could not be loaded.").waitFor();
    assert.equal(await artifactPanel.locator("pre").count(), 0);
    const backToFinding = artifactPanel.getByRole("link", { name: "Return to this finding" });
    await backToFinding.focus();
    await page.keyboard.press("Enter");
    await findingLink.waitFor();
    assert.ok(await assertFocus(findingLink));
    nextArtifactResponse = "substituted";
    await page.keyboard.press("Enter");
    await artifactPanel.getByText("The returned artifact does not match the submitted revision.").waitFor();
    assert.equal(await artifactPanel.locator("pre").count(), 0);
    await page.goBack();
    await findingLink.waitFor();

    const model = state.models.find((row) => row.id === modelId);
    const originalArtifact = state.artifacts.find((row) => row.id === artifactId);
    const replacement = JSON.stringify({ synthetic: "new revision", assumptions: { growthPpm: 20000 } });
    const revisionId = randomUUID();
    model.version = 2;
    state.artifacts.push({
      ...originalArtifact, id: revisionId, modelVersion: 2, content: replacement, sha256: sha(replacement),
    });
    try {
      await loadReview(approvedId);
      await packet.getByRole("heading", { name: /Stale/ }).waitFor();
      await packet.getByText(sha(artifact), { exact: true }).first().waitFor();
      await packet.getByText("Independent fixture approval").first().waitFor();
      assert.equal(await packet.getByText(sha(replacement), { exact: true }).count(), 0);
      await loadReview(findingsId);
      await packet.getByRole("heading", { name: /Stale/ }).waitFor();
      await findingLink.focus();
      await page.keyboard.press("Enter");
      await artifactPanel.getByText(/belongs to the original review/).waitFor();
      await artifactPanel.locator("pre").waitFor();
      assert.equal(await artifactPanel.locator("pre").textContent(), artifact);
      assert.equal(await artifactPanel.getByText(/new revision/).count(), 0);

      observation = { ...baseObservation, manifestDigest: null };
      const noSourceId = await submit({ artifactId: revisionId });
      const blocked = await call(actors[1], reviewPath + "/" + noSourceId + "/decisions", {
        ...approve, reason: "Check whether the missing source blocks approval",
      });
      assert.equal(blocked.status, 503);
      await loadReview(noSourceId);
      await packet.getByRole("heading", { name: /Blocked/ }).waitFor();
      await packet.getByText("Manifest: missing.", { exact: true }).waitFor();
      await packet.getByText(sha(replacement), { exact: true }).first().waitFor();
      await packet.getByText("No recorded decisions for this request.", { exact: true }).waitFor();
      assert.equal(await packet.getByText("Independent fixture approval").count(), 0);
    } finally {
      state.models.find((row) => row.id === modelId).version = 1;
      observation = structuredClone(baseObservation);
    }

    if (width === 390) {
      observation = {
        ...baseObservation,
        datasetDigests: [sha("replacement-data")],
      };
      await loadReview(approvedId);
      await packet.getByRole("heading", { name: /Stale/ }).waitFor();
      await decisions.getByText("Independent fixture approval").first().waitFor();
      await packet.getByText(/the earlier scope does not cover this policy|Earlier decisions remain historical/).first().waitFor();
      observation = structuredClone(baseObservation);

      for (const kind of ["evaluation", "proof"]) {
        observation = {
          ...baseObservation,
          [kind]: { status: "failed", artifactDigest: sha("failed-" + kind) },
        };
        const id = await submit();
        assert.equal(
          (await call(actors[1], reviewPath + "/" + id + "/decisions", approve))
            .status,
          503,
        );
        await reader.fill(id);
        await read.click();
        await packet.getByRole("heading", { name: /Blocked/ }).waitFor();
        await packet.getByText(new RegExp(kind === "evaluation" ? "Evaluation: failed" : "proof: failed")).waitFor();
        await packet.getByText("No recorded decisions for this request.").waitFor();
      }
      observation = structuredClone(baseObservation);

      await reader.fill(approvedId);
      alterNextScope = true;
      await read.click();
      await page
        .getByRole("alert")
        .getByText(/could not be bound/)
        .waitFor();
      assert.equal(await packet.count(), 0);

      const delay = {
        seen: Promise.withResolvers(),
        release: Promise.withResolvers(),
        answered: Promise.withResolvers(),
      };
      delayNext = delay;
      await read.click();
      await delay.seen.promise;
      await reader.fill(pendingId);
      await read.click();
      try {
        await packet.getByRole("heading", { name: /Submitted/ }).waitFor();
      } finally {
        delay.release.resolve();
      }
      await packet.getByText(pendingId, { exact: true }).first().waitFor({ state: "attached" });
      // Once the late reply for the earlier selection has been sent, the newer selection is still shown.
      await delay.answered.promise;
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      assert.equal(await reader.inputValue(), pendingId);
      await packet.getByText(pendingId, { exact: true }).first().waitFor({ state: "attached" });
      assert.equal(await packet.getByText(approvedId, { exact: true }).count(), 0, "the late reply did not replace the newer selection");

      state.memberships = state.memberships.filter(
        (m) => m.userId !== actors[1].id,
      );
      await read.click();
      await page
        .getByRole("alert")
        .getByText(/membership or review assignment/)
        .waitFor();
      assert.equal(await packet.count(), 0);
      const denied = await call(
        actors[1],
        reviewPath + "/" + approvedId + "/artifacts/" + artifactId,
      );
      assert.equal(denied.status, 403);
      state.memberships.push(actors[1].membership);
      actor = actors[2];
      await read.click();
      await page
        .getByRole("alert")
        .getByText(/membership or review assignment/)
        .waitFor();
      actor = null;
      await read.click();
      await page
        .getByRole("alert")
        .getByText(/you need to sign in/)
        .waitFor();
      actor = actors[1];
      expiredToken = actor.token;
      await read.click();
      await page
        .getByRole("alert")
        .getByText(/you need to sign in/)
        .waitFor();
      expiredToken = undefined;
      await read.click();
      await packet.getByRole("heading", { name: /Submitted/ }).waitFor();
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log("Owner API review reader verified at " + width + "px");
  }

  if (process.env.ZOOM_CHROMIUM_EXECUTABLE_PATH) {
    extension = mkdtempSync(join(tmpdir(), "gefi-review-zoom-"));
    writeFileSync(
      join(extension, "manifest.json"),
      JSON.stringify({
        manifest_version: 3,
        name: "GeFi test zoom",
        version: "1.0",
        background: { service_worker: "worker.js" },
      }),
    );
    writeFileSync(
      join(extension, "worker.js"),
      "chrome.runtime.onInstalled.addListener(() => {});",
    );
    zoomContext = await chromium.launchPersistentContext("", {
      executablePath: process.env.ZOOM_CHROMIUM_EXECUTABLE_PATH,
      headless: true,
      viewport: null,
      args: [
        "--window-size=1440,1000",
        "--disable-extensions-except=" + extension,
        "--load-extension=" + extension,
      ],
    });
    const page = zoomContext.pages()[0];
    const worker =
      zoomContext.serviceWorkers()[0] ??
      (await zoomContext.waitForEvent("serviceworker"));
    await configure(page, () => actors[1].token);
    await page.goto(base + "/reviews/record");
    const before = await page.evaluate(() => ({
      width: innerWidth,
      dpr: devicePixelRatio,
    }));
    assert.equal(
      await worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({
          active: true,
          lastFocusedWindow: true,
        });
        await chrome.tabs.setZoom(tab.id, 2);
        return await chrome.tabs.getZoom(tab.id);
      }),
      2,
    );
    await page.waitForFunction(
      (dpr) => devicePixelRatio === dpr * 2,
      before.dpr,
    );
    await page.getByLabel("Review ID").fill(approvedId);
    await page.getByRole("button", { name: "Read or refresh review record" }).click();
    const outcome = page.getByLabel("Review read outcome");
    await page.getByRole("region", { name: "Authorized review record" }).waitFor();
    assert.ok(
      await outcome.evaluate((element) => element === document.activeElement),
    );
    assert.ok(
      await page.evaluate(
        (width) =>
          Math.abs(width / 2 - innerWidth) <= 1 &&
          document.documentElement.scrollWidth <= innerWidth,
        before.width,
      ),
    );
    console.log("Native 200% zoom and read-outcome focus verified");
  }
} finally {
  delayNext?.release.resolve();
  await zoomContext?.close();
  if (extension) rmSync(extension, { recursive: true, force: true });
  await browser?.close();
  if (next.exitCode === null) next.kill();
  upstream.closeAllConnections();
  await new Promise((resolve) => upstream.close(resolve));
}
