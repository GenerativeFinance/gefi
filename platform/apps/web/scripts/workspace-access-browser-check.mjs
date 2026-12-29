import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { createServer as reservePort } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { registry } from "./fixtures/project-model-registry.mjs";

const organizationA = "10000000-0000-4000-8000-000000000001";
const organizationB = "10000000-0000-4000-8000-000000000002";
const identities = {
  first: {
    organizationId: organizationA,
    userId: "20000000-0000-4000-8000-000000000001",
    roles: ["analyst"],
  },
  second: {
    organizationId: organizationB,
    userId: "20000000-0000-4000-8000-000000000002",
    roles: ["viewer"],
  },
};
const project = `project-${"a".repeat(120)}`;
const ALPHA_NAME = "Seed round";
const firstProjects = ["alpha", project];
let projects = firstProjects;
let projectMode = "normal";
let holdProjects = false;
let holdStateRead;
const held = Promise.withResolvers();
const release = Promise.withResolvers();
const disconnected = Promise.withResolvers();
const calls = [];
// Refusals the owner API names (#1272, #1273). `other` is a code the page does not know and must not pass on.
const refusals = {
  "Bearer no-second-factor": { status: 401, code: "mfa_required" },
  "Bearer closed-session": { status: 401, code: "session_revoked" },
  "Bearer verifier-down": { status: 503, code: "identity_verifier_unavailable" },
  "Bearer other": { status: 401, code: "internal_reason_not_for_the_page" },
};

function json(response, status, body) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

/** What /workspace/access lists for a person who is signed in (#1529). Nothing waits for anybody here. */
const openWork = { "/v1/open-work": { decisions: [], unfinished: [] }, "/v1/report-questions": { unread: 0, items: [] }, "/v1/report-copies": { copies: [] } };

const upstream = createServer(async (request, response) => {
  const token = request.headers.authorization;
  calls.push({
    path: request.url,
    token,
    claimedRole: request.headers["x-role"],
  });
  if (token === "Bearer expired")
    return json(response, 401, { error: "unauthorized" });
  if (Object.hasOwn(refusals, token ?? ""))
    return json(response, refusals[token].status, { error: refusals[token].code, detail: "private upstream detail" });
  if (token === "Bearer revoked" || token === "Bearer missing-profile")
    return json(response, 403, { error: "membership_required" });
  const identity =
    token === "Bearer first"
      ? identities.first
      : token === "Bearer second"
        ? identities.second
        : null;
  if (!identity) return json(response, 401, { error: "unauthorized" });
  if (request.url === "/v1/auth/me")
    return json(response, 200, { ...identity, email: "private@example.test" });
  if (request.url === "/v1/projects/beta/model-registry" && projects.includes("beta"))
    return json(response, 200, registry([]));
  if (openWork[request.url]) return json(response, 200, openWork[request.url]);
  // Only alpha has a stored name. A name is asked for only after the service listed the project.
  if (/^\/v1\/projects\/[^/]+\/name$/.test(request.url)) {
    const projectId = decodeURIComponent(request.url.split("/")[3]);
    return projectId === "alpha" && projects.includes("alpha") ? json(response, 200, { projectId, name: ALPHA_NAME }) : json(response, 404, { error: "not_found" });
  }
  if (request.url !== "/v1/projects")
    return json(response, 500, { error: "unexpected_path" });
  if (holdStateRead) {
    const heldRead = holdStateRead;
    holdStateRead = undefined;
    await heldRead.promise;
  }
  if (projectMode === "unavailable")
    return json(response, 503, { error: "unavailable" });
  if (projectMode === "missing")
    return response.writeHead(404).end("Not Found");
  if (projectMode === "membership_lost")
    return json(response, 404, { error: "not_found" });
  if (projectMode === "malformed")
    return json(response, 200, {
      organizationId: identity.organizationId,
      projectIds: ["outside/path"],
    });
  if (holdProjects) {
    holdProjects = false;
    response.once("close", disconnected.resolve);
    held.resolve();
    await release.promise;
  }
  if (response.destroyed) return;
  json(response, 200, {
    organizationId:
      projectMode === "wrong_organization"
        ? organizationB
        : identity.organizationId,
    projectIds: identity === identities.first ? projects : ["alpha", "beta"],
  });
});
upstream.listen(0, "127.0.0.1");
await once(upstream, "listening");
// WEB_TEST_PORT pins the web server's port (for example inside a reserved range); otherwise a free port is used.
let port = Number(process.env.WEB_TEST_PORT) || 0;
if (!port) {
  const reservation = reservePort().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
}
const base = `http://127.0.0.1:${port}`;
const endpoint = `${base}/api/workspace/access`;
const require = createRequire(import.meta.url);
const next = spawn(
  process.execPath,
  [
    require.resolve("next/dist/bin/next"),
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
      API_INTERNAL_URL: `http://127.0.0.1:${upstream.address().port}`,
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let log = "";
for (const stream of [next.stdout, next.stderr])
  stream.on("data", (chunk) => {
    log += chunk;
  });

const extension = await mkdtemp(join(tmpdir(), "gefi-workspace-zoom-"));
let context;
// Fail if `promise` takes longer than `ms`. The timer stops once it settles, so it cannot fail a check that has passed.
const within = async (promise, ms, message) => {
  const timer = new AbortController();
  try {
    await Promise.race([promise, wait(ms, undefined, { signal: timer.signal }).then(() => assert.fail(message), (error) => {
      if (error.name !== "AbortError") throw error;
    })]);
  } finally {
    timer.abort();
  }
};
try {
  let ready = false;
  for (let i = 0; i < 80 && next.exitCode === null; i++) {
    try {
      ready =
        (await fetch(endpoint, { signal: AbortSignal.timeout(700) })).status ===
        401;
    } catch {
      // The production server is still starting.
    }
    if (ready) break;
    await wait(100);
  }
  assert.ok(ready, log);

  const verified = await fetch(`${endpoint}?project=foreign`, {
    headers: { authorization: "Bearer first", "x-role": "owner" },
  });
  assert.equal(verified.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await verified.json(), {
    ...identities.first,
    projectIds: firstProjects,
  });
  assert.deepEqual(calls.splice(0), [
    { path: "/v1/auth/me", token: "Bearer first", claimedRole: undefined },
    { path: "/v1/projects", token: "Bearer first", claimedRole: undefined },
  ]);

  await writeFile(
    join(extension, "manifest.json"),
    JSON.stringify({
      manifest_version: 3,
      name: "Workspace test zoom",
      version: "1.0",
      background: { service_worker: "worker.js" },
    }),
  );
  await writeFile(
    join(extension, "worker.js"),
    "chrome.runtime.onInstalled.addListener(() => {});",
  );
  context = await chromium.launchPersistentContext("", {
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
    timeout: 30_000,
    viewport: null,
    args: [
      "--window-size=1440,1000",
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
  });
  let token = null;
  await context.route((url) => url.href === endpoint || (url.origin === base && url.pathname.startsWith("/api/control/")), (route) =>
    route.continue({
      headers: {
        ...route.request().headers(),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
    }),
  );
  const page = context.pages()[0];
  const status = page.getByRole("status");
  const refresh = page.getByRole("button", { name: "Check access again" });
  const select = page.getByRole("combobox", { name: "Project" });
  const shown = (pattern) => status.filter({ hasText: pattern }).waitFor();
  const options = () => select.locator("option").allTextContents();
  /** Names arrive after the list, so a key press or a comparison waits for the name to be shown. */
  const named = () => select.locator("option", { hasText: ALPHA_NAME }).waitFor({ state: "attached" });

  const switches = [];
  token = "first";
  projects = ["alpha", "beta"];
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const builder = `${base}/models/builder`;
    const access = `${base}/workspace/access`;
    const alpha = `${access}?project=alpha`;
    const beta = `${access}?project=beta`;
    const draftGrowth = page.locator("#draft-A-03");
    const prompt = page.getByRole("dialog", { name: "Discard unsaved assumptions?" });
    const keep = prompt.getByRole("button", { name: "Keep assumptions" });
    const openProjects = page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", { name: "Projects" });
    async function history(direction, url) {
      await page[direction]();
      await page.waitForURL(url);
    }

    await page.goto(builder);
    const originalGrowth = await draftGrowth.inputValue();
    assert.equal(originalGrowth, "6");
    const navigationToggle = page.getByRole("button", { name: "Workspace navigation" });
    if (await navigationToggle.isVisible()) await navigationToggle.press("Enter");
    await openProjects.press("Enter");
    await page.waitForURL(access);
    await shown(/Choose an authorized project/);
    await named();
    await select.press("s");
    await shown(/Active project alpha/);
    await history("goBack", access);
    await history("goBack", builder);
    await draftGrowth.fill("3.125");
    await history("goForward", access);
    await history("goForward", alpha);
    await shown(/Active project alpha/);

    // The existing shell takes the analyst to the authorized picker. The draft remains in the
    // same browser tab until the analyst makes a deliberate project switch.
    await select.press("b");
    await prompt.waitFor({ timeout: 5000 });
    assert.equal(await keep.evaluate((node) => node === document.activeElement), true);
    assert.equal(page.url(), alpha);
    assert.equal(await select.inputValue(), "alpha");
    assert.match(await prompt.innerText(), /Atlas Runway Plan.*beta/s);
    await page.keyboard.press("Escape");
    await prompt.waitFor({ state: "hidden" });
    await page.locator("#authorized-project:focus-visible").waitFor();
    assert.equal(await select.inputValue(), "alpha");
    await select.press("b");
    await keep.press("Enter");
    await prompt.waitFor({ state: "hidden" });
    await page.locator("#authorized-project:focus-visible").waitFor();

    await history("goBack", access);
    await history("goBack", builder);
    assert.equal(await draftGrowth.inputValue(), "3.125", "cancel preserves the unsaved Atlas edit");
    await history("goForward", access);
    await history("goForward", alpha);
    await shown(/Active project alpha/);
    await select.press("b");
    await prompt.getByRole("button", { name: "Discard assumptions and switch" }).press("Enter");
    await page.waitForURL(beta);
    await shown(/Active project beta\..*discarded only because you chose to discard them/);
    await page.locator("#authorized-project:focus-visible").waitFor();
    await page.getByRole("link", { name: "Inspect project model versions" }).press("Enter");
    await page.waitForURL("**/workspace/models?project=beta");
    await page.getByRole("heading", { name: "Model versions · beta" }).waitFor();
    await page.getByTestId("registry-empty").waitFor();
    assert.equal(await draftGrowth.count(), 0, "authorized project exposes no demo draft");
    assert.equal(await page.getByText("3.125", { exact: true }).count(), 0);
    await history("goBack", beta);
    await history("goBack", alpha);
    await history("goBack", access);
    await history("goBack", builder);
    assert.equal(await draftGrowth.inputValue(), originalGrowth, "discarded inputs stay cleared when reopening the builder");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    switches.push(width);
    console.log(`Project switching and draft isolation passed at ${width}px.`);
  }
  console.log(`Workspace project switch: confirmed both cancel paths, focus restoration and draft isolation at ${switches.join(", ")}px.`);
  projects = firstProjects;
  token = null;
  calls.length = 0;

  await page.goto(`${base}/workspace`);
  await page.getByRole("link", { name: "Open authorized workspace" }).click();
  await shown(/current browser session is required/);
  assert.deepEqual(calls, []);
  assert.deepEqual(await options(), ["Select a project"]);
  // G01-S04 signed out: the entry action comes after "Check access again" and before the catalogue.
  const signIn = page.getByRole("link", { name: "Sign in through your organization" });
  assert.equal(await signIn.getAttribute("href"), "/workspace/access/sign-in?return=%2Fworkspace%2Faccess");
  await page.locator("header.top").getByText("Signed out", { exact: true }).waitFor();
  await refresh.focus();
  // The private space of one person is a way in of its own, with its limit: not on every site, synthetic data only.
  const mine = page.getByRole("link", { name: "Open My workspace" });
  assert.equal(await mine.getAttribute("href"), "/workspace/personal");
  assert.match(await mine.evaluate((node) => document.getElementById(node.getAttribute("aria-describedby")).textContent), /where this site offers it\..*Synthetic data only/);
  for (const name of ["Sign in through your organization", "Open My workspace", "Open the demo workspace", "Browse the public model catalogue"]) {
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), name, `signed-out Tab order reaches ${name}`);
  }
  // G01-S04 offline: no request is made and no private record is shown.
  const offlineStart = calls.length;
  await context.setOffline(true);
  await shown(/You are offline\. Access cannot be checked without a connection/);
  await refresh.click();
  await shown(/You are offline\. Access cannot be checked without a connection/);
  // G01-S06: an offline answer is also an alert, and focus stays on "Check access again".
  await page.getByRole("alert").filter({ hasText: "You are offline." }).waitFor({ state: "attached" });
  assert.equal(await refresh.evaluate((node) => node === document.activeElement), true, "focus stays on Check access again while offline");
  assert.equal(await select.isDisabled(), true);
  await page.locator("header.top").getByText("Offline", { exact: true }).waitFor();
  await context.setOffline(false);
  await shown(/current browser session is required/);
  assert.equal(calls.length, offlineStart);

  const catalogue = page.getByRole("link", { name: "Browse the public model catalogue" });
  async function retryTo(pattern) {
    await refresh.focus();
    const response = page.waitForResponse((result) => result.url() === endpoint);
    await page.keyboard.press("Enter");
    await response;
    await shown(pattern);
  }
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const entry = `${base}/workspace/access`;
    const start = calls.length;
    for (const identity of ["missing-profile", "revoked"]) {
      token = identity;
      await page.goto(entry);
      await shown(/confirm your GeFi profile and workspace membership/);
      await page.reload();
      await retryTo(/confirm your GeFi profile and workspace membership/);
      assert.equal(await refresh.evaluate((node) => node === document.activeElement), true);
      assert.equal(await select.isDisabled(), true);
      await page.keyboard.press("Tab");
      assert.equal(await page.getByRole("link", { name: "Request access" }).evaluate((node) => node === document.activeElement), true);
      assert.equal(await page.getByRole("link", { name: "Request access" }).getAttribute("href"), "/contact?topic=access");
      await page.keyboard.press("Tab");
      assert.equal(await page.getByRole("link", { name: "Open My workspace" }).evaluate((node) => node === document.activeElement), true);
      await page.keyboard.press("Tab");
      assert.equal(await page.getByRole("link", { name: "Open the demo workspace" }).evaluate((node) => node === document.activeElement), true);
      await page.keyboard.press("Tab");
      assert.equal(await catalogue.evaluate((node) => node === document.activeElement), true);
      await page.keyboard.press("Enter");
      await page.waitForURL("**/explore/models");
      await page.getByRole("heading", { name: "Find a model by the question it answers" }).waitFor();
    }

    // #95: each refusal the service names has its own message, header and next step, and keeps the project link.
    for (const [identity, message, header, canSignIn] of [
      ["no-second-factor", /requires multi-factor sign-in/, "Multi-factor sign-in needed", true],
      ["closed-session", /session is no longer open.*service does not say which/, "Signed out", true],
      ["verifier-down", /sign-in could not be checked.*nothing was decided/, "Session not confirmed", false],
      ["other", /current browser session is required/, "Signed out", true],
    ]) {
      const answer = await fetch(endpoint, { headers: { authorization: `Bearer ${identity}` } });
      const { status: expected, code } = refusals[`Bearer ${identity}`];
      assert.equal(answer.status, expected);
      assert.equal(await answer.text(), identity === "other" ? "" : JSON.stringify({ error: code }), "only a known code is passed on");
      token = identity;
      await page.goto(`${entry}?project=alpha`);
      await shown(message);
      await retryTo(message);
      assert.equal(await refresh.evaluate((node) => node === document.activeElement), true);
      await page.locator("header.top").getByText(header, { exact: true }).waitFor();
      assert.equal(await select.isDisabled(), true);
      assert.deepEqual(await options(), ["Select a project"]);
      const signInAgain = page.getByRole("link", { name: "Sign in through your organization" });
      assert.equal(await signInAgain.count(), canSignIn ? 1 : 0, `${identity} sign-in link`);
      if (canSignIn) assert.equal(await signInAgain.getAttribute("href"), "/workspace/access/sign-in?return=%2Fworkspace%2Faccess%3Fproject%3Dalpha");
      else await page.getByRole("alert").filter({ hasText: "Your sign-in could not be checked." }).waitFor({ state: "attached" });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${identity} does not overflow at ${width}px`);
      if (process.env.WEB_SHOTS) await page.screenshot({ path: join(process.env.WEB_SHOTS, `${identity}-${width}.png`), fullPage: true });
      // Recovery: once the service accepts the person, the kept link opens the same project.
      token = "first";
      projects = firstProjects;
      await retryTo(/Active project alpha/);
    }

    token = "first";
    await page.waitForLoadState("networkidle"); // The page that could open them has read what it needs.
    const removed = calls.length; // From here on nothing of the first projects may be read.
    projects = [];
    await page.goto(entry);
    await shown(/no authorized projects.*Ask the project owner to grant you access/);
    await page.reload();
    await retryTo(/no authorized projects.*Ask the project owner to grant you access/);
    assert.equal(await select.isDisabled(), true);
    assert.equal(await refresh.evaluate((node) => node === document.activeElement), true);
    await page.keyboard.press("Tab");
    assert.equal(await page.getByRole("link", { name: "Open My workspace" }).evaluate((node) => node === document.activeElement), true);
    await page.keyboard.press("Tab");
    assert.equal(await page.getByRole("link", { name: "Open the demo workspace" }).evaluate((node) => node === document.activeElement), true);
    await page.keyboard.press("Tab");
    assert.equal(await catalogue.evaluate((node) => node === document.activeElement), true);
    await page.keyboard.press("Enter");
    await page.waitForURL("**/explore/models");

    await page.goto(`${entry}?project=alpha`);
    await shown(/previous project is no longer available.*no authorized projects/);
    assert.equal(await select.isDisabled(), true);
    projects = ["beta"];
    await page.reload();
    await shown(/previous project is no longer available.*Choose an authorized project below/);
    assert.equal(await page.getByRole("link", { name: "Inspect project model versions" }).count(), 0);
    assert.deepEqual(await options(), ["Select a project", "beta"]);
    await retryTo(/previous project is no longer available/);
    const focusedPicker = page.locator("#authorized-project:focus-visible");
    await focusedPicker.waitFor();
    await select.press("b");
    await shown(/Active project beta/);
    await focusedPicker.waitFor();
    const target = page.getByRole("link", { name: "Inspect project model versions" });
    assert.equal(await target.getAttribute("href"), "/workspace/models?project=beta");
    assert.equal(await page.getByRole("link", { name: "Inspect authorized cash runs" }).getAttribute("href"), "/reviews/cash?project=beta");
    await page.reload();
    await shown(/Active project beta/);
    assert.equal(await select.inputValue(), "beta");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const only = (from, to, readable) => assert.deepEqual([...new Set(calls.slice(from, to).map((call) => call.path))]
      .filter((path) => !["/v1/auth/me", "/v1/projects", ...Object.keys(openWork), ...readable.map((id) => `/v1/projects/${id}/name`)].includes(path)), []);
    only(start, removed, firstProjects);
    only(removed, undefined, projects);
    await target.press("Enter");
    await page.waitForURL("**/workspace/models?project=beta");
    await page.getByRole("heading", { name: "Model versions · beta" }).waitFor();
    await page.getByTestId("registry-empty").waitFor();
  }

  projects = firstProjects;
  await page.goto(`${base}/workspace/access`);
  token = "first";
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await refresh.focus();
    await page.keyboard.press("Enter");
    await shown(/Choose an authorized project/);
    await page.keyboard.press("Tab");
    assert.equal(
      await select.evaluate((element) => element === document.activeElement),
      true,
    );
    await named();
    await select.press("s");
    await shown(/Active project alpha/);
    assert.equal(
      await select.evaluate((element) => element === document.activeElement),
      true,
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await select.selectOption("");
    await shown(/Choose an authorized project/);
  }
  await select.selectOption(project);
  await shown(/Active project project-/);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );

  projects = ["alpha"];
  await refresh.click();
  await shown(/previous project is no longer available/);
  await named();
  assert.deepEqual(await options(), ["Select a project", `${ALPHA_NAME} · alpha`]);
  for (const [mode, message] of [
    ["missing", /service is unavailable/],
    ["wrong_organization", /service is unavailable/],
    ["malformed", /service is unavailable/],
    ["membership_lost", /does not have workspace access/],
  ]) {
    projectMode = mode;
    await refresh.click();
    await shown(message);
    assert.deepEqual(await options(), ["Select a project"]);
    assert.equal(await page.getByText(organizationA).count(), 0);
  }
  projectMode = "normal";
  projects = [];
  await refresh.click();
  await shown(/no authorized projects/);
  projects = firstProjects;
  await refresh.click();
  await shown(/Active project project-/);
  await select.selectOption("");
  await shown(/Choose an authorized project/);

  for (const [authenticator, message] of [
    ["expired", /Your session has ended/],
    ["revoked", /does not have workspace access/],
  ]) {
    await select.selectOption("alpha");
    await shown(/Active project alpha/);
    token = authenticator;
    await refresh.click();
    await shown(message);
    assert.deepEqual(await options(), ["Select a project"]);
    if (authenticator === "expired") {
      // G01-S06 expired: the list is cleared and sign-in returns to the same project link.
      assert.equal(await page.getByRole("link", { name: "Sign in through your organization" }).getAttribute("href"),
        "/workspace/access/sign-in?return=%2Fworkspace%2Faccess%3Fproject%3Dalpha");
      assert.equal(await page.getByRole("region", { name: "Projects returned for this session" }).count(), 0);
    }
    token = "first";
    await refresh.click();
    await shown(/Active project alpha/);
    await select.selectOption("");
    await shown(/Choose an authorized project/);
  }

  holdProjects = true;
  await select.selectOption("alpha");
  await within(held.promise, 4000, "The older request never reached discovery");
  await shown(/Checking workspace access/);
  assert.equal(await page.getByText(organizationA).count(), 0);
  token = "second";
  await refresh.click();
  await shown(/previous project is no longer available/);
  await within(disconnected.promise, 2000, "The older request was not cancelled");
  release.resolve();
  assert.equal(await page.getByText(organizationA).count(), 0);
  await page.getByText(organizationB).waitFor();
  await named();
  assert.deepEqual(await options(), ["Select a project", `${ALPHA_NAME} · alpha`, "beta"]);
  assert.equal(await select.inputValue(), "");

  await select.selectOption("beta");
  await shown(/Active project beta/);
  await page.reload();
  await shown(/Active project beta/);
  assert.equal(await select.inputValue(), "beta");
  token = "revoked";
  // Exercise the restoration handler even when Chromium declines to use its cache.
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    ),
  );
  await shown(/does not have workspace access/);
  assert.equal(await page.getByText(organizationB).count(), 0);
  token = "second";

  token = "first";
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/workspace/access", "/admin"]) {
      const empty = "This session has no authorized projects. You are a member of the organization, but no project has been granted to you. Ask the project owner to grant you access, then check access again. There is no project to choose yet.";
      const loading = "Checking workspace access… The page is asking the access service who you are. No project is shown while the answer is pending.";
      const unavailable = "The workspace access service is unavailable. The service did not answer. This is not a refusal: nothing was decided about your access and nothing was changed.";
      const assertStatus = async (expected) => {
        const current = status.filter({ hasText: expected });
        await current.waitFor();
        const statusId = await current.getAttribute("id");
        assert.ok(statusId, "a current state must be addressable as the recovery control's description");
        assert.equal(await refresh.getAttribute("aria-describedby"), statusId);
        assert.equal(await select.getAttribute("aria-describedby"), statusId);
        assert.equal(await current.textContent(), expected);
        assert.equal(await refresh.evaluate((node) => node === document.activeElement), true);
        assert.equal(await select.isDisabled(), true);
        assert.equal(await page.getByRole("link", { name: "Inspect project model versions" }).count(), 0);
        return statusId;
      };

      projects = [];
      projectMode = "normal";
      const emptyRead = page.waitForResponse((response) => response.url() === endpoint);
      await page.goto(base + path);
      assert.equal((await emptyRead).status(), 200);
      await refresh.focus();
      const statusId = await assertStatus(empty);
      projectMode = "unavailable";
      const pausedRead = Promise.withResolvers();
      holdStateRead = pausedRead;
      const failedRead = page.waitForResponse((response) => response.url() === endpoint);
      try {
        await page.keyboard.press("Enter");
        assert.equal(await assertStatus(loading), statusId);
        assert.equal(await refresh.getAttribute("aria-busy"), "true");
        assert.equal(await page.getByText(identities.first.userId, { exact: true }).count(), 0);
      } finally {
        pausedRead.resolve();
      }
      assert.equal((await failedRead).status(), 503);
      assert.equal(await assertStatus(unavailable), statusId);
      assert.equal(await refresh.getAttribute("aria-busy"), null);
      await page.getByRole("alert").filter({ hasText: "The workspace access service is unavailable." }).waitFor({ state: "attached" });
      assert.equal(await refresh.evaluate((node) => node === document.activeElement), true, "focus stays on Check access again when unavailable");
      assert.equal(await page.getByText(identities.first.userId, { exact: true }).count(), 0);

      projectMode = "normal";
      projects = ["alpha"];
      await page.keyboard.press("Enter");
      await shown(/Choose an authorized project/);
      await page.keyboard.press("Tab");
      assert.equal(await select.evaluate((node) => node === document.activeElement), true);
      await named();
      await select.press("s");
      await shown(/Active project alpha/);
      console.log(`${path} at ${width}px: empty, pending and unavailable share a stable description; keyboard retry recovered alpha.`);
    }
  }

  // G01-S06: the project table, the header and an offline answer that keeps the last list with its time.
  token = "first";
  projects = ["alpha", project];
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}/workspace/access?project=alpha`);
    await shown(/Active project alpha/);
    const region = page.getByRole("region", { name: "Projects returned for this session" });
    assert.equal(await region.getAttribute("tabindex"), "0");
    assert.equal(await region.getByRole("link", { name: "Open models for alpha" }).getAttribute("href"), "/workspace/models?project=alpha");
    assert.equal(await region.getByRole("link").count(), 2);
    await region.getByRole("cell", { name: ALPHA_NAME, exact: true }).waitFor();
    assert.equal(await region.getByRole("cell", { name: "No name", exact: true }).count(), 1, "a project without a name says so");
    await named();
    assert.deepEqual(await options(), ["Select a project", `${ALPHA_NAME} · alpha`, project]);
    // An analyst gets the pages of the project, without the two that only an owner or administrator can use.
    assert.deepEqual(await page.getByRole("region", { name: "Next supported actions" }).getByRole("link").evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
      ["/workspace/models", "/workspace/datasets", "/venture-round-pack", "/reviews/cash", "/workspace/jobs"].map((path) => `${path}?project=alpha`));
    const header = page.locator("header.top");
    await header.getByText(`Signed in · ${identities.first.userId}`, { exact: true }).waitFor();
    assert.equal(await header.getByRole("link", { name: "Project access: alpha" }).getAttribute("href"), "/workspace/access?project=alpha");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `table at ${width}px scrolls inside its region`);
    const offlineStart = calls.length;
    await context.setOffline(true);
    await shown(/You are offline\. The projects shown were true at \d\d:\d\d UTC and cannot be rechecked now/);
    assert.equal(await page.getByRole("link", { name: "Inspect project model versions" }).count(), 0);
    assert.equal(await region.getByRole("link").count(), 0);
    assert.equal(await select.isDisabled(), true);
    assert.equal(await select.inputValue(), "alpha");
    await header.getByText("Offline", { exact: true }).waitFor();
    await refresh.click();
    await shown(/You are offline/);
    assert.equal(calls.length, offlineStart, "no request while offline");
    await context.setOffline(false);
    await shown(/Active project alpha/);
    await region.getByRole("link", { name: "Open models for alpha" }).waitFor();
  }
  console.log("Project table, service header and offline snapshot passed at 1440px, 390px and 320px.");

  // The home card lists the same projects by name, opens one, and offers a new check when the service does not answer.
  await page.goto(`${base}/home`);
  const home = page.getByTestId("home-access");
  await home.getByRole("link", { name: `Open project ${ALPHA_NAME} · alpha`, exact: true }).waitFor();
  assert.equal(await home.getByRole("link", { name: /^Open project/ }).count(), 2);
  await home.getByRole("link", { name: `Open project ${ALPHA_NAME} · alpha`, exact: true }).press("Enter");
  await page.waitForURL("**/workspace/access?project=alpha");
  await shown(/Active project alpha/);
  projectMode = "missing";
  await page.goto(`${base}/home`);
  const again = home.getByRole("button", { name: "Check access again" });
  await again.waitFor();
  assert.equal(await home.getByRole("link", { name: /^Open project/ }).count(), 0);
  projectMode = "normal";
  await again.press("Enter");
  await home.getByRole("link", { name: `Open project ${ALPHA_NAME} · alpha`, exact: true }).waitFor();

  // The dataset page: a link names the project, the address keeps a later choice, and a project outside the list is refused.
  await page.goto(`${base}/workspace/datasets?project=alpha`);
  await named();
  assert.equal(await select.inputValue(), "alpha");
  await select.selectOption("");
  assert.equal(new URL(page.url()).searchParams.get("project"), null);
  await select.selectOption("alpha");
  assert.equal(new URL(page.url()).searchParams.get("project"), "alpha");
  await page.goto(`${base}/workspace/datasets?project=not-mine`);
  await shown(/You cannot open project not-mine now\. Choose another one\./);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  token = "second";
  async function checkNativeZoom() {
    const zoomPage = await context.newPage();
    await zoomPage.goto(`${base}/workspace/access`);
    await zoomPage.getByText(organizationB).waitFor();
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const before = await zoomPage.evaluate(() => ({
      width: innerWidth,
      dpr: devicePixelRatio,
    }));
    assert.ok(before.width >= 1000);
    assert.equal(
      await worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({
          active: true,
          lastFocusedWindow: true,
        });
        await chrome.tabs.setZoom(tab.id, 2);
        return chrome.tabs.getZoom(tab.id);
      }),
      2,
    );
    await zoomPage.waitForFunction(
      (dpr) => devicePixelRatio === dpr * 2,
      before.dpr,
    );
    const zoomSelect = zoomPage.getByRole("combobox", { name: "Project" });
    await zoomSelect.focus();
    await zoomSelect.locator("option", { hasText: ALPHA_NAME }).waitFor({ state: "attached" });
    await zoomSelect.press("s");
    await zoomPage
      .getByRole("status")
      .filter({ hasText: "Active project alpha" })
      .waitFor();
    assert.equal(
      await zoomSelect.evaluate((element) => element === document.activeElement),
      true,
    );
    assert.ok(
      await zoomPage.evaluate(
        (width) =>
          Math.abs(innerWidth - width / 2) <= 1 &&
          document.documentElement.scrollWidth <= innerWidth,
        before.width,
      ),
    );
  }

  const skipNativeZoom = process.argv.includes("--skip-native-zoom");
  if (!skipNativeZoom) await checkNativeZoom();
  console.log("Workspace access verified through the production web proxy with a synthetic upstream: entry recovery at 1440px, 1024px and 390px; grant and navigation at 1440px, 768px and 390px.");
  console.log(skipNativeZoom ? "Native 200% zoom skipped by --skip-native-zoom." : "Native 200% zoom passed.");
} finally {
  release.resolve();
  await context?.close();
  await rm(extension, { recursive: true, force: true });
  next.kill();
  upstream.closeAllConnections();
  await new Promise((resolve) => upstream.close(resolve));
}
