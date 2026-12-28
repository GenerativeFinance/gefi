// #1536, #1537: name who may send files, create a dataset, and change and end its terms, in the browser, through the real web relay and the real
// API on PostgreSQL (institutional-rehearsal-fixture-server.mts, see its header). The check only sets each person's credential.
//   API_INTERNAL_URL=http://127.0.0.1:4406 next start …; then
//   WEB_TEST_URL=http://127.0.0.1:3000 FIXTURE_URL=http://127.0.0.1:4406 node scripts/dataset-setup-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000", fixture = process.env.FIXTURE_URL || "http://127.0.0.1:4406", output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-dataset-setup";
mkdirSync(output, { recursive: true });
const facts = await (await fetch(`${fixture}/__fixture/facts`)).json(), day = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }), errors = [];
async function as(person, width = 1280) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 })).newPage(); page.setDefaultTimeout(12_000); page.on("pageerror", error => errors.push(`${person}: ${error}`));
  await page.route(`${base}/api/control/**`, route => route.continue({ headers: { ...route.request().headers(), authorization: `Bearer gho_${person}` } }));
  await open(page); return page;
}
async function open(page) { await page.goto(`${base}/data/setup`, { waitUntil: "networkidle" }); await page.getByRole("combobox", { name: "Project", exact: true }).selectOption(facts.project); await part(page, "Datasets").waitFor(); }
const part = (page, name) => page.getByRole("region", { name, exact: true }), said = (page, text) => page.getByRole("status").getByText(text).first().waitFor(), alert = (page, text) => page.getByRole("alert").getByText(text).first().waitFor();
const card = page => page.getByRole("article", { name: "Cash ledger", exact: true });
async function create(page, name) { const form = part(page, "Create a dataset"); await form.getByLabel("Name", { exact: true }).fill(name); await form.getByLabel(/^Last day it may be used/).fill(day(300)); await form.getByRole("button", { name: "Create dataset" }).click(); }

try {
  const finance = await as("finance"), reader = await as("risk", 390);
  // Someone who does not manage the project can read and change nothing. The page fits a phone.
  assert.equal(await reader.getByRole("button").filter({ hasText: /Let them|Create dataset|Stop/ }).count(), 0); await reader.getByText("An owner or admin who manages this project decides this.").waitFor();
  assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "no sideways scroll at 390 px");
  await finance.getByText("Only someone who may send files can do this.").waitFor();
  await finance.getByRole("combobox", { name: "Person" }).selectOption(facts.people.finance); await finance.getByRole("button", { name: "Let them send files" }).click(); await said(finance, "They can send files now."); await finance.getByTestId("senders").getByText("You").waitFor();

  // The form offers what the source allows. A second dataset cannot take the same name.
  const form = part(finance, "Create a dataset"); assert.deepEqual(await form.getByRole("checkbox").count(), 5);
  await form.getByRole("checkbox", { name: "Calculate results from it" }).uncheck(); await create(finance, "Cash ledger"); await form.getByRole("alert").getByText("Choose at least one use").waitFor();
  await form.getByRole("checkbox", { name: "Calculate results from it" }).check(); await create(finance, "Cash ledger"); await said(finance, "The dataset is ready"); await card(finance).getByText(/In force, version 1/).waitFor();
  await create(finance, "cash ledger"); await alert(finance, "A dataset with this name already exists"); await finance.screenshot({ path: `${output}/setup.png`, fullPage: true });
  await finance.getByText("Another provider supplies this dataset, so an operator sets its terms.").waitFor();

  // What may be done with an accepted file of the other provider, before anybody tries. Reading it needs no right to change anything.
  for (const page of [finance, reader]) {
    const provider = page.getByTestId("dataset").filter({ hasText: "Another provider supplies this dataset" }); await provider.getByText(/^What may be done with a file of/).press("Enter");
    const uses = provider.getByLabel(/^What may be done with a file of/); await uses.getByText(/^Allowed until the end of/).first().waitFor();
    const said = await uses.innerText(); assert.match(said, /Calculate results and show them in this project\s+Allowed until/); assert.match(said, /in a copy of a report or a funder's file\s+Not allowed\. The terms do not include it\./); assert.match(said, /AI service\s+Not allowed\./);
    await provider.getByText(/An operator sets the terms\. This is about the data only/).waitFor(); await provider.scrollIntoViewIfNeeded(); await provider.screenshot({ path: `${output}/uses-${page === reader ? 390 : 1280}.png` });
  }
  assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "the answer fits 390 px");

  // Two open pages: the second change is refused, because the first one replaced the terms it was looking at.
  const stale = await as("finance"), change = async (page, last) => { await card(page).getByText("Change the terms of Cash ledger").click(); await card(page).getByText(/^Every result made under the current terms is withheld/).waitFor(); await card(page).getByLabel(/^Last day it may be used/).fill(last); await card(page).getByRole("button", { name: "Record new terms" }).click(); };
  await change(finance, day(200)); await said(finance, "The new terms are in force."); await card(finance).getByText(new RegExp(`version 2, until the end of ${day(200)} UTC`)).waitFor();
  await change(stale, day(100)); await alert(stale, "Someone changed these terms after you opened them.");
  await card(finance).getByText("End the permission for Cash ledger").click(); await card(finance).getByRole("button", { name: "End it for Cash ledger" }).click(); await said(finance, "The permission has ended."); await card(finance).getByText(/^Ended, version 3/).waitFor();
  assert.equal(await card(finance).getByText("End the permission for Cash ledger").count(), 0);
  await finance.getByRole("button", { name: "Stop yourself from sending files" }).click(); await said(finance, "They can no longer send files."); assert.equal(await finance.getByRole("button", { name: "Create dataset" }).count(), 0);
  assert.deepEqual(errors, []); console.log("dataset setup browser check passed");
} catch (error) {
  for (const [i, page] of browser.contexts().flatMap(context => context.pages()).entries()) { console.error("alerts:", page.url(), await page.getByRole("alert").allInnerTexts(), "status:", await page.getByRole("status").allInnerTexts()); await page.screenshot({ path: `${output}/failed-${i}.png`, fullPage: true }); }
  throw error;
} finally { await browser.close(); }
