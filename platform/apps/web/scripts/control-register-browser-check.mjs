// #1555: list an obligation, decide that it applies, add a control and evidence, fail a test, accept an exception, fix, test again and close, let
// one reader see one company, and end that. In the browser, through the real web relay and the real API on PostgreSQL. Everything is made up.
// It uses institutional-reports-fixture-server.mts (see its header).
//   API_INTERNAL_URL=http://127.0.0.1:4404 next start …; then
//   WEB_TEST_URL=http://127.0.0.1:3000 FIXTURE_URL=http://127.0.0.1:4404 node scripts/control-register-browser-check.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000", fixture = process.env.FIXTURE_URL || "http://127.0.0.1:4404";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-control-register";
mkdirSync(output, { recursive: true });
const { project } = await (await fetch(`${fixture}/__fixture/facts`)).json();
const api = async (person, path) => { const answer = await fetch(fixture + path, { headers: { authorization: `Bearer gho_${person}` } }); return { status: answer.status, body: await answer.json() }; };
const register = `/v1/projects/${project}/control-register`, members = (await api("finance", "/v1/members")).body.items, me = name => members.find(row => row.displayName === name).userId;
const day = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }), errors = [];
async function as(person, width = 1280) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 })).newPage(); page.setDefaultTimeout(10_000);
  page.on("pageerror", error => errors.push(`${person}: ${error}`));
  for (const path of ["control", "workspace"]) await page.route(`${base}/api/${path}/**`, route => route.continue({ headers: { ...route.request().headers(), authorization: `Bearer gho_${person}` } }));
  await open(page);
  return page;
}
const open = async page => { await page.goto(`${base}/governance/controls`, { waitUntil: "networkidle" }); await page.getByRole("combobox", { name: "Project", exact: true }).selectOption(project); await page.waitForLoadState("networkidle"); await page.waitForTimeout(500); };
const part = (page, name) => page.getByRole("region", { name, exact: true }), said = (page, text) => page.getByRole("status").getByText(text).waitFor(), alert = (page, text) => page.getByRole("alert").getByText(text).waitFor();
const choose = (where, name, value) => where.getByRole("combobox", { name, exact: true }).selectOption(value);
const unfold = (where, name) => where.getByText(name, { exact: true }).click();
const form = (page, name) => page.getByRole("form", { name, exact: true });
const fill = async (where, entries) => { for (const [label, value] of Object.entries(entries)) await where.getByLabel(label, { exact: true }).fill(value); };
const paper = (name, text) => ({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
const listed = (page, id) => page.getByRole("listitem", { name: id, exact: true });
const pick = page => listed(page, "model-risk").getByRole("button", { name: "challenge" }).click();
const obligation = { Activity: "model-use", Region: "fictional-region", Framework: "synthetic-model-policy", Version: "v1", "In force from": "2026-01-01", "Reference (address)": "https://policy.example.invalid/model-risk" };

try {
  // A writer lists an obligation. Without a reviewer's permission they cannot say that it applies.
  const finance = await as("finance");
  await unfold(part(finance, "Obligations and what answers them"), "Record or change an obligation");
  assert.deepEqual(await form(finance, "Obligation").getByRole("combobox", { name: "Does it apply?" }).locator("option").allInnerTexts(), ["Choose", "Not decided yet"]);
  await fill(form(finance, "Obligation"), { Name: "model-risk", "Company or unit": "bank-a", ...obligation, "Reference (address)": "https://www.example.org.real.net/rule" });
  await choose(form(finance, "Obligation"), "Does it apply?", "unknown");
  await form(finance, "Obligation").getByRole("button", { name: "Record the obligation" }).click();
  await alert(finance, "Only made-up obligations can be recorded for now");
  await fill(form(finance, "Obligation"), { "Reference (address)": obligation["Reference (address)"] });
  await form(finance, "Obligation").getByRole("button", { name: "Record the obligation" }).click();
  await said(finance, "The obligation is recorded.");
  await part(finance, "Waiting for a decision").getByText("model-risk: nobody has decided whether it applies").waitFor();

  // A reviewer decides, with a reason, and records an obligation of another company.
  const chair = await as("chair", 390), obligations = part(chair, "Obligations and what answers them");
  await unfold(obligations, "Record or change an obligation");
  await choose(obligations, "Which obligation", "model-risk"); await choose(form(chair, "Obligation"), "Does it apply?", "in_scope");
  await fill(form(chair, "Obligation"), { Why: "Models inform credit decisions", "Look at this again on": day(300) });
  await form(chair, "Obligation").getByRole("button", { name: "Record the obligation" }).click();
  await said(chair, "The obligation is recorded.");
  await listed(chair, "model-risk").getByText("Nothing answers it yet").waitFor();
  assert.ok(await chair.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), "no sideways scrolling at 390 px");
  await choose(obligations, "Which obligation", "new"); await fill(form(chair, "Obligation"), { Name: "supplier-rule", "Company or unit": "bank-b", ...obligation });
  await choose(form(chair, "Obligation"), "Does it apply?", "excluded"); await fill(form(chair, "Obligation"), { Why: "It buys nothing", "Look at this again on": day(100) });
  await form(chair, "Obligation").getByRole("button", { name: "Record the obligation" }).click();
  await listed(chair, "supplier-rule").getByText("Does not apply, with a recorded reason").waitFor();

  // The writer adds a control and one of two documents. The rest stays visibly missing.
  await open(finance);
  await unfold(part(finance, "Obligations and what answers them"), "Add a control");
  await choose(form(finance, "New control"), "Owner", me("finance")); await fill(form(finance, "New control"), { Name: "challenge", "What is done": "Independent challenge", "For what (all models, all suppliers…)": "All material models", "Evidence needed, separated by commas": "challenge-report, limits", "Test due": day(90) });
  for (const id of ["model-risk", "supplier-rule"]) await form(finance, "New control").getByRole("checkbox", { name: id }).check();
  await form(finance, "New control").getByRole("button", { name: "Record the control" }).click();
  await said(finance, "The control is recorded.");
  await pick(finance);
  // The reviewer asks for both documents, by name and by a day. The writer sees what is asked of them.
  await open(chair); const wanted = page => part(page, "Evidence that someone has to bring"), ask = async (what, days) => {
    if (!await form(chair, "Ask for evidence").isVisible()) await unfold(wanted(chair), "Ask for evidence");
    await form(chair, "Ask for evidence").getByRole("combobox", { name: "Which evidence" }).selectOption({ label: `${what} for challenge` }); await choose(form(chair, "Ask for evidence"), "Who brings it", me("finance"));
    await fill(form(chair, "Ask for evidence"), { By: day(days), "What exactly is needed": `The ${what} of this year` }); await form(chair, "Ask for evidence").getByRole("button", { name: "Ask for it" }).click(); };
  await unfold(wanted(chair), "Ask for evidence");
  assert.equal(await form(chair, "Ask for evidence").getByRole("combobox", { name: "Who brings it" }).locator("option", { hasText: "reader" }).count(), 0, "someone who cannot put evidence on file is not offered"); await unfold(wanted(chair), "Ask for evidence");
  await ask("limits", 5); await said(chair, "The request is recorded."); await ask("challenge-report", 3); await wanted(chair).getByRole("listitem").nth(1).waitFor();
  await ask("limits", 9); await alert(chair, "Someone is already asked for this evidence.");
  await open(finance); await pick(finance); assert.match(await wanted(finance).getByRole("listitem").first().innerText(), /Waiting, asked of you: challenge-report for challenge, from you/);
  const evidence = async (page, id) => { const add = form(page, "Add evidence"); await choose(add, "Which evidence", id); await fill(add, { Version: "v1", "Collected on": day(0), "No longer valid from": day(180) }); await add.getByLabel("The document", { exact: true }).setInputFiles(paper(`${id}.txt`, id)); await add.getByRole("button", { name: "Put it on file" }).click(); await said(page, "The evidence is on file."); };
  await unfold(part(finance, "Control challenge"), "Add evidence");
  await evidence(finance, "challenge-report");
  await listed(finance, "model-risk").getByText("Not shown to work yet. Missing: limits. Not tested yet").waitFor();
  assert.equal(await wanted(finance).getByRole("list", { name: "Waiting for evidence" }).getByRole("listitem").count(), 1);
  await finance.screenshot({ path: `${output}/requests.png`, fullPage: true });
  assert.equal(await part(finance, "Control challenge").getByText("Record a test", { exact: true }).count(), 0, "the owner is not offered a test of their own control");
  await evidence(finance, "limits");

  await wanted(finance).getByText("Nobody is waiting for evidence.").waitFor(); await unfold(wanted(finance), "Earlier requests");
  assert.equal(await wanted(finance).getByText(/^Answered:/).count(), 2);

  // An independent person records a failed test, which opens a case, and accepts it for a limited time.
  await open(chair); await pick(chair);
  const control = part(chair, "Control challenge");
  await unfold(control, "Record a test"); await choose(form(chair, "Record a test"), "Result", "failed");
  await fill(form(chair, "Record a test"), { "How many were looked at": "5", "How many did not hold": "1", "Has to be fixed by": day(30) }); await choose(form(chair, "Record a test"), "How serious is it?", "high");
  await form(chair, "Record a test").getByRole("button", { name: "Record the test" }).click();
  await said(chair, "The test is recorded and a case is open.");
  await unfold(control, "Approve an exception for a limited time"); await fill(form(chair, "Approve an exception"), { Reason: "A replacement is due", "Ends on": day(20) });
  await form(chair, "Approve an exception").getByRole("button", { name: "Approve the exception" }).click();
  await part(chair, "Accepted exceptions").getByText("A replacement is due").waitFor();
  await listed(chair, "model-risk").getByText("Runs under an exception for now. The last test failed").waitFor();
  assert.match(await listed(chair, "model-risk").getByRole("heading").innerText(), /Something is missing/, "an exception is never shown as support");
  assert.equal(await part(chair, "Cases from failed tests").getByRole("form").count(), 0, "only the owner may fix it");

  // The owner contains and fixes it. The independent person tests again and closes.
  await open(finance);
  const cases = page => part(page, "Cases from failed tests");
  await cases(finance).getByLabel("What is limited until it is fixed").fill("No new use"); await cases(finance).getByRole("button", { name: "Record the limit" }).click(); await said(finance, "The step is recorded.");
  await cases(finance).getByLabel("What shows that it is fixed").setInputFiles(paper("fix.txt", "fixed")); await cases(finance).getByRole("button", { name: "Record the fix" }).click();
  await cases(finance).getByText("Fixed, waiting for a new test").waitFor();
  assert.equal(await cases(finance).getByRole("form").count(), 0);
  await open(chair);
  await choose(cases(chair), "Result of the new test", "passed"); await cases(chair).getByRole("button", { name: "Record the new test" }).click(); await said(chair, "The step is recorded.");
  await cases(chair).getByLabel("Why it can be closed").fill("The new test passed"); await cases(chair).getByRole("button", { name: "Close the case" }).click();
  await cases(chair).getByText("challenge: Closed").waitFor();
  await finance.screenshot({ path: `${output}/register.png`, fullPage: true });

  // Evidence is taken back with a reason, and is then no longer listed as evidence.
  await open(finance); await pick(finance);
  const back = form(finance, "Take evidence back");
  await unfold(part(finance, "Control challenge"), "Take evidence back");
  const held = await back.getByRole("combobox", { name: "Which one" }).locator("option").allInnerTexts();
  await choose(back, "Which one", "0"); await back.getByLabel("Reason").fill("The wrong document was sent");
  await back.getByRole("button").click();
  await said(finance, "Taken back. A test that relied on it no longer counts.");
  const { body: afterwards } = await api("finance", `${register}/audit`);
  assert.ok(held.length > 1 && JSON.stringify(afterwards).includes("evidence_withdrawal"));

  // One reader sees one company, and does not learn that the control also answers another one.
  const reader = await as("reader");
  await alert(reader, "There is nothing here that you may see");
  await unfold(part(chair, "Readers with a limited view"), "Let someone read part of the register");
  await choose(form(chair, "Limited reader"), "Person", me("reader")); await form(chair, "Limited reader").getByRole("checkbox", { name: "bank-a" }).check();
  await form(chair, "Limited reader").getByRole("button", { name: "Give this view" }).click();
  await said(chair, "They can read exactly this part now.");
  await open(reader); await listed(reader, "model-risk").waitFor(); await pick(reader);
  const seen = await reader.locator("main").innerText();
  assert.doesNotMatch(seen, /bank-b|supplier-rule/); assert.match(seen, /not a certification/);
  for (const name of ["Add evidence", "Record a test", "Add a control", "Show who recorded what", "Ask for evidence"]) assert.equal(await reader.getByText(name, { exact: true }).count(), 0, name);
  await reader.screenshot({ path: `${output}/limited-reader.png`, fullPage: true });
  const [download] = await Promise.all([reader.waitForEvent("download"), reader.getByRole("button", { name: "Save this register as a file" }).click()]), bytes = readFileSync(await download.path(), "utf8"), file = JSON.parse(bytes);
  await said(reader, "File saved on your computer."); assert.deepEqual([file.part, file.evidence.length, file.requests.length], ["granted_entities", 2, 2]); assert.doesNotMatch(bytes, /bank-b|supplier-rule/);
  assert.ok(createHash("sha256").update(bytes).digest("hex").length === 64 && file.madeFor === me("reader"));

  // Yesterday the register was empty, and nothing can be recorded in it.
  await finance.getByLabel("Show the register at the end of this day").fill(day(-1));
  await finance.getByText(`This is the register as it stood on ${day(-1)}. Nothing can be recorded here.`).waitFor();
  await finance.getByText("Nothing is recorded yet.").waitFor();
  assert.equal(await finance.getByText("Record or change an obligation", { exact: true }).count(), 0);
  await finance.getByLabel("Show the register at the end of this day").fill(day(0));
  await listed(finance, "model-risk").waitFor();
  await finance.getByRole("button", { name: "Show who recorded what" }).click();
  await part(finance, "Who recorded what").waitFor();
  assert.equal(await part(finance, "Who recorded what").getByRole("row").count(), 1 + (await api("finance", `${register}/audit`)).body.length);

  // The view ends. At the reader's next question nothing of the register stays on the page.
  await part(chair, "Readers with a limited view").getByRole("button", { name: "End this view" }).click();
  await said(chair, "Their view ended now.");
  await reader.getByLabel("Show the register at the end of this day").fill(day(-1));
  await alert(reader, "There is nothing here that you may see");
  assert.equal(await listed(reader, "model-risk").count(), 0);
  assert.equal((await api("reader", register)).status, 404);
  assert.deepEqual(errors, []);
  console.log("control register browser check passed");
} catch (error) {
  console.error("page errors:", errors);
  for (const [i, page] of browser.contexts().flatMap(context => context.pages()).entries()) { console.error("alerts:", await page.getByRole("alert").allInnerTexts(), "status:", await page.getByRole("status").allInnerTexts()); await page.screenshot({ path: `${output}/failed-${i}.png`, fullPage: true }); }
  throw error;
} finally { await browser.close(); }
