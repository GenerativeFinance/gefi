// #1570: sponsorships and bounties. A brief from this tab becomes an offer in a chosen project, two people save at the same time, somebody takes the work on, hands it
// in for a stored dataset version, the decision is disputed, another reviewer accepts, a document about money is recorded, and access that ends takes it all off the page.
// In the browser, through the real web relay and the real API on PostgreSQL. Everything is fictional and nothing is paid.
// It uses institutional-reports-fixture-server.mts (see its header).
//   API_INTERNAL_URL=http://127.0.0.1:4404 next start …; then
//   WEB_TEST_URL=http://127.0.0.1:3000 FIXTURE_URL=http://127.0.0.1:4404 node scripts/sponsored-work-browser-check.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000", fixture = process.env.FIXTURE_URL || "http://127.0.0.1:4404", output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-sponsored-work";
mkdirSync(output, { recursive: true });
const { project } = await (await fetch(`${fixture}/__fixture/facts`)).json(), sha = text => createHash("sha256").update(text).digest("hex"), day = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const api = async (person, path, body) => { const answer = await fetch(fixture + path, { method: body ? "POST" : "GET", headers: { authorization: `Bearer gho_${person}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, ...(body && { body: JSON.stringify(body) }) }); return { status: answer.status, body: await answer.json().catch(() => null) }; };
const audit = (await api("finance", "/v1/members")).body.items.find(row => row.displayName === "audit").userId, stored = async (person = "finance") => (await api(person, `/v1/projects/${project}/funding/sponsored`)).body;

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }), errors = [];
const part = (page, name) => page.getByRole("region", { name, exact: true }), said = (page, text) => page.getByRole("status").getByText(text).waitFor(), alert = (page, text) => page.getByRole("alert").getByText(text).waitFor();
/** A filled text area counts as text of its label, so a field is found by its role first. */
const box = (where, name) => where.getByRole("textbox", { name, exact: true }).or(where.getByLabel(name, { exact: true }));
const choose = (where, name, option) => where.getByRole("combobox", { name, exact: true }).selectOption(option), fill = async (where, values) => { for (const [label, value] of Object.entries(values)) await box(where, label).fill(value); };
const press = (where, name) => where.getByRole("button", { name, exact: true }).click(), unfold = (where, text) => where.getByText(text, { exact: true }).click();
const attach = async (form, label, text) => { await form.getByLabel(label).setInputFiles({ name: "document.txt", mimeType: "text/plain", buffer: Buffer.from(text) }); await form.getByText(sha(text)).waitFor(); };
const pick = page => page.getByRole("combobox", { name: "Project", exact: true }).selectOption(project);
async function as(person, width = 1280) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, timezoneId: "Europe/Zurich" })).newPage(); page.setDefaultTimeout(10_000);
  page.on("pageerror", error => errors.push(`${person}: ${error}`));
  for (const path of ["control", "workspace"]) await page.route(`${base}/api/${path}/**`, route => route.continue({ headers: { ...route.request().headers(), authorization: `Bearer gho_${person}` } }));
  return page;
}
async function open(person, width) { const page = await as(person, width); await page.goto(`${base}/funding/sponsored`, { waitUntil: "networkidle" }); await pick(page); await part(page, "Sponsorships and bounties").waitFor(); return page; }
const reader = async (person, width) => { const page = await open(person, width); await press(part(page, "Sponsorships and bounties"), "reader"); return page; };

try {
  // The brief is kept in the tab and carried over. It names no real project, so the page asks for one and shows it before anything is saved.
  const sponsor = await as("audit"); await sponsor.goto(`${base}/funding`, { waitUntil: "networkidle" });
  await press(sponsor, "Fill in the example brief"); await press(sponsor, "Review the brief"); await press(sponsor, "Retain this reviewed brief"); await sponsor.getByRole("link", { name: "Use it for an offer in a project" }).click();
  await sponsor.getByRole("heading", { level: 1, name: "Sponsorships and bounties" }).waitFor(); await pick(sponsor);
  await unfold(sponsor, "Prepare an offer"); await sponsor.getByRole("group", { name: "Briefs in this tab" }).getByRole("button").click();
  const form = sponsor.getByRole("form", { name: "New offer" }); assert.notEqual(await box(form, "To deliver, one per line").inputValue(), ""); assert.equal(await box(form, "Name of this offer").inputValue(), "");
  await choose(form, "Type", "task_bounty");
  await fill(form, { "Name of this offer": "reader", Purpose: "Fictional statement reader", "Amount asked for": "5,000", Name: "draft", Due: day(60), "When you may withdraw": "Before somebody takes it on" });
  await form.getByRole("checkbox", { name: "finance" }).check(); await choose(form, "Independent reviewer", { label: "chair" }); await choose(form, "Who maintains it afterwards", { label: "finance" });
  await press(form, "Check before saving"); const check = part(sponsor, "Check before saving"); assert.match(await check.innerText(), new RegExp(`goes to the project .*\\(${project}\\)`)); assert.match(await check.innerText(), /5,000\.00 USD/); assert.doesNotMatch(await check.innerText(), /PRJ-014/);
  assert.deepEqual((await stored()).offers, [], "a preview stores nothing"); await sponsor.screenshot({ path: `${output}/preview.png`, fullPage: true });
  await check.getByRole("button", { name: /^Save to / }).click(); await said(sponsor, "Saved. Nothing was promised or paid.");

  // The same terms open twice. The second save meets the first and keeps its text.
  await press(part(sponsor, "Sponsorships and bounties"), "reader"); const mine = part(sponsor, "Offer reader"), late = await reader("audit"), theirs = part(late, "Offer reader");
  for (const [page, where, purpose] of [[sponsor, mine, "Reads statements of one bank"], [late, theirs, "Reads statements of two banks"]]) { await unfold(where, "Change the terms"); await fill(where, { Purpose: purpose }); await press(where, "Check before saving"); await part(page, "Check before saving").waitFor(); }
  await mine.getByRole("button", { name: /^Save to / }).click(); await said(sponsor, "Saved. Nothing was promised or paid.");
  await theirs.getByRole("button", { name: /^Save to / }).click(); await alert(late, "Someone else changed this meanwhile. Your text is still here.");
  await part(late, "What changed").getByText("Reads statements of one bank").waitFor(); await press(theirs, "Go on with my text"); assert.equal(await box(theirs, "Purpose").inputValue(), "Reads statements of two banks");
  await late.screenshot({ path: `${output}/conflict.png`, fullPage: true }); assert.equal((await stored()).offers[0].offer.revision, 2); await late.context().close();

  // The invited person takes it on and hands in work for a stored dataset version. Nobody else sees the offer.
  const worker = await reader("finance"), work = part(worker, "Offer reader"); assert.equal(await work.getByRole("form").count(), 0);
  await press(work, "Take on this work"); await said(worker, "The work is yours."); await unfold(work, "Hand in work");
  const hand = work.getByRole("form", { name: "Hand in work" }); await choose(hand, "Which version it belongs to", { index: 1 }); await attach(hand, "The work", "reader code"); await attach(hand, "The test results", "12 of 12 rows match"); await fill(hand, { "Who owns it": "The author keeps the copyright" });
  await press(hand, "Hand it in"); await said(worker, "Handed in. The reviewer decides."); const item = (await stored("finance")).offers[0].submissions[0]; assert.equal(item.artifactDigest, sha("reader code")); assert.match(item.bound.digest, /^[0-9a-f]{64}$/);
  const other = await open("risk", 390); await part(other, "Sponsorships and bounties").getByText("No offer names you in this project.").waitFor(); assert.doesNotMatch(await other.locator("main").innerText(), /reader code|Reads statements/);

  // The reviewer rejects it, the author disputes that, and only another reviewer may decide again.
  const chair = await reader("chair", 390), judged = part(chair, "Offer reader"), decide = judged.getByRole("form", { name: `Decide on ${item.id}` }); assert.equal(await judged.getByText("Record a document about money").count(), 0);
  assert.ok(await chair.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll"); await chair.screenshot({ path: `${output}/reviewer-390.png`, fullPage: true });
  await choose(decide, "Decision", "reject"); await fill(decide, { Reason: "Row 7 is missing" }); await press(decide, "Record the decision"); await said(chair, "Decision recorded."); assert.equal(await decide.count(), 0);
  await worker.reload({ waitUntil: "networkidle" }); await pick(worker); await press(part(worker, "Sponsorships and bounties"), "reader"); await work.getByText("Rejected.", { exact: true }).waitFor();
  await unfold(work, `Dispute ${item.id}`); const dispute = work.getByRole("form", { name: `Dispute ${item.id}` }); await choose(dispute, "What is wrong", "decision"); await fill(dispute, { Reason: "Row 7 is a page number" }); await press(dispute, "Record the dispute"); await said(worker, "The dispute is recorded.");
  await sponsor.reload({ waitUntil: "networkidle" }); await pick(sponsor); await press(part(sponsor, "Sponsorships and bounties"), "reader"); assert.equal(await mine.getByText("Change the terms").count(), 0); assert.equal(await mine.getByText("Withdraw the offer").count(), 0);
  await unfold(mine.locator("details", { hasText: "Name another reviewer" }).locator("summary"), "Name another reviewer"); const replace = mine.getByRole("form", { name: "Name another reviewer" }); await choose(replace, "New reviewer", { label: "risk" }); await fill(replace, { Reason: "The first reviewer decided already" }); await press(replace, "Name another reviewer"); await said(sponsor, "The new reviewer is named.");
  await other.reload({ waitUntil: "networkidle" }); await pick(other); await press(part(other, "Sponsorships and bounties"), "reader"); const again = part(other, "Offer reader").getByRole("form", { name: `Decide on ${item.id}` });
  await choose(again, "Decision", "accept"); await fill(again, { Reason: "Row 7 is a page number, all rows match" }); await press(again, "Record the decision"); await said(other, "Decision recorded.");

  // Accepted work pays nobody and approves nothing. A promise and money that arrived are other records, each with its document.
  await sponsor.reload({ waitUntil: "networkidle" }); await pick(sponsor); await press(part(sponsor, "Sponsorships and bounties"), "reader"); await mine.getByText("Accepted.", { exact: true }).waitFor(); await mine.getByText(/It does not approve a model for use, start a service or pay anybody/).waitFor();
  const totals = async () => (await part(sponsor, "Amounts of reader").locator("tbody tr").allInnerTexts()).map(row => row.split(/\t|\n/).filter(Boolean)); assert.deepEqual(await totals(), [["USD", "5,000.00 USD", "0.00 USD", "0.00 USD"]]);
  await unfold(mine, "Record a document about money"); const money = mine.getByRole("form", { name: "Record a document about money" }); await fill(money, { "Name of this record": "letter", Amount: "4,000" }); await choose(money, "What the document proves", "commitment"); await attach(money, "Letter or bank statement", "signed letter"); await press(money, "Record the document"); await said(sponsor, "Recorded. No money moved.");
  assert.deepEqual(await totals(), [["USD", "5,000.00 USD", "4,000.00 USD", "0.00 USD"]]);
  await unfold(mine, "Everything that happened"); const history = await mine.getByRole("list", { name: "History of reader" }).innerText(); for (const text of ["Row 7 is missing", "Row 7 is a page number", "audit named risk as reviewer"]) assert.ok(history.includes(text), text); await sponsor.screenshot({ path: `${output}/accepted.png`, fullPage: true });

  // Access that ends takes everything off the page at the next action. The person doing the work sees that nobody stands behind the offer any more.
  const gone = { kind: "grant_revocation", userId: audit, projectId: project }, trial = await api("finance", "/v1/access-changes/trials", gone);
  assert.equal((await api("finance", "/v1/access-changes", { change: trial.body.plan.change, planSha256: trial.body.planSha256 })).status, 201);
  await press(mine, "Take back letter"); await alert(sponsor, "It does not exist, or you do not have the access this needs."); await mine.waitFor({ state: "detached" }); assert.doesNotMatch(await sponsor.locator("main").innerText(), /Reads statements|4,000\.00/);
  await worker.reload({ waitUntil: "networkidle" }); await pick(worker); await press(part(worker, "Sponsorships and bounties"), "reader"); await work.getByText("The sponsor may no longer work in this project").waitFor();
  const left = (await stored()).offers[0]; assert.equal(left.submissions[0].state, "accepted"); assert.equal(left.amounts[0].voided, false);
  assert.deepEqual(errors, []);
  console.log("sponsored work browser check passed");
} catch (error) {
  console.error("page errors:", errors);
  for (const [i, page] of browser.contexts().flatMap(context => context.pages()).entries()) { console.error("alerts:", await page.getByRole("alert").allInnerTexts(), "status:", await page.getByRole("status").allInnerTexts()); await page.screenshot({ path: `${output}/failed-${i}.png`, fullPage: true }); }
  throw error;
} finally { await browser.close(); }
