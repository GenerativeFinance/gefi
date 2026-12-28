// #1579: one synthetic institution's case, walked by its people through the real pages, the real web relay and the real API on PostgreSQL
// (institutional-rehearsal-fixture-server.mts, see its header): file → checks → second person → run and challenger → review → report →
// audit export → a reviewer leaves → the file is withdrawn → database restore → exit package. A second institution must not change at all.
// People do every step on a page. Only the exit package and the restore are an operator's commands.
//   API_INTERNAL_URL=http://127.0.0.1:4406 next start …; then
//   WEB_TEST_URL=http://127.0.0.1:3000 FIXTURE_URL=http://127.0.0.1:4406 node scripts/institutional-rehearsal-browser-check.mjs
// It writes rehearsal.json: seconds per step, refusals expected and seen, and what was not measured. It is evidence, not a release decision.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000", fixture = process.env.FIXTURE_URL || "http://127.0.0.1:4406";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-institutional-rehearsal";
mkdirSync(output, { recursive: true });
const operator = async path => { const answer = await fetch(`${fixture}/__fixture${path}`), body = await answer.json(); assert.equal(answer.status, 200, JSON.stringify(body)); return body; };
const api = async (person, method, path, body) => { const answer = await fetch(fixture + path, { method, headers: { authorization: `Bearer gho_${person}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: answer.status, body: await answer.json() }; };
const facts = await operator("/facts"), { project, people } = facts, untouched = await operator("/second-institution");
assert.equal(untouched.report, "released");
const month = (offset, date = 1) => { const now = new Date(); return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, date)).toISOString().slice(0, 10); }, day = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const record = { schema: "gefi.institutional-rehearsal/v1", startedAt: new Date().toISOString(), data: "synthetic", steps: [], refusals: [], withoutPage: [], notMeasured: ["cost per reviewed workflow: no run carries a cost yet (#1523)", "decision errors by people: every person here is a script", "time a person needs: seconds below are a script's"],
  thresholds: null, releaseDecision: "none: no thresholds are registered, and #1287 and production authorization are separate" };
let clock = Date.now();
const step = (name, by) => { record.steps.push({ name, by, seconds: Math.round((Date.now() - clock) / 100) / 10 }); clock = Date.now(); };
const refused = (what, sentence) => record.refusals.push({ what, sentence });

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }), errors = [], pages = {};
/** One browser per person for the whole case, so what stays on an open page after access ends is seen too. */
async function as(person, path) {
  if (!pages[person]) {
    const page = pages[person] = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, timezoneId: "America/Toronto" })).newPage(); page.setDefaultTimeout(15_000);
    page.on("pageerror", error => errors.push(`${person}: ${error}`));
    for (const relay of ["control", "workspace"]) await page.route(`${base}/api/${relay}/**`, route => route.continue({ headers: { ...route.request().headers(), authorization: `Bearer gho_${person}` } }));
  }
  if (path) { await pages[person].goto(base + path, { waitUntil: "networkidle" }); await pages[person].waitForTimeout(700); }
  return pages[person];
}
const part = (page, name) => page.getByRole("region", { name, exact: true }), said = (page, text) => page.getByRole("status").getByText(text).first().waitFor(), alert = (page, text) => page.getByRole("alert").getByText(text).first().waitFor();
const choose = (page, name, value) => page.getByRole("combobox", { name, exact: true }).selectOption(value);
async function files(person) { const page = await as(person, "/data/uploads"); await choose(page, "Project", project); await page.getByText("Send a file", { exact: true }).waitFor(); return page; }
async function cashPlan(person) { const page = await as(person, "/data/cash-plan"); await choose(page, "Project", project); await part(page, "Models and scenarios").waitFor(); return page; }
async function openFile(person) { const page = await files(person); await page.getByRole("list", { name: "Files" }).getByRole("button").first().click(); return page; }
async function decideFile(person) {
  const page = await openFile(person);
  await page.getByRole("button", { name: "Show the rows as they were read" }).click(); await part(page, "Rows as they were read").waitFor();
  await choose(page, "Your decision", "admit"); await part(page, "Decide as the second person").getByLabel("Reason", { exact: true }).fill("Agrees with the bank statement"); await page.getByRole("button", { name: "Record decision" }).click();
  return page;
}
async function cash(person, runId) {
  const page = await as(person, "/reviews/cash");
  await page.getByLabel("Authorized project").selectOption(project); await page.getByRole("button", { name: new RegExp(`^Open run ${runId}`) }).click(); await page.getByTestId("authorized-closing").waitFor();
  return page;
}
async function reviewRun(runId) {
  const page = await cash("finance", runId), review = part(page, "Review of this result"), closing = await page.getByTestId("authorized-closing").innerText();
  await review.getByLabel(/^Reviewer member IDs/).fill(`${people.chair} ${people.risk}`); await review.getByLabel("Reason for review").fill("Month-end plan"); await review.getByRole("button", { name: /^Request review of run/ }).click();
  await review.getByTestId("review-status").waitFor();
  const reviewId = await review.getByTestId("review-status").locator("code").innerText();
  for (const person of ["chair", "risk"]) {
    const reader = await cash(person, runId), form = part(reader, "Review of this result");
    assert.equal(await reader.getByTestId("authorized-closing").innerText(), closing, "every person sees the same figure");
    await form.getByRole("radio", { name: "Approve this exact result" }).check(); await form.getByLabel("Decision reason").fill("Recomputed"); await form.getByRole("button", { name: "Record decision" }).click();
    await form.getByRole("list", { name: "Assigned reviewers" }).getByText(new RegExp(`${people[person]}.*approve`)).waitFor();
  }
  return { runId, reviewId, closing };
}
async function report(person) { const page = await as(person, "/reports/institutional"); await choose(page, "Project", project); await page.getByRole("list", { name: "Reports" }).getByRole("button").first().click(); await page.getByTestId("report-status").waitFor(); return page; }
const status = page => page.getByTestId("report-status").innerText();
async function source(scope, run) { await scope.getByLabel("Approved cash run ID").fill(run.runId); await scope.getByLabel("Its cash review ID").fill(run.reviewId); await scope.getByLabel(/^Reviewer member IDs/).fill(`${people.chair}, ${people.risk}`); }
async function decideReport(person) { const page = await report(person); await page.getByRole("combobox", { name: /^Your decision/ }).selectOption("approve"); await page.getByLabel("Reason", { exact: true }).first().fill("Figures agree with the run"); await page.getByRole("button", { name: "Record decision" }).click(); await page.getByText("Decision recorded.").waitFor(); return page; }

try {
  // Upload and check against the books. The person who sent the file cannot accept it.
  // The project's manager names who may send files, and creates the dataset with its terms.
  let finance = await as("finance", "/data/setup"); await choose(finance, "Project", project); await finance.getByText("Nobody yet.").waitFor();
  assert.equal(await finance.getByRole("button", { name: "Create dataset" }).count(), 0, "managing a project does not make someone a sender");
  await choose(finance, "Person", people.finance); await finance.getByRole("button", { name: "Let them send files" }).click(); await said(finance, "They can send files now.");
  const making = part(finance, "Create a dataset"); await making.getByLabel("Name", { exact: true }).fill("Our cash ledger"); await making.getByLabel(/^Last day it may be used/).fill(day(365)); await making.getByRole("button", { name: "Create dataset" }).click(); await said(finance, "The dataset is ready for its first file."); step("Name a sender and create the dataset", "finance");
  finance = await files("finance");
  const rows = ["Entry,Type,Date,Party,Invoice,Currency,Amount,Reverses", `E1,invoice,${month(-1, 2)},Fictional Acme,INV-1,USD,"1,200.00",`, `E2,receipt,${month(-1, 10)},Fictional Acme,INV-1,USD,"1,200.00",`, `E3,disbursement,${month(-1, 28)},Fictional Rent,,USD,"1,500.00",`];
  await finance.getByText("Send a file", { exact: true }).click();
  await part(finance, "Files in a project").getByRole("combobox", { name: "Dataset", exact: true }).selectOption({ label: "Our cash ledger" });
  await finance.getByLabel(/^File \(CSV/).setInputFiles({ name: "ledger.csv", mimeType: "text/csv", buffer: Buffer.from(rows.join("\r\n") + "\r\n") });
  await finance.getByRole("button", { name: "Send file" }).click(); await said(finance, "The file arrived complete."); step("Send the institution's file", "finance");
  await choose(finance, "Entry number", "Entry"); await finance.getByLabel(/^Number of rows/).fill("3");
  for (const [label, value] of [["Cash at the start in USD", "10,300.00"], ["Owed to you at the start in USD", "0"], ["Cash at the end in USD", "10,000.00"], ["Owed to you at the end in USD", "0"]]) await finance.getByLabel(label).fill(value);
  await finance.getByRole("button", { name: "Compare", exact: true }).click(); await said(finance, "The file agrees with your totals."); step("Compare it with the books", "finance");
  const waiting = (await api("finance", "GET", `/v1/projects/${project}/dataset-uploads`)).body, upload = (waiting.items ?? waiting.uploads ?? waiting)[0].id, snapshot = `upload-${upload}`;
  await decideFile("risk"); await said(pages.risk, "Accepted. It is now a version of the dataset."); step("Accept it as a second person", "risk");
  // One person asks to use the file for the plan and its challenger, and a second one decides after reading what changes.
  finance = await cashPlan("finance"); await finance.getByText("No file is allowed yet").first().waitFor(); const ask = part(finance, "Ask to use files");
  for (const name of Object.values(facts.names)) await ask.getByRole("checkbox", { name, exact: true }).check();
  await ask.getByRole("checkbox", { name: new RegExp(snapshot.slice(-8)) }).check(); await ask.getByLabel("What you need them for").fill("Month-end plan"); await ask.getByRole("button", { name: "Ask for a decision" }).click(); await said(finance, "Your request is recorded.");
  assert.equal(await finance.getByRole("button", { name: "Record decision" }).count(), 0, "nobody decides their own request"); refused("Decide on one's own request", await finance.getByTestId("request").getByText(/^(Someone|You)/).innerText()); step("Ask to use the file in the cash model", "finance");
  const second = await cashPlan("risk"), request = second.getByTestId("request"); assert.match(await request.innerText(), /calculations become possible/); await request.getByRole("radio", { name: "Allow these files" }).check(); await request.getByLabel("Why").fill("The file is the accepted one"); await request.getByRole("button", { name: "Record decision" }).click(); await said(second, "Your decision is recorded."); step("Allow it as a second person", "risk");

  // The plan and a challenger on the same file, both started on the page.
  finance = await cashPlan("finance");
  const start = async scenario => {
    const card = finance.getByRole("article", { name: facts.names[scenario], exact: true }), input = facts.inputs[scenario], major = minor => (Number(minor) / 100).toFixed(2);
    await card.getByText(`Calculate ${facts.names[scenario]}`, { exact: true }).click(); await card.getByLabel("First month").fill(month(1).slice(0, 7)); await card.getByLabel("Number of months").fill(String(input.horizonMonths));
    await card.getByLabel(/^Cash at the start/).fill(major(input.openingCashMinor)); await card.getByLabel(/^Lowest cash you accept/).fill(major(input.thresholdMinor)); await card.getByRole("button", { name: "Calculate", exact: true }).click();
    await finance.getByTestId("calculated").getByText(facts.names[scenario]).waitFor(); return new URL(await finance.getByTestId("calculated").getByRole("link").getAttribute("href"), base).searchParams.get("run");
  };
  const runs = [await start("base"), await start("downside")]; step("Calculate the plan and a challenger", "finance");
  const plan = await reviewRun(runs[0]); step("Two reviewers approve the plan", "finance, chair, risk");
  const challenger = await reviewRun(runs[1]); step("Two reviewers approve the challenger", "finance, chair, risk");
  assert.notEqual(plan.closing, challenger.closing); record.figures = { plan: plan.closing, challenger: challenger.closing };

  // The report waits for both reviewers. The plan is challenged, and the corrected version needs both again.
  finance = await as("finance", "/reports/institutional"); await choose(finance, "Project", project); await finance.getByText("Prepare a report", { exact: true }).click(); await source(finance, plan); await finance.getByRole("button", { name: "Prepare report" }).click();
  await finance.getByText("Report prepared. Its reviewers can now decide.").waitFor(); assert.equal(await status(finance), "Not released");
  await decideReport("chair"); assert.equal(await status(pages.chair), "Not released"); await decideReport("risk"); assert.equal(await status(pages.risk), "Released"); step("Prepare and release the report", "finance, chair, risk");
  await report("finance"); await finance.getByText("Prepare a copy", { exact: true }).click(); await finance.getByLabel("Recipient member ID").fill(people.board); await finance.getByLabel(/^Purpose/).fill("board-meeting"); await finance.getByLabel("Last day it can be opened").fill("2098-01-01");
  for (const name of ["Closing cash", "Lowest month-end cash"]) await finance.getByRole("checkbox", { name }).check();
  await finance.getByRole("button", { name: "Prepare copy" }).click();
  const denied = finance.getByRole("alert").filter({ hasText: /\S/ }).first(); await denied.waitFor(); refused("Send figures from the institution's own file to someone else", (await denied.innerText()).split("\n").at(-1)); step("Try to send a copy out", "finance");
  await finance.getByText("Correct this report from another run", { exact: true }).click(); const corrections = part(finance, "Corrections"); await source(corrections, challenger); await corrections.getByLabel("What was wrong").fill("Receipts were too hopeful"); await corrections.getByRole("button", { name: "Prepare corrected version" }).click();
  await finance.getByText("Corrected version prepared.").first().waitFor(); assert.equal(await status(finance), "Not released");
  await decideReport("chair"); await decideReport("risk"); assert.equal(await status(pages.risk), "Released"); await pages.risk.getByText(challenger.closing).first().waitFor(); await pages.risk.screenshot({ path: `${output}/corrected-report.png`, fullPage: true }); step("Challenge the plan and release the corrected version", "finance, chair, risk");
  const reader = await report("reader"); assert.equal(await status(reader), "Released"); await reader.getByText(challenger.closing).first().waitFor();
  const open = await cash("audit", challenger.runId); await open.getByText(challenger.closing).first().waitFor();

  // An auditor takes a fixed copy of the audit history, checks it and notes its SHA-256.
  finance = await as("finance", "/admin/activity/exports"); await finance.getByText("Give someone access for a limited time").click(); const give = finance.getByRole("form", { name: "Give access" });
  await give.getByRole("combobox", { name: "Person" }).selectOption(people.audit); for (const kind of ["Dataset files", "Cash calculations", "Reports"]) await give.getByRole("checkbox", { name: kind, exact: true }).check();
  await give.getByLabel("Version of the policy that allows it").fill("policy-1"); await give.getByLabel("From, in UTC").fill(day(0)); await give.getByLabel("Until the end of, in UTC, at most 90 days").fill(day(30)); await give.getByLabel("Reason").fill("Yearly review"); await give.getByRole("button", { name: "Give access" }).click(); await said(finance, "They can make exports now.");
  const auditContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 }), auditor = await auditContext.newPage(); auditor.setDefaultTimeout(15_000);
  for (const relay of ["control", "workspace"]) await auditor.route(`${base}/api/${relay}/**`, route => route.continue({ headers: { ...route.request().headers(), authorization: "Bearer gho_audit" } }));
  const audits = async () => { await auditor.goto(`${base}/admin/activity/exports`, { waitUntil: "networkidle" }); await auditor.waitForTimeout(700); return auditor.getByRole("article").first(); };
  await audits(); await auditor.getByText("Make an export", { exact: true }).click(); await auditor.getByRole("form", { name: "Make an export" }).getByRole("button", { name: "Fix the export now" }).click(); await said(auditor, "The export is fixed.");
  const card = auditor.getByRole("article").first(); await card.getByRole("button", { name: "Read and check it" }).click(); await card.getByText(/^All \d+ records are here, in order and unchanged\./).waitFor();
  const noted = await card.locator("code").first().innerText(), [download] = await Promise.all([auditor.waitForEvent("download"), card.getByRole("button", { name: "Save the export as a file" }).click()]), saved = readFileSync(await download.path());
  const kinds = new Set(JSON.parse(saved).rows.map(row => row.kind)), missing = ["dataset_upload.completed", "dataset_upload.checked", "dataset_upload.reviewed", "financial.cash.passed", "financial.cash.review.decided", "report.issue.recorded", "report.review.recorded"].filter(kind => !kinds.has(kind));
  record.evidence = { kinds: [...kinds].sort(), missing }; assert.deepEqual(missing, [], "the audit history names every step"); step("Export and check the audit history", "finance, audit");

  // One reviewer leaves. The page that was open shows nothing at the next question, and both releases lose that approval.
  finance = await as("finance", "/admin/access"); const change = part(finance, "Change someone's access"); await change.getByRole("combobox", { name: "Person", exact: true }).selectOption(people.risk); await change.getByRole("combobox", { name: "Change", exact: true }).selectOption({ label: "Remove from the organization" }); await change.getByRole("button", { name: "Show what this ends" }).click();
  const trial = finance.getByRole("group", { name: "What this change ends" }); await trial.waitFor(); assert.match(await trial.innerText(), new RegExp(challenger.runId)); await trial.getByRole("button", { name: "Make this change now" }).click(); await said(finance, "Done, and recorded.");
  await pages.risk.getByRole("list", { name: "Reports" }).getByRole("button").first().click(); await pages.risk.getByText(challenger.closing).first().waitFor({ state: "detached" });
  const gone = "You are no longer a member of this organization."; await alert(pages.risk, gone); assert.equal((await api("risk", "GET", `/v1/projects/${project}/reports`)).status, 403); refused("A removed reviewer reads the report", gone); assert.equal(await status(await report("finance")), "Not released"); step("Remove a reviewer", "finance");

  // The institution withdraws its file. Results, report and rows stop, on pages that were open as well.
  finance = await openFile("finance"); await finance.getByText("Withdraw this file", { exact: true }).click(); await part(finance, "Correct or withdraw").getByLabel("Reason", { exact: true }).fill("Sent in error"); await finance.getByRole("button", { name: "Withdraw for good" }).click(); await said(finance, "Withdrawn. The file is deleted");
  await open.getByRole("button", { name: new RegExp(`^Open run ${challenger.runId}`) }).click(); await open.getByText(challenger.closing).first().waitFor({ state: "detached" });
  const lapsed = async () => { const page = await report("reader"), text = await page.locator("main").innerText(); assert.equal(await status(page), "Not released"); assert.match(text, /The data provider.s permission for the data behind this report has ended\./, "the page says why"); return text; };
  const stopped = await lapsed(); assert.ok(!stopped.includes(challenger.closing), "the report no longer shows a figure"); await reader.screenshot({ path: `${output}/after-withdrawal.png`, fullPage: true });
  const ended = async () => ({ artifact: (await api("audit", "GET", `/v1/financial/cash-runs/${challenger.runId}/artifact`)).status, rows: (await api("finance", "GET", `/v1/projects/${project}/dataset-uploads/${upload}/rows`)).status});
  const after = await ended(); for (const what of ["artifact", "rows"]) assert.notEqual(after[what], 200, what); refused("Read a result or a row after the withdrawal", JSON.stringify(after)); step("Withdraw the file", "finance");

  // The database is restored elsewhere. Nothing that ended comes back, and the auditor's noted SHA-256 still matches.
  const left = await operator("/operator/exit"); assert.equal(left.ok, true); assert.ok(left.withheld > 0, "withdrawn values are not in the exit package"); step("Export the exit package", "operator");
  assert.deepEqual(await operator("/operator/restore"), { auditChains: true }); step("Restore the database", "operator");
  assert.equal(await lapsed(), stopped, "the report reads the same after the restore"); assert.deepEqual(await ended(), after); assert.equal((await api("risk", "GET", `/v1/projects/${project}/reports`)).status, 403);
  const again = await audits(); assert.equal(await again.locator("code").first().innerText(), noted); await again.getByRole("button", { name: "Read and check it" }).click(); await again.getByText(/^All \d+ records are here, in order and unchanged\./).waitFor();
  const check = part(auditor, "Check a saved export"); await check.getByLabel("The file").setInputFiles({ name: "export.json", mimeType: "application/json", buffer: saved }); await check.getByLabel("The SHA-256 noted when it was made").fill(noted); await check.getByRole("button", { name: "Check it" }).click(); await check.getByRole("status").getByText(/^Unchanged and complete/).waitFor();
  const restored = await operator("/operator/exit"); assert.deepEqual([restored.ok, restored.withheld], [true, left.withheld]); step("Read the case again from the restored database", "reader, audit, operator");

  assert.deepEqual(await operator("/second-institution"), untouched, "no row of the second institution changed"); record.secondInstitution = { tables: Object.keys(untouched.rows).length, changed: 0, report: untouched.report };
  assert.deepEqual(errors, []); record.seconds = Math.round(record.steps.reduce((sum, row) => sum + row.seconds, 0));
  writeFileSync(`${output}/rehearsal.json`, `${JSON.stringify(record, null, 2)}\n`);
  console.log("institutional rehearsal browser check passed", JSON.stringify({ steps: record.steps.length, seconds: record.seconds, figures: record.figures, refusals: record.refusals }));
} catch (error) {
  console.error("done:", record.steps.map(row => row.name).join(" > "), "page errors:", errors);
  for (const [i, page] of browser.contexts().flatMap(context => context.pages()).entries()) { console.error("alerts:", page.url(), await page.getByRole("alert").allInnerTexts(), "status:", await page.getByRole("status").allInnerTexts()); await page.screenshot({ path: `${output}/failed-${i}.png`, fullPage: true }); }
  throw error;
} finally { await browser.close(); }
