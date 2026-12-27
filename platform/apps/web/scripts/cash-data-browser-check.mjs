// #1536, #1537: allow accepted files for a cash model and calculate, in the browser, through the real web relay and the real API on PostgreSQL
// (institutional-rehearsal-fixture-server.mts, see its header). Only the dataset and its two accepted files are made over the API first; those pages have their own checks.
//   API_INTERNAL_URL=http://127.0.0.1:4406 next start …; then
//   WEB_TEST_URL=http://127.0.0.1:3000 FIXTURE_URL=http://127.0.0.1:4406 node scripts/cash-data-browser-check.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000", fixture = process.env.FIXTURE_URL || "http://127.0.0.1:4406", output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-cash-data";
mkdirSync(output, { recursive: true });
const api = async (person, method, path, body) => { const answer = await fetch(fixture + path, { method, headers: { authorization: `Bearer gho_${person}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: answer.status, body: await answer.json() }; };
const facts = await (await fetch(`${fixture}/__fixture/facts`)).json(), { project, names } = facts, uploads = `/v1/projects/${project}/dataset-uploads`;
const month = (offset, date = 1) => { const now = new Date(); return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, date)).toISOString().slice(0, 10); };
const prepare = async (path, body) => { const got = await api("finance", "POST", `/v1/projects/${project}/dataset-setup/${path}`, body); assert.ok(got.status < 300, JSON.stringify(got.body)); return got.body; };
await prepare("senders", { userId: facts.people.finance, may: true });
const datasetId = (await prepare("datasets", { name: "Our cash ledger", kind: "ledger", terms: { permittedUses: ["derived_artifact"], permittedOutputs: ["derived_artifact"], expiresAt: new Date(Date.now() + 300 * 86_400_000).toISOString(), whenItEnds: "quarantine" } })).datasets.find(row => row.own).id;
async function accepted(party) {
  const bytes = Buffer.from(["Entry,Type,Date,Party,Invoice,Currency,Amount,Reverses", `E1,disbursement,${month(-1, 28)},${party},,USD,300.00,`].join("\r\n") + "\r\n"), sha256 = createHash("sha256").update(bytes).digest("hex");
  const done = async (person, path, body) => { const got = await api(person, "POST", path, body); assert.ok(got.status < 300, `${path} ${JSON.stringify(got.body)}`); return got.body; };
  const { id } = await done("finance", uploads, { datasetId, format: "ledger-csv-v1", source: { sourceId: "tenant-supplied", termsVersion: "tenant-policy-v1" }, use: "derived_artifact", output: "derived_artifact", bytes: bytes.length, sha256, minutes: 60, corrects: null });
  await done("finance", `${uploads}/${id}/parts/1`, { base64: bytes.toString("base64") }); await done("finance", `${uploads}/${id}/completion`, {});
  const columns = { Entry: "entry_id", Type: "type", Date: "date", Party: "party", Invoice: "invoice", Currency: "currency", Amount: "amount", Reverses: "reverses" };
  await done("finance", `${uploads}/${id}/checks`, { profile: { delimiter: ",", columns, dateFormat: "YYYY-MM-DD", timeZone: "UTC", decimalMark: ".", groupMark: "," }, control: { rows: 1, currencies: { USD: { openingCash: "1030000", openingReceivable: "0", closingCash: "1000000", closingReceivable: "0" } } } });
  assert.equal((await done("risk", `${uploads}/${id}/reviews`, { decision: "admit", sha256, reason: "Agrees" })).state, "admitted");
  return { id, tail: new RegExp(id.slice(-8)) };
}
const first = await accepted("Fictional Rent"), second = await accepted("Fictional Power");

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }), errors = [];
async function as(person, width = 1280) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 })).newPage(); page.setDefaultTimeout(12_000); page.on("pageerror", error => errors.push(`${person}: ${error}`));
  await page.route(`${base}/api/control/**`, route => route.continue({ headers: { ...route.request().headers(), authorization: `Bearer gho_${person}` } }));
  await open(page); return page;
}
async function open(page) { await page.goto(`${base}/data/cash-plan`, { waitUntil: "networkidle" }); await page.getByRole("combobox", { name: "Project", exact: true }).selectOption(project); await part(page, "Models and scenarios").waitFor(); }
const part = (page, name) => page.getByRole("region", { name, exact: true }), said = (page, text) => page.getByRole("status").getByText(text).first().waitFor(), alert = (page, text) => page.getByRole("alert").getByText(text).first().waitFor();
const card = (page, name) => page.getByRole("article", { name, exact: true });
async function ask(page, scenarios, file) {
  const form = part(page, "Ask to use files"); for (const name of scenarios) await form.getByRole("checkbox", { name, exact: true }).check();
  await form.getByRole("checkbox", { name: file.tail }).check(); await form.getByLabel("What you need them for").fill("Month-end plan"); await form.getByRole("button", { name: "Ask for a decision" }).click();
}
async function decide(page, choice) { const request = page.getByTestId("request"); await request.getByRole("radio", { name: choice }).check(); await request.getByLabel("Why").fill("Checked"); await request.getByRole("button", { name: "Record decision" }).click(); }
async function calculate(page, name, opening) {
  const scope = card(page, name); await scope.getByText(`Calculate ${name}`, { exact: true }).click(); await scope.getByLabel(/^Cash at the start/).fill(opening); await scope.getByLabel(/^Lowest cash you accept/).fill("0"); await scope.getByRole("button", { name: "Calculate", exact: true }).click();
}

try {
  const finance = await as("finance"), risk = await as("risk");
  assert.match(await card(finance, names.base).innerText(), /No file is allowed yet/);
  assert.equal(await finance.getByText(/^Calculate /).count(), 0, "nothing can be calculated yet");
  await part(finance, "Ask to use files").getByRole("combobox", { name: "Currency" }).selectOption("EUR"); await finance.getByRole("group", { name: "Accepted files with EUR" }).waitFor(); assert.equal(await finance.getByRole("checkbox", { name: first.tail }).count(), 0, "a file without the currency is not offered");
  await part(finance, "Ask to use files").getByRole("combobox", { name: "Currency" }).selectOption("USD");
  await ask(finance, [names.base], first); await said(finance, "Your request is recorded.");
  await finance.getByTestId("request").getByText("Someone with permission to review results has to decide.").waitFor(); assert.equal(await finance.getByRole("button", { name: "Record decision" }).count(), 0);
  await ask(finance, [names.base], second); await alert(finance, "Another request for one of these scenarios is waiting for a decision.");

  // The reviewer declines the first request. A page that shows an old request cannot decide it.
  await open(risk); const stale = await as("risk"); await risk.screenshot({ path: `${output}/decide.png`, fullPage: true });
  await decide(risk, "Decline"); await said(risk, "Your decision is recorded."); await part(risk, "What was decided").getByText("Declined").waitFor();
  await decide(stale, "Allow these files"); await alert(stale, "Someone has already decided this.");
  await open(finance); assert.match(await card(finance, names.base).innerText(), /No file is allowed yet/, "a decline allows nothing");

  await ask(finance, [names.base, names.downside], first); await said(finance, "Your request is recorded."); await open(risk); await decide(risk, "Allow these files"); await said(risk, "Your decision is recorded.");
  await open(finance); await card(finance, names.base).getByText("May be used").waitFor();
  // Recorded assumptions cannot be changed, a wrong entry is named, and the result opens on the review page.
  await calculate(finance, names.base, "10,000"); await finance.getByRole("alert").getByText(/^Cash at the start: Enter a nonnegative/).waitFor();
  assert.equal(await card(finance, names.base).getByLabel(/^Money in each month/).getAttribute("readonly"), "");
  await card(finance, names.base).getByLabel(/^Cash at the start/).fill("10000.00"); await card(finance, names.base).getByRole("button", { name: "Calculate", exact: true }).click(); await finance.getByTestId("calculated").waitFor(); await finance.screenshot({ path: `${output}/calculated.png`, fullPage: true });
  const link = finance.getByTestId("calculated").getByRole("link"), run = new URL(await link.getAttribute("href"), base).searchParams.get("run"), figures = async () => (await api("finance", "GET", `/v1/financial/cash-runs/${run}/artifact`)).status;
  await card(finance, names.base).getByText("1 result, of which 1 can be read now.").waitFor();
  await link.click(); await finance.getByTestId("authorized-closing").waitFor();

  // The next file replaces the first one: the reviewer reads what that means, and the earlier result stays readable.
  await open(finance); await ask(finance, [names.base], second); await said(finance, "Your request is recorded."); await open(risk);
  assert.match(await risk.getByTestId("request").innerText(), /Earlier results stay readable while their own files are still permitted/); await decide(risk, "Allow these files"); await said(risk, "Your decision is recorded.");
  await card(risk, names.base).getByText(second.tail).waitFor(); await card(risk, names.base).getByText("1 result, of which 1 can be read now.").waitFor(); assert.equal(await figures(), 200);

  // Ending it withholds the result at once, and the page says what will happen before.
  await card(risk, names.base).getByText(`Stop using these files for ${names.base}`).click(); await card(risk, names.base).getByText(/It withholds 1 result and the reports made from it/).waitFor();
  await card(risk, names.base).getByLabel("Why").fill("Under review"); await card(risk, names.base).getByRole("button", { name: `Stop for ${names.base}` }).click(); await said(risk, "Its results are withheld."); await card(risk, names.base).getByText("1 result, of which 0 can be read now.").waitFor(); assert.equal(await figures(), 403);
  // The page finance still had open offers a calculation. The owner refuses it in words.
  await finance.getByTestId("request").waitFor(); await calculate(finance, names.base, "10000"); await alert(finance, "The model may not use these files now. Read the page again.");
  await risk.screenshot({ path: `${output}/history.png`, fullPage: true });

  // A reviewer cannot ask; a person without the project sees nothing. The page fits a phone.
  const chair = await as("chair", 390); assert.equal(await chair.getByRole("heading", { name: "Ask to use files" }).count(), 0);
  assert.ok(await chair.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "no sideways scroll at 390 px"); await chair.screenshot({ path: `${output}/phone.png`, fullPage: true });
  assert.equal((await api("board", "GET", `/v1/projects/${project}/cash-data`)).status, 404);
  assert.deepEqual(errors, []); console.log("cash data browser check passed");
} catch (error) {
  for (const [i, page] of browser.contexts().flatMap(context => context.pages()).entries()) { console.error("alerts:", page.url(), await page.getByRole("alert").allInnerTexts(), "status:", await page.getByRole("status").allInnerTexts()); await page.screenshot({ path: `${output}/failed-${i}.png`, fullPage: true }); }
  throw error;
} finally { await browser.close(); }
