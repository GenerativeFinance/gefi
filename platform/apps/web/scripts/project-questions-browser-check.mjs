// #1558: ask a question about one assumption of a cash result, let it stop the approval, answer it from the inbox, and ask one again of a corrected funding
// application. In the browser, through the real web relay and the real API on PostgreSQL. Synthetic data; nobody is contacted.
// It uses institutional-reports-fixture-server.mts (see its header).
//   API_INTERNAL_URL=http://127.0.0.1:4404 next start …; then
//   WEB_TEST_URL=http://127.0.0.1:3000 FIXTURE_URL=http://127.0.0.1:4404 node scripts/project-questions-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000", fixture = process.env.FIXTURE_URL || "http://127.0.0.1:4404";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-project-questions";
mkdirSync(output, { recursive: true });
const { base: approved, project } = await (await fetch(`${fixture}/__fixture/facts`)).json();
const api = async (person, path, body) => { const answer = await fetch(fixture + path, { method: body ? "POST" : "GET", headers: { authorization: `Bearer gho_${person}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, ...(body && { body: JSON.stringify(body) }) }); const data = await answer.json(); assert.ok(answer.ok, `${path}: ${JSON.stringify(data)}`); return data; };
const members = (await api("finance", "/v1/members")).items, id = name => members.find(row => row.displayName === name).userId;
const funding = `/v1/projects/${project}/funding`;

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }), errors = [];
async function as(person, path, width = 1280) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, timezoneId: "Europe/Zurich" })).newPage(); page.setDefaultTimeout(15_000); page.setDefaultNavigationTimeout(60_000); // The network is never idle on the cash page: it leaves the body of one refused request unread. So every step waits for content.
  page.on("pageerror", error => errors.push(`${person}: ${error}`));
  for (const area of ["control", "workspace"]) await page.route(`${base}/api/${area}/**`, route => route.continue({ headers: { ...route.request().headers(), authorization: `Bearer gho_${person}` } }));
  await page.goto(base + path); await page.waitForTimeout(500);
  return page;
}
const part = (page, name) => page.getByRole("region", { name, exact: true }), said = (page, text) => page.getByRole("status").getByText(text).waitFor(), questions = page => part(page, "Questions");
const choose = (where, name, value) => where.getByRole("combobox", { name, exact: true }).selectOption(value);
const fits = async (page, where) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `no sideways scrolling: ${where}`);
async function ask(page, question, about, who) {
  const all = questions(page); await all.getByText("Ask a question", { exact: true }).click();
  const form = all.getByRole("form", { name: "Ask a question" });
  await form.getByRole("textbox", { name: "Your question" }).fill(question); await choose(form, "About", about); await choose(form, "Who answers", who); await form.getByLabel("Answer by").fill("2098-01-31");
  await form.getByRole("button", { name: "Send question" }).click(); await said(page, "Question recorded.");
}
async function answer(page, question, text) {
  const all = questions(page); await all.getByLabel(`Answer: ${question}`, { exact: true }).click();
  const form = all.getByRole("form", { name: "Answer", exact: true });
  await form.getByRole("textbox", { name: "Your answer" }).fill(text); await form.getByLabel("The document that shows it").setInputFiles({ name: "minutes.txt", mimeType: "text/plain", buffer: Buffer.from("Synthetic minutes") });
  await form.getByText(/Only this is stored: SHA-256/).waitFor(); await form.getByRole("button", { name: "Send answer" }).click(); await said(page, "Answered. This approves nothing.");
}

try {
  // A calculated result that nobody has approved. Its review is requested on the page.
  const { input } = await api("finance", `/v1/financial/cash-runs/${approved.runId}`), run = await api("finance", "/v1/financial/cash-runs", input), cash = `/reviews/cash?project=${project}&run=${run.runId}`;
  const finance = await as("finance", cash), review = page => part(page, "Review of this result");
  await review(finance).getByLabel("Reviewer member IDs (comma or space separated)").fill(id("chair")); await review(finance).getByLabel("Reason for review").fill("Monthly result");
  await review(finance).getByRole("button", { name: /Request review of run/ }).click(); await review(finance).getByTestId("review-status").getByText(/Pending/).waitFor();

  // The reviewer asks about the threshold. Then nobody can approve, and typed text stays.
  const chair = await as("chair", cash), why = "Why is the threshold this low?";
  await ask(chair, why, "assumption threshold", `${id("finance")} preparer`);
  const { input: used } = await api("finance", `/v1/financial/cash-runs/${run.runId}/artifact`), amount = `${(Number(used.thresholdMinor) / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })} USD`;
  await questions(chair).getByText(`Cash threshold: ${amount}`).waitFor(); await questions(chair).getByText("Open. Nobody can approve until it is answered.").waitFor();
  assert.equal(await questions(chair).getByLabel(`Answer: ${why}`).count(), 0, "nobody answers their own question");
  const decide = async () => { await review(chair).getByRole("radio", { name: "Approve this exact result" }).check(); await review(chair).getByLabel("Decision reason").fill("Recomputed"); await review(chair).getByRole("button", { name: "Record decision" }).click(); };
  await decide(); await chair.getByRole("alert").getByText("A question about this result is still open").waitFor();
  assert.equal(await review(chair).getByLabel("Decision reason").inputValue(), "Recomputed");
  await chair.screenshot({ path: `${output}/result-stopped.png`, fullPage: true });

  // The person asked finds it in their list, without its text, and answers it on a phone with the keyboard's focus order intact.
  const phone = await as("finance", "/reviews/cash", 390), inbox = part(phone, "Questions for you");
  assert.doesNotMatch(await inbox.innerText(), /threshold|USD/);
  await inbox.getByRole("link", { name: new RegExp(`^${project}: a cash result, by 2098-01-31`) }).press("Enter"); await questions(phone).getByText(why, { exact: true }).waitFor(); await fits(phone, "result, 390 px");
  await answer(phone, why, "The board set it in January"); await questions(phone).getByText("Answered", { exact: true }).waitFor();
  await questions(phone).screenshot({ path: `${output}/answered-phone.png` });
  // The answer approved nothing. The reviewer still decides.
  await chair.reload(); await review(chair).getByTestId("review-status").getByText(/Pending/).waitFor();
  await decide(); await review(chair).getByTestId("review-status").getByText(/Approved/).waitFor();

  // An application. Its first version is asked about, then the amount is corrected.
  const { gap } = await api("finance", `${funding}/gaps`, { datedRunId: approved.runId, planRunId: approved.runId, entityId: "company", cutoff: "2026-01-05", start: "2026-02-01", reserveMinor: "900000", restrictedOpeningMinor: "0", restrictedOpeningSource: "fictional", datedReceipts: [], planReceipts: [], contributions: [] });
  const save = minor => api("finance", `${funding}/applications`, { fundingGap: gap, application: { id: "asked", projectId: project, applicantId: "applicant", preparedBy: id("finance"), audienceId: "fictional-funder", notice: { id: "call-1", revision: "r1" }, fundingGapRunDigest: gap.calculationSha256, requested: { currency: "USD", minor }, matchMinor: "0",
    budget: [{ id: "b1", label: "Pilot", minor, funding: "requested", confidential: false }], milestones: [{ id: "m1", dueOn: "2097-09-01" }], claims: [], attachments: [], requiredAttachmentIds: [] } });
  await save("140000");
  const open = async page => { await page.getByRole("option", { name: "Choose a project" }).waitFor({ state: "attached" }); await page.getByRole("combobox", { name: "Project", exact: true }).selectOption(project); await part(page, "Applications").getByRole("button", { name: "asked", exact: true }).click(); await questions(page).waitFor(); };
  const reviewer = await as("chair", "/funding/applications"), margin = "Is the margin included?";
  await open(reviewer); await ask(reviewer, margin, "metric requested", `${id("finance")} preparer`);
  await reviewer.getByRole("list", { name: "Before a file can be made" }).getByText("An important question about this application is still open.").waitFor();
  await save("150000"); await reviewer.reload(); await open(reviewer);
  await questions(reviewer).getByText("Amount asked for: 1,400.00 USD when it was asked, 1,500.00 USD now").waitFor();
  await reviewer.screenshot({ path: `${output}/application-changed.png`, fullPage: true });
  await questions(reviewer).getByLabel(`Ask again of this version: ${margin}`).click(); await said(reviewer, "Asked again of this version.");
  // From the list straight to the application.
  const worker = await as("finance", "/funding/applications");
  await part(worker, "Questions for you").getByRole("button", { name: new RegExp(`^${project}: a funding application`) }).click(); await questions(worker).getByText(margin, { exact: true }).waitFor(); await answer(worker, margin, "Yes, in the new amount");
  await reviewer.reload(); await open(reviewer);
  const form = part(reviewer, "Review what the funder would get"); await choose(form, "Your decision", "approve"); await form.getByLabel("Reason").fill("Reconciled"); await form.getByRole("button", { name: "Record decision" }).click();
  await said(reviewer, "Your decision is recorded for exactly this version.");
  // A plain reader sees where the application stands and none of the questions about it.
  const reader = await as("reader", "/funding/applications"); await reader.getByRole("combobox", { name: "Project", exact: true }).selectOption(project); await part(reader, "Applications").getByRole("button", { name: "asked", exact: true }).click(); await reader.getByTestId("stage").waitFor(); await reader.getByText("You can see where this application stands, but not what is in it.").waitFor(); await reader.waitForTimeout(1000);
  assert.equal(await questions(reader).count(), 0); assert.doesNotMatch(await reader.locator("main").innerText(), /margin/);
  for (const width of [320, 390, 1024, 1440]) { await reviewer.setViewportSize({ width, height: 900 }); await fits(reviewer, `application, ${width} px`); }
  assert.deepEqual(errors, []);
  console.log("project questions browser check passed");
} catch (error) {
  for (const context of browser.contexts()) for (const [n, page] of context.pages().entries()) { await page.screenshot({ path: `${output}/failed-${browser.contexts().indexOf(context)}-${n}.png`, fullPage: true }).catch(() => {}); console.log("alerts:", await page.getByRole("alert").allInnerTexts().catch(() => [])); }
  throw error;
} finally { await browser.close(); }
