// #1551-#1553: prepare, review, disclose, open, correct and acknowledge a stored report in the browser, through the real web relay and the
// real API on PostgreSQL (institutional-reports-fixture-server.mts). The check only sets each person's credential; it edits no response.
//   API_INTERNAL_URL=http://127.0.0.1:4404 next start …; then
//   WEB_TEST_URL=http://127.0.0.1:3000 FIXTURE_URL=http://127.0.0.1:4404 node scripts/institutional-reports-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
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
  await page.route(`${base}/api/control/**`, route => route.continue({ headers: { ...route.request().headers(), authorization: `Bearer gho_${person}` } }));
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

  const first = await decide("chair");
  assert.equal(await status(first).innerText(), "Not released");
  const second = await decide("risk");
  assert.equal(await status(second).innerText(), "Released");
  await second.screenshot({ path: `${output}/released-report.png`, fullPage: true });

  await openReport(finance);
  await finance.getByText("Prepare a copy", { exact: true }).click();
  await finance.getByLabel("Recipient member ID").fill(facts.people.board);
  await finance.getByLabel(/^Purpose/).fill("board-meeting");
  await finance.getByLabel("Last day it can be opened").fill("2098-01-01");
  await finance.getByRole("checkbox", { name: "Closing cash" }).check();
  await finance.getByRole("button", { name: "Prepare copy" }).click();
  await finance.getByText("The chosen figures would let the recipient work out a withheld one. Share those too, or fewer.").waitFor();
  await finance.getByRole("checkbox", { name: "Lowest month-end cash" }).check();
  await finance.getByRole("button", { name: "Prepare copy" }).click();
  await finance.getByText("Copy prepared. A reviewer has to approve it.").waitFor();

  let board = await as("board", 390);
  await board.getByText("Nothing has been sent to you.").waitFor();
  await openReport(second);
  await second.getByRole("button", { name: "See what they get" }).click();
  await second.getByRole("button", { name: "Approve this copy" }).click();
  await second.getByText("Copy approved.").waitFor();
  await board.reload({ waitUntil: "networkidle" });
  await board.getByRole("button", { name: "Open (recorded)" }).click();
  const copy = board.frameLocator('iframe[title="Your copy of the report"]');
  await copy.getByText("Closing cash").first().waitFor();
  for (const withheld of ["Opening cash", "Total receipts", "Headroom over the threshold"]) assert.equal(await copy.getByText(withheld).count(), 0, `${withheld} is withheld`);
  assert.ok(await board.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), "no sideways scrolling at 390 px");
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
  assert.deepEqual(errors, []);
  console.log("institutional reports browser check passed");
} catch (error) {
  for (const context of browser.contexts()) for (const page of context.pages()) console.error("alerts:", await page.getByRole("alert").allInnerTexts());
  throw error;
} finally { await browser.close(); }
