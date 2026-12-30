// #1549 browser check of /workspace/backtests through the production web proxy (`next start` after `next build`) and a
// synthetic owner API. Previews, runs and comparisons are calculated by the real evaluation/backtest_run.py; approval and
// attempts are kept in memory here, and are tested on PostgreSQL by scripts/test-backtest-studies.sh.
//   CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium node scripts/project-backtests-browser-check.mjs
// Covers: configure, preview, save, approval by someone else, run, reload while running, a lost answer, an interrupted and
// a blocked run, a 2 by 2 comparison that reverses, reopening from a link, download, keyboard, lost access and 320 px.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { createServer as reservePort } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-1549-backtests";
mkdirSync(output, { recursive: true });
const platform = fileURLToPath(new URL("../../..", import.meta.url));
const sha = value => createHash("sha256").update(value).digest("hex");
const sorted = value => Array.isArray(value) ? value.map(sorted) : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value;
const digest = value => sha(JSON.stringify(sorted(value)));
/** The real calculation. A refusal comes back with the model's own code. */
function python(request) {
  const code = "import json,sys,backtest_run as b\ntry: print(json.dumps({'output': b.main(json.load(sys.stdin))}))\nexcept b.REFUSALS as e: print(json.dumps({'reason': e.code}))";
  const done = spawnSync("python3", ["-B", "-c", code], { input: JSON.stringify(request), encoding: "utf8", env: { ...process.env, PYTHONPATH: `${platform}/evaluation:${platform}/services/quant-engine` } });
  assert.equal(done.status, 0, done.stderr);
  return JSON.parse(done.stdout);
}

const ORG = "10000000-0000-4000-8000-000000000001";
const users = { "Bearer author": "20000000-0000-4000-8000-000000000001", "Bearer reviewer": "20000000-0000-4000-8000-000000000002" };
const studies = new Map(), runs = new Map(), calls = [];
let grants = ["alpha", "beta"], hold = null, lose = false, freeze = false, delay = false;
const time = () => new Date().toISOString();
const approval = (study, version) => {
  const { material } = study.versions[version - 1], last = study.reviews.filter(row => study.versions[row.version - 1].material === material).at(-1);
  return last ? { status: last.decision, onVersion: last.version, reviewerId: last.reviewerId, reason: last.reason } : { status: "draft" };
};
const attempt = run => { const { input: _, ...row } = run; return { ...row, approvalNow: approval(studies.get(run.definitionId), run.version).status }; };
const refused = (code, status = 400) => [status, status === 400 ? { error: "input_refused", detail: { code } } : { error: code }];

async function backtests(method, path, body, user, key) {
  let match;
  if (method === "GET" && path === "") return [200, { studies: [...studies].map(([definitionId, study]) => { const row = study.versions.at(-1); return { definitionId, version: row.version, name: row.name, createdAt: row.createdAt, approval: approval(study, row.version).status }; }) }];
  if (path === "/previews") { const done = python({ operation: "preview", input: body }); return done.output ? [200, done.output] : refused(done.reason); }
  if (path === "/comparisons") {
    const done = python({ operation: "compare", runs: body.runs.map(run => ({ key: run, output: runs.get(run).at(-1).result })) });
    return done.output ? [200, { comparison: done.output, runs: body.runs.map(run => ({ key: run, approvalNow: attempt(runs.get(run).at(-1)).approvalNow })) }] : [409, { error: "comparison_refused", detail: { code: done.reason } }];
  }
  if ((match = /^\/runs\/([^/]+)$/.exec(path))) return runs.has(match[1]) ? [200, { attempts: runs.get(match[1]).map(attempt) }] : [404, { error: "not_found" }];
  match = /^\/studies\/([^/]+)\/versions(?:\/(\d+)(\/reviews|\/runs)?)?$/.exec(path);
  const [, id, number, action] = match, study = studies.get(id) ?? { versions: [], reviews: [] }, version = Number(number);
  if (!number) {
    if ((study.versions.at(-1)?.version ?? null) !== body.headVersion) return refused("version_conflict", 409);
    const done = python({ operation: "preview", input: body.input });
    if (!done.output) return refused(done.reason);
    study.versions.push({ version: study.versions.length + 1, name: body.name, input: body.input, material: digest([body.name, body.input]), editorId: user, changeReason: body.changeReason, createdAt: time() });
    studies.set(id, study);
    return [201, { version: study.versions.length }];
  }
  const row = study.versions[version - 1];
  if (!row) return [404, { error: "not_found" }];
  if (action === "/reviews") {
    if (body.decision === "approved" && row.editorId === user) return refused("independent_reviewer_required", 409);
    study.reviews.push({ version, decision: body.decision, reason: body.reason, reviewerId: user, createdAt: time() });
    return [201, { version, reviewed: true }];
  }
  if (action === "/runs") {
    if (approval(study, version).status !== "approved") return refused("definition_not_approved", 409);
    if (runs.has(key)) return runs.get(key).at(-1).status === "running" ? refused("run_in_progress", 409) : [201, attempt(runs.get(key).at(-1))];
    const inputSha256 = digest(row.input), request = { modelVersion: "backtest-run-1.0.0", input: row.input, inputSha256, projectId: "alpha", definitionId: id, version, materialSha256: row.material, approvedOnVersion: version, reviewerId: "r" };
    const run = { requestKey: key, definitionId: id, version, attempt: 1, status: "running", reason: null, startedAt: time(), finishedAt: null, inputSha256, resultSha256: null, producerSha256: "a".repeat(64), environmentSha256: "b".repeat(64), result: null };
    runs.set(key, [run]);
    const finish = () => { const done = python({ operation: "run", request, changes: {} }); Object.assign(run, { status: "succeeded", result: done.output, resultSha256: digest(done.output), finishedAt: time() }); };
    if (freeze) { hold = finish; while (delay) await wait(20); return null; }
    finish();
    return lose ? null : [201, attempt(run)];
  }
  const all = study.versions.map(({ version: n, editorId, changeReason, createdAt, material }) => ({ version: n, editorId, changeReason, createdAt, materialSha256: material, approval: approval(study, n).status }));
  return [200, { definitionId: id, version, name: row.name, editorId: row.editorId, changeReason: row.changeReason, inputSha256: digest(row.input), input: row.input, approval: approval(study, version), versions: all, reviews: study.reviews,
    runs: [...runs.values()].flat().filter(run => run.definitionId === id).map(run => ({ requestKey: run.requestKey, version: run.version, attempt: run.attempt, startedAt: run.startedAt, status: run.status, reason: run.reason })).reverse() }];
}
const upstream = createServer(async (request, response) => {
  const json = (status, body) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(body)); };
  const user = users[request.headers.authorization], chunks = [];
  calls.push(`${request.method} ${request.url}`);
  for await (const chunk of request) chunks.push(chunk);
  if (!user) return json(401, { error: "unauthorized" });
  if (request.url === "/v1/auth/me") return json(200, { organizationId: ORG, userId: user, roles: ["analyst"] });
  if (request.url === "/v1/projects") return json(200, { organizationId: ORG, projectIds: grants });
  const match = /^\/v1\/projects\/([^/]+)\/backtests(.*)$/.exec(request.url);
  if (!match) return json(500, { error: "unexpected_path" });
  if (!grants.includes(match[1])) return json(403, { error: "permission_denied" });
  if (match[1] === "beta") return json(200, { studies: [] });
  const answer = await backtests(request.method, match[2], chunks.length ? JSON.parse(Buffer.concat(chunks)) : undefined, user, request.headers["idempotency-key"]);
  if (answer) json(...answer); else request.socket.destroy(); // the answer is lost on the way back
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
const base = `http://127.0.0.1:${port}`, route = `${base}/workspace/backtests`;
const next = spawn(process.execPath, [createRequire(import.meta.url).resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)], {
  cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, GEFI_MODE: "demo", API_INTERNAL_URL: `http://127.0.0.1:${upstream.address().port}`, NEXT_TELEMETRY_DISABLED: "1" },
});
let log = "";
for (const stream of [next.stdout, next.stderr]) stream.on("data", chunk => (log += chunk));
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const report = [];
try {
  let ready = false;
  for (let i = 0; i < 100 && next.exitCode === null && !ready; i++) { ready = await fetch(route).then(r => r.ok, () => false); if (!ready) await wait(100); }
  assert.ok(ready, log);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  let token = null;
  await context.route(/\/api\/(workspace\/access|control\/)/, r => r.continue({ headers: { ...r.request().headers(), ...(token ? { authorization: `Bearer ${token}` } : {}) } }));
  const page = await context.newPage(), errors = [];
  page.on("pageerror", error => errors.push(String(error)));
  const button = name => page.getByRole("button", { name, exact: true });
  const approvalLine = page.getByTestId("backtest-approval"), runLine = page.getByTestId("backtest-run-status");
  const fits = async label => { const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]); assert.ok(scroll <= client + 1, `${label}: ${scroll}/${client}`); };
  const param = name => new URL(page.url()).searchParams.get(name);

  await page.goto(`${route}?project=alpha`);
  await page.getByTestId("backtest-access").filter({ hasText: "Sign in" }).waitFor();
  assert.equal(calls.filter(call => call.includes("backtests")).length, 0);
  assert.equal(await page.getByRole("link", { name: "Sign in through your organization" }).last().getAttribute("href"), `/workspace/access/sign-in?${new URLSearchParams({ return: "/workspace/backtests?project=alpha" })}`);
  report.push("signed out: no project request, and sign-in returns here");

  // Configure, see exclusions without a result, and save.
  token = "author";
  await page.goto(route);
  await page.getByLabel("Authorized project").selectOption("alpha");
  await page.getByText("No backtests yet.").waitFor();
  await button("New study").click();
  await page.getByLabel("Study ID").fill("steady-momentum");
  await page.getByLabel("Name", { exact: true }).fill("Momentum on long swings");
  assert.ok(await button("Save version").isDisabled(), "a version is previewed before it is saved");
  await page.getByLabel("Fee", { exact: true }).fill("0"); await page.getByLabel("Half spread").fill("0"); await page.getByLabel("Impact at 100% of volume").fill("0");
  await button("Preview exclusions and spend").click();
  await page.getByTestId("problem-refused").filter({ hasText: "A free backtest is not accepted" }).waitFor();
  assert.equal(await page.getByLabel("Study ID").inputValue(), "steady-momentum");
  await page.getByLabel("Fee", { exact: true }).fill("1"); await page.getByLabel("Half spread").fill("2"); await page.getByLabel("Impact at 100% of volume").fill("10");
  await button("Preview exclusions and spend").click();
  const preview = page.getByTestId("backtest-preview");
  await preview.filter({ hasText: "60 of at most 100" }).waitFor();
  assert.match(await preview.innerText(), /61 from 121 prices[\s\S]*Excluded decisions \(2\)/);
  assert.match(await preview.innerText(), /Possibly: at most 29 blocks of trades, and 20 are needed/);
  assert.doesNotMatch(await preview.innerText(), /net result|569/i);
  assert.ok(await button("New study").isDisabled(), "a second click cannot wipe the draft");
  await page.screenshot({ path: `${output}/form-1440.png`, fullPage: true });
  await page.getByLabel("Units per trade").fill("11");
  await preview.waitFor({ state: "detached" });
  await page.getByLabel("Units per trade").fill("10");
  await button("Preview exclusions and spend").click(); await preview.waitFor();
  await button("Save version").click();
  await approvalLine.filter({ hasText: "Awaiting review" }).waitFor();
  assert.deepEqual([param("study"), param("version")], ["steady-momentum", "1"]);
  assert.ok(await button("Run approved version").isDisabled());
  assert.equal(await button("Approve").count(), 0, "the author is not offered approval");
  assert.equal(runs.size, 0);
  report.push("configure: refusal keeps entries; preview shows exclusions and no result; an edit clears it; saved version waits for review");

  // Someone else approves it.
  const approve = async () => {
    token = "reviewer"; await page.reload(); await approvalLine.waitFor();
    await page.getByLabel("Reason for the decision").fill("Costs and cut-off checked");
    if (!runs.size) {
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await page.getByTestId("backtest-access").filter({ hasText: "available to you" }).waitFor(); await approvalLine.waitFor();
      assert.equal(await page.getByLabel("Reason for the decision").inputValue(), "Costs and cut-off checked");
    }
    await button("Approve").click(); await approvalLine.filter({ hasText: "Approved: Costs and cut-off checked" }).waitFor();
    token = "author"; await page.reload(); await approvalLine.filter({ hasText: "Approved" }).waitFor();
  };
  await approve();

  // The answer to the run is lost while it is still calculating: the page finds it by its key, also after a reload.
  freeze = true;
  // The tab is hidden before any answer, so the address has no key yet. Clicking again asks for the same run.
  const leave = state => page.evaluate(now => { Object.defineProperty(document, "visibilityState", { value: now, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }, state);
  delay = true;
  await button("Run approved version").click();
  while (!runs.size) await wait(20);
  await leave("hidden"); await leave("visible");
  await approvalLine.waitFor();
  assert.equal(param("run"), null);
  delay = false;
  await button("Run approved version").click();
  await runLine.filter({ hasText: "Running" }).waitFor();
  const first = param("run");
  assert.deepEqual([...runs.keys()], [first], "a hidden tab and a second click started no second run");
  await page.reload();
  await runLine.filter({ hasText: "Running" }).waitFor();
  hold(); freeze = false;
  await runLine.filter({ hasText: "Completed" }).waitFor();
  assert.equal(calls.filter(call => call.startsWith("POST") && call.endsWith("/runs")).length, 2, "the reload asked for no run");
  await page.getByRole("list", { name: "Runs of this study" }).filter({ hasText: "Completed" }).waitFor();
  const section = page.getByRole("region", { name: /^Run of/ });
  assert.match(await section.innerText(), /569\.53 USD[\s\S]*5\.34 to 13\.62 USD \(95%\)[\s\S]*no evidence of future profit/);
  assert.equal(await section.getByRole("table", { name: "Decisions" }).locator("tbody tr").count(), 61);
  await page.screenshot({ path: `${output}/run-1440.png`, fullPage: true });
  const [download] = await Promise.all([page.waitForEvent("download"), button("Download this run (JSON)").click()]);
  const file = JSON.parse(readFileSync(await download.path(), "utf8"));
  assert.equal(download.suggestedFilename(), `${first}.json`);
  assert.deepEqual([file.requestKey, file.result], [first, runs.get(first)[0].result]);
  report.push("run: lost answer and reload while running found the same run; result, 61 decisions and download match the stored run");

  // An interrupted and a blocked attempt read as such, with no figures.
  for (const [key, status, reason, text] of [["bt-cut", "abandoned", null, "Interrupted"], ["bt-bad", "failed", "producer_failed", "Blocked"]]) {
    runs.set(key, [{ ...runs.get(first)[0], requestKey: key, status, reason, result: null, resultSha256: null, finishedAt: null }]);
    await page.goto(`${route}?project=alpha&run=${key}`);
    await runLine.filter({ hasText: text }).waitFor();
    assert.doesNotMatch(await page.locator("main").innerText(), /Net result/);
    runs.delete(key);
  }
  report.push("interrupted and blocked attempts say so and show no result");

  // Three more studies make a 2 by 2 comparison.
  const keys = [first];
  for (const [id, feed, rule, fast, slow] of [["steady-breakout", "Use long swings", "Channel breakout", "1", "6"], ["delayed-momentum", "Use short cycle", "Time-series momentum", "1", "2"], ["delayed-breakout", "Use short cycle", "Channel breakout", "1", "6"]]) {
    await page.goto(`${route}?project=alpha`);
    await button("New study").click();
    await page.getByLabel("Study ID").fill(id); await page.getByLabel("Name", { exact: true }).fill(id);
    await button(feed).click(); await page.getByLabel("Rule").selectOption({ label: rule });
    await page.getByLabel("Fast window (bars)").fill(fast); await page.getByLabel("Slow window (bars)").fill(slow);
    await button("Preview exclusions and spend").click(); await preview.waitFor();
    await button("Save version").click(); await approvalLine.waitFor();
    await approve();
    await button("Run approved version").click(); await runLine.filter({ hasText: "Completed" }).waitFor();
    keys.push(param("run"));
  }
  await page.goto(`${route}?project=alpha&run=${keys[0]}`);
  await button("Add to comparison").click();
  await page.getByText("Add one more run.").waitFor();
  await page.goto(`${route}?project=alpha&compare=${keys.join(",")}`);
  const compared = page.getByTestId("backtest-compared");
  await compared.filter({ hasText: "The order reverses between feeds" }).waitFor();
  const cells = await compared.getByRole("table", { name: "Net result by feed" }).locator("tbody tr").allInnerTexts();
  assert.match(cells[0], /steady[\s\S]*569\.53 USD[\s\S]*359\.07 USD[\s\S]*−210\.45 USD[\s\S]*−5\.51 to −1\.62 USD \(95%\)[\s\S]*Time-series momentum 1\/2/);
  assert.match(cells[1], /delayed[\s\S]*Channel breakout 1\/6/);
  assert.doesNotMatch(await compared.innerText(), /average result|overall winner|total/i);
  await page.screenshot({ path: `${output}/compare-1440.png`, fullPage: true });
  await compared.getByRole("link", { name: "steady", exact: true }).click();
  await page.getByRole("region", { name: "Largest differences on steady" }).getByRole("link").first().click();
  await runLine.filter({ hasText: "Completed" }).waitFor();
  assert.equal(param("run"), keys[0]);
  await page.waitForFunction(slot => document.activeElement?.tagName === "TR" && document.activeElement.textContent.includes(slot), param("slot"));
  report.push("comparison: 2 by 2 reversal shown with no pooled figure; a difference opens the exact decision in its run");

  // A comparison of unlike runs is refused in words.
  await page.goto(`${route}?project=alpha&compare=${keys[0]},${keys[3]}`);
  await page.getByTestId("problem-refused").waitFor();

  // A changed cost is a new version that needs its own approval; a conflicting save keeps the entries.
  await page.goto(`${route}?project=alpha&study=steady-momentum&version=1`);
  await button("Edit as a new version").click();
  await page.getByLabel("Fee", { exact: true }).fill("9"); await page.getByLabel("Reason for this version").fill("Higher fee");
  await button("Preview exclusions and spend").click(); await preview.waitFor();
  const stored = studies.get("steady-momentum"); stored.versions.push({ ...stored.versions[0], version: 2, name: "Renamed", material: "c".repeat(64), editorId: users["Bearer reviewer"] });
  await button("Save version").click();
  await page.getByTestId("problem-refused").filter({ hasText: "Someone saved a newer version" }).waitFor();
  assert.equal(await page.getByLabel("Fee", { exact: true }).inputValue(), "9");
  assert.equal(stored.versions.length, 2);
  await button("Keep my entries after the newest version").click();
  await page.getByRole("heading", { name: "Edit steady-momentum from version 1, to follow version 2" }).waitFor();
  assert.equal(await page.getByLabel("Fee", { exact: true }).inputValue(), "9");
  await button("Save version").click();
  await approvalLine.filter({ hasText: "Awaiting review" }).waitFor();
  assert.deepEqual([param("version"), stored.versions[2].input.plan.costs.feeBps], ["3", "9"]);
  assert.ok(await button("Run approved version").isDisabled());
  report.push("a changed fee needs a new approval; a conflicting save kept the entries and could follow the newer version");

  // A withdrawn approval: the saved result stays readable and says so; a run is refused.
  stored.reviews.push({ version: 1, decision: "withdrawn", reason: "Feed was replaced", reviewerId: "r", createdAt: time() });
  await page.goto(`${route}?project=alpha&study=steady-momentum&version=1&run=${first}`);
  await approvalLine.filter({ hasText: "Approval withdrawn: Feed was replaced" }).waitFor();
  await page.getByText("This version is no longer approved").waitFor();
  assert.ok(await button("Run approved version").isDisabled());

  // Keyboard: open a study from the list with Enter.
  await page.goto(`${route}?project=alpha`);
  await page.getByRole("list", { name: "Saved studies" }).getByRole("link").first().waitFor();
  await page.getByLabel("Authorized project").focus();
  for (let i = 0; i < 3 && !(await page.evaluate(() => document.activeElement?.tagName === "A")); i++) await page.keyboard.press("Tab");
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), "none");
  await page.keyboard.press("Enter");
  await approvalLine.waitFor();
  report.push("keyboard: Tab reached a study with a visible outline and Enter opened it");

  // Narrow screens.
  const all = `${route}?project=alpha&study=steady-breakout&version=1&run=${keys[1]}&compare=${keys.join(",")}`;
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(all); await compared.waitFor(); await runLine.filter({ hasText: "Completed" }).waitFor(); await fits(`${width}px results`);
    await page.screenshot({ path: `${output}/all-${width}.png`, fullPage: true });
    await button("New study").click(); await fits(`${width}px form`);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Lost access, an expired session and a lost connection each clear everything that was read.
  const empty = async label => { await page.waitForFunction(() => !/569\.53|359\.07|steady-breakout/.test(document.querySelector("main").innerText)); assert.equal(await runLine.count() + await approvalLine.count() + await compared.count(), 0, label); };
  await page.goto(all); await compared.waitFor();
  grants = ["beta"];
  await button("Check access again").click(); await page.getByTestId("problem-denied").waitFor(); await empty("removed grant");
  grants = ["alpha", "beta"];
  await button("Check access again").click(); await compared.waitFor();
  token = "expired";
  await button("Run approved version").click(); await page.getByTestId("backtest-access").filter({ hasText: "Sign in" }).waitFor(); await empty("expired session");
  token = "author";
  await page.goto(all); await compared.waitFor();
  await context.setOffline(true);
  await page.getByTestId("backtest-access").filter({ hasText: "You are offline" }).waitFor(); await empty("offline");
  await context.setOffline(false); await compared.waitFor();
  await page.getByLabel("Authorized project").selectOption("beta");
  await page.getByText("No backtests yet.").waitFor(); await empty("other project");
  assert.equal(new URL(page.url()).search, "?project=beta");
  report.push("a removed grant, an expired session, a lost connection and another project each clear every result");
  assert.deepEqual(errors, []);
  console.log(report.map(line => `ok - ${line}`).join("\n"));
} finally {
  await browser.close();
  next.kill(); upstream.closeAllConnections(); upstream.close();
}
