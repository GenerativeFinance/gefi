// #1543 browser check of /workspace/model-uses through the production web proxy (`next start` after `next build`) and the
// real owner API: its routes, roles and register rules run unchanged on an in-memory store. Storage, row-level security
// and restarts are tested on PostgreSQL by scripts/test-model-use.sh. Every person, model and result is synthetic.
//   CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium pnpm --filter @gefi/web test:project-model-uses-browser
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { createServer as reservePort } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createApp } from "../../api/src/index.ts";
import { createMemoryStore } from "../../../packages/db/src/index.ts";
import { admitVersion, hash, LENDER, observation, PEOPLE, personId, predictiveThresholds, principal, PROJECT, scopeOf, testClock, useRequest as requestFor, usesAs } from "../../../packages/db/tests/model-use-fixture.ts";

const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-1543-model-uses";
mkdirSync(output, { recursive: true });

// The store: one institution, two projects. A transaction works on a copy and keeps it only when it succeeds.
let state = createMemoryStore(), tail = Promise.resolve();
const repository = { kind: "postgres", async close() {}, transaction(_tenant, work) {
  const result = tail.then(async () => { const draft = structuredClone(state), value = await work(draft); state = draft; return value; });
  tail = result.catch(() => {});
  return result;
} };
const OTHER = "second-project", past = new Date(Date.now() - 90 * 86_400_000), scope = scopeOf(LENDER);
const FULL = ["models:read", "models:write", "models:activate", "runs:read", "runs:write", "evidence:read", "evidence:write", "evidence:publish", "results:review"];
state.organizations.push({ id: LENDER, name: "Synthetic lender", slug: "synthetic-lender", createdAt: past });
for (const id of [PROJECT, OTHER]) state.domainProjects.push({ organizationId: LENDER, id, createdAt: past, archivedAt: null });
for (const person of PEOPLE) {
  const userId = personId(LENDER, person), role = { admin: "admin", viewer: "viewer" }[person] ?? "analyst";
  state.users.push({ id: userId, email: `${person}@example.test`, displayName: person, identitySubject: principal(LENDER, person).subject, disabledAt: null, createdAt: past });
  state.memberships.push({ organizationId: LENDER, userId, role, createdAt: past });
  for (const projectId of person === "risk" ? [PROJECT, OTHER] : [PROJECT]) state.projectGrants.push({ organizationId: LENDER, projectId, userId, permissions: person === "viewer" ? ["models:read"] : FULL, revokedAt: null, expiresAt: null, createdAt: past });
}
const LENDING = "Rank synthetic loan applications", PRICING = "Set synthetic loan prices", HOUR = 1, DAY = 24 * HOUR;
const clock = testClock(-10 * 86_400_000), as = person => usesAs(repository, clock, LENDER, person);
const { thresholdSetId } = await as("developer").registerThresholds(scope, predictiveThresholds);
clock.advance(3);
const uses = {}, observe = (name, change) => as("monitor").observe(scope, uses[name], `o-${Math.random().toString(36).slice(2)}`, observation(clock, change));
async function register(name, claim, change = {}, days = 200) {
  const version = await admitVersion(repository, LENDER, name, [LENDING, PRICING]);
  uses[name] = (await as("developer").register(scope, name, requestFor(LENDER, name, thresholdSetId, [LENDING], change))).useId;
  if (!claim) return void await observe(name);
  const { observationId } = await observe(name);
  await as("validator").validate(scope, uses[name], { observationId, evidenceExpiresAt: clock.at((days + 10) * DAY), nextReviewAt: clock.at((days + 10) * DAY), statement: "Synthetic approval" });
  const { releaseId } = await as("admin").scheduleRelease(scope, uses[name], name, { receiptId: version.receiptId, claim, scheduledFor: clock.at(0) });
  await as("admin").release(scope, releaseId);
}
await register("scorecard-1", "Estimated default rate: 2.1%");
await register("scorecard-2", "Estimated default rate: 9.9%", { fallbackUseId: uses["scorecard-1"] });
await register("no-fallback", "Estimated default rate: 7.7%");
await register("near-expiry", "Estimated default rate: 3.3%", {}, 5);
await register("missed-review", "Estimated default rate: 4.4%");
await register("unapproved", null);
state.modelUseEvents.find(row => row.useId === uses["missed-review"] && row.kind === "validated").body.nextReviewAt = new Date(Date.now() - 86_400_000).toISOString();
await observe("no-fallback", { metrics: { "relative-error": "1.4" }, baselineSha256: hash("baseline feed") });
clock.aheadMs = 0;

// The API. `fault` breaks one matching request: "before" loses it, "after" loses only its answer, "down" is a 503.
const subjects = Object.fromEntries(PEOPLE.map(person => [`Bearer gho_${person}`, principal(LENDER, person).subject]));
const app = createApp(repository, LENDER, { mode: "authenticated", identityEnvironment: "dev", audience: "model-uses", verifyIdentity: async request => {
  const sub = subjects[request.headers.get("authorization") ?? ""], iat = Math.floor(Date.now() / 1000);
  return sub ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub, aud: "model-uses", iat, exp: iat + 60 } } : { active: false };
} });
const calls = [];
let fault = null, held = null;
const upstream = createServer(async (request, response) => {
  const call = `${request.method} ${request.url}`, chunks = [];
  calls.push(call);
  for await (const chunk of request) chunks.push(chunk);
  const kind = fault?.match.test(call) ? fault.kind : null;
  if (kind && !fault.always) fault = null;
  if (kind === "before") return request.socket.destroy();
  const answer = kind === "down" ? new Response(JSON.stringify({ error: "model_uses_unavailable" }), { status: 503 })
    : await app.request(request.url, { method: request.method, headers: request.headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
  const text = await answer.text();
  if (kind === "after") return request.socket.destroy();
  if (kind === "hold") await new Promise(resolve => { held = resolve; });
  response.writeHead(answer.status, { "content-type": "application/json" }); response.end(text);
});
upstream.listen(0, "127.0.0.1");
await once(upstream, "listening");
let port = Number(process.env.WEB_TEST_PORT) || 0;
if (!port) {
  const reservation = reservePort().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
}
const base = `http://127.0.0.1:${port}`, route = `${base}/workspace/model-uses`;
const next = spawn(process.execPath, [createRequire(import.meta.url).resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)], {
  cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, GEFI_MODE: "demo", API_INTERNAL_URL: `http://127.0.0.1:${upstream.address().port}`, NEXT_TELEMETRY_DISABLED: "1" },
});
let log = "";
for (const stream of [next.stdout, next.stderr]) stream.on("data", chunk => (log += chunk));
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const report = [];
let page;
try {
  let ready = false;
  for (let i = 0; i < 100 && next.exitCode === null && !ready; i++) { ready = await fetch(route).then(r => r.ok, () => false); if (!ready) await wait(100); }
  assert.ok(ready, log);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  let token = null;
  await context.route(/\/api\/(workspace\/access|control\/)/, r => r.continue({ headers: { ...r.request().headers(), ...(token ? { authorization: `Bearer gho_${token}` } : {}) } }));
  page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on("pageerror", error => errors.push(String(error)));
  const button = name => page.getByRole("button", { name, exact: true });
  const status = page.getByTestId("use-status"), result = page.getByTestId("use-result"), message = page.getByTestId("use-message"), accessLine = page.getByTestId("uses-access");
  const text = () => page.locator("main").innerText();
  const posts = path => calls.filter(call => call.startsWith("POST") && call.endsWith(path)).length;
  const events = (name, kind) => state.modelUseEvents.filter(row => row.useId === uses[name] && row.kind === kind);
  const open = async (name, person) => { token = person; await page.goto(`${route}?project=${PROJECT}&use=${uses[name]}`); await status.waitFor(); };
  // Asking also reads the list and the use again; the next step waits for both.
  const show = async purpose => {
    await page.getByLabel("Purpose", { exact: true }).selectOption(purpose);
    const again = [/model-uses$/, /model-uses\/[0-9a-f-]+$/].map(path => page.waitForResponse(answer => path.test(answer.url())));
    await button("Show result").click(); await result.waitFor(); await Promise.all(again);
    return result.innerText();
  };
  const shot = (name, width) => page.screenshot({ path: `${output}/${name}-${width}.png`, fullPage: true });
  const fits = async label => { const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]); assert.ok(scroll <= client + 1, `${label}: ${scroll}/${client}`); };

  await page.goto(`${route}?project=${PROJECT}`);
  await accessLine.filter({ hasText: "Sign in" }).waitFor();
  assert.equal(calls.filter(call => call.includes("model-uses")).length, 0);
  assert.equal(await page.getByRole("link", { name: "Sign in through your organization" }).last().getAttribute("href"), `/workspace/access/sign-in?${new URLSearchParams({ return: `/workspace/model-uses?project=${PROJECT}` })}`);
  report.push("signed out: no project request, and sign-in returns here");

  // The list, most urgent first, and an empty project.
  token = "risk";
  await page.goto(route);
  await accessLine.filter({ hasText: "2 projects available" }).waitFor();
  assert.equal(calls.filter(call => call.includes("model-uses")).length, 0, "no project chosen, nothing read");
  await page.getByLabel("Authorized project").selectOption(OTHER);
  await page.getByText("No model use is registered in this project yet.").waitFor();
  await page.getByLabel("Authorized project").selectOption(PROJECT);
  const rows = page.getByRole("list", { name: "Model uses" }).getByRole("listitem");
  await rows.first().waitFor();
  assert.deepEqual((await rows.allInnerTexts()).map(row => row.split(" · ")[0]), ["no-fallback", "missed-review", "near-expiry", "unapproved", "scorecard-1", "scorecard-2"]);
  assert.deepEqual(await rows.evaluateAll(list => list.map(row => row.dataset.rank)), ["0", "0", "3", "4", "5", "5"]);
  assert.match(await rows.nth(2).innerText(), /Active\. Its evidence expires on/);
  await shot("list", 1440);
  report.push("list: suspended uses first, then evidence near its end, then uses waiting for validation; an empty project says so");

  // Keyboard only: open an active use and ask for its result.
  await page.getByLabel("Authorized project").focus();
  const active = () => page.evaluate(() => document.activeElement?.textContent ?? "");
  for (let i = 0; i < 12 && !(await active()).startsWith("scorecard-1"); i++) await page.keyboard.press("Tab");
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), "none");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.id === "model-use");
  assert.match(await status.innerText(), /^Active$/);
  for (let i = 0; i < 12 && !(await page.evaluate(() => document.activeElement?.id === "use-purpose")); i++) await page.keyboard.press("Tab");
  await page.keyboard.press("R");
  await page.keyboard.press("Tab"); await page.keyboard.press("Enter");
  await result.waitFor();
  assert.match(await result.innerText(), /Current result of scorecard-1[\s\S]*2\.1%[\s\S]*Estimated by a model\. It is not an observed outcome\./);
  await shot("active", 1440);
  report.push("keyboard: Tab and Enter opened a use, moved to its heading and showed its current result as an estimate");
  await page.getByLabel("Purpose", { exact: true }).selectOption({ label: "Another purpose" });
  assert.equal(await result.count(), 0, "another purpose clears the result");
  await page.getByLabel("What you want to use the result for").fill(PRICING);
  await button("Show result").click();
  await result.filter({ hasText: "Not approved for this purpose" }).waitFor();
  assert.doesNotMatch(await result.innerText(), /%/);
  assert.equal(events("scorecard-1", "out_of_scope").length, 1);

  // A reader without the evidence permission sees the summary, no names or reasons, and only what the register presents.
  await open("scorecard-1", "viewer");
  await page.getByTestId("use-summary-only").waitFor();
  assert.doesNotMatch(await text(), new RegExp(`RESTRICTED|${LENDING}|${personId(LENDER, "owner")}|Synthetic approval`));
  assert.equal(await button("Suspend this use").count() + await button("Object").count(), 0);
  await page.getByLabel("What you want to use the result for").fill(LENDING);
  await button("Show result").click();
  await result.filter({ hasText: "2.1%" }).waitFor();
  await shot("summary-only", 1440);
  report.push("no evidence permission: summary only, no step offered; an unapproved purpose shows nothing and is recorded");

  // Withheld: the page has no trace of the figure, in the result or in the release list.
  await open("no-fallback", "risk");
  assert.match(await page.getByTestId("use-case").innerText(), /Performance is beyond its limit: relative-error was 1\.4 ratio; the limit is at most 0\.9\./);
  assert.match(await show(LENDING), /Withheld\. This use is suspended and has no active fallback\. No result is shown\./);
  assert.doesNotMatch(await text(), /7\.7%/);
  await shot("withheld", 1440);
  await open("missed-review", "risk");
  assert.match(await page.getByTestId("use-case").innerText(), /The review due on .* was missed\./);
  assert.match(await text(), /Next review\s+.*\(overdue\)/);
  report.push("withheld: the cause is in words and the withheld figure is nowhere on the page; a missed review reads as such");

  // Validation: only its named validator is offered it. A refusal keeps the entries.
  await open("unapproved", "risk");
  assert.equal(await button("Approve this use").count(), 0);
  await open("unapproved", "validator");
  const day = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  await button("Approve this use").click();
  await page.getByLabel("Why the evidence is enough").fill("Every limit is met");
  await page.getByLabel("Next review").fill(day(90)); await page.getByLabel("Evidence expires").fill(day(30));
  await button("Record approval").click();
  await message.filter({ hasText: "the next review cannot be later than the day the evidence expires" }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.testid), "use-message");
  assert.equal(await page.getByLabel("Why the evidence is enough").inputValue(), "Every limit is met");
  await shot("refused", 1440);
  await page.getByLabel("Next review").fill(day(20));
  await button("Record approval").click();
  await message.filter({ hasText: "Your approval is recorded." }).waitFor();
  assert.match(await status.innerText(), /^Active$/);
  assert.match(await show(LENDING), /Withheld\. This use is active, but no result has been released/);
  report.push("validation: offered to the named validator only; a refusal names the fix, keeps the entries and takes the focus");

  // Suspension whose answer is lost: the use is read again, found suspended, and nothing is sent twice.
  await open("scorecard-2", "risk");
  assert.match(await show(LENDING), /9\.9%/);
  await button("Suspend this use").click();
  await page.getByLabel("Reason").fill("Input data under review");
  fault = { match: /suspensions$/, kind: "after" };
  await button("Suspend now").click();
  await message.filter({ hasText: "The answer was lost, but the register shows it. The use is suspended." }).waitFor();
  assert.deepEqual([posts("/suspensions"), events("scorecard-2", "suspended").length], [1, 1]);
  assert.equal(await result.count(), 0, "the earlier result is gone");
  assert.match(await page.getByTestId("use-case").innerText(), /A person suspended it: Input data under review/);
  const fallback = await show(LENDING);
  assert.match(fallback, /^Fallback result\. It replaces the result of scorecard-2, which is not shown because this use is suspended\. It comes from another approved use, of scorecard-1\./);
  assert.match(fallback, /2\.1%[\s\S]*Estimated by a model/);
  assert.doesNotMatch(await text(), /9\.9%/);
  await shot("fallback", 1440);
  report.push("suspension: a lost answer was looked up, sent once; the old figure is gone and the fallback names what it replaces");

  // An objection lost on the way out, while the register is also down: nothing can be sent until the use has been read.
  await button("Object").click();
  await page.getByLabel("Your objection").fill("The fallback is too old");
  fault = { match: /dissents$/, kind: "before" };
  await context.route(/model-uses\/[0-9a-f-]+$/, r => r.fulfill({ status: 503, body: "{}" }), { times: 1 });
  await button("Record objection").click();
  await page.getByTestId("problem-unavailable").filter({ hasText: "it may have been recorded" }).waitFor();
  assert.equal(await button("Record objection").count() + await button("Object").count(), 0);
  await button("Read again").click();
  await message.filter({ hasText: "did not show your step when it was read again" }).waitFor();
  assert.equal(await page.getByLabel("Your objection").inputValue(), "The fallback is too old");
  const before = posts("/dissents");
  fault = { match: /dissents$/, kind: "hold" };
  await button("Record objection").evaluate(node => { node.click(); node.click(); node.form.requestSubmit(); });
  while (!held) await wait(20);
  await wait(200);
  assert.equal(posts("/dissents") - before, 1, "a double click sends once");
  assert.ok(await page.getByRole("button", { name: "Sending…" }).isDisabled());
  held(); held = null;
  await message.filter({ hasText: "Your objection is recorded." }).waitFor();
  assert.deepEqual([posts("/dissents") - before, events("scorecard-2", "dissent").length], [1, 1]);
  assert.match(await page.getByRole("list", { name: "History and objections" }).innerText(), /Objection[\s\S]*\(you\)[\s\S]*The fallback is too old/);
  report.push("lost request: no step until the use was read again, entries kept; a double click recorded one objection");

  // Remediation, new evidence, and a separate person. A fault recorded meanwhile makes the register refuse.
  await button("Record a remediation").click();
  await page.getByLabel("What was fixed").fill("Input data checked");
  await button("Record remediation").click();
  await message.filter({ hasText: "Your remediation is recorded." }).waitFor();
  const evidence = async () => { const now = Date.now(); await wait(5); return as("monitor").observe(scope, uses["scorecard-2"], `n-${now}`, { ...observation(clock), window: { from: new Date(now - 3_600_000).toISOString(), to: new Date(now).toISOString() } }); };
  await wait(5); await evidence();
  await open("scorecard-2", "validator");
  assert.equal(await button("Reinstate this use").count(), 0, "the first validator is not offered it");
  await open("scorecard-2", "second");
  await button("Reinstate this use").click();
  await page.getByLabel("Why it can be relied on again").fill("Checked independently");
  await page.getByLabel("Next review").fill(day(20)); await page.getByLabel("Evidence expires").fill(day(30));
  await as("risk").suspend(scope, uses["scorecard-2"], { reason: "A second fault" });
  await button("Reinstate now").click();
  await message.filter({ hasText: "No remediation has been recorded since the last fault. Record one first." }).waitFor();
  await page.getByText("A person suspended it: A second fault").first().waitFor();
  await as("risk").remediate(scope, uses["scorecard-2"], { statement: "Second fault fixed", sourceBaselines: [] });
  await wait(5); await evidence();
  await button("Read this use again").click();
  await page.getByLabel("Why it can be relied on again").waitFor();
  assert.equal(await page.getByLabel("Why it can be relied on again").inputValue(), "Checked independently");
  await shot("reinstate", 1440);
  await button("Reinstate now").click();
  await message.filter({ hasText: "The use is reinstated." }).waitFor();
  assert.match(await status.innerText(), /^Active$/);
  assert.match(await show(LENDING), /Current result[\s\S]*9\.9%[\s\S]*One objection is recorded against this use/);
  report.push("reinstatement: offered only to a separate person after new evidence; a fault recorded meanwhile was refused in words");

  // A permission the page cannot see is refused by the register. The use stays readable.
  const grant = change => repository.transaction(LENDER, async store => { Object.assign(store.projectGrants.find(row => row.userId === personId(LENDER, "risk") && row.projectId === PROJECT), change); });
  await open("scorecard-1", "risk");
  await button("Suspend this use").click(); await page.getByLabel("Reason").fill("No permission");
  await grant({ permissions: ["models:read", "evidence:read"] });
  await button("Suspend now").click();
  await message.filter({ hasText: "Your access does not cover this step, so nothing was recorded." }).waitFor();
  assert.match(await status.innerText(), /^Active$/);
  await grant({ permissions: FULL });

  // Narrow screens.
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await open("no-fallback", "risk"); await show(LENDING); await button("Record a remediation").click(); await fits(`${width}px suspended`); await shot("suspended", width);
    await open("scorecard-2", "second"); await show(LENDING); await fits(`${width}px active`); await shot("active", width);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  report.push("390 and 320 px: no sideways scrolling with a form and a result open");

  // Every way to lose the project clears everything read from it.
  const empty = async label => { await page.waitForFunction(() => !/scorecard|no-fallback|2\.1%|loan applications/.test(document.querySelector("main").innerText), null, { timeout: 5000 }).catch(() => assert.fail(`${label}: something is still shown`)); assert.equal(await status.count() + await result.count(), 0, label); };
  const full = async () => { await open("scorecard-1", "risk"); await show(LENDING); };
  await full();
  fault = { match: /presentations$/, kind: "hold" };
  await button("Show result").click();
  while (!held) await wait(20);
  await page.getByLabel("Authorized project").selectOption(OTHER);
  await page.getByText("No model use is registered in this project yet.").waitFor();
  held(); held = null; await wait(300);
  await empty("project switch with a late answer");
  assert.equal(new URL(page.url()).search, `?project=${OTHER}`);
  await page.getByLabel("Authorized project").selectOption(PROJECT);
  await rows.first().waitFor();
  fault = { match: new RegExp(`${OTHER}/model-uses$`), kind: "hold" };
  await page.getByLabel("Authorized project").selectOption(OTHER);
  while (!held) await wait(20);
  await empty("another project, before it answers");
  held(); held = null;
  await page.getByText("No model use is registered in this project yet.").waitFor();
  fault = { match: new RegExp(`${PROJECT}/model-uses$`), kind: "hold" };
  await page.getByLabel("Authorized project").selectOption(PROJECT);
  while (!held) await wait(20);
  await empty("back to the project, before it answers");
  held(); held = null; await rows.first().waitFor();
  await full();
  await grant({ revokedAt: new Date() });
  await button("Read this use again").click(); await page.getByTestId("problem-denied").waitFor(); await empty("removed grant");
  await grant({ revokedAt: null });
  await full();
  token = "expired";
  await button("Object").click(); await page.getByLabel("Your objection").fill("x"); await button("Record objection").click();
  await accessLine.filter({ hasText: "Sign in" }).waitFor(); await empty("expired session");
  await full();
  await context.setOffline(true);
  await accessLine.filter({ hasText: "You are offline" }).waitFor(); await empty("offline");
  await context.setOffline(false); await status.waitFor();
  await full();
  fault = { match: { test: call => call.startsWith("GET ") && call.includes("model-uses") }, kind: "down", always: true };
  await button("Read this use again").click(); await page.getByTestId("problem-unavailable").first().waitFor(); await empty("API unavailable");
  fault = null;
  await button("Read again").first().click(); await status.waitFor();
  await page.goto(`${route}?project=not-mine&use=${uses["scorecard-1"]}`); await page.getByTestId("problem-denied").waitFor(); await empty("no access");
  report.push("a project switch with a late answer, a removed grant, an expired session, a lost connection, a failing API and no access each show nothing");
  assert.deepEqual(errors, []);
  console.log(report.map(line => `ok - ${line}`).join("\n"));
} catch (error) {
  await page?.screenshot({ path: `${output}/failure.png`, fullPage: true }).catch(() => {});
  console.error(report.map(line => `ok - ${line}`).join("\n"));
  throw error;
} finally {
  await browser.close();
  next.kill(); upstream.closeAllConnections(); upstream.close();
}
