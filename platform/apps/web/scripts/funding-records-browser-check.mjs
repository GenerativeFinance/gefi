// #1568-#1573: calculate a gap from an approved cash result, prepare an application, approve it as a second person, save the file, and record
// a submission, its checked receipt, an award and its duties. In the browser, through the real web relay and the real API on PostgreSQL.
// The funder is fictional and nothing is sent. It uses institutional-reports-fixture-server.mts (see its header).
//   API_INTERNAL_URL=http://127.0.0.1:4404 next start …; then
//   WEB_TEST_URL=http://127.0.0.1:3000 FIXTURE_URL=http://127.0.0.1:4404 node scripts/funding-records-browser-check.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000", fixture = process.env.FIXTURE_URL || "http://127.0.0.1:4404";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-funding-records";
mkdirSync(output, { recursive: true });
const { people, base: approved, project } = await (await fetch(`${fixture}/__fixture/facts`)).json();
const api = async (person, path, body) => { const answer = await fetch(fixture + path, { method: body ? "POST" : "GET", headers: { authorization: `Bearer gho_${person}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, ...(body && { body: JSON.stringify(body) }) }); return { status: answer.status, body: await answer.json() }; };
const audit = (await api("finance", "/v1/members")).body.items.find(row => row.displayName === "audit").userId;
const funding = `/v1/projects/${project}/funding`, state = async () => (await api("finance", `${funding}/applications/pilot`)).body;

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }), errors = [];
async function as(person, width = 1280) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, timezoneId: "Europe/Zurich" })).newPage(); page.setDefaultTimeout(10_000);
  page.on("pageerror", error => errors.push(`${person}: ${error}`));
  for (const path of ["control", "workspace"]) await page.route(`${base}/api/${path}/**`, route => route.continue({ headers: { ...route.request().headers(), authorization: `Bearer gho_${person}` } }));
  await page.goto(`${base}/funding/applications`, { waitUntil: "networkidle" });
  return page;
}
const part = (page, name) => page.getByRole("region", { name, exact: true }), said = (page, text) => page.getByRole("status").getByText(text).waitFor(), alert = (page, text) => page.getByRole("alert").getByText(text).waitFor();
const choose = (where, name, value) => where.getByRole("combobox", { name, exact: true }).selectOption(value);
const project_ = page => page.getByRole("combobox", { name: "Project", exact: true });
const open = async page => { await project_(page).selectOption(project); await part(page, "Applications").getByRole("button", { name: "pilot", exact: true }).click(); await page.getByTestId("stage").waitFor(); await page.waitForLoadState("networkidle"); await page.waitForTimeout(700); };
const document_ = (name, text) => ({ name, mimeType: "text/plain", buffer: Buffer.from(text) }), sha = text => createHash("sha256").update(text).digest("hex");
/** Now, to the second. It waits first, so that the time is after whatever was just recorded. */
const now = async page => { await page.waitForTimeout(1100); return new Date().toISOString().slice(0, 19); };
const day = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
async function outside(page, kind, reference, proof, more = async () => {}) {
  const form = part(page, "Record what happened outside GeFi"), what = form.getByRole("combobox", { name: "What happened", exact: true });
  await what.selectOption(kind);
  await form.getByLabel("The funder's reference").fill(reference);
  await form.getByLabel("When, in UTC").fill(await now(page));
  await form.getByLabel(kind === "acknowledgment_checked" ? "The receipt" : "Proof", { exact: true }).setInputFiles(document_("proof.txt", proof));
  await more(form);
  await form.getByRole("button", { name: "Record it" }).click();
}

try {
  const finance = await as("finance");
  await project_(finance).selectOption(project);
  const gaps = part(finance, "How much is needed, and by when");
  await gaps.getByText("No calculation yet.").waitFor();
  await part(finance, "Applications").getByText("Open a calculation above to start an application from it.").waitFor();

  // The gap comes from the approved result. An idea of extra money stays apart from it.
  await gaps.getByText("Calculate from approved cash results", { exact: true }).click();
  await gaps.getByLabel("Dated cash result (run identifier)").fill(approved.runId);
  await gaps.getByRole("button", { name: "Read these results" }).click();
  await gaps.getByLabel("Company or unit").fill("company");
  await gaps.getByLabel("First of the 91 days").fill("2026-02-01");
  await gaps.getByLabel("Information from this day or earlier").fill("2026-01-04");
  await gaps.getByLabel("Reserve to keep in USD").fill("9,000.00");
  await gaps.getByRole("button", { name: "Add idea" }).click();
  const idea = gaps.getByRole("group", { name: "Idea 1" });
  await idea.getByLabel("Name").fill("credit-line"); await choose(idea, "Kind", "credit"); await idea.getByLabel("Amount in USD").fill("1400"); await idea.getByLabel("Day it arrives").fill("2026-02-01");
  await gaps.getByRole("button", { name: "Calculate and store" }).click();
  await alert(finance, "The result uses data from after the day you gave.");
  assert.deepEqual((await api("finance", `${funding}/gaps`)).body.gaps, []);
  await gaps.getByLabel("Information from this day or earlier").fill("2026-01-05");
  await gaps.getByRole("button", { name: "Calculate and store" }).click();
  const gap = gaps.getByTestId("gap");
  await gap.getByText(/1,400\.00 USD is needed before the shortfall starts/).waitFor();
  assert.match(await gap.getByRole("list", { name: "What if" }).innerText(), /credit-line.*Cash stays at or above the reserve/s);
  await gap.getByText("their agreement proves nothing").waitFor();
  await finance.screenshot({ path: `${output}/gap.png`, fullPage: true });

  // Three ways to close it. A grant that settles too late, a credit with a fee, and new shares above the limit. The gap keeps its digest and figures.
  const before = (await api("finance", `${funding}/gaps`)).body.gaps, ways = gaps.getByRole("region", { name: "Ways to close it" }), terms = ways.getByRole("form", { name: "Compare ways to close it" }), way = n => terms.getByRole("group", { name: `Way ${n}`, exact: true });
  await ways.locator("summary").getByText("Compare ways to close it").click();
  const enter = async (n, kind, values) => { if (n > 1) await terms.getByRole("button", { name: "Add way" }).click(); await choose(way(n), "Kind", kind); for (const [label, value] of Object.entries({ "Where the terms come from": "fictional term sheet", "Paid out on": "2026-02-01", ...values })) await way(n).getByLabel(label, { exact: true }).fill(value); };
  await enter(1, "grant", { Name: "late-grant", Amount: "2000", "Days until it can be spent": "80" }); await choose(way(1), "Is it awarded?", "no"); await choose(way(1), "May it pay only for something else?", "no");
  await enter(2, "credit", { Name: "credit-line", Amount: "1450", "Most the company may owe, if there is a limit": "5000" }); await way(2).getByRole("button", { name: "Add fee" }).click(); await way(2).getByLabel("Fee amount", { exact: true }).fill("50.01");
  await enter(3, "equity", { Name: "new-shares", Amount: "3000", "Shares before, with all options": "9,000,000", "New shares": "1,000,001", "Most of the company to give away in %, if there is a limit": "10" });
  await terms.getByRole("button", { name: "Compare and store" }).click();
  const outcome = ways.getByTestId("comparison"), row = async id => (await outcome.getByRole("row", { name: new RegExp(`^${id}`) }).getByRole("cell").allInnerTexts()), says = outcome.getByRole("list", { name: "Results" });
  await outcome.getByText(/One payment of 1,400\.00 USD by 2026-02-27 closes the gap/).waitFor();
  // Recalculated here from the stored balances: what is still missing is the deepest shortfall that the late grant does not reach in time.
  const { gap: figures } = (await api("finance", `${funding}/gaps/${before[0].id}`)).body, arrives = "2026-04-22", balances = figures.base.eventReconciliation.map(step => BigInt(step.closingMinor) + (step.date > arrives ? 200_000n : 0n)), missing = BigInt(figures.reserveMinor) - balances.reduce((low, value) => value < low ? value : low);
  assert.equal((await row("late-grant"))[1], `${(Number(missing) / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })} USD`); assert.equal((await row("credit-line"))[1], "0.01 USD"); assert.equal((await row("new-shares"))[5], "Over 10.00%");
  for (const text of [/late-grant.*does not close the gap.*Nobody has awarded this grant/s, /credit-line.*does not close the gap/s, /new-shares.*does not close the gap.*gives away more of the company than the limit/s]) assert.match(await says.innerText(), text);
  await finance.screenshot({ path: `${output}/ways.png`, fullPage: true });
  // One cent more, then the credit closes it. The first comparison stays.
  await ways.getByRole("button", { name: "Change these terms and compare again" }).click(); await way(2).getByLabel("Amount", { exact: true }).fill("1,450.01"); await terms.getByRole("button", { name: "Compare and store" }).click();
  await says.getByText(/credit-line.*: closes the gap/).waitFor(); assert.equal(await ways.getByRole("list", { name: "Comparisons" }).getByRole("button").count(), 2);
  assert.deepEqual((await api("finance", `${funding}/gaps`)).body.gaps, before); assert.equal((await api("reader", `${funding}/gaps/${before[0].id}/comparisons`)).body.comparisons.length, 2);

  // Two confidential lines reach the funder as one amount.
  const applications = part(finance, "Applications");
  await applications.getByText("Start an application from the open calculation", { exact: true }).click();
  const form = applications.getByRole("form", { name: "New application" });
  for (const [label, value] of [["Name of this application", "pilot"], ["Applicant", "company"], ["Funder", "fictional-funder"], ["Call", "call-1"], ["Version of the call", "r1"], ["Amount requested in USD", "1400"]]) await form.getByLabel(label, { exact: true }).fill(value);
  for (const [i, [label, amount, secret]] of [["Pilot work", "1000", false], ["Salary of one person", "250", true], ["Supplier price", "150", true]].entries()) {
    if (i) await form.getByRole("button", { name: "Add line" }).click();
    const line = form.getByRole("group", { name: `Line ${i + 1}` });
    await line.getByLabel("What it pays for").fill(label); await line.getByLabel("Amount in USD").fill(amount); if (secret) await line.getByRole("checkbox").check();
  }
  const milestone = form.getByRole("group", { name: "Milestone 1" });
  await milestone.getByLabel("Name").fill("pilot-done"); await milestone.getByLabel("Due").fill(day(200));
  await form.getByRole("button", { name: "Add statement" }).click();
  const claim = form.getByRole("group", { name: "Statement 1" });
  await claim.getByLabel("Statement", { exact: true }).fill("Cash falls below the reserve"); await claim.getByLabel("Who answers for it").fill("finance");
  const sent = finance.waitForRequest(request => request.method() === "POST" && request.url().endsWith("/funding/applications"));
  await form.getByRole("button", { name: "Save the application" }).click();
  await said(finance, "Saved as a draft.");
  const firstDraft = (await sent).postDataJSON();
  const selected = page => page.getByRole("article", { name: "Selected application" }), makes = page => part(page, "Prepare").getByRole("button", { name: "Make the file for the funder" });
  // The address names the open application, so a new visit opens it again.
  assert.equal(new URL(finance.url()).searchParams.get("application"), "pilot");
  const again = await as("finance", 320); await again.goto(finance.url()); await selected(again).waitFor();
  // So does the preparer's own list of unfinished work.
  await again.goto(`${base}/workspace/access`);
  await again.getByRole("list", { name: "Your unfinished work" }).getByRole("link", { name: /^Finish a funding application\W+pilot$/ }).waitFor();
  assert.ok(await again.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the lists fit at 320 px");
  await again.screenshot({ path: `${output}/unfinished-320.png`, fullPage: true });
  await again.getByRole("link", { name: /^Finish a funding application\W+pilot$/ }).click();
  await selected(again).waitFor(); await again.context().close();
  const view = selected(finance).getByRole("group", { name: "What the funder would get" });
  assert.match(await view.innerText(), /Other project costs[\s\S]*400\.00/);
  assert.doesNotMatch(await view.innerText(), /Salary|Supplier/);
  await selected(finance).getByRole("list", { name: "Before a file can be made" }).getByText("Nobody has checked the call yet.").waitFor();
  assert.ok(await makes(finance).isDisabled());

  const prepare = part(finance, "Prepare");
  await prepare.getByText("Check the call", { exact: true }).click();
  await choose(prepare, "The call is", "open"); await prepare.getByLabel("Deadline, in UTC").fill(`${day(30)}T12:00`); await prepare.getByLabel("Most this call gives").fill("5000");
  await prepare.getByLabel("Saved copy of the call").setInputFiles(document_("call.txt", "Synthetic call"));
  await prepare.getByRole("button", { name: "Record the call" }).click();
  await said(finance, "The call is recorded as you found it.");
  assert.equal(await part(finance, "Review what the funder would get").count(), 0, "whoever prepared it is not asked to decide");

  // Someone without access is offered no project. A plain reader sees the state and not the content.
  const outsider = await as("board");
  await outsider.getByText("No project available to you").waitFor({ state: "attached" });
  const reader = await as("reader");
  await open(reader);
  await selected(reader).getByText("You can see where this application stands, but not what is in it.").waitFor();
  assert.doesNotMatch(await selected(reader).innerText(), /Pilot work|1,400/);

  // The second person reads exactly what the funder would get, on a phone, and approves it.
  const chair = await as("chair", 390);
  await open(chair);
  const review = part(chair, "Review what the funder would get");
  assert.match(await selected(chair).getByRole("group", { name: "What the funder would get" }).innerText(), /Other project costs/);
  await choose(review, "Your decision", "approve"); await review.getByLabel("Reason").fill("Reconciled to the calculation"); await review.getByLabel("Doubts to keep on record, one per line").fill("The timing is tight");
  assert.ok(await chair.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), "no sideways scrolling at 390 px");
  await review.getByRole("button", { name: "Record decision" }).click();
  await said(chair, "Your decision is recorded for exactly this version.");
  await chair.screenshot({ path: `${output}/review-phone.png`, fullPage: true });

  // The saved file holds the approved bytes, without what was confidential.
  await open(finance);
  await finance.getByTestId("stage").getByText("Approved. A person can submit it").waitFor();
  assert.equal(await part(finance, "Record what happened outside GeFi").count(), 0, "no submission before a file exists");
  const [file] = await Promise.all([finance.waitForEvent("download"), makes(finance).click()]), bytes = readFileSync(await file.path(), "utf8");
  await said(finance, "GeFi sent it to nobody.");
  assert.deepEqual(JSON.parse(bytes).requested, { currency: "USD", minor: "140000" });
  assert.doesNotMatch(bytes, /Salary|Supplier/);

  // The person who submitted cannot check the receipt. A receipt that differs is not taken as a match.
  await outside(finance, "submission_stated", "REF-1", "Portal confirmation");
  await said(finance, "Recorded. GeFi contacted nobody.");
  await outside(finance, "acknowledgment_checked", "REF-1", "Receipt", form => choose(form, "Does the receipt name the file that was submitted?", "yes"));
  await alert(finance, "You submitted it, so someone else has to check the receipt.");
  const checker = await as("audit");
  await open(checker);
  await outside(checker, "acknowledgment_checked", "REF-2", "Wrong receipt", form => choose(form, "Does the receipt name the file that was submitted?", "yes"));
  await alert(checker, "The receipt differs from the submission. Say what differs.");
  await part(checker, "Record what happened outside GeFi").getByLabel("What differs, if anything").fill("Another reference");
  await part(checker, "Record what happened outside GeFi").getByRole("button", { name: "Record it" }).click();
  await checker.getByTestId("stage").getByText("The receipt does not match what was submitted.").waitFor();
  assert.equal((await state()).detail, "discrepancy");
  await outside(checker, "acknowledgment_checked", "REF-1", "Right receipt", form => choose(form, "Does the receipt name the file that was submitted?", "yes"));
  await checker.getByTestId("stage").getByText("The funder's receipt was checked.").waitFor();

  // An award is not cash. Its duties follow the accepted terms.
  await open(finance);
  await finance.getByTestId("stage").getByText("The funder's receipt was checked.").waitFor();
  await outside(finance, "award_recorded", "REF-1", "Award letter", async form => { await form.getByLabel("Amount awarded in USD").fill("1200"); await form.getByLabel("What it may be spent on, one rule per line").fill("Pilot only"); await form.getByLabel("The accepted terms, if both sides accepted them").setInputFiles(document_("terms.txt", "Synthetic terms")); });
  await finance.getByTestId("stage").getByText("The award is confirmed.").waitFor();
  await selected(finance).getByText(/1,200\.00 USD\. This is not money in the bank/).waitFor();
  const duties = part(finance, "What the award requires");
  await duties.getByText("Set the duties", { exact: true }).click();
  const duty = duties.getByRole("group", { name: "Duty 1" });
  await duty.getByLabel("What the terms say").fill("Deliver the pilot"); await duty.getByLabel("Reviewer", { exact: true }).fill(people.chair); await duty.getByLabel("Documents needed, separated by commas").fill("report");
  assert.equal(await duty.getByLabel("Due", { exact: true }).inputValue(), day(200), "it starts from what was promised");
  await duties.getByRole("button", { name: "Set these duties" }).click();
  await said(finance, "The duties are set.");
  await duties.getByText("Update this duty").click();
  await duties.getByLabel("The document", { exact: true }).setInputFiles(document_("report.txt", "Pilot report")); await duties.getByLabel("Day it was done").fill(day(0));
  await duties.getByRole("button", { name: "Record it" }).click();
  await duties.getByText(/Waiting for the reviewer/).waitFor();
  assert.equal(await duties.getByRole("button", { name: "Record decision" }).count(), 0);
  await open(chair); await chair.reload({ waitUntil: "networkidle" }); await open(chair);
  const deciding = part(chair, "What the award requires");
  await deciding.getByText(sha("Pilot report")).waitFor();
  await choose(deciding, "Your decision", "accept"); await deciding.getByLabel("Reason").fill("Read and compared");
  await deciding.getByRole("button", { name: "Record decision" }).click();
  await deciding.getByText(/Deliver the pilot: Met/).waitFor();
  const end = await state();
  assert.deepEqual([end.stage, end.cashAvailableChangeMinor, end.obligations[0].state], ["awarded", "0", "met"]);
  await finance.screenshot({ path: `${output}/award.png`, fullPage: true });

  // A second draft is dropped with a reason. It stays on record as withdrawn, can no longer be corrected or filed, and the first is untouched.
  const spare = JSON.parse(JSON.stringify(firstDraft).replaceAll('"pilot"', '"spare"'));
  assert.equal((await api("finance", `/v1/projects/${project}/funding/applications`, spare)).status, 201);
  const link = await as("finance");
  await link.goto(`${base}/funding/applications?project=${project}&application=spare`);
  await selected(link).getByText("Drop this application", { exact: true }).click();
  await selected(link).getByLabel("Reason", { exact: true }).fill("The call was cancelled");
  await selected(link).getByRole("button", { name: "Withdraw for good" }).click();
  await said(link, "Withdrawn.");
  await part(link, "Prepare").waitFor({ state: "detached" });
  await link.context().close();
  assert.equal((await api("finance", `/v1/projects/${project}/funding/applications/spare`)).body.stage, "withdrawn");
  assert.equal((await state()).stage, "awarded");

  // A person whose project access ends loses the content at the next action.
  await open(checker);
  const gone = { kind: "grant_revocation", userId: audit, projectId: project }, trial = await api("finance", "/v1/access-changes/trials", gone);
  assert.equal((await api("finance", "/v1/access-changes", { change: trial.body.plan.change, planSha256: trial.body.planSha256 })).status, 201);
  await outside(checker, "award_amended", "REF-1", "Letter", form => form.getByLabel("Amount awarded in USD").fill("1200"));
  await alert(checker, "It does not exist, or you do not have the access this needs.");
  assert.equal(await selected(checker).count(), 0, "the application leaves the page with the access");
  await part(checker, "How much is needed, and by when").waitFor({ state: "detached" });

  // The data behind the amounts is withdrawn. The amounts leave, and what was agreed with the funder can still be recorded.
  assert.equal((await fetch(`${fixture}/__fixture/withdraw-data`)).status, 204);
  await part(finance, "How much is needed, and by when").getByText(/below the reserve/).waitFor();
  await open(finance); await finance.getByText(/below the reserve/).waitFor({ state: "detached" }); await finance.getByText(/The permission to use the data behind these amounts has ended/).waitFor();
  assert.equal(await selected(finance).getByRole("group", { name: "What the funder would get" }).count(), 0);
  assert.equal(await part(finance, "Prepare").count(), 0, "nothing can be corrected or filed from withdrawn data");
  await part(finance, "What the award requires").getByText(/Deliver the pilot: Met/).waitFor();
  await outside(finance, "award_amended", "REF-1", "Amended letter", async form => { await form.getByLabel("Amount awarded in USD").fill("1200"); await form.getByLabel("Conditions still open, one per line").fill("Send the final report"); });
  await selected(finance).getByText("Still open: Send the final report").waitFor();
  await finance.screenshot({ path: `${output}/withheld.png`, fullPage: true });
  assert.deepEqual(errors, []);
  console.log("funding records browser check passed");
} catch (error) {
  console.error("page errors:", errors);
  for (const [i, page] of browser.contexts().flatMap(context => context.pages()).entries()) { console.error("alerts:", await page.getByRole("alert").allInnerTexts(), "status:", await page.getByRole("status").allInnerTexts()); await page.screenshot({ path: `${output}/failed-${i}.png`, fullPage: true }); }
  throw error;
} finally { await browser.close(); }
