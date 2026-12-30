// #1551-#1553: prepare, review, disclose, open, correct and acknowledge a stored report in the browser, through the real web relay and the
// real API on PostgreSQL (institutional-reports-fixture-server.mts). The check only sets each person's credential; it edits no response.
//   API_INTERNAL_URL=http://127.0.0.1:4404 next start …; then
//   WEB_TEST_URL=http://127.0.0.1:3000 FIXTURE_URL=http://127.0.0.1:4404 node scripts/institutional-reports-browser-check.mjs
import assert from "node:assert/strict";
import { appendFileSync, copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000", fixture = process.env.FIXTURE_URL || "http://127.0.0.1:4404";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-institutional-reports";
mkdirSync(output, { recursive: true });
const facts = await (await fetch(`${fixture}/__fixture/facts`)).json();
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];

async function as(person, width = 1280) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 }), page = await context.newPage(); page.setDefaultTimeout(10_000);
  page.on("pageerror", error => errors.push(`${person}: ${error}`));
  await page.route(url => url.origin === base && /^\/api\/(control|workspace)\//.test(url.pathname), route => route.continue({ headers: { ...route.request().headers(), authorization: `Bearer gho_${person}` } }));
  await page.goto(`${base}/reports/institutional`, { waitUntil: "networkidle" });
  return page;
}
const status = page => page.getByTestId("report-status");
async function openReport(page) {
  await page.getByRole("combobox", { name: "Project", exact: true }).selectOption(facts.project);
  await page.getByRole("list", { name: "Reports" }).getByRole("button").first().click();
  await status(page).waitFor();
}
async function source(scope, run) {
  await scope.getByLabel("Approved cash run ID").fill(run.runId);
  await scope.getByLabel("Its cash review ID").fill(run.cashReviewId);
  await scope.getByLabel(/^Reviewer member IDs/).fill(`${facts.people.chair}, ${facts.people.risk}`);
}
async function decide(person, decision = "approve") {
  const page = await as(person);
  await openReport(page);
  await page.getByRole("combobox", { name: /^Your decision/ }).selectOption(decision);
  await page.getByLabel("Reason", { exact: true }).first().fill("Figures agree with the run");
  await page.getByRole("button", { name: "Record decision" }).click();
  await page.getByText("Decision recorded.").waitFor();
  return page;
}

/** Save the files through the page's own links, as a person does. */
async function save(page, scope, folder) {
  mkdirSync(`${output}/${folder}`, { recursive: true }); const paths = [];
  for (const link of await scope.getByRole("link", { name: /^Save / }).all()) { const [download] = await Promise.all([page.waitForEvent("download"), link.click()]), path = `${output}/${folder}/${download.suggestedFilename()}`; await download.saveAs(path); paths.push(path); }
  assert.equal(paths.length, 4); return paths;
}
async function check(page, paths, digest, answer) {
  const part = page.getByRole("region", { name: "Check saved report files" }); await part.getByLabel("All files of the report").setInputFiles(paths); await part.getByLabel(/^The SHA-256 noted/).fill(digest); await part.getByRole("button", { name: "Check them" }).click();
  await part.getByRole("status").getByText(answer).waitFor();
}

async function answerAs(finance) {
  await finance.reload({ waitUntil: "networkidle" });
  await finance.getByRole("list", { name: "Questions for you" }).getByRole("button").click();
  await finance.getByText("Reply, answer or reassign", { exact: true }).click();
  await finance.getByRole("combobox", { name: "What do you want to do" }).selectOption("resolve");
  await finance.getByLabel("Text", { exact: true }).fill("Signed copy read");
  await finance.getByLabel(/^SHA-256 of the evidence/).fill("a".repeat(64));
  await finance.getByRole("button", { name: "Send", exact: true }).click();
  await finance.getByText("Recorded.", { exact: true }).waitFor();
}

try {
  const finance = await as("finance");
  await finance.getByRole("combobox", { name: "Project", exact: true }).selectOption(facts.project);
  await finance.getByText("No reports yet.").waitFor();
  await finance.getByText("Prepare a report", { exact: true }).click();
  // A refusal is explained and leaves the form as it was.
  await source(finance, { ...facts.base, cashReviewId: facts.downside.cashReviewId });
  await finance.getByRole("button", { name: "Prepare report" }).click();
  await finance.getByText("That cash run and review do not belong together, or cannot be read.").waitFor();
  assert.equal(await finance.getByLabel("Approved cash run ID").first().inputValue(), facts.base.runId);
  await source(finance, facts.base);
  await finance.getByRole("button", { name: "Prepare report" }).click();
  await finance.getByText("Report prepared. Its reviewers can now decide.").waitFor();
  assert.equal(await status(finance).innerText(), "Not released");
  await finance.getByText("8,200.00 USD").first().waitFor(); // 10,000 + 6 x (1,200 - 1,500)

  // An important question stops the approval until the person asked has answered it.
  // #1529: the reviewer finds the decision under "Waiting for you"; its link opens this report, also after a reload and at 320 px.
  const made = new URL(finance.url()).searchParams.get("report");
  const chair = await as("chair"), waits = chair.getByTestId("open-work"), decisionLink = waits.getByRole("link", { name: /^Decide on a report/ });
  await chair.goto(`${base}/workspace/access`);
  await decisionLink.waitFor();
  assert.equal(await waits.getByRole("link").count(), 1);
  await chair.setViewportSize({ width: 320, height: 800 });
  assert.ok(await chair.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "the open work fits 320 px");
  await waits.screenshot({ path: `${output}/open-work-320.png` });
  await chair.setViewportSize({ width: 1280, height: 900 });
  await decisionLink.focus(); await chair.keyboard.press("Enter");
  await status(chair).waitFor();
  const address = new URL(chair.url());
  assert.equal(address.pathname, "/reports/institutional");
  assert.equal(address.searchParams.get("project"), facts.project);
  assert.ok(made, "the address names the report that was prepared");
  assert.equal(address.searchParams.get("report"), made);
  await chair.reload(); await status(chair).waitFor();
  // A report that the address names and the person cannot read is refused, and no other report opens in its place.
  address.searchParams.set("report", "00000000-0000-4000-8000-000000000000");
  await chair.goto(address.href);
  await chair.getByRole("list", { name: "Reports" }).getByRole("button").first().waitFor();
  await chair.getByRole("alert").getByText("Not done").waitFor();
  assert.equal(await status(chair).count(), 0);
  // Who decides nothing is told so, and a list that cannot be read is never shown as empty.
  const reader = await as("board"), none = reader.getByTestId("open-work");
  await reader.goto(`${base}/workspace/access`);
  await none.getByText("No decision, question or report waits for you.").waitFor();
  await reader.route("**/api/control/v1/open-work", route => route.fulfill({ status: 503, json: { error: "unavailable" } }));
  await reader.reload();
  await none.getByRole("alert").getByText("your decisions and unfinished work are missing here").waitFor();
  assert.equal(await none.getByText("No decision, question or report waits for you.").count(), 0);
  await reader.unroute("**/api/control/v1/open-work");
  await none.getByRole("button", { name: "Read again" }).click();
  await none.getByText("No decision, question or report waits for you.").waitFor();
  assert.equal(await reader.evaluate(() => document.activeElement?.id), "open-work", "focus stays in the list after its button is gone");
  await reader.context().close();
  await openReport(chair);
  await chair.getByText("Ask a question", { exact: true }).click();
  await chair.getByLabel("Question", { exact: true }).fill("Is the June receipt signed?");
  await chair.getByLabel("Member ID of the person to answer").fill(facts.people.finance);
  await chair.getByLabel("Due", { exact: true }).fill("2098-01-01");
  await chair.getByRole("checkbox", { name: /^Important/ }).check();
  await chair.getByRole("button", { name: "Send question" }).click();
  await chair.getByText("Stops this report until it is answered.").waitFor();
  await chair.getByRole("combobox", { name: /^Your decision/ }).selectOption("approve");
  await chair.getByLabel("Reason", { exact: true }).first().fill("Looks right");
  await chair.getByRole("button", { name: "Record decision" }).click();
  await chair.getByRole("alert").getByText("An important question about this report is still open.").waitFor();
  assert.equal(await status(chair).innerText(), "Not released", "a refused action keeps the report on screen");
  await answerAs(finance);

  const first = await decide("chair");
  assert.equal(await status(first).innerText(), "Not released");
  const second = await decide("risk");
  assert.equal(await status(second).innerText(), "Released");
  // Save the released files, and check them again as somebody without any access would.
  const files = second.getByRole("region", { name: "Files", exact: true }), digest = await files.locator("code").innerText();
  await files.getByRole("button", { name: "Get the files" }).click(); await files.getByText("4 files, unchanged since the report was prepared.").waitFor();
  const saved = await save(second, files, "report"), outsider = await as("bank");
  await check(outsider, saved, digest, "Unchanged and complete. Board report, 2026-01-01 to 2026-06-30. The calculation behind it was reviewed.");
  await check(outsider, saved, "0".repeat(64), "manifest.json was changed, or the SHA-256 is of another report or version.");
  await check(outsider, saved.filter(path => !path.endsWith("tables.csv")), digest, "This file is missing: tables.csv.");
  mkdirSync(`${output}/changed`, { recursive: true }); const changed = saved.map(path => { const to = path.replace("/report/", "/changed/"); copyFileSync(path, to); return to; }); appendFileSync(changed.find(path => path.endsWith("tables.csv")), " ");
  await check(outsider, changed, digest, "This file was changed: tables.csv.");
  await second.screenshot({ path: `${output}/released-report.png`, fullPage: true });

  await openReport(finance);
  await finance.getByText("Prepare a copy", { exact: true }).click();
  await finance.getByLabel("Recipient member ID").fill(facts.people.board);
  await finance.getByLabel(/^Purpose/).fill("board-meeting");
  await finance.getByLabel("Last day it can be opened").fill("2098-01-01");
  await finance.getByRole("checkbox", { name: "Closing cash" }).check();
  await finance.getByRole("button", { name: "Prepare copy" }).click();
  await finance.getByText("The chosen figures, with any this reader has from earlier copies, would let them work out a withheld one. Share those too, or fewer.").waitFor();
  await finance.getByRole("checkbox", { name: "Lowest month-end cash" }).check();
  await finance.getByRole("button", { name: "Prepare copy" }).click();
  await finance.getByText("Copy prepared. A reviewer has to approve it.").waitFor();

  let board = await as("board", 390);
  await board.getByText("Nothing has been sent to you.").waitFor();
  await openReport(second);
  await second.getByRole("button", { name: "See what they get" }).click();
  const sent = await second.getByRole("list", { name: "Copies" }).getByText(/^SHA-256 of the files this reader gets/).locator("code").innerText();
  await second.getByRole("button", { name: "Approve this copy" }).click();
  await second.getByText("Copy approved.").waitFor();
  await board.reload({ waitUntil: "networkidle" });
  await board.getByRole("button", { name: "Open (recorded)" }).click();
  const copy = board.frameLocator('iframe[title="Your copy of the report"]');
  await copy.getByText("Closing cash").first().waitFor();
  for (const withheld of ["Opening cash", "Total receipts", "Headroom over the threshold"]) assert.equal(await copy.getByText(withheld).count(), 0, `${withheld} is withheld`);
  assert.ok(await board.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), "no sideways scrolling at 390 px");
  // The reader and the project see the same SHA-256 for this copy.
  const opened = board.getByTestId("opened-copy"); assert.equal(await opened.locator("p code").innerText(), sent); assert.notEqual(sent, digest);
  const own = await save(board, opened, "copy"); await check(board, own, sent, "Board report, 2026-01-01 to 2026-06-30, a named reader's copy."); assert.ok(!own.some(path => readFileSync(path, "utf8").includes("Opening cash")), "a withheld figure is in no saved file");
  await board.screenshot({ path: `${output}/recipient-copy.png`, fullPage: true });

  await openReport(finance);
  assert.match(await finance.getByRole("list", { name: "Copies" }).innerText(), /Opened 1 time, refused 0/);
  await finance.getByText("Correct this report from another run", { exact: true }).click();
  const corrections = finance.getByRole("region", { name: "Corrections" });
  await source(corrections, facts.downside);
  await corrections.getByLabel("What was wrong").fill("Receipts were overstated");
  await corrections.getByRole("button", { name: "Prepare corrected version" }).click();
  await finance.getByText("Corrected version prepared. Earlier copies can no longer be opened.").waitFor();
  await finance.getByRole("region", { name: "Changes in version 2" }).getByText("8,200.00 USD").first().waitFor();
  await finance.screenshot({ path: `${output}/corrected-report.png`, fullPage: true });

  await board.reload({ waitUntil: "networkidle" });
  await board.getByText("Do not rely on the copy you opened.").waitFor();
  assert.equal(await board.getByRole("button", { name: "Open (recorded)" }).count(), 0);
  await board.getByRole("button", { name: "I have read this" }).click();
  await board.getByText("Do not rely on the copy you opened.").waitFor({ state: "detached" });

  // A conditional approval of the corrected version, then an error in its run.
  await chair.reload({ waitUntil: "networkidle" });
  await openReport(chair);
  await chair.getByRole("heading", { name: "Board report · version 2" }).waitFor();
  // The question belonged to version 1, so version 2 waits until it is asked and answered again.
  await chair.getByRole("button", { name: "Ask it of this version" }).click();
  await chair.getByText("Question asked again of this version.").waitFor();
  await answerAs(finance);
  await chair.reload({ waitUntil: "networkidle" });
  await openReport(chair);
  await chair.getByRole("combobox", { name: /^Your decision/ }).selectOption("approve_with_conditions");
  await chair.getByLabel("Reason", { exact: true }).first().fill("Once the deposit arrives");
  await chair.getByText("Condition, if you chose one", { exact: true }).click();
  await chair.getByLabel("What has to happen").fill("Deposit received");
  await chair.getByLabel("Amount in USD").fill("500.00");
  await chair.getByLabel("Last day", { exact: true }).fill("2098-01-01");
  await chair.getByRole("button", { name: "Record decision" }).click();
  await chair.getByText("Decision recorded.").waitFor();
  assert.match(await chair.getByRole("list", { name: "Conditions" }).innerText(), /Deposit received · due 2098-01-01 · open/);
  // Before an error is recorded, the page shows what uses the run; reading it changes nothing.
  await chair.getByRole("button", { name: "See what uses this run" }).click();
  await chair.getByText("1 report uses this run, and 0 funding applications.").waitFor();
  assert.equal(await chair.getByRole("list", { name: "What uses this run" }).getByRole("link").count(), 1);
  // The files of a version that is not released say so in their name.
  await chair.getByRole("button", { name: "Get the files" }).click();
  await chair.getByText("4 files, unchanged since the report was prepared.").waitFor();
  const download = chair.waitForEvent("download");
  await chair.getByRole("link", { name: /^Save / }).first().click();
  assert.match((await download).suggestedFilename(), /^not-released-/);
  await chair.route("**/files", route => route.fulfill({ status: 404, json: { error: "report_not_found" } }));
  await chair.getByRole("button", { name: "Get the files" }).click();
  await chair.getByRole("link", { name: /^Save / }).first().waitFor({ state: "detached" });
  // The refusal may mean that the reader lost access, so the whole report leaves the page until it is opened again.
  await chair.getByRole("article", { name: "Selected report" }).waitFor({ state: "detached" });
  await chair.unroute("**/files");
  await openReport(chair);
  await chair.getByText("Record an error in the run", { exact: true }).click();
  await chair.getByLabel("What is wrong", { exact: true }).fill("Receipts were entered in thousands");
  await chair.getByRole("button", { name: "Record error" }).click();
  await chair.getByText("Error recorded. It affects 1 report and 0 funding applications.").waitFor();
  await chair.getByText("An error was recorded in the calculation behind this report.").waitFor();
  await chair.screenshot({ path: `${output}/held-report.png`, fullPage: true });

  // The person who recorded the error cannot clear it. Somebody else can, and only then is the report judged again.
  const clear = async page => {
    await page.getByText("Clear the recorded error", { exact: true }).click();
    await page.getByLabel("Why the run is right", { exact: true }).fill("The receipts were checked again");
    await page.getByRole("button", { name: "Clear error" }).click();
  };
  await clear(chair);
  await chair.getByRole("alert").getByText("Not done").waitFor();
  await chair.getByText("An error was recorded in the calculation behind this report.").waitFor();
  await second.reload({ waitUntil: "networkidle" }); await openReport(second);
  await clear(second);
  await second.getByText("Error cleared.").waitFor();
  await second.getByText("An error was recorded in the calculation behind this report.").waitFor({ state: "detached" });

  // A month-end schedule: last month was missed, so it takes an explicit late issue, a review and a separate approval for the reader.
  const month = offset => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + offset); return d.toISOString().slice(0, 7); }, missed = month(-2);
  await finance.reload({ waitUntil: "networkidle" });
  await openReport(finance);
  await finance.getByText("Add a schedule", { exact: true }).click();
  await finance.getByLabel(/^Reviewers' member IDs/).fill(`${facts.people.chair}, ${facts.people.risk}`);
  await finance.getByLabel("First month").fill(missed);
  await finance.getByLabel("Oldest data allowed, in days").fill("3660");
  await finance.getByLabel("Readers' member IDs").fill(facts.people.board);
  await finance.getByRole("button", { name: "Save schedule" }).click();
  await finance.getByText("Schedule saved.").waitFor();
  const row = finance.getByTestId(`period-${missed}`);
  assert.match(await row.innerText(), /Missed/);
  await row.getByText(`Issue ${missed}`, { exact: true }).click();
  await row.getByLabel("Run ID").fill(facts.recent.runId);
  await row.getByLabel("Approved review ID").fill(facts.recent.cashReviewId);
  await row.getByLabel("This month was missed. Issue it late.").check();
  await row.getByRole("button", { name: `Prepare the ${missed} report` }).click();
  await row.getByText("Issued", { exact: false }).first().waitFor();
  assert.match(await row.innerText(), /issued late, issued after the next month was due · version 1 · Not released/);
  assert.match(await row.innerText(), /No copy yet\./);
  // The other closed month is due. The service answers for each month, and prepares a report only from one approved run.
  await finance.getByRole("button", { name: "Prepare due months that one approved run covers" }).click();
  await finance.getByRole("status").getByText(new RegExp(`Due months checked\\. ${month(-1)}: `)).waitFor();
  // Both reviewers release the scheduled report. Its readers' copies are then prepared, and each still needs its own approval.
  for (const person of ["chair", "risk"]) {
    const page = await as(person);
    await page.getByRole("combobox", { name: "Project", exact: true }).selectOption(facts.project);
    await page.getByTestId(`period-${missed}`).getByRole("button", { name: `Open the ${missed} report` }).click();
    await status(page).waitFor();
    await page.getByRole("combobox", { name: /^Your decision/ }).selectOption("approve");
    await page.getByRole("region", { name: "Review", exact: true }).getByLabel("Reason", { exact: true }).fill("Agrees with the run");
    await page.getByRole("button", { name: "Record decision" }).click();
    await page.getByText("Decision recorded.").waitFor();
    await page.context().close();
  }
  await finance.reload({ waitUntil: "networkidle" });
  await row.getByRole("button", { name: "Prepare readers' copies" }).click();
  await finance.getByRole("status").getByText(/^Copies prepared\. A reviewer has to approve each one\./).waitFor();
  assert.doesNotMatch(await row.innerText(), /No copy yet\./);
  // A copy is revoked, then the report itself is withdrawn: neither can be used again.
  await row.getByRole("button", { name: `Open the ${missed} report` }).click();
  await status(finance).waitFor();
  const copies = finance.getByRole("list", { name: "Copies", exact: true });
  await copies.getByRole("button", { name: "Revoke" }).click();
  await finance.getByText("Copy revoked. Files already opened cannot be recalled.").waitFor();
  assert.equal(await copies.getByRole("button", { name: "Revoke" }).count(), 0);
  await finance.getByText("Withdraw this report", { exact: true }).click();
  await finance.getByRole("region", { name: "Corrections" }).getByLabel("Reason", { exact: true }).fill("Prepared for the wrong month");
  await finance.getByRole("button", { name: "Withdraw for good" }).click();
  await finance.getByText("Report withdrawn.").waitFor();
  assert.equal(await status(finance).innerText(), "Not released");
  await finance.getByText("Pause this schedule", { exact: true }).click();
  await finance.getByRole("article", { name: "Board report schedule" }).getByLabel("Reason", { exact: true }).fill("Board is away");
  await finance.getByRole("button", { name: "Pause schedule" }).click();
  await finance.getByText("Schedule paused.").waitFor();
  assert.match(await finance.getByTestId(`period-${month(0)}`).innerText(), /Paused/);
  await finance.setViewportSize({ width: 390, height: 844 });
  assert.equal(await finance.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false, "the schedule fits a phone");
  await finance.screenshot({ path: `${output}/schedule-phone.png`, fullPage: true });
  assert.deepEqual(errors, []);
  console.log("institutional reports browser check passed");
} catch (error) {
  console.error("page errors:", errors);
  for (const [i, page] of browser.contexts().flatMap(context => context.pages()).entries()) {
    console.error("alerts:", await page.getByRole("alert").allInnerTexts());
    await page.screenshot({ path: `${output}/failed-${i}.png`, fullPage: true });
  }
  throw error;
} finally { await browser.close(); }
