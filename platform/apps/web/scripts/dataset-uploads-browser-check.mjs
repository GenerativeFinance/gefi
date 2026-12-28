// #1536, #1538: send, check, accept, correct, view and withdraw files in the browser, through the real web relay and the real API on
// PostgreSQL (dataset-uploads-fixture-server.mts). The check only sets each person's credential and, once, cuts one request to interrupt an upload.
//   API_INTERNAL_URL=http://127.0.0.1:4405 next start …; then
//   WEB_TEST_URL=http://127.0.0.1:3000 FIXTURE_URL=http://127.0.0.1:4405 node scripts/dataset-uploads-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000", fixture = process.env.FIXTURE_URL || "http://127.0.0.1:4405";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-dataset-uploads";
mkdirSync(output, { recursive: true });
const facts = await (await fetch(`${fixture}/__fixture/facts`)).json();
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }), errors = [];

async function as(person, width = 1280, enter = true) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, timezoneId: "America/Toronto" }), page = await context.newPage(); page.setDefaultTimeout(10_000);
  page.on("pageerror", error => errors.push(`${person}: ${error}`));
  for (const path of ["control", "workspace"]) await page.route(`${base}/api/${path}/**`, route => route.continue({ headers: { ...route.request().headers(), authorization: `Bearer gho_${person}` } }));
  if (enter) await open(page);
  return page;
}
async function open(page) {
  await page.goto(`${base}/data/uploads`, { waitUntil: "networkidle" });
  await page.getByRole("combobox", { name: "Project", exact: true }).selectOption(facts.project);
  await page.getByText(/^(Send a file)$/).first().waitFor();
}
const csv = (name, rows) => ({ name, mimeType: "text/csv", buffer: Buffer.from(rows.join("\r\n") + "\r\n") });
const HEADER = "Entry,Type,Date,Party,Invoice,Currency,Amount,Reverses", INVOICE = "E1,invoice,2026-01-05,Fictional Acme,INV-1,USD,\"1,250.00\",", RECEIPT = "E2,receipt,2026-01-20,Fictional Acme,INV-1,USD,500.00,", RENT = "E3,disbursement,2026-01-28,Fictional Rent,,USD,300.10,";
const short = csv("short.csv", [HEADER, INVOICE, RECEIPT]), full = csv("full.csv", [HEADER, INVOICE, RECEIPT, RENT]);
const state = page => page.getByTestId("upload-state"), said = (page, text) => page.getByRole("status").getByText(text).waitFor();
const alert = (page, text) => page.getByRole("alert").getByText(text).waitFor();

async function startFile(page, dataset, file) {
  await page.getByText("Send a file", { exact: true }).click();
  const form = page.getByRole("region", { name: "Files in a project" });
  await form.getByRole("combobox", { name: "Dataset", exact: true }).selectOption({ label: dataset });
  await form.getByLabel(/^File \(CSV/).setInputFiles(file);
  await form.getByRole("button", { name: "Send file" }).click();
}
async function compareLedger(page) {
  // "Entry" and "Reverses" do not say which field they are, so the person chooses them.
  await page.getByRole("combobox", { name: "Entry number", exact: true }).selectOption("Entry");
  assert.equal(await page.getByRole("combobox", { name: "Customer or supplier" }).inputValue(), "Party", "a plain name is recognised");
  assert.equal(await page.getByLabel("Time zone of the dates").inputValue(), "America/Toronto");
  await page.getByLabel(/^Number of rows/).fill("3");
  for (const [label, value] of [["Cash at the start in USD", "1,000.00"], ["Owed to you at the start in USD", "0"], ["Cash at the end in USD", "1,199.90"], ["Owed to you at the end in USD", "750.00"]]) await page.getByLabel(label).fill(value);
  await page.getByRole("button", { name: "Compare", exact: true }).click();
}
async function decide(page, index, decision) {
  await open(page);
  await page.getByRole("list", { name: "Files" }).getByRole("button").nth(index).click();
  await page.getByText("Show the rows first.", { exact: false }).waitFor();
  await page.getByRole("button", { name: "Show the rows as they were read" }).click();
  await page.getByRole("region", { name: "Rows as they were read" }).waitFor();
  await page.getByRole("combobox", { name: "Your decision" }).selectOption(decision);
  await page.getByRole("region", { name: "Decide as the second person" }).getByLabel("Reason", { exact: true }).fill("Agrees with the books");
  await page.getByRole("button", { name: "Record decision" }).click();
}

try {
  const uploader = await as("uploader");
  await uploader.getByText("No files here that you may see.").waitFor();

  // The connection breaks before the only part arrives. After a reload another file is refused, and the same file finishes the upload.
  await uploader.route("**/dataset-uploads/*/parts/*", route => route.abort());
  await startFile(uploader, "Synthetic ledger", short);
  await alert(uploader, "The service cannot be reached.");
  assert.equal(await state(uploader).innerText(), "Not completely sent");
  // It still has time, so the clean-up leaves it alone and says so.
  await uploader.getByRole("button", { name: "Delete unfinished files that ran out of time" }).click();
  await said(uploader, "No unfinished file has run out of time.");
  assert.equal(await uploader.getByRole("list", { name: "Files" }).getByRole("button").count(), 1);
  await uploader.unroute("**/dataset-uploads/*/parts/*");
  // Days later the person finds it under their unfinished work, and the link opens exactly this file.
  await uploader.goto(`${base}/workspace/access`);
  const started = uploader.getByRole("list", { name: "Your unfinished work" });
  await started.getByRole("link", { name: /^Finish sending a file/ }).focus(); await uploader.keyboard.press("Enter");
  await state(uploader).getByText("Not completely sent").waitFor();
  assert.match(new URL(uploader.url()).search, /^\?project=[^&]+&file=[0-9a-f-]{36}$/);
  await uploader.getByLabel("The same file").setInputFiles(full);
  await uploader.getByRole("button", { name: "Send the rest" }).click();
  await alert(uploader, "This is not the file you started with.");
  await uploader.getByLabel("The same file").setInputFiles(short);
  await uploader.getByRole("button", { name: "Send the rest" }).click();
  await said(uploader, "The file arrived complete.");

  // A row is missing. The page names the difference, and only a corrected file resolves it.
  await compareLedger(uploader);
  await said(uploader, "The file differs from your totals.");
  const differences = await uploader.getByRole("list", { name: "Differences" }).innerText();
  assert.match(differences, /Closing cash in USD differs from your books by 300\.10 USD\./); assert.match(differences, /The file has 2 rows\. You entered 3\./);
  await uploader.screenshot({ path: `${output}/differences.png`, fullPage: true });
  await uploader.getByText("Send a corrected file", { exact: true }).click();
  await uploader.getByLabel(/^File \(CSV/).last().setInputFiles(full);
  await uploader.getByLabel("What was wrong with the earlier file").fill("The rent row was missing");
  await uploader.getByRole("button", { name: "Send corrected file" }).click();
  await said(uploader, "The file arrived complete.");
  await compareLedger(uploader);
  await said(uploader, "The file agrees with your totals.");
  assert.match(await uploader.getByRole("region", { name: "Totals from the file" }).innerText(), /1,199\.90 USD\s+750\.00 USD/);

  // Before acceptance a reader sees nothing. The sender cannot accept their own file.
  const analyst = await as("analyst", 390);
  await analyst.getByText("No files here that you may see.").waitFor();
  await decide(uploader, 1, "admit");
  await alert(uploader, "You sent this file, so someone else has to decide.");
  assert.match(await state(uploader).innerText(), /Waiting for a second person/);
  const controller = await as("controller");
  await decide(controller, 1, "admit");
  await said(controller, "Accepted. It is now a version of the dataset.");
  assert.equal(await state(controller).innerText(), "Accepted");
  await controller.screenshot({ path: `${output}/accepted.png`, fullPage: true });
  await open(analyst);
  await analyst.getByRole("list", { name: "Files" }).getByRole("button").click();
  await analyst.getByText("Can be used", { exact: false }).waitFor();
  await analyst.getByRole("button", { name: "Show the rows as they were read" }).click();
  await analyst.getByText("1,250.00 (R2C7)").waitFor();
  assert.ok(await analyst.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), "no sideways scrolling at 390 px");
  await analyst.screenshot({ path: `${output}/reader-phone.png`, fullPage: true });

  // Dated values: one file, accepted, then the question what was known before and after that.
  const before = new Date().toISOString().slice(0, 19);
  await open(uploader);
  await startFile(uploader, "Fictional scores", csv("scores.csv", ["entity_id,period,revision_id,correction_of,kind,value,unit,event_at,published_at,time_zone,transformation_version",
    "alpha,2026-03-27,a1,,value,0.62,score,2026-03-27T16:00:00+01:00,2026-03-27T18:00:00+01:00,Europe/Paris,t1", "beta,2026-03-27,b1,,value,0.58,score,2026-03-27T16:00:00+01:00,2026-03-27T18:00:00+01:00,Europe/Paris,t1"]));
  await said(uploader, "The file arrived complete.");
  await uploader.getByLabel(/^Number of rows/).fill("2");
  await uploader.getByLabel(/^Sum of the values/).fill("score = 1.2");
  await uploader.getByRole("button", { name: "Compare", exact: true }).click();
  await said(uploader, "The file agrees with your totals.");
  await decide(controller, 2, "admit");
  await said(controller, "Accepted.");
  await new Promise(resolve => setTimeout(resolve, 2_100));
  await open(uploader);
  await uploader.getByText("Ask about a moment", { exact: true }).click();
  const ask = async moment => {
    await uploader.getByLabel("Moment, in UTC").fill(moment);
    await uploader.getByLabel("Entities, separated by commas").fill("alpha, beta");
    await uploader.getByLabel(/^Days \(/).fill("2026-03-27");
    await uploader.getByLabel("Oldest value allowed, in days").fill("3660");
    await uploader.getByRole("button", { name: "Store this view" }).click();
  };
  await ask(before);
  await uploader.getByText("Nothing was known at this moment.").waitFor();
  await ask(new Date(Date.now() - 1000).toISOString().slice(0, 19));
  await uploader.getByRole("region", { name: "Known values" }).getByText("0.62 score").waitFor();
  await uploader.screenshot({ path: `${output}/dated-view.png`, fullPage: true });

  // Withdrawal reaches the reader and the stored view.
  await uploader.getByRole("list", { name: "Files" }).getByRole("button").nth(2).click();
  await uploader.getByText("Withdraw this file", { exact: true }).click();
  await uploader.getByRole("region", { name: "Correct or withdraw" }).getByLabel("Reason", { exact: true }).fill("Published by mistake");
  await uploader.getByRole("button", { name: "Withdraw for good" }).click();
  await said(uploader, "Withdrawn. The file is deleted");
  await uploader.getByRole("list", { name: "Stored views" }).getByRole("button").last().click();
  await uploader.getByText("A file behind this view was withdrawn, so the view can no longer be read.").waitFor();
  assert.equal(await uploader.getByText("0.62 score").count(), 0, "the withdrawn values are gone from the page");

  // The provider ends the permission: the next read is refused and clears the rows that were on the screen.
  await fetch(`${fixture}/__fixture/revoke`, { method: "POST" });
  await analyst.getByRole("button", { name: "Show the rows as they were read" }).click();
  await alert(analyst, "The provider's permission does not cover this use now.");
  assert.equal(await analyst.getByText("Fictional Acme").count(), 0, "rows leave the screen with the permission");
  assert.equal(await analyst.getByRole("article", { name: "Selected file" }).count(), 0, "the file's totals and details leave too");
  assert.equal(await analyst.getByRole("list", { name: "Files" }).count(), 0, "and so does the list of files");

  // A member of the organization without a grant is offered no project.
  const outsider = await as("outsider", 1280, false);
  await outsider.goto(`${base}/data/uploads`, { waitUntil: "networkidle" });
  assert.deepEqual(await outsider.getByRole("combobox", { name: "Project", exact: true }).locator("option").allInnerTexts(), ["No project available to you"]);
  assert.deepEqual(errors, []);
  console.log("dataset uploads browser check passed");
} catch (error) {
  console.error("page errors:", errors);
  for (const [i, page] of browser.contexts().flatMap(context => context.pages()).entries()) { console.error("alerts:", await page.getByRole("alert").allInnerTexts(), "status:", await page.getByRole("status").allInnerTexts()); await page.screenshot({ path: `${output}/failed-${i}.png`, fullPage: true }); }
  throw error;
} finally { await browser.close(); }
