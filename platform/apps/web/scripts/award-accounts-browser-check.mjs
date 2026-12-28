// #1573: the money side of an award. Money terms, a receipt, a cost charged to the award, a report a second person approves, its file for a recipient, a corrected
// invoice and access that ends. In the browser, through the real web relay and the real API on PostgreSQL. Everything is fictional and nothing is paid or sent.
// The award is put on record through the API here; funding-records-browser-check.mjs does that part in the browser.
// It uses institutional-reports-fixture-server.mts (see its header).
//   API_INTERNAL_URL=http://127.0.0.1:4404 next start …; then
//   WEB_TEST_URL=http://127.0.0.1:3000 FIXTURE_URL=http://127.0.0.1:4404 node scripts/award-accounts-browser-check.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000", fixture = process.env.FIXTURE_URL || "http://127.0.0.1:4404", output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-award-accounts";
mkdirSync(output, { recursive: true });
const { people, base: approved, project } = await (await fetch(`${fixture}/__fixture/facts`)).json(), funding = `/v1/projects/${project}/funding`, sha = text => createHash("sha256").update(text).digest("hex");
const api = async (person, path, body) => { const answer = await fetch(fixture + path, { method: body ? "POST" : "GET", headers: { authorization: `Bearer gho_${person}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, ...(body && { body: JSON.stringify(body) }) }); return { status: answer.status, body: await answer.json() }; };
const post = async (person, path, body) => { const answer = await api(person, path, body); assert.ok(answer.status < 300, `${path} ${JSON.stringify(answer.body)}`); return answer.body; };
const audit = (await api("finance", "/v1/members")).body.items.find(row => row.displayName === "audit").userId, day = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10), year = day(0).slice(0, 4);
{
  const { gap } = await post("finance", `${funding}/gaps`, { datedRunId: approved.runId, planRunId: approved.runId, entityId: "company", cutoff: "2026-01-05", start: "2026-02-01", reserveMinor: "900000", restrictedOpeningMinor: "0", restrictedOpeningSource: "bank-letter", datedReceipts: [], planReceipts: [], contributions: [] });
  const at = `${funding}/applications/pilot`, now = () => new Date(Date.now() - 1000).toISOString(), external = () => ({ externalReference: "REF-1", evidenceDigest: sha("letter"), occurredAt: now(), sourceTimeZone: "UTC" });
  const { packageDigest } = await post("finance", `${funding}/applications`, { fundingGap: gap, application: { id: "pilot", projectId: project, applicantId: "company", preparedBy: people.finance, audienceId: "fictional-funder", notice: { id: "call-1", revision: "r1" }, fundingGapRunDigest: gap.calculationSha256, requested: { currency: "USD", minor: "10000000" }, matchMinor: "0",
    budget: [{ id: "b1", label: "Pilot", minor: "10000000", funding: "requested", confidential: false }], milestones: [{ id: "m1", dueOn: day(200) }], claims: [], attachments: [], requiredAttachmentIds: [] } });
  await post("finance", `${at}/notices`, { notice: { id: "call-1", revision: "r1", state: "open", deadline: `${day(30)}T12:00:00Z`, currency: "USD", ceilingMinor: "10000000" }, sourceDigest: sha("call") });
  await post("chair", `${at}/reviews`, { packageDigest, decision: "approve", reason: "Fits", conditions: [], dissent: [] });
  assert.equal((await post("finance", `${at}/exports`, {})).exported, true); await new Promise(done => setTimeout(done, 1200));
  await post("finance", `${at}/submissions`, { id: "stated", kind: "submission_stated", submissionId: "s1", packageDigest, noticeRevision: "r1", replaces: null, ...external() });
  await post("audit", `${at}/submissions`, { id: "check", kind: "acknowledgment_checked", submissionId: "s1", packageDigest, matches: true, discrepancy: null, ...external() });
  await post("finance", `${at}/submissions`, { id: "award", kind: "award_recorded", submissionId: "s1", ...external(), amount: { currency: "USD", minor: "10000000" }, restrictions: ["Pilot only"], outstandingConditions: [], acceptedTermsDigest: sha("terms") });
  await post("finance", `${at}/obligations`, { obligations: [{ id: "pilot-done", submissionId: "s1", termsDigest: sha("terms"), clause: "Deliver", kind: "milestone", milestoneId: "m1", dueOn: day(200), timeZone: "Europe/Zurich", ownerId: people.finance, reviewerId: people.chair, requiredEvidence: ["final-report"] }] });
}
const stored = async () => (await api("finance", `${funding}/awards`)).body;

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }), errors = [];
async function as(person, width = 1280, path = "/funding/awards", ready = page => part(page, "Award pilot")) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, timezoneId: "Europe/Zurich" })).newPage(); page.setDefaultTimeout(10_000);
  page.on("pageerror", error => errors.push(`${person}: ${error}`));
  for (const path of ["control", "workspace"]) await page.route(`${base}/api/${path}/**`, route => route.continue({ headers: { ...route.request().headers(), authorization: `Bearer gho_${person}` } }));
  await page.goto(`${base}${path}`, { waitUntil: "networkidle" });
  await page.getByRole("combobox", { name: "Project", exact: true }).selectOption(project); await ready(page).waitFor();
  return page;
}
const part = (page, name) => page.getByRole("region", { name, exact: true }), said = (page, text) => page.getByRole("status").getByText(text).waitFor(), alert = (page, text) => page.getByRole("alert").getByText(text).waitFor();
const choose = (where, name, value) => where.getByRole("combobox", { name, exact: true }).selectOption(value), fill = async (where, values) => { for (const [label, value] of Object.entries(values)) await where.getByLabel(label, { exact: true }).fill(value); };
const press = (where, name) => where.getByRole("button", { name, exact: true }).click(), unfold = (where, text) => where.getByText(text, { exact: true }).click();
const attach = async (form, label, text) => { await form.getByLabel(label).setInputFiles({ name: "document.txt", mimeType: "text/plain", buffer: Buffer.from(text) }); await form.getByText(sha(text)).waitFor(); };
/** The value beside a term of the first list of facts in this part. */
const fact = (where, term) => where.locator("dt", { hasText: new RegExp(`^${term}$`) }).first().locator("xpath=following-sibling::dd[1]").innerText();

try {
  const finance = await as("finance"), award = part(finance, "Award pilot"), costs = part(finance, "Costs");
  await award.getByText("Enter the money terms of this award first.").waitFor(); await award.getByText(/pilot-done, due .*: Open\. Missing: final-report/).waitFor();
  assert.equal(await award.getByText("Record money that arrived").count(), 0);
  await unfold(award, "Enter the money terms");
  await fill(award, { "Costs count from": `${year}-01-01`, "Costs no longer count from": `${Number(year) + 2}-01-01`, Name: "research", "Budget in USD": "80,000", "Paid only at the end, in USD": "100000.01" });
  await press(award, "Save the money terms"); await alert(finance, "More is held back than the award is worth.");
  assert.equal((await stored()).awards[0].terms, null);
  await fill(award, { "Paid only at the end, in USD": "10000" }); await press(award, "Save the money terms"); await said(finance, "Money terms saved.");

  await unfold(award, "Record money that arrived");
  await fill(award, { "Name of this receipt": "first", "Day it arrived": day(-5), "Amount in USD": "40,000.00", "Reference of the bank": "TX-1" }); await attach(award, "Bank document", "Bank letter"); await press(award, "Record this receipt"); await said(finance, "Receipt recorded.");
  await unfold(costs, "Add a cost");
  await fill(costs, { "Name of this cost": "lab", "What it was for": "Laboratory", "Day it was paid": day(-3), "Kind of cost": "research", "Part that an award may pay": "15000" }); await attach(costs, "Paid invoice", "Invoice 1"); await press(costs, "Record this cost"); await said(finance, "Cost recorded.");
  await press(costs, "lab: Laboratory");
  const lab = finance.getByRole("region", { name: "Cost lab", exact: true }), charge = async amount => { await fill(lab, { "Amount this award pays in USD, 0 for none": amount }); await press(lab, "Charge it to this award"); };
  await charge("15000.01"); await alert(finance, "The awards together would pay more than this cost.");
  await charge("15000"); await said(finance, "Charged to the award.");
  // The example of the issue: USD 100,000 promised, 40,000 arrived, 15,000 spent.
  assert.deepEqual(await Promise.all(["Promised", "Arrived", "Still to come", "Spent under the award", "Arrived and not spent"].map(term => fact(award, term))), ["100,000.00 USD", "40,000.00 USD", "60,000.00 USD, of which 10,000.00 USD only at the end", "15,000.00 USD", "25,000.00 USD"]);
  await award.getByText(/The 25,000\.00 USD left may only be spent on this award, not on other salaries or bills/).waitFor();
  await finance.screenshot({ path: `${output}/award.png`, fullPage: true });

  // A funding need starts with the award money that was left before its cash result starts. The later receipt is not in it.
  const early = { id: "early", applicationId: "pilot", date: "2025-12-20", amountMinor: "50000", settlementRef: "TX-0", evidenceSha256: sha("Early letter") };
  await post("finance", `${funding}/awards/receipts`, { ...early, after: 0, voided: false });
  const need = await as("finance", 390, "/funding/applications", page => part(page, "How much is needed, and by when")), gaps = part(need, "How much is needed, and by when");
  const ask = async () => { await unfold(gaps, "Calculate from approved cash results"); await fill(gaps, { "Dated cash result (run identifier)": approved.runId }); await press(gaps, "Read these results"); };
  await ask();
  const left = gaps.getByRole("group", { name: "Money left from awards" }); await left.getByText("pilot: 500.00 USD").waitFor();
  assert.equal(await gaps.getByLabel("Cash at the start that may not be spent on this, in USD").inputValue(), "500.00");
  assert.match(await gaps.getByLabel("Where that restriction is recorded").inputValue(), /^award-accounts:[0-9a-f]{64}$/);
  assert.ok(await need.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), "no sideways scrolling at 390 px");
  await left.locator("xpath=..").screenshot({ path: `${output}/funding-need.png` });
  await fill(gaps, { "Company or unit": "company", "First of the 91 days": "2026-02-01", "Information from this day or earlier": "2026-01-05", "Reserve to keep in USD": "9000" }); await press(gaps, "Calculate and store");
  await gaps.getByTestId("gap").waitFor();
  const newest = (await api("finance", `${funding}/gaps`)).body.gaps, opening = await Promise.all(newest.map(async row => (await api("finance", `${funding}/gaps/${row.id}`)).body.gap.openingSpendableMinor)), sorted = opening.map(BigInt).sort((a, b) => a < b ? -1 : 1);
  assert.equal(sorted.length, 2); assert.equal(sorted[1] - sorted[0], 50000n, "the opening balance is lower by what the award keeps apart");
  await post("finance", `${funding}/awards/receipts`, { ...early, after: 1, voided: true });
  await finance.reload({ waitUntil: "networkidle" }); await choose(finance, "Project", project); await award.waitFor();

  const reports = part(finance, "Reports for a funder");
  await unfold(reports, "Prepare a report");
  await fill(reports, { "Name of this report": "month-1", "First day of the report": day(-30), "Last day of the report": day(0), "What happened": "The pilot started." });
  await press(reports, "Add step"); await fill(reports, { "What has to be done": "Write the final report", By: day(100) });
  await press(reports, "Save this report"); await said(finance, "Report saved. A second person has to approve it.");
  await press(reports, "month-1"); const mine = part(finance, "Report month-1");
  await mine.getByText(/Someone else has to approve it/).waitFor(); assert.equal(await mine.getByRole("form").count(), 0);

  // The reviewer sees the same figures and decides. A reader decides nothing.
  const chair = await as("chair"); await press(part(chair, "Reports for a funder"), "month-1"); const theirs = part(chair, "Report month-1"), decide = theirs.getByRole("form", { name: "Decide on this report" });
  assert.deepEqual(await Promise.all(["Still to come", "Arrived and not spent"].map(term => fact(theirs, term))), ["60,000.00 USD", "25,000.00 USD"]);
  await choose(decide, "Decision", "approve"); await fill(decide, { Reason: "Agrees with the bank letter and the invoice" }); await press(decide, "Record the decision"); await said(chair, "Decision recorded.");
  assert.equal(await theirs.getByRole("form").count(), 0);
  const reader = await as("reader", 390); await press(part(reader, "Reports for a funder"), "month-1"); await part(reader, "Report month-1").getByText("Decisions", { exact: true }).waitFor({ state: "detached" });
  assert.equal(await reader.locator("main form").count(), 0); assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll"); await reader.screenshot({ path: `${output}/reader-390.png`, fullPage: true });

  // The file for one recipient leaves out what the person chose, and it has the bytes on record.
  await finance.reload({ waitUntil: "networkidle" }); await finance.getByRole("combobox", { name: "Project", exact: true }).selectOption(project); await press(reports, "month-1");
  const make = mine.getByRole("form", { name: "Make a file" }); await fill(make, { "Recipient (fictional only for now)": "fictional-funder" }); await make.getByRole("checkbox", { name: "Bank references" }).check(); await make.getByRole("checkbox", { name: "Next steps" }).check();
  const [download] = await Promise.all([finance.waitForEvent("download"), press(make, "Make the file")]), bytes = readFileSync(await download.path(), "utf8"); await said(finance, "File saved on your computer. Nothing was sent.");
  const content = JSON.parse(bytes); assert.deepEqual(content.leftOut, ["actions", "bank_references"]); assert.equal(content.figures.costs.length, 1); assert.doesNotMatch(bytes, /TX-1|Write the final report|15510000/);
  assert.equal((await stored()).reports[0].copies[0].sha256, sha(bytes)); await mine.getByText(/fictional-funder: version 1.*without next steps, bank references|fictional-funder: version 1.*without bank references, next steps/).waitFor();
  await finance.screenshot({ path: `${output}/report.png`, fullPage: true });

  // The invoice is corrected. Its charge stops counting, and the approved report is out of date.
  await press(costs, "lab: Laboratory"); await unfold(lab, "Correct this cost"); const correct = lab.locator("form").filter({ has: finance.getByLabel("What it was for") });
  await fill(correct, { "Part that an award may pay": "14000" }); await attach(correct, "Paid invoice", "Invoice 1, corrected"); await press(correct, "Save the correction"); await said(finance, "Corrected. Enter again what each award pays.");
  await award.getByText("lab, 15,000.00 USD: The invoice was corrected. Enter the amount again.").waitFor(); assert.equal(await fact(award, "Spent under the award"), "0.00 USD");
  await mine.getByText("Out of date", { exact: true }).waitFor(); await mine.getByText(/This file is out of date/).waitFor(); assert.equal(await make.count(), 0);
  assert.equal(await fact(mine, "Arrived and not spent"), "25,000.00 USD", "the old report still says what it said");
  await finance.screenshot({ path: `${output}/corrected.png`, fullPage: true });
  await charge("14000"); await said(finance, "Charged to the award.");
  await unfold(mine, "Save a new version"); await press(mine, "Save this version"); await said(finance, "Report saved. A second person has to approve it.");
  await reports.getByText(/month-1.*Waiting for a second person/).waitFor(); assert.equal(await fact(mine, "Arrived and not spent"), "26,000.00 USD");

  // Access that ends takes everything off the page at the next action.
  const other = await as("audit"), gone = { kind: "grant_revocation", userId: audit, projectId: project }, trial = await api("finance", "/v1/access-changes/trials", gone);
  await press(part(other, "Costs"), "lab: Laboratory");
  assert.equal((await api("finance", "/v1/access-changes", { change: trial.body.plan.change, planSha256: trial.body.planSha256 })).status, 201);
  await press(other.getByRole("region", { name: "Cost lab", exact: true }), "The document may no longer be used"); await alert(other, "It does not exist, or you do not have the access this needs.");
  await part(other, "Award pilot").waitFor({ state: "detached" }); assert.doesNotMatch(await other.locator("body").innerText(), /40,000\.00|Laboratory/);
  assert.equal((await stored()).expenses[0].withdrawn, false); assert.equal((await stored()).cashAvailableChangeMinor, "0");
  assert.deepEqual(errors, []);
  console.log("award accounts browser check passed");
} catch (error) {
  console.error("page errors:", errors);
  for (const [i, page] of browser.contexts().flatMap(context => context.pages()).entries()) { console.error("alerts:", await page.getByRole("alert").allInnerTexts(), "status:", await page.getByRole("status").allInnerTexts()); await page.screenshot({ path: `${output}/failure-${i}.png`, fullPage: true }); }
  throw error;
} finally { await browser.close(); }
