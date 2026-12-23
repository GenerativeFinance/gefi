// #95 keyboard-only resume across the service-scope project chooser, at 1440, 1024 and 390 px.
// A local sample run is made in the shell. Projects opens /workspace/access, which is served by the
// production web proxy (`next start` after `next build`) against a synthetic owner API: granted
// (choose a project), signed out (401) or unavailable (503). The walk then returns to the shell by
// the service header's "Workspace home" logo link or by Back, and Home must still resume that exact run.
// Choosing a project, an access failure or the assumption-discard prompt must not lose the run.
// Identity is a bearer token the check injects per request: no browser login is provisioned.
// Every upstream call is recorded; none may be a write.
//   CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium [WEB_TEST_EVIDENCE=dir] [WEB_TEST_PORT=port] node scripts/workspace-resume-browser-check.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { createServer as reservePort } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const identity = {
  organizationId: "10000000-0000-4000-8000-000000000001",
  userId: "20000000-0000-4000-8000-000000000001",
  roles: ["analyst"],
};
let unavailable = false;
const calls = [];
const json = (response, status, body) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
};
const upstream = createServer((request, response) => {
  calls.push({ method: request.method, path: request.url, token: Boolean(request.headers.authorization) });
  if (request.headers.authorization !== "Bearer first") return json(response, 401, { error: "unauthorized" });
  if (request.method !== "GET") return json(response, 500, { error: "unexpected_write" });
  if (request.url === "/v1/auth/me") return json(response, 200, identity);
  if (request.url === "/v1/projects")
    return unavailable
      ? json(response, 503, { error: "unavailable" })
      : json(response, 200, { organizationId: identity.organizationId, projectIds: ["alpha", "beta"] });
  return json(response, 500, { error: "unexpected_path" });
});
upstream.listen(0, "127.0.0.1");
await once(upstream, "listening");
// WEB_TEST_PORT pins the web server's port; otherwise a free port is used.
let port = Number(process.env.WEB_TEST_PORT) || 0;
if (!port) {
  const reservation = reservePort().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
}
const base = `http://127.0.0.1:${port}`;
const require = createRequire(import.meta.url);
const next = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  env: {
    ...process.env,
    GEFI_MODE: "demo",
    API_INTERNAL_URL: `http://127.0.0.1:${upstream.address().port}`,
    NEXT_TELEMETRY_DISABLED: "1",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
for (const stream of [next.stdout, next.stderr]) stream.on("data", (chunk) => (log += chunk));
const output = process.env.WEB_TEST_EVIDENCE;
if (output) mkdirSync(output, { recursive: true });

const expected = {
  "signed-out": /A current browser session is required/,
  unavailable: /The workspace access service is unavailable/,
};
const walks = [];
let browser;
try {
  let ready = false;
  for (let i = 0; i < 100 && next.exitCode === null && !ready; i++) {
    try {
      ready = (await fetch(`${base}/home`, { signal: AbortSignal.timeout(700) })).ok;
    } catch {
      // The production server is still starting.
    }
    if (!ready) await wait(150);
  }
  assert.ok(ready, log);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

  for (const width of [1440, 1024, 390])
    for (const access of ["granted", "signed-out", "unavailable"])
      for (const exit of ["Workspace home link", "Back"]) {
        const label = `${width}px ${access} → ${exit}`;
        unavailable = access === "unavailable";
        const context = await browser.newContext({ viewport: { width, height: 900 } });
        const token = access === "signed-out" ? null : "first";
        await context.route(
          (url) => url.origin === base && (url.pathname === "/api/workspace/access" || url.pathname.startsWith("/api/control/")),
          (route) => route.continue({ headers: { ...route.request().headers(), ...(token ? { authorization: `Bearer ${token}` } : {}) } }),
        );
        const page = await context.newPage();
        // Keyboard only: focus a control, then press a key.
        const press = async (locator, key = "Enter") => {
          await locator.focus();
          await page.keyboard.press(key);
        };
        const shellNavigation = page.getByRole("navigation", { name: "Workspace navigation" });
        const openShellNavigation = async () => {
          const toggle = page.getByRole("button", { name: "Workspace navigation" });
          if (await toggle.isVisible()) await press(toggle);
        };

        // 1. Local fixture: a tab-only sample run made in the shell.
        await page.goto(`${base}/home`, { waitUntil: "networkidle" });
        const start = page.getByTestId("overview-start");
        await press(start.getByRole("link", { name: "Open the local sample" }));
        await page.getByLabel(/Revenue growth · A-03/).focus();
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.type("3");
        await press(page.getByRole("button", { name: "Calculate local snapshot" }).first());
        await page.waitForURL(/run=LOCAL-RUN-/);
        const runId = new URL(page.url()).searchParams.get("run");
        const walk = { width, access, exit, runId };

        // 2. Shell → Projects → the service-scope chooser.
        await openShellNavigation();
        await press(shellNavigation.getByRole("link", { name: "Projects" }));
        await page.waitForURL(`${base}/workspace/access`);
        const status = page.getByRole("status");
        const select = page.getByRole("combobox", { name: "Project" });
        if (access === "granted") {
          await status.filter({ hasText: /Choose an authorized project/ }).waitFor();
          await press(select, "a");
          // The changed assumption is still a draft: switching project asks before discarding it.
          const prompt = page.getByRole("dialog", { name: "Discard unsaved assumptions?" });
          await prompt.waitFor();
          await press(prompt.getByRole("button", { name: "Discard assumptions and switch" }));
          await status.filter({ hasText: /Active project alpha/ }).waitFor();
          assert.equal(new URL(page.url()).search, "?project=alpha", label);
          walk.chooser = "Active project alpha (after discard prompt)";
        } else {
          await status.filter({ hasText: expected[access] }).waitFor();
          assert.ok((await select.count()) === 0 || (await select.isDisabled()), `${label}: no project can be chosen`);
          const again = page.getByRole("button", { name: "Check access again" });
          await press(again);
          await status.filter({ hasText: expected[access] }).waitFor();
          walk.chooser = (await status.filter({ hasText: expected[access] }).first().innerText()).replace(/\s+/g, " ");
        }
        if (output) await page.screenshot({ path: `${output}/access-${access}-${width}.png`, fullPage: width <= 390 });

        // 3. Return to the shell.
        if (exit === "Workspace home link") {
          await press(page.getByRole("link", { name: "Workspace home" }));
        } else {
          for (let i = 0; i < 4 && !page.url().includes("/models/builder"); i++) {
            await page.goBack();
            await page.waitForLoadState();
          }
          assert.match(page.url(), new RegExp(`/models/builder\\?.*run=${runId}`), `${label}: Back reaches the run in the shell`);
          await openShellNavigation();
          await press(shellNavigation.getByRole("link", { name: "Home", exact: true }));
        }
        await page.waitForURL(/\/home$/);
        assert.equal(await page.locator('nav[aria-label="Workspace navigation"]').count(), 1, `${label}: back inside the workspace shell`);

        // 4. Home still resumes the exact run, by keyboard.
        await start.getByRole("heading", { name: "Resume analysis" }).waitFor();
        assert.match(await start.innerText(), new RegExp(runId), `${label}: the same run is offered`);
        const resume = start.getByRole("link", { name: "Resume this run" });
        assert.equal(await resume.getAttribute("href"), `/models/builder?model=MDL-0007&source=demo&run=${runId}`, label);
        await press(resume);
        await page.waitForURL(new RegExp(`/models/builder\\?model=MDL-0007&source=demo&run=${runId}$`));
        if (output && exit === "Back") await page.screenshot({ path: `${output}/resumed-${access}-${width}.png` });
        walks.push(walk);
        console.log(`resume verified: ${label}`);
        await context.close();
      }

  assert.equal(walks.length, 18);
  assert.ok(calls.length > 0, "the chooser read the synthetic owner API");
  assert.ok(calls.every((call) => call.method === "GET" && call.token), `only authorized reads reach the owner API: ${JSON.stringify(calls)}`);
  if (output) writeFileSync(`${output}/workspace-resume.json`, JSON.stringify({ walks, upstream: [...new Set(calls.map((c) => `${c.method} ${c.path}`))] }, null, 2));
  console.log(`Keyboard-only resume across the service-scope chooser: ${walks.length} walks passed (1440/1024/390 × granted/signed out/unavailable × link/Back).`);
} finally {
  await browser?.close();
  next.kill();
  upstream.close();
}
