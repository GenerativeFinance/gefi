// #61 staging handoff qualification. The session issuer and GitHub HTTP are fixtures.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, request as requestHttp } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import worker from "../../../../infrastructure/cloudflare/workers/auth/src/index.ts";
import { readRunwayHandoff, verifyRunwayRenewal } from "./fixtures/runway-session-renewal.mjs";

const localhost = "127.0.0.1";
const databaseUrl = process.env.TEST_IDENTITY_BROWSER_DATABASE_URL;
const database = new URL(databaseUrl ?? "postgres://invalid/");
assert.ok(
  databaseUrl && ["postgres:", "postgresql:"].includes(database.protocol) &&
    database.hostname === localhost && database.pathname.endsWith("_test"),
  "Set TEST_IDENTITY_BROWSER_DATABASE_URL to an empty, disposable loopback *_test database",
);
const requireWeb = createRequire(import.meta.url);
const requireApi = createRequire(new URL("../../api/package.json", import.meta.url));
const requireDb = createRequire(new URL("../../../packages/db/package.json", import.meta.url));
const postgres = requireDb("postgres");
const { drizzle } = requireDb("drizzle-orm/postgres-js");
const { migrate } = requireDb("drizzle-orm/postgres-js/migrator");
const webDir = fileURLToPath(new URL("..", import.meta.url));
const apiDir = fileURLToPath(new URL("../../api", import.meta.url));

const runway = process.env.TEST_RUNWAY_EVIDENCE ? readRunwayHandoff(process.env.TEST_RUNWAY_EVIDENCE) : null;
const organizationId = runway?.projectScope.tenantId ?? "61000000-0000-4000-8000-000000000001";
const userId = "61000000-0000-4000-8000-000000000002";
const project = "browser-handoff-project";
const cookieName = "gefi_fixture_session";
const userSession = "fixture-session-reference";
const userBearer = "gho_BrowserHandoffFixture";
const renewedSession = "renewed-fixture-session-reference";
const renewedBearer = "gho_BrowserHandoffRenewed";
let initialSessionExpired = false;
const serviceBearer = "fixture-service-credential";
const audience = "gefi-api:user:staging";
const workerEnv = {
  GITHUB_OAUTH_CLIENT_ID: "fixture-staging-app",
  GITHUB_OAUTH_CLIENT_SECRET: "fixture-verifier-only",
  AUTH_USER_AUDIENCE: audience,
  AUTH_ENVIRONMENT: "dev",
};

const realFetch = globalThis.fetch;
const db = postgres(databaseUrl);
const directory = await mkdtemp(join(tmpdir(), "gefi-workspace-session-"));
const socket = join(directory, "identity.sock");
let providerMode = "valid";
let providerCalls = 0;
const children = [];
const servers = [];
let browser;

async function listen(server, address = 0) {
  if (typeof address === "string") server.listen(address);
  else server.listen(address, localhost);
  await once(server, "listening");
  return server;
}

async function closeServer(server) {
  server.closeAllConnections();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}

async function startProcess(args, cwd, overrides, readyPath) {
  const reservation = await listen(createServer());
  const { port } = reservation.address();
  await closeServer(reservation);
  const child = spawn(process.execPath, args(port), {
    cwd,
    env: { PATH: process.env.PATH, GEFI_MODE: "demo", NEXT_TELEMETRY_DISABLED: "1", ...overrides(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", bytes => { output += bytes; });
  const origin = `http://${localhost}:${port}`;
  for (let i = 0; i < 100 && child.exitCode === null; i++) {
    const response = await realFetch(origin + readyPath, { signal: AbortSignal.timeout(800) }).catch(() => null);
    if (response) {
      await response.body?.cancel();
      if (response.ok) return origin;
    }
    await wait(100);
  }
  throw new Error(`Server did not become ready at ${readyPath}: ${output}`);
}

function simulatedIngress(webOrigin) {
  const target = new URL(webOrigin);
  return createServer((incoming, outgoing) => {
    if (!incoming.url?.startsWith("/") || incoming.url.startsWith("//")) {
      outgoing.writeHead(405).end();
      return;
    }
    const path = new URL(incoming.url, webOrigin).pathname;
    const control = runway && path.startsWith(runway.projectPath + "/");
    const runwayPost = runway && path === runway.runPath && incoming.method === "POST";
    if (incoming.method !== "GET" && !runwayPost) {
      outgoing.writeHead(405).end();
      return;
    }
    const headers = { ...incoming.headers };
    delete headers.authorization;
    delete headers.cookie;
    const cookie = (incoming.headers.cookie ?? "").split(";").map(entry => entry.trim());
    if (path === "/api/workspace/access" || control) {
      if (cookie.includes(`${cookieName}=${userSession}`)) headers.authorization = `Bearer ${userBearer}`;
      else if (runway && cookie.includes(`${cookieName}=${renewedSession}`)) headers.authorization = `Bearer ${renewedBearer}`;
    }
    const forwarded = requestHttp({
      hostname: localhost, port: target.port, path: incoming.url, method: incoming.method, headers,
    }, response => {
      outgoing.writeHead(response.statusCode, response.headers);
      response.pipe(outgoing);
    });
    forwarded.on("error", () => outgoing.destroy());
    outgoing.on("close", () => forwarded.destroy());
    incoming.pipe(forwarded);
  });
}

async function verifyBrowser(ingress, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  const endpoint = ingress + "/api/workspace/access";
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const browserHeaders = [];
  page.on("request", request => {
    if (request.url() === endpoint) browserHeaders.push(request.headers());
  });
  const status = page.getByRole("status");
  const refresh = page.getByRole("button", { name: "Check access again" });
  const choice = page.getByRole("combobox", { name: "Project" });
  const shown = pattern => status.filter({ hasText: pattern }).waitFor();
  const outcomes = [];
  const setCookie = value => context.addCookies([{ name: cookieName, value, url: ingress, httpOnly: true, sameSite: "Strict" }]);

  async function expectAccess(action, expected, message, checkCount) {
    const before = providerCalls;
    const pending = page.waitForResponse(response => response.url() === endpoint);
    await action();
    const response = await pending;
    assert.equal(response.status(), expected);
    assert.equal(response.headers()["cache-control"], "private, no-store");
    assert.equal(response.headers()["set-cookie"], undefined);
    if (expected === 200) {
      assert.deepEqual(await response.json(), { organizationId, userId, roles: ["developer"], projectIds: [project] });
    }
    await shown(message);
    assert.equal(providerCalls - before, checkCount, "expected fresh provider checks");
    if (expected !== 200) {
      assert.equal(await page.getByText(userId, { exact: true }).count(), 0);
      assert.equal(await page.getByText(organizationId, { exact: true }).count(), 0);
      assert.deepEqual(await choice.locator("option").allTextContents(), ["Select a project"]);
      assert.equal(await page.getByRole("link", { name: "Inspect authorized cash runs" }).count(), 0);
    }
    outcomes.push(expected);
  }
  const retry = async () => {
    await refresh.focus();
    await page.keyboard.press("Enter");
  };
  try {
    await setCookie(serviceBearer);
    await expectAccess(() => page.goto(ingress + "/workspace/access"), 401, /current browser session is required/, 0);
    assert.equal(await page.evaluate(() => document.cookie), "");
    await setCookie(userSession);
    await expectAccess(retry, 200, /Choose an authorized project/, 2);
    await expectAccess(() => choice.selectOption(project), 200, /Active project browser-handoff-project/, 2);

    providerMode = "revoked";
    await expectAccess(retry, 401, /Sign in through your organization/, 1);
    providerMode = "valid";
    // The retained project URL may reopen only after the fresh owner check.
    await expectAccess(retry, 200, /Active project browser-handoff-project/, 2);
    assert.equal(await choice.inputValue(), project);

    providerMode = "unavailable";
    await expectAccess(retry, 503, /workspace access service is unavailable/, 1);
    assert.ok(await refresh.evaluate(element => document.activeElement === element));
    providerMode = "valid";
    await expectAccess(retry, 200, /Active project browser-handoff-project/, 2);
    assert.equal(browserHeaders.length, outcomes.length);
    assert.ok(browserHeaders.every(headers => !headers.authorization));
    assert.deepEqual(errors, []);
    return { width, browserStatuses: outcomes };
  } finally {
    providerMode = "valid";
    await context.close();
  }
}

try {
  const [databaseState] = await db`select to_regclass('public.organizations') as existing_schema`;
  if (runway) {
    assert.ok(process.env.TEST_RUNWAY_PYTHON, "TEST_RUNWAY_PYTHON is required for the runway worker");
    const [fixture] = await db`select users.identity_subject from users
      join domain_project_grants grants on users.id=grants.user_id
      where grants.organization_id=${organizationId} and grants.project_id=${runway.projectScope.projectId}
        and users.identity_subject=${"github|" + runway.githubUserId}`;
    assert.ok(fixture, "use the disposable database prepared by the GF-M38 fixture");
  } else {
    assert.equal(databaseState.existing_schema, null, "the disposable database must be empty");
    await migrate(drizzle(db), { migrationsFolder: fileURLToPath(new URL("../../../packages/db/drizzle", import.meta.url)) });
    await db`insert into organizations(id,name,slug) values(${organizationId},'Browser fixture','browser-handoff')`;
    await db`insert into users(id,email,display_name,identity_subject) values(${userId},'browser-fixture@example.test','Fixture user','github|6101')`;
    await db`insert into memberships(organization_id,user_id,role) values(${organizationId},${userId},'developer')`;
    await db`insert into domain_projects(organization_id,id) values(${organizationId},${project})`;
    await db`insert into domain_project_grants(organization_id,project_id,user_id,permissions)
      values(${organizationId},${project},${userId},ARRAY['models:read'])`;
  }

  // Only the Worker runs in this process. Next and the canonical API run in child processes.
  globalThis.fetch = async (url, init) => {
    assert.equal(url, `https://api.github.com/applications/${workerEnv.GITHUB_OAUTH_CLIENT_ID}/token`);
    assert.equal(init.method, "POST");
    assert.equal(new Headers(init.headers).get("authorization"),
      `Basic ${btoa(workerEnv.GITHUB_OAUTH_CLIENT_ID + ":" + workerEnv.GITHUB_OAUTH_CLIENT_SECRET)}`);
    const { access_token } = JSON.parse(init.body);
    assert.ok(access_token === userBearer || (runway && access_token === renewedBearer));
    providerCalls++;
    if (providerMode === "revoked") return new Response(null, { status: 404 });
    if (providerMode === "unavailable") return new Response(null, { status: 503 });
    return Response.json({ app: { client_id: workerEnv.GITHUB_OAUTH_CLIENT_ID },
      user: { id: runway?.githubUserId ?? 6101, type: "User" },
      expires_at: initialSessionExpired && access_token === userBearer ? "2000-01-01T00:00:00Z" : null });
  };
  const relay = await listen(createServer(async (incoming, outgoing) => {
    try {
      assert.equal(incoming.url, "/v1/verify");
      assert.equal(incoming.method, "POST");
      assert.equal(incoming.headers.cookie, undefined);
      const headers = incoming.headers.authorization ? { authorization: incoming.headers.authorization } : {};
      const response = await worker.fetch(new Request("https://gefi-auth/v1/verify", { method: "POST", headers }), workerEnv);
      outgoing.writeHead(response.status, { "content-type": "application/json" }).end(await response.text());
    } catch (error) {
      outgoing.destroy(error);
    }
  }), socket);
  servers.push(relay);

  const apiOrigin = await startProcess(() => [requireApi.resolve("tsx/cli"), "src/serve.ts"], apiDir, port => ({
    NODE_ENV: "test", PORT: String(port), DATABASE_URL: databaseUrl, GEFI_ORGANIZATION_ID: organizationId,
    GEFI_IDENTITY_ENVIRONMENT: "dev", GEFI_IDENTITY_SOCKET: socket, GEFI_IDENTITY_AUDIENCE: audience,
    ...(runway ? { GEFI_VALUATION_PYTHON: process.env.TEST_RUNWAY_PYTHON } : {}),
  }), "/live");
  const webOrigin = await startProcess(port => [requireWeb.resolve("next/dist/bin/next"),
    "start", "-H", localhost, "-p", String(port)], webDir, () => ({ API_INTERNAL_URL: apiOrigin }), "/workspace/access");

  for (const authorization of [`Bearer ${serviceBearer}`, "Participant fixture-worker"]) {
    const before = providerCalls;
    const denied = await realFetch(webOrigin + "/api/workspace/access", { headers: { authorization } });
    assert.equal(denied.status, 401);
    assert.equal(await denied.text(), "");
    assert.equal(providerCalls, before, "service credentials never reach the provider");
  }
  const ingress = await listen(simulatedIngress(webOrigin));
  servers.push(ingress);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
  const checks = [];
  for (const width of [1440, 390]) {
    const origin = `http://${localhost}:${ingress.address().port}`;
    if (runway) {
      initialSessionExpired = false;
      checks.push(await verifyRunwayRenewal({
        browser, origin, width, runway, cookieName, userSession, renewedSession,
        expireSession: () => { initialSessionExpired = true; },
        providerChecks: () => providerCalls,
      }));
    } else {
      checks.push(await verifyBrowser(origin, width));
    }
  }
  console.log(JSON.stringify({ checks, providerCalls, serviceCredentialsRefused: 2, provider: "fixture GitHub HTTP" }, null, 2));
} finally {
  globalThis.fetch = realFetch;
  await browser?.close();
  for (const server of servers.reverse()) await closeServer(server);
  await Promise.all(children.map(async child => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
  }));
  await db.end();
  await rm(directory, { recursive: true, force: true });
}
