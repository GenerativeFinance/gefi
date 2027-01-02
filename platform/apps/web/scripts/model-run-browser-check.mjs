// #1542: the contract-driven model run screen against the real API, PostgreSQL and the pinned Python models.
// Run with tsx after `next build`. It needs an empty database whose name ends in _test, and Python 3.11 or later:
//   GEFI_MODEL_RUN_DATABASE_URL=postgres://…/x_test GEFI_MODEL_RUN_PYTHON=/usr/bin/python3.11 CHROMIUM_EXECUTABLE_PATH=… \
//     pnpm test:model-run-browser
// All inputs are the recorded synthetic studies. The identity is a bearer token that the check adds to each request.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";

const database = process.env.GEFI_MODEL_RUN_DATABASE_URL, python = process.env.GEFI_MODEL_RUN_PYTHON;
assert.ok(database && new URL(database).pathname.endsWith("_test") && python, "set an empty *_test database and the Python to use");
const evidence = process.env.WEB_TEST_EVIDENCE;
if (evidence) mkdirSync(evidence, { recursive: true });
const root = fileURLToPath(new URL("../../../", import.meta.url));
const load = path => import(pathToFileURL(join(root, path)).href);
const fromDb = createRequire(join(root, "packages/db/package.json"));
const postgres = fromDb("postgres"), { drizzle } = fromDb("drizzle-orm/postgres-js"), { migrate } = fromDb("drizzle-orm/postgres-js/migrator");
const { postgresRepository } = await load("packages/db/src/repository.ts");
const { createApp } = await load("apps/api/src/index.ts");
const { valuationOptionsFromEnvironment } = await load("apps/api/src/valuation-producer.ts");
const { admissionBundleOptionsFromEnvironment } = await load("apps/api/src/admission-bundle-runtime.ts");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const text = path => readFile(join(root, path));

const org = randomUUID(), user = randomUUID(), model = randomUUID(), subject = "github|15421", authorization = "Bearer gho_modelRunBrowser";
const sql = postgres(database, { onnotice: () => {} }), repo = postgresRepository(database);
const VERSIONS = [
  { id: "project-finance-1_0_0", experiment: "GF-M42", study: "project-finance-2026-12-04" },
  { id: "renewable-1_1_0", experiment: "GF-M44", declaration: "renewable-1.1.0" },
  { id: "growth-equity-1_0_0", experiment: "GF-M29", study: "growth-equity-2026-12-04" },
];
// Each of these runs once through the form: its published example, or the first computed case of its study when it has none.
const EXAMPLES = [
  { id: "merger-1_0_0", experiment: "GF-M21", declaration: "merger-1.0.0" },
  { id: "mbo-1_1_0", experiment: "GF-M24", declaration: "mbo-1.1.0" },
  { id: "accretion-dilution-1_0_0", experiment: "GF-M22", declaration: "accretion-dilution-1.0.0" },
  { id: "lbo-1_0_0", experiment: "GF-M23", declaration: "lbo-1.0.0" },
  { id: "purchase-allocation-1_0_0", experiment: "GF-M28", declaration: "purchase-allocation-1.0.0" },
  { id: "waterfall-1_0_0", experiment: "GF-M35", declaration: "waterfall-1.0.0" },
  { id: "vc-portfolio-1_0_0", experiment: "GF-M33", declaration: "vc-portfolio-1.0.0" },
  { id: "cap-table-1_0_0", experiment: "GF-M34", declaration: "cap-table-1.0.0" },
  { id: "follow-on-1_0_0", experiment: "GF-M37", declaration: "follow-on-1.0.0" },
  { id: "capital-budgeting-1_0_1", experiment: "GF-M41", declaration: "capital-budgeting-1.0.1" },
  { id: "fund-performance-1_0_1", experiment: "GF-M40", declaration: "fund-performance-1.0.1" },
  { id: "portfolio-optimiser-1_0_0", experiment: "GF-M02", declaration: "portfolio-optimiser-1.0.0" },
  { id: "liquidity-stress-1_0_0", experiment: "GF-M07", declaration: "liquidity-stress-1.0.0" },
  { id: "risk-parity-1_0_1", experiment: "GF-M70", declaration: "risk-parity-1.0.1" },
  { id: "conversion-1_0_0", experiment: "GF-M36", declaration: "conversion-1.0.0" },
  { id: "working-capital-1_0_0", experiment: "GF-M49", declaration: "working-capital-accounting-1.0.0" },
  { id: "fixed-income-arb-1_0_1", experiment: "GF-M60", declaration: "fixed-income-arb-1.0.1" },
  { id: "strategy-joint-lots-1_0_0", experiment: "GF-M75", declaration: "strategy-joint-lots-1.0.0" },
  { id: "paper-book-execution-1_0_0", experiment: "GF-M73", declaration: "paper-book-execution-1.0.0" },
  { id: "pairs-financing-ledger-1_1_0", experiment: "GF-M58", declaration: "pairs-financing-ledger-1.1.0" },
  { id: "stat-arb-causal-1_0_0", experiment: "GF-M57", declaration: "stat-arb-causal-1.0.0", rounded: true },
  { id: "securitization-1_2_0", experiment: "GF-M50", declaration: "securitization-1.2.0" },
  { id: "recapitalization-1_0_0", experiment: "GF-M27", study: "recapitalization-2026-12-04" },
  { id: "mortgage-hazard-1_1_0", experiment: "GF-M08", declaration: "mortgage-hazard-1.1.0" },
  { id: "yield-curve-forecast-1_0_0", experiment: "GF-M04", declaration: "yield-curve-forecast-1.0.0" },
  { id: "breakout-1_1_0", experiment: "GF-M53", declaration: "breakout-1.1.0" },
  { id: "macro-signal-1_2_0", experiment: "GF-M55", declaration: "macro-signal-1.2.0" },
  { id: "payment-router-1_0_0", experiment: "GF-M14", declaration: "payment-router-1.0.0" },
  { id: "vendor-risk-1_2_0", experiment: "GF-M09", declaration: "vendor-risk-1.2.0" },
  { id: "trade-doc-recon-1_2_0", experiment: "GF-M13", declaration: "trade-doc-recon-1.2.0" },
  { id: "filing-sentiment-1_1_0", experiment: "GF-M03", declaration: "filing-sentiment-1.1.0" },
  { id: "commodity-flow-interface-1_1_0", experiment: "GF-M05", declaration: "commodity-flow-interface-1.1.0" },
  { id: "reversal-detector-1_2_0", experiment: "GF-M54", declaration: "reversal-detector-1.2.0" },
  { id: "cross-sectional-reversion-1_2_0", experiment: "GF-M52", declaration: "cross-sectional-reversion-1.2.0" },
  { id: "multifactor-ranking-1_2_0", experiment: "GF-M67", declaration: "multifactor-ranking-1.2.0" },
  { id: "value-low-vol-1_2_0", experiment: "GF-M69", declaration: "value-low-vol-1.2.0" },
  { id: "credit-memo-facts-1_1_0", experiment: "GF-M77", declaration: "credit-memo-facts-1.1.0" },
  { id: "l2-replay-exact-clock-1_0_0", experiment: "GF-M66", declaration: "l2-replay-exact-clock-1.0.0" },
  { id: "esg-materiality-1_2_0", experiment: "GF-M18", declaration: "esg-materiality-1.2.0" },
  { id: "regulatory-change-1_2_0", experiment: "GF-M17", declaration: "regulatory-change-1.2.0" },
  { id: "monte-carlo-1_1_0", experiment: "GF-M88", declaration: "monte-carlo-1.1.0" },
  { id: "reserving-1_1_0", experiment: "GF-M92", declaration: "reserving-1.1.0" },
  { id: "calendar-spread-1_3_0", experiment: "GF-M63", declaration: "calendar-spread-1.3.0" },
  { id: "fx-triangular-cycle-1_1_0", experiment: "GF-M62", declaration: "fx-triangular-cycle-1.1.0" },
  { id: "merger-arbitrage-spread-1_0_0", experiment: "GF-M61", declaration: "merger-arbitrage-spread-1.0.0" },
  { id: "avellaneda-stoikov-replay-1_0_0", experiment: "GF-M65", declaration: "avellaneda-stoikov-replay-1.0.0" },
  { id: "deposit-behavior-1_0_0", experiment: "GF-M83", study: "deposit-behavior-2026-12-04" },
  { id: "depeg-monitor-1_0_0", experiment: "GF-M86", declaration: "depeg-monitor-1.0.0" },
  { id: "quote-iv-black76-1_0_0", experiment: "GF-M89", declaration: "quote-iv-black76-1.0.0", rounded: true },
  { id: "lp-treasury-1_0_0", experiment: "GF-M90", study: "treasury-2026-12-03" },
];
/** Numbers to 11 decimals and no digest of them: the last digits of GF-M89 differ between computers, and those of GF-M57 between Python 3.11 and 3.12. */
const near = value => JSON.parse(JSON.stringify(value, (key, item) => key === "artifactSha256" ? undefined : typeof item === "number" ? Math.round(item * 1e11) / 1e11 : item));
/** Lists of groups that are pasted from a spreadsheet: note classes, and the loans that a new capital structure repays (#2311). */
const ROWS = {
  "securitization-1_2_0": { path: "tranches", name: "tranches", title: "Tranches", heads: { id: "Class", priority: "priority", openingBalanceMinor: "Opening balance", couponPpmAnnual: "Coupon annual (parts per million)" },
    unsure: { Class: "id", "Opening balance": "openingBalanceMinor" }, amount: "openingBalanceMinor" },
  "recapitalization-1_0_0": { path: "oldFacilities", name: "old facilities", title: "Old facilities", heads: { id: "id", principalMinor: "Principal (minor units)", accruedInterestMinor: "accruedInterestMinor", prepaymentFeeMinor: "Prepayment fee (minor units)" },
    unsure: {}, amount: "principalMinor" },
};
const report = [], writes = [];
/** Checks, cancels, replaces and undoes with the keyboard. Nothing is sent until the check itself starts the run. */
async function pasteRows(page, { path, name, title, heads, unsure, amount }, input, width, noOverflow) {
  const list = page.locator(`#run-input-${path}`), rows = input[path], first = page.locator(`#run-input-${path}-0-${amount}`), before = writes.length, right = rows[0][amount];
  const open = list.getByRole("button", { name: `Paste rows of ${name} from a spreadsheet` }), area = list.getByRole("textbox", { name: `${title}, rows from a spreadsheet` });
  const sheet = (own, end = "\r\n") => [Object.values(heads), ...own.map(row => Object.keys(heads).map(key => String(row[key])))].map(cells => cells.join("\t")).join("\r\n") + end;
  const press = async button => { await button.focus(); await page.keyboard.press("Enter"); }, attention = list.getByRole("list", { name: "Places that need attention" });
  // The page itself loads the links that come into view. Only calls to the service count here.
  const requests = [], count = request => { if (new URL(request.url()).pathname.startsWith("/api/")) requests.push(request.url()); };
  page.on("request", count);
  await first.fill("1");
  await press(open);
  assert.ok(await area.evaluate(element => element === document.activeElement), "the text has the focus");

  await area.fill("id,priority\nA,1");
  await press(list.getByRole("button", { name: "Check the rows" }));
  await list.getByRole("alert").getByText("The first row has no tabs", { exact: false }).waitFor();
  assert.ok(await area.evaluate(element => element === document.activeElement && element.getAttribute("aria-invalid") === "true"), "a refused text has the focus again");

  // One wrong amount in the last row. The unsure columns come first, then that cell, and there is nothing to accept.
  await area.fill(sheet([...rows, { ...rows[0], id: "last", [amount]: "1,000" }]));
  await press(list.getByRole("button", { name: "Check the rows" }));
  const outcome = list.locator("p[role=status][tabindex='-1']");
  await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "status");
  const choose = async () => { for (const [header, field] of Object.entries(unsure)) await list.getByRole("combobox", { name: `Column "${header}" holds` }).selectOption(field); };
  assert.equal(await list.getByRole("combobox", { name: /^Column "/ }).count(), Object.keys(unsure).length);
  await choose();
  await attention.getByText(`Row ${rows.length + 1}, "${heads[amount]}" is "1,000".`, { exact: false }).waitFor();
  assert.equal(await attention.getByRole("listitem").count(), 1);
  assert.equal(await list.getByRole("button", { name: /^(Replace the list|Use th)/ }).count(), 0);
  for (const narrow of [width, 320]) {
    await page.setViewportSize({ width: narrow, height: 900 });
    await noOverflow();
    if (evidence) await list.screenshot({ path: join(evidence, `model-run-rows-${path}-${width}-${narrow}.png`) });
  }
  await page.setViewportSize({ width, height: 900 });
  await press(list.getByRole("button", { name: "Cancel" }));
  await page.waitForFunction(label => document.activeElement?.getAttribute("aria-label") === label, `Paste rows of ${name} from a spreadsheet`);
  assert.equal(await first.inputValue(), "1");

  await press(open);
  assert.equal(await area.inputValue(), "", "a cancelled text is gone");
  await area.fill(sheet(rows));
  await press(list.getByRole("button", { name: "Check the rows" }));
  await choose();
  await outcome.getByText(`They replace the ${rows.length} row`, { exact: false }).waitFor();
  assert.equal(await first.inputValue(), "1", "a preview changes nothing");
  await noOverflow();
  if (evidence) await list.screenshot({ path: join(evidence, `model-run-rows-${path}-${width}.png`) });
  const replace = list.getByRole("button", { name: /^Replace the list with/ }), undo = list.getByRole("button", { name: `Undo the paste into ${name}` });
  await press(replace);
  await list.getByRole("status").getByText(`The list now has ${rows.length} row`, { exact: false }).waitFor();
  assert.equal(await first.inputValue(), right);
  await press(undo);
  await list.getByRole("status").getByText("from before the paste again", { exact: false }).waitFor();
  assert.equal(await first.inputValue(), "1");
  assert.equal(await undo.count(), 0);

  await press(open);
  await area.fill(sheet(rows));
  await press(list.getByRole("button", { name: "Check the rows" }));
  await choose();
  await press(replace);
  // After a change by hand an undo would lose it, so it is no longer offered.
  await first.fill("2");
  assert.equal(await undo.count(), 0);
  await first.fill(right);
  page.off("request", count);
  assert.equal(writes.length, before, "nothing is sent before the run");
  assert.deepEqual(requests, []);
  assert.ok(!(await page.evaluate(() => JSON.stringify([location.href, { ...localStorage }, { ...sessionStorage }]))).includes(heads[amount]), "no pasted text is stored");
}
let next, browser, server;
try {
  const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: python });
  const app = createApp(repo, org, { mode: "authenticated", identityEnvironment: "dev", audience: "model-runs", verifyIdentity: async request => {
    if (request.headers.get("authorization") !== authorization) return { active: false };
    const iat = Math.floor(Date.now() / 1000) - 1;
    return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "model-runs", iat, exp: iat + 60 } };
  } }, undefined, undefined, undefined, undefined, undefined, await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root }), undefined, producers);
  await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
  await sql`insert into organizations(id,name,slug) values (${org},'Model runs','model-runs')`;
  await sql`insert into users(id,email,display_name,identity_subject) values (${user},'model-runs@example.test','Owner',${subject})`;
  await sql`insert into memberships(organization_id,user_id,role) values (${org},${user},'owner')`;
  const call = (path, key, body) => app.request(path, { method: "POST", headers: { authorization, "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify(body) });
  const { projectId } = await (await call("/v1/projects", "model-runs", { name: "Model runs" })).json();
  await repo.transaction(org, async state => {
    const content = '{"fixture":"model-runs"}', artifact = randomUUID(), stamp = new Date(), hash = sha(content);
    state.models.push({ id: model, organizationId: org, projectId, name: "Synthetic study", version: 1, status: "draft", contentHash: hash, createdAt: stamp, updatedAt: stamp });
    state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot", content, sha256: hash, mediaType: "application/json", createdBy: user, createdAt: stamp });
    state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: hash, artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
  });
  for (const { id, experiment } of [...VERSIONS, ...EXAMPLES]) {
    const bundle = await text(`ci/fixtures/gfm-admission-${experiment}.json`), base = `/v1/projects/${projectId}/model-registry/${id}`;
    const adopted = await app.request(`/v1/projects/${projectId}/model-evidence/admission-bundles`, { method: "POST",
      headers: { authorization, "content-type": "application/json", "x-content-sha256": sha(bundle) }, body: new Uint8Array(bundle) });
    assert.equal(adopted.status, 201);
    const { resultId } = await adopted.json();
    assert.equal((await call(base, "", { experimentResultId: resultId })).status, 201);
    // The second version stays without an activation, so the screen must not offer to run it.
    if (id !== VERSIONS[1].id) assert.equal((await call(`${base}/activations`, `${experiment}-activation`, { capability: "deterministic", experimentResultId: resultId,
      permittedUse: ["Reproduce the recorded study"], limitations: ["Synthetic inputs"], reason: "Browser check" })).status, 201);
  }
  /** `cutAfter` lets that many scenarios run and then drops every request to go on, as a lost connection does. */
  let failNext = null, cutAfter = null;
  server = createServer(async (incoming, outgoing) => {
    try {
      const chunks = [];
      for await (const chunk of incoming) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      if (incoming.method !== "GET") writes.push({ url: incoming.url, key: incoming.headers["idempotency-key"], body: body.toString() });
      if (cutAfter !== null && incoming.url.endsWith("/resumptions") && cutAfter-- <= 0) { cutAfter = 0; outgoing.writeHead(503, { "content-type": "application/json" }); return outgoing.end('{"error":"cut"}'); }
      const response = await app.request(incoming.url, { method: incoming.method, headers: incoming.headers, ...(body.length && { body }) });
      const answer = Buffer.from(await response.arrayBuffer());
      if (incoming.method !== "GET" && failNext) { const status = failNext; failNext = null; outgoing.writeHead(status, { "content-type": "application/json" }); return outgoing.end('{"error":"lost"}'); }
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(answer);
    } catch (error) { outgoing.destroy(error); }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = process.env.WEB_TEST_PORT ?? "39215", web = `http://127.0.0.1:${port}`, page$ = id => `${web}/workspace/models?project=${projectId}&version=${id}`;
  next = spawn(process.execPath, [createRequire(import.meta.url).resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", port], {
    cwd: fileURLToPath(new URL("..", import.meta.url)), env: { ...process.env, GEFI_MODE: "demo", API_INTERNAL_URL: `http://127.0.0.1:${server.address().port}` }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "", ready = false;
  for (const stream of [next.stdout, next.stderr]) stream.on("data", chunk => { log += chunk; });
  for (let i = 0; i < 150 && next.exitCode === null && !ready; i++) { ready = await fetch(web).then(response => response.ok, () => false); if (!ready) await wait(200); }
  assert.ok(ready, log);

  const study = JSON.parse(await text(`services/quant-engine/tests/reference_studies/${VERSIONS[0].study}-observed.json`)).cases;
  const recorded = study.find(item => item.observed.computationStatus === "computed"), refused = study.find(item => item.id === "broken-period-grid");
  const asFile = value => ({ name: "inputs.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(value)) });
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, headless: true });
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true, deviceScaleFactor: 2 }), errors = [];
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(String(error)));
    await context.route(/\/api\/(workspace\/access|control\/)/, route => route.continue({ headers: { ...route.request().headers(), authorization } }));
    const shot = name => evidence ? page.screenshot({ path: join(evidence, `${name}-${width}.png`), fullPage: true }) : null;
    const noOverflow = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `the page scrolls sideways at ${width}`);

    await page.goto(page$(VERSIONS[1].id));
    const panel = page.getByTestId("model-run-panel"), message = page.getByTestId("model-run-message"), result = page.getByTestId("model-run-result");
    await panel.getByText("This version cannot be run in this project now.", { exact: false }).waitFor();
    assert.equal(await panel.getByRole("button", { name: "Run the model" }).count(), 0);

    await page.goto(page$(VERSIONS[0].id));
    const run = panel.getByRole("button", { name: "Run the model" });
    await run.waitFor();
    // An empty form is refused on the page: the first field has the focus, and nothing is sent.
    let before = writes.length;
    await run.click();
    await message.getByText("Nothing was run.", { exact: false }).waitFor();
    await page.waitForFunction(() => document.activeElement?.id.startsWith("run-input-"));
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-invalid")), "true");
    assert.equal(writes.length, before);
    await shot("model-run-empty");

    const files = panel.locator('input[type="file"]');
    await files.setInputFiles(asFile({ currency: "USD" }));
    await message.getByText("are in the form", { exact: false }).waitFor();
    await files.setInputFiles(asFile({ ...recorded.input, unknownField: 1 }));
    await message.getByText("do not fit this version", { exact: false }).waitFor();
    await files.setInputFiles(asFile(recorded.input));
    await message.getByText("Nothing was run", { exact: false }).waitFor();
    // The answer to the first request is lost. The same key goes out again, and the service keeps one run.
    failNext = 503;
    await run.click();
    await message.getByText("(lost)", { exact: false }).waitFor();
    await run.click();
    await page.getByTestId("model-run-status").getByText("Calculated.").waitFor();
    const [first, second] = writes.slice(-2);
    assert.equal(first.key, second.key);
    assert.equal(first.body, second.body);
    assert.deepEqual(JSON.parse(second.body).input, recorded.input);
    // The panel moves the focus one frame after it shows the result.
    await page.waitForFunction(() => document.activeElement?.id === "model-run-result");
    const saving = page.waitForEvent("download");
    await result.getByRole("button", { name: "Save the stored result (JSON)" }).click();
    const kept = await readFile(await (await saving).path());
    assert.deepEqual(JSON.parse(kept).output, recorded.observed);
    const digest = await sql`select receipt->'artifact'->>'sha256' as sha from domain_run_outputs where receipt->>'runId' = ${JSON.parse(kept).runId}`;
    assert.deepEqual(digest.map(row => row.sha), [sha(kept)]);
    assert.ok(await result.locator("figure svg[role=img]").count() > 0, "a chart is drawn");
    const table = page.waitForEvent("download");
    await result.getByRole("button", { name: "Save this table (CSV)" }).first().click();
    assert.ok((await readFile(await (await table).path(), "utf8")).split("\r\n").length > 2);
    await result.getByRole("button", { name: "Calculate it again and compare" }).click();
    await page.getByTestId("model-run-replay").getByText("exactly the same bytes", { exact: false }).waitFor();
    await noOverflow();
    await shot("model-run-result");

    // A changed input is a second run, and the two are compared.
    const cash = page.locator("#run-input-openingCashMinor"), old = await cash.inputValue(), changed = (BigInt(old) + 12345n).toString();
    await cash.fill(changed);
    await run.click();
    const comparison = page.getByTestId("model-run-comparison");
    await comparison.waitFor();
    await comparison.getByRole("rowheader", { name: "Opening cash", exact: true }).first().waitFor();
    assert.ok((await comparison.innerText()).includes("123.45 USD"));
    await noOverflow();
    await shot("model-run-comparison");

    // The model's own refusal is stored with its reason and no figures.
    await files.setInputFiles(asFile(refused.input));
    await message.getByText("Nothing was run", { exact: false }).waitFor();
    before = writes.length;
    await run.click();
    await page.getByTestId("model-run-status").getByText(refused.observed.errorCode).waitFor();
    assert.equal(writes.length, before + 1);
    assert.equal(await page.getByTestId("model-run-facts").count(), 0);
    assert.equal(await page.getByTestId("model-run-main").count(), 0, "a refused run names no result");
    // This model names a part that is no input, so the page names none either.
    assert.equal(await page.getByTestId("model-run-refused-at").count(), 0);

    // An amount past the largest one: the page names that input, marks it in the form, and leads there.
    const beyond = "9999999999999999999", refusedAt = page.getByTestId("model-run-refused-at"), toRefused = result.getByRole("button", { name: "Go to the refused input" });
    await files.setInputFiles(asFile({ ...recorded.input, periods: recorded.input.periods.map((period, index) => index === 1 ? { ...period, revenueMinor: beyond } : period) }));
    await run.click();
    await refusedAt.getByText("Revenue", { exact: true }).waitFor();
    await page.getByTestId("model-run-status").getByText(`${recorded.input.periods.length} of these inputs have that name`, { exact: false }).waitFor();
    assert.equal(await toRefused.count(), 0, "no row is named, so none is marked");
    await files.setInputFiles(asFile({ ...recorded.input, openingCashMinor: beyond }));
    await run.click();
    await refusedAt.getByText("Opening cash", { exact: true }).waitFor();
    await noOverflow();
    await shot("model-run-refused");
    await toRefused.click();
    await page.waitForFunction(() => document.activeElement?.id === "run-input-openingCashMinor", null, { timeout: 5000 });
    await page.locator("#run-input-openingCashMinor-error").getByText("The model refused this: Amount range.", { exact: true }).waitFor();
    // Opened again from the saved runs, it gives the same reason and place. A reload leaves nothing else to give them.
    await page.reload();
    await page.getByRole("list", { name: "Runs that can be opened here" }).getByRole("button").first().click();
    await refusedAt.getByText("Opening cash", { exact: true }).waitFor();
    await page.getByTestId("model-run-status").getByText("AMOUNT_RANGE").waitFor();

    await files.setInputFiles(asFile(recorded.input));
    const sensitivity = page.getByTestId("model-run-sensitivity");
    await sensitivity.locator("summary").first().click();
    // This study opens with no cash: a share of zero is no change, and nothing is sent.
    before = writes.length;
    await sensitivity.getByLabel("Input to change").selectOption("openingCashMinor");
    await sensitivity.getByRole("button", { name: "Start these runs" }).click();
    await sensitivity.getByText("too small to change", { exact: false }).waitFor();
    assert.equal(writes.length, before);
    await sensitivity.getByLabel("Input to change").selectOption("periods.1.revenueMinor");
    before = writes.length;
    await sensitivity.getByRole("button", { name: "Start these runs" }).click();
    await sensitivity.getByText("5 runs stored", { exact: false }).waitFor();
    assert.equal(writes.length, before + 5);
    assert.equal(await sensitivity.locator("figure svg[role=img]").count(), 1);
    await noOverflow();
    await shot("model-run-sensitivity");

    // Two scenarios. A mistake in one stops all of them before anything is sent.
    const scenarios = page.getByTestId("model-run-scenarios");
    await scenarios.locator("summary").first().click();
    await scenarios.getByRole("button", { name: "Add a scenario" }).click();
    await scenarios.getByRole("textbox", { name: "Name", exact: true }).fill("More cash, less revenue");
    await scenarios.getByLabel("Input, change 1 of scenario 1").selectOption("openingCashMinor");
    before = writes.length;
    // A decimal comma is not read as a number, so it cannot become another amount.
    await scenarios.getByLabel("New value, change 1 of scenario 1").fill("5.000,00");
    await scenarios.getByRole("button", { name: "Run the base and 1 scenario" }).click();
    await scenarios.getByText("is not allowed. Opening cash:", { exact: false }).waitFor();
    const more = "5000", revenue = (BigInt(recorded.input.periods[1].revenueMinor) * 9n / 10n).toString();
    await scenarios.getByLabel("New value, change 1 of scenario 1").fill(more);
    await scenarios.getByRole("button", { name: "Change another input" }).click();
    await scenarios.getByLabel("Input, change 2 of scenario 1").selectOption("openingCashMinor");
    await scenarios.getByRole("button", { name: "Run the base and 1 scenario" }).click();
    await scenarios.getByText("changes the same input twice", { exact: false }).waitFor();
    await scenarios.getByLabel("Input, change 2 of scenario 1").selectOption("periods.1.revenueMinor");
    await scenarios.getByLabel("New value, change 2 of scenario 1").fill(revenue);
    await scenarios.getByRole("button", { name: "Add a scenario" }).click();
    await scenarios.getByLabel("Input, change 1 of scenario 2").selectOption("openingCashMinor");
    await scenarios.getByRole("button", { name: "Run the base and 2 scenarios" }).click();
    await scenarios.getByText("Scenario 2 changes nothing", { exact: false }).waitFor();
    assert.equal(writes.length, before);
    await scenarios.getByLabel("New value, change 1 of scenario 2").fill(more);
    // Two names that look the same are the same name.
    const secondName = scenarios.getByRole("textbox", { name: "Name", exact: true }).nth(1);
    await secondName.fill("MORE cash, less revenue");
    await scenarios.getByRole("button", { name: "Run the base and 2 scenarios" }).click();
    await scenarios.getByText("give each scenario its own name", { exact: false }).waitFor();
    assert.equal(writes.length, before);
    await secondName.fill("Scenario 2");
    const title = `Cash plan ${width}`, compared = page.getByTestId("model-run-saved-comparison"), storedRuns = async () => Number((await sql`select count(*) from domain_experiment_results where project_id=${projectId}`)[0].count);
    await scenarios.getByLabel("Name of this comparison (optional)").fill(title);
    // The answers stop after the second scenario. The page says how far it came.
    let runsBefore = await storedRuns();
    cutAfter = 2;
    await scenarios.getByRole("button", { name: "Run the base and 2 scenarios" }).click();
    await scenarios.getByText("2 of 3 runs stored.", { exact: false }).and(scenarios.getByText("could not complete", { exact: false })).waitFor();
    const [made, ...resumed] = writes.slice(before), plan = JSON.parse(made.body);
    assert.ok(made.url.endsWith("/scenario-comparisons") && made.key);
    assert.deepEqual(plan.input, recorded.input);
    assert.deepEqual(plan.variants, [{ name: "More cash, less revenue", changes: [{ path: "openingCashMinor", value: more }, { path: "periods.1.revenueMinor", value: revenue }] }, { name: "Scenario 2", changes: [{ path: "openingCashMinor", value: more }] }]);
    assert.equal(resumed.length, 3);
    assert.equal(await storedRuns(), runsBefore + 2);
    await noOverflow();
    await shot("model-run-scenarios-interrupted");

    // After a reload two tabs open it with the keyboard. Opening calculates nothing, and both continue at once.
    cutAfter = null;
    const press = async button => { await button.focus(); await button.page().keyboard.press("Enter"); };
    const reopen = async (tab, name) => {
      const area = tab.getByTestId("model-run-scenarios"), list = area.getByLabel("Saved comparison");
      await press(area.locator("summary").first());
      await list.waitFor();
      await list.selectOption(await list.locator("option", { hasText: name }).first().getAttribute("value"));
      await press(area.getByRole("button", { name: "Open this comparison" }));
      await tab.waitForFunction(text => document.activeElement?.tagName === "H4" && document.activeElement.textContent.startsWith(text), name);
      return area;
    };
    const rowsOf = tab => tab.getByTestId("model-run-saved-comparison").getByRole("table").first().locator("tbody tr").allInnerTexts();
    const twin = await context.newPage();
    twin.on("pageerror", error => errors.push(String(error)));
    before = writes.length;
    await page.reload();
    await twin.goto(page$(VERSIONS[0].id));
    const areas = [];
    for (const tab of [page, twin]) areas.push(await reopen(tab, title));
    await areas[0].getByText("Nothing was calculated to open this.", { exact: false }).waitFor();
    assert.equal(writes.length, before);
    assert.match((await rowsOf(page))[2], /None shown[\s\S]*Not run yet/);
    await noOverflow();
    await Promise.all([page, twin].map(tab => press(tab.getByRole("button", { name: "Continue this comparison" }))));
    for (const area of areas) await area.getByText("3 of 3 runs stored.", { exact: false }).waitFor({ timeout: 20_000 });
    assert.equal(await storedRuns(), runsBefore + 3, "two tabs store one run for the scenario that was left");
    assert.deepEqual(await rowsOf(page), await rowsOf(twin));
    await twin.close();

    const figures = page.waitForEvent("download");
    await press(compared.getByRole("button", { name: "Save this table (CSV)" }));
    const lines = (await readFile(await (await figures).path(), "utf8")).split("\r\n");
    assert.equal(lines[0], 'Figure,Base,"More cash, less revenue","More cash, less revenue: change from Base",Scenario 2,Scenario 2: change from Base');
    const cellsOf = line => [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map(found => found[1].replace(/^"|"$/g, ""));
    assert.ok(lines.length > 6 && lines.some(line => line.startsWith("Yearly return of the owners,") && /^0\.57465\d+ \(about 57\.4651%\)$/.test(cellsOf(line)[3])), `a change from the base is in the file:\n${lines.join("\n")}`);
    assert.ok(!lines.some(line => line.includes("'+")), "a change needs no plus sign, which a spreadsheet would read as a formula");
    const runIds = lines[1].split(",").slice(1).filter(Boolean);
    assert.equal(new Set(runIds).size, 3);
    await noOverflow();
    await shot("model-run-scenarios");

    // A changed scenario is the next revision. Only that scenario runs, and another currency is not subtracted.
    runsBefore = await storedRuns();
    await press(compared.getByRole("button", { name: "Put this comparison in the form" }));
    await scenarios.getByText("Running it saves revision 2.", { exact: false }).waitFor();
    assert.equal(await scenarios.getByLabel("New value, change 2 of scenario 1").inputValue(), revenue);
    await scenarios.getByLabel("Input, change 1 of scenario 2").selectOption("currency");
    await scenarios.getByLabel("New value, change 1 of scenario 2").fill("EUR");
    await scenarios.getByRole("button", { name: "Run the base and 2 scenarios" }).click();
    await compared.getByText("· revision 2", { exact: false }).first().waitFor();
    await scenarios.getByText("3 of 3 runs stored.", { exact: false }).waitFor();
    assert.equal(await storedRuns(), runsBefore + 1);
    await compared.getByText("(Other currency)", { exact: false }).first().waitFor();

    // Access that ended after the table was shown: no file, and the figures leave the page.
    let downloads = 0;
    const count = () => { downloads++; };
    page.on("download", count);
    await sql`update domain_project_grants set revoked_at=now() where user_id=${user}`;
    await press(compared.getByRole("button", { name: "Save this table (CSV)" }));
    await scenarios.getByText("No file was saved.", { exact: false }).waitFor();
    assert.equal(await compared.count(), 0);
    assert.equal(downloads, 0);
    page.off("download", count);
    await sql`update domain_project_grants set revoked_at=null where user_id=${user}`;

    // A scenario that was left when the workspace model changed: it says so and cannot be continued.
    const left = await (await call(`/v1/projects/${projectId}/scenario-comparisons`, `left-${width}`, { ...plan, name: `Left ${width}` })).json();
    await sql`update models set version=2 where id=${model}`;
    before = writes.length;
    await page.reload();
    await reopen(page, `Left ${width}`);
    await compared.getByText("The workspace model has a newer revision.", { exact: false }).waitFor();
    assert.equal(await compared.getByRole("button", { name: "Continue this comparison" }).count(), 0);
    assert.equal((await rowsOf(page)).filter(row => row.includes("Not run yet")).length, 3);
    assert.equal(writes.length, before);
    assert.equal(left.slots.length, 3);
    await noOverflow();
    await shot("model-run-scenarios-stale");
    await sql`update models set version=1 where id=${model}`;
    await page.reload();
    await reopen(page, title);
    await result.waitFor();
    // A stored result leads to its record and to its review, where an approved evidence file is offered.
    const query = await result.getByRole("link", { name: "Open the full record and its evidence" }).getAttribute("href");
    const openRun = new URL(query, web).searchParams.get("run");
    assert.ok(openRun && (await page.locator("#model-run-result").innerText()).includes(`Run ${openRun.slice(0, 8)}`), "the links name the run that is open");
    assert.equal(query, `/workspace/runs?project=${projectId}&run=${openRun}`);
    assert.equal(await result.getByRole("link", { name: "Ask for a review of this run" }).getAttribute("href"), `/reviews/bundle?project=${projectId}&kind=valuation_run&id=${openRun}`);

    // A reload holds nothing. A saved run opens again with its input.
    await page.reload();
    const saved = page.getByRole("list", { name: "Runs that can be opened here" });
    await saved.getByRole("button").last().click();
    await result.waitFor();
    assert.ok(await result.getByRole("button", { name: "Put its inputs in the form" }).count() === 1);
    for (const { id, declaration, study: name, rounded } of EXAMPLES) {
      const example = declaration ? JSON.parse(await text(`services/quant-engine/declarations/${declaration}-example.json`))
        : JSON.parse(await text(`services/quant-engine/tests/reference_studies/${name}-observed.json`)).cases
          .map(({ input, observed }) => ({ input, output: observed })).find(({ output }) => /^computed/.test(output.computationStatus));
      await page.goto(page$(id));
      await run.waitFor();
      await files.setInputFiles(asFile(example.input));
      await message.getByText("Nothing was run", { exact: false }).waitFor();
      if (id === "pairs-financing-ledger-1_1_0") {
        // A column of a spreadsheet goes in at once. One line that cannot be read changes nothing.
        const { y } = example.input.signal, list = page.locator("#run-input-signal-y"), first = page.locator("#run-input-signal-y-0");
        const paste = async values => {
          await list.getByRole("button", { name: "Paste or edit y as text" }).click();
          assert.equal(await list.getByLabel("Y, one value per line").inputValue(), y.join("\n"));
          await list.getByLabel("Y, one value per line").fill(values.join("\r\n"));
          await list.getByRole("button", { name: "Use these values" }).click();
        };
        await paste([...y.slice(0, -1), "1,234"]);
        await list.getByText(`Value ${y.length} has a comma.`, { exact: false }).waitFor();
        await noOverflow();
        if (evidence) await list.screenshot({ path: join(evidence, `model-run-paste-${width}.png`) });
        await list.getByRole("button", { name: "Cancel" }).click();
        await paste(["999", ...y]);
        await list.getByText(`The list now has ${y.length + 1} values.`).waitFor();
        assert.equal(await first.inputValue(), "999");
        await list.getByRole("button", { name: "Remove Y 1", exact: true }).click();
        assert.equal(await first.inputValue(), y[0]);
      }
      if (ROWS[id]) await pasteRows(page, ROWS[id], example.input, width, noOverflow);
      await run.click();
      await page.getByTestId("model-run-status").getByText("Calculated.").waitFor();
      // The first result of a fresh page takes the focus too.
      await page.waitForFunction(() => document.activeElement?.id === "model-run-result", null, { timeout: 5000 });
      const kept = page.waitForEvent("download");
      await result.getByRole("button", { name: "Save the stored result (JSON)" }).click();
      const { output } = JSON.parse(await readFile(await (await kept).path()));
      const expected = example.output ?? example.observedOutput; // the first declarations use the second name
      assert.deepEqual(rounded ? near(output) : output, rounded ? near(expected) : expected, id);
      if (id === "liquidity-stress-1_0_0") {
        // Free and restricted cash are groups of values in each day's row. The table shows them, and the free balance is drawn first.
        const days = result.getByRole("region", { name: "Periods, exact values" });
        assert.equal(await days.getByRole("columnheader", { name: "Restricted / Closing", exact: true }).count(), 1);
        assert.equal(await result.getByRole("combobox", { name: "Value to draw" }).first().inputValue(), "free.closingMinor");
        assert.ok(await days.getByRole("row").last().getByRole("cell", { name: "412,000.00 USD", exact: true }).count() >= 1);
      }
      if (id === "payment-router-1_0_0") {
        // A late exchange rate was left out, and with a limit of one route the search stops early. The run says both.
        const cautions = page.getByTestId("model-run-cautions").getByRole("listitem");
        assert.deepEqual(await cautions.allInnerTexts(), ["Exchange rates that were quoted after the request, and so were not used: 1."]);
        await files.setInputFiles(asFile({ ...example.input, search: { ...example.input.search, maxPaths: 1 } }));
        await message.getByText("Nothing was run", { exact: false }).waitFor();
        await run.click();
        await page.getByTestId("model-run-status").getByText("The search stopped at its largest number of routes, so a better route may exist", { exact: false }).waitFor();
        await noOverflow();
        await shot("model-run-cautions");
        await files.setInputFiles(asFile(example.input));
        await message.getByText("Nothing was run", { exact: false }).waitFor();
        await run.click();
        await page.getByTestId("model-run-status").getByText("Calculated.").waitFor();
      }
      // The screen leaves the echoed inputs out, so it must not call their lists empty.
      assert.equal(await result.getByText(/^Input \//).count(), 0, id);
      await noOverflow();
      await shot(`model-run-${id}`);
    }
    // From the public page of a model to its version in a project. The address names no project until the reader chooses one.
    await page.goto(`${web}/explore/models/liquidity-stress-engine`);
    const unfold = page.getByRole("button", { name: "Show the places, the code and the open decisions" });
    if (await unfold.isVisible()) await unfold.click();
    const open = page.getByRole("link", { name: "Open liquidity-stress-1.0.0 in a project" });
    await open.scrollIntoViewIfNeeded();
    await noOverflow();
    if (evidence) await page.screenshot({ path: join(evidence, `model-public-link-${width}.png`) });
    await open.click();
    const hint = page.getByTestId("registry-version-hint");
    await hint.getByText("liquidity-stress-1_0_0").waitFor();
    assert.equal(new URL(page.url()).search, "?version=liquidity-stress-1_0_0");
    await noOverflow();
    await shot("model-run-choose-project");
    await page.getByRole("combobox", { name: "Authorized project" }).selectOption(projectId);
    await run.waitFor();
    assert.equal(new URL(page.url()).searchParams.get("version"), "liquidity-stress-1_0_0");
    assert.equal(await hint.count(), 0);
    const about = page.getByRole("link", { name: "Read the method, tests and limits of this model" });
    assert.equal(await about.getAttribute("href"), "/explore/models/liquidity-stress-engine");
    await page.goto(page$(VERSIONS[0].id));
    await run.waitFor();
    // What is typed stays while another tab is open. The project's results do not stay on the page.
    await saved.getByRole("button").last().click();
    await result.waitFor();
    await page.locator("#run-input-openingCashMinor").fill("777");
    await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange")); });
    await result.waitFor({ state: "detached" });
    await page.evaluate(() => { delete document.visibilityState; document.dispatchEvent(new Event("visibilitychange")); });
    await page.locator("#run-input-openingCashMinor").waitFor();
    assert.equal(await page.locator("#run-input-openingCashMinor").inputValue(), "777");
    // Access that ends takes the form and every result away.
    await sql`update memberships set role='viewer' where user_id=${user}`;
    await sql`update domain_project_grants set revoked_at=now() where user_id=${user}`;
    await page.reload();
    await page.getByTestId("registry-access-status").getByText(/no authorized projects|authorized project/).waitFor();
    assert.equal(await panel.count(), 0);
    await sql`update domain_project_grants set revoked_at=null where user_id=${user}`;
    await sql`update memberships set role='owner' where user_id=${user}`;
    assert.deepEqual(errors, []);
    report.push({ width, writes: writes.length });
    await context.close();
  }
  console.log(JSON.stringify({ result: "passed", report }));
} finally {
  await browser?.close();
  next?.kill();
  server?.close();
  await Promise.allSettled([repo.close(), sql.end()]);
}
