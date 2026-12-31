// #2267: from the public GF-M38 page to the explanation of one stored result, through the production web proxy (`next start`
// after `next build`) and a synthetic owner API with two projects. No browser login is provisioned; signing in is a switch.
//   CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium node scripts/runway-explanation-browser-check.mjs
// Covers, at 1440/390/320 px: the version kept through sign-in and project choice; the explanation of a new and a reopened
// run; the unavailable AI state; a withdrawn source and its retry; a late answer from the previous project; lost access and
// an ended session, also after Back and Forward; keyboard use. Nothing may be sent to another host or to an AI route.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { createServer as reservePort } from "node:net";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { fixture, scope, versionId } from "./fixtures/gfm38-workspace-runway.mjs";
import { identity, runwayOwner } from "./fixtures/runway-draft-owner.mjs";

const evidence = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-runway-explanation";
mkdirSync(evidence, { recursive: true });
const OTHER = "second-project", first = `/v1/projects/${scope.projectId}/`, second = `/v1/projects/${OTHER}/`;
let owner, access, held;
const upstream = createServer(async (request, response) => {
  const send = (status, body, headers = { "content-type": "application/json" }) => {
    if (response.destroyed) return;
    response.writeHead(status, headers);
    response.end(Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  if (!access.signedIn || request.headers.authorization !== "Bearer runway") return send(401, { error: "unauthorized" });
  const { url } = request;
  if (request.method === "GET") {
    if (url === "/v1/projects") return send(200, { organizationId: identity.organizationId, projectIds: access.projects });
    if (url.startsWith(first) && !access.projects.includes(scope.projectId)) return send(403, { error: "project_access_denied" });
    // The second project has the same version and no runs of its own.
    if (url.startsWith(second)) return url.startsWith(`${second}model-registry`) && !url.includes("/runs") ? send(...owner.get(url.replace(second, first))) : send(404, { error: "not_found" });
    if (held && url.endsWith("/artifact")) { held.asked(); await held.release; }
    return send(...owner.get(url));
  }
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (request.method !== "POST" || url !== `${first}model-registry/${versionId}/runs`) return send(405, { error: "unexpected_write" });
  return send(...owner.post(request.headers["idempotency-key"], JSON.parse(Buffer.concat(chunks))));
});
upstream.listen(0, "127.0.0.1");
await once(upstream, "listening");
let port = Number(process.env.WEB_TEST_PORT) || 0;
if (!port) {
  const reservation = reservePort().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
}
const base = `http://127.0.0.1:${port}`;
const next = spawn(process.execPath, [createRequire(import.meta.url).resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  env: { ...process.env, GEFI_MODE: "demo", API_INTERNAL_URL: `http://127.0.0.1:${upstream.address().port}`, NEXT_TELEMETRY_DISABLED: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
for (const stream of [next.stdout, next.stderr]) stream.on("data", (chunk) => (log += chunk));

const report = [];
let browser;
try {
  let ready = false;
  for (let i = 0; i < 100 && next.exitCode === null && !ready; i++) {
    ready = await fetch(`${base}/workspace/models`).then((r) => r.ok, () => false);
    if (!ready) await wait(100);
  }
  assert.ok(ready, log);
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
  for (const width of [1440, 390, 320]) {
    owner = runwayOwner();
    access = { signedIn: false, projects: [scope.projectId, OTHER] };
    held = null;
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    await context.route(/\/api\/(workspace\/access|control\/)/, (route) =>
      route.continue({ headers: { ...route.request().headers(), authorization: "Bearer runway" } }));
    const page = await context.newPage(), errors = [], outside = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.protocol.startsWith("http") && (url.origin !== base || /generative|assist|inference/.test(url.pathname) && !url.pathname.startsWith("/_next/"))) outside.push(request.url());
    });
    const project = page.getByLabel("Authorized project"), panel = page.getByTestId("runway-run-panel"), explanation = page.getByTestId("runway-explanation");
    const figure = "-70.00 USD", shown = () => page.evaluate((text) => document.documentElement.outerHTML.includes(text), figure);
    const fits = async (step) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${step} overflows at ${width}`);
    const gone = async (step) => assert.deepEqual([await explanation.count(), await shown()], [0, false], `${step}: a figure is still on the page at ${width}`);

    // The public page names the version and nothing private; the version stays through sign-in and the choice of a project.
    await page.goto(`${base}/models/startup-runway-tracker`);
    const open = page.locator('[data-state="model-assistant.off"]').getByRole("link", { name: "Open runway-1.0.0 in your projects" });
    assert.equal(await open.getAttribute("href"), `/workspace/models?version=${versionId}`);
    await open.focus();
    await page.keyboard.press("Enter");
    const signIn = page.getByTestId("registry-signed-out").getByRole("link", { name: "Sign in through your organization" });
    await signIn.waitFor();
    assert.equal(new URL(await signIn.getAttribute("href"), base).searchParams.get("return"), `/workspace/models?version=${versionId}`);
    access.signedIn = true;
    await page.getByRole("button", { name: "Check access again" }).click();
    await page.getByTestId("registry-version-hint").waitFor();
    await project.selectOption(scope.projectId);
    await panel.waitFor();
    assert.equal(new URL(page.url()).searchParams.get("version"), versionId);
    assert.equal(await explanation.count(), 0, "nothing is explained before a result is open");

    // A result is explained from its stored figures. The AI is plainly unavailable, and nothing invites a question.
    await page.getByRole("textbox", { name: "Run request JSON" }).fill(JSON.stringify(fixture().request));
    await page.getByRole("button", { name: "Run runway projection" }).click();
    await explanation.getByText(figure, { exact: true }).waitFor();
    const [run] = owner.state.runs;
    await panel.getByRole("link", { name: "Reopen this exact receipt" }).click();
    await page.getByRole("heading", { name: "Historical runway receipt" }).waitFor();
    await explanation.getByText(run.runId, { exact: true }).waitFor();
    const words = await explanation.innerText();
    for (const part of ["1,000.00 USD", "Supplied, entered with the request", "200.00 USD", "5 complete months", "Projected, a dated projection", "2026-03-31", "AI explanation: Unavailable", "Reviewed draft: None",
      "Rehearsal with made-up data: Not shown here"]) assert.ok(words.includes(part), `${part}\n${words}`);
    assert.equal(await explanation.locator("button, input, textarea, select, form").count(), 0);
    const record = explanation.getByRole("link", { name: "Open the full record of this run" });
    assert.equal(await record.getAttribute("href"), `/workspace/runs?project=${scope.projectId}&run=${run.runId}`);
    await fits("explanation");
    await explanation.screenshot({ path: join(evidence, `explanation-${width}.png`) });
    const receipt = page.url();

    // The inputs are read only when asked for, and closing the part removes them again.
    const inputs = page.getByTestId("runway-inputs"), openInputs = async () => { await inputs.locator("summary").focus(); await page.keyboard.press("Enter"); };
    await openInputs();
    await inputs.getByText("600.00 USD", { exact: true }).waitFor();
    for (const part of ["Entered by the caller", "310.00 USD a month from 2026-01-16", "500.00 USD on 2026-02-10", "Refuse the run"]) assert.ok((await inputs.innerText()).includes(part), part);
    await fits("inputs");
    await inputs.screenshot({ path: join(evidence, `inputs-${width}.png`) });
    await openInputs();
    await inputs.getByText("600.00 USD", { exact: true }).waitFor({ state: "detached" });
    // Access lost between the result and its inputs: a reason, no value, and a retry.
    access.projects = [OTHER];
    await openInputs();
    await inputs.getByRole("alert").getByText("The stored inputs could not be read under your current access.").waitFor();
    assert.ok(!(await inputs.innerText()).includes("USD"));
    access.projects = [scope.projectId, OTHER];
    await inputs.getByRole("button", { name: "Read the inputs again" }).click();
    await inputs.getByText("600.00 USD", { exact: true }).waitFor();

    // By keyboard to the run record and back again.
    await record.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/workspace\/runs\?/);
    await page.goBack();
    await explanation.getByText(figure, { exact: true }).waitFor();
    await page.goForward();
    await page.waitForURL(/\/workspace\/runs\?/);
    await page.goBack();
    await explanation.getByText(figure, { exact: true }).waitFor();

    // A withdrawn source: no figure, one useful sentence, and a retry that works once it may be read again.
    owner.state.deniedReceipt = run.receipt.id;
    await page.reload();
    await panel.getByRole("alert").getByText("This run or receipt is unavailable under the current project access.").waitFor();
    await gone("withdrawn source");
    await panel.getByRole("button", { name: "Retry receipt" }).click();
    await panel.getByRole("alert").waitFor();
    await gone("withdrawn source, retried");
    owner.state.deniedReceipt = null;
    await panel.getByRole("button", { name: "Retry receipt" }).click();
    await explanation.getByText(figure, { exact: true }).waitFor();

    // An answer for the first project that arrives after the reader has moved to the second one is never shown.
    let asked, release;
    const wasAsked = new Promise((resolve) => { asked = resolve; });
    held = { asked, release: new Promise((resolve) => { release = resolve; }) };
    await page.reload();
    await wasAsked;
    await project.selectOption(OTHER);
    await page.getByRole("heading", { name: `Model versions · ${OTHER}` }).waitFor();
    release();
    held = null;
    await page.waitForLoadState("networkidle");
    await gone("late answer");
    assert.equal(new URL(page.url()).searchParams.get("runwayReceipt"), null);

    // Lost access to the project, then an ended session. Back and Forward show no earlier figure either.
    await page.goto(receipt);
    await explanation.getByText(figure, { exact: true }).waitFor();
    await page.goto(`${base}/models/startup-runway-tracker`);
    access.projects = [OTHER];
    await page.goBack();
    await page.getByTestId("problem-denied").waitFor();
    await gone("lost access after Back");
    access.projects = [scope.projectId, OTHER];
    await page.reload();
    await explanation.getByText(figure, { exact: true }).waitFor();
    access.signedIn = false;
    await page.getByRole("button", { name: "Check access again" }).click();
    await page.getByTestId("registry-signed-out").waitFor();
    await gone("ended session");
    await page.goBack();
    await page.goForward();
    await page.getByTestId("registry-signed-out").waitFor();
    await gone("ended session after Back and Forward");
    await fits("signed out");

    // Nothing left in browser storage, nothing sent elsewhere, one run stored.
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage })), /openingCashMinor|closingMinor|USD/);
    assert.deepEqual([errors, outside, owner.state.runs.length], [[], [], 1]);
    report.push({ width, storedRuns: 1, requestsOutside: 0 });
    await context.close();
  }
} finally {
  await browser?.close();
  next.kill();
  upstream.close();
}
writeFileSync(join(evidence, "runway-explanation.json"), JSON.stringify(report, null, 2) + "\n");
process.stdout.write(JSON.stringify(report, null, 2) + "\n");
