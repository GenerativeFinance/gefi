// #1569: say what a project is, add calls for grants, compare them with a stored funding gap, decide, meet a changed notice and changed facts, and take a call
// into an application. In the browser, through the real web relay and the real API on PostgreSQL. Every funder and call is fictional and nothing is sent.
// It uses institutional-reports-fixture-server.mts (see its header).
//   API_INTERNAL_URL=http://127.0.0.1:4404 next start …; then
//   WEB_TEST_URL=http://127.0.0.1:3000 FIXTURE_URL=http://127.0.0.1:4404 node scripts/grant-shortlist-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000", fixture = process.env.FIXTURE_URL || "http://127.0.0.1:4404", output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-grant-shortlist";
mkdirSync(output, { recursive: true });
const { base: approved, project } = await (await fetch(`${fixture}/__fixture/facts`)).json();
const api = async (person, path, body) => { const answer = await fetch(fixture + path, { method: body ? "POST" : "GET", headers: { authorization: `Bearer gho_${person}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, ...(body && { body: JSON.stringify(body) }) }); return { status: answer.status, body: await answer.json() }; };
const people = (await api("finance", "/v1/members")).body.items, audit = people.find(row => row.displayName === "audit").userId;
const stored = async () => (await api("finance", `/v1/projects/${project}/funding/grants`)).body;
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }), errors = [];
async function as(person, width = 1280) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, timezoneId: "Europe/Zurich" })).newPage(); page.setDefaultTimeout(10_000);
  page.on("pageerror", error => errors.push(`${person}: ${error}`));
  for (const path of ["control", "workspace"]) await page.route(`${base}/api/${path}/**`, route => route.continue({ headers: { ...route.request().headers(), authorization: `Bearer gho_${person}` } }));
  await page.goto(`${base}/funding/applications`, { waitUntil: "networkidle" });
  await page.getByRole("combobox", { name: "Project", exact: true }).selectOption(project);
  await part(page, "Calls for grants").getByText(/There is no score/).waitFor();
  return page;
}
const part = (page, name) => page.getByRole("region", { name, exact: true }), said = (page, text) => page.getByRole("status").getByText(text).waitFor(), alert = (page, text) => page.getByRole("alert").getByText(text).waitFor();
const choose = (where, name, value) => where.getByRole("combobox", { name, exact: true }).selectOption(value), fill = async (where, values) => { for (const [label, value] of Object.entries(values)) await where.getByLabel(label, { exact: true }).fill(value); };
const day = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10), calls = page => part(page, "Calls for grants");
const row = (page, title) => calls(page).getByRole("region", { name: "Calls", exact: true }).getByRole("row").filter({ hasText: title });
const file = text => ({ name: "notice.txt", mimeType: "text/plain", buffer: Buffer.from(text) });
async function add(page, id, title, deadline, { places = "CH", share = "", currency = "USD", paidOn = "2026-02-01" } = {}) {
  await calls(page).getByText("Add a call you read", { exact: true }).click();
  const form = calls(page).locator("form").filter({ has: page.getByLabel("Name of the notice", { exact: true }) });
  await fill(form, { "Name of the notice": id, "Funder (fictional only for now)": "fictional-fund", "Version of the notice": "r1", Title: title, Programme: "Pilots", "Opens, in UTC": "2026-01-01T00:00", "Deadline, in UTC": `${deadline}T17:00`,
    "Currency of the call": currency, "Smallest award": "500.00", "Largest award": "3,000.00", "Own contribution asked for, in per cent of the budget": share, "First day money can arrive": paidOn });
  await choose(form, "Places: what the notice says", "only"); await fill(form, { "Places: one per line": places, "Places: the words of the notice": `Open to ${places}.` });
  await choose(form, "Legal forms: what the notice says", "only"); await fill(form, { "Legal forms: one per line": "company" });
  for (const label of ["Sectors", "Roles of the applicant (lead, partner)", "First day of a project"]) await choose(form, `${label}: what the notice says`, "any");
  await form.getByLabel("The notice you read").setInputFiles(file(`${id} r1`)); await form.getByText(/SHA-256/).filter({ hasText: /[0-9a-f]{64}/ }).waitFor();
  await form.getByRole("button", { name: "Save this call" }).click();
  await row(page, title).waitFor();
}

try {
  const finance = await as("finance");
  await calls(finance).getByText("Nobody has said what this project is, so no call can be compared.").waitFor();
  await add(finance, "call-late", "Late pilots", day(80), { share: "25" });
  await row(finance, "Late pilots").getByText("Say what this project is first").waitFor();
  assert.equal(await calls(finance).getByText("Put it on the shortlist").count(), 0, "nothing is decided before a comparison");

  await calls(finance).getByText("Say what this project is", { exact: true }).click();
  await fill(calls(finance), { Place: "CH", "Legal form": "company", Currency: "usd", "Budget of the project": "4,000.00", "Money the project brings itself": "1000.001" });
  await calls(finance).getByRole("button", { name: "Save these facts" }).click();
  await calls(finance).getByText("Enter each amount as a number with at most 2 decimals, or leave it empty.").waitFor();
  assert.equal((await stored()).profile, null);
  await fill(calls(finance), { "Money the project brings itself": "1000" });
  await calls(finance).getByRole("button", { name: "Save these facts" }).click();
  await said(finance, "Saved. Every call was compared again.");
  await row(finance, "Late pilots").getByText("Every condition listed here is met").waitFor();

  await add(finance, "call-abroad", "Pilots abroad", day(30), { places: "US" });
  await row(finance, "Pilots abroad").getByText("At least one condition is not met").waitFor();
  await add(finance, "call-silent", "Quiet pilots", day(50));
  await row(finance, "Quiet pilots").getByText("Something is not known yet").waitFor();
  const titles = await calls(finance).getByRole("region", { name: "Calls", exact: true }).getByRole("rowheader").allInnerTexts();
  assert.deepEqual(titles.filter(text => /ilots/.test(text)), ["Pilots abroad", "Quiet pilots", "Late pilots"], "by deadline, not by how well they fit");

  // Beside a calculation, the call says what it would leave open.
  await row(finance, "Quiet pilots").getByText("Open a calculation to compare").waitFor();
  const gaps = part(finance, "How much is needed, and by when");
  await gaps.getByText("Calculate from approved cash results", { exact: true }).click();
  await fill(gaps, { "Dated cash result (run identifier)": approved.runId }); await gaps.getByRole("button", { name: "Read these results" }).click();
  await fill(gaps, { "Company or unit": "company", "First of the 91 days": "2026-02-01", "Information from this day or earlier": "2026-01-05", "Reserve to keep in USD": "9,000.00" });
  await gaps.getByRole("button", { name: "Calculate and store" }).click();
  await row(finance, "Quiet pilots").getByText("Of 1,400.00 USD, the smallest award leaves 900.00 USD open and the largest leaves nothing open.").waitFor();

  // The call that was just added is open. An open point needs its question. The person responsible is somebody who can work here.
  const call = part(finance, "Quiet pilots");
  const matching = call.getByRole("region", { name: "Conditions", exact: true }).getByRole("row").filter({ hasText: "Own contribution" }); assert.match(await matching.innerText(), /Not known.*The notice does not say\..*1,000\.00 USD of a budget of 4,000\.00 USD.*No quote on record/s);
  await call.getByText("Compared: version r1 of the notice with version 1 of the project's facts.").waitFor();
  await call.getByText("Put it on the shortlist", { exact: true }).click();
  await choose(call, "Decision", "prepare"); await choose(call, "Person responsible", audit); await fill(call, { Note: "Fits the pilot.", Due: day(20) });
  assert.deepEqual(await call.getByRole("combobox", { name: "Person responsible" }).locator("option").allInnerTexts().then(all => all.sort()), ["Choose a person", "audit", "finance"]);
  await call.getByRole("button", { name: "Save this decision" }).click();
  await alert(finance, "Something is not known yet. Write the question that has to be answered.");
  assert.deepEqual((await stored()).entries, []);
  await fill(call, { "Open question, if something is not known": "How much do we have to pay?" });
  await call.getByRole("button", { name: "Save this decision" }).click();
  await said(finance, "Decision saved.");
  assert.match(await call.getByTestId("decision").innerText(), /Prepare an application.*audit.*Fits the pilot\..*How much do we have to pay\?/s);
  await finance.screenshot({ path: `${output}/shortlist.png`, fullPage: true });

  // A search is kept, and only says which calls it finds.
  await calls(finance).getByText("Search these calls", { exact: true }).click();
  await fill(calls(finance), { "Place allowed": "CH", "Deadline before": day(60) });
  await row(finance, "Late pilots").waitFor({ state: "detached" }); await row(finance, "Quiet pilots").waitFor();
  await fill(calls(finance), { "Name of this search": "Swiss, soon" }); await calls(finance).getByRole("button", { name: "Save this search" }).click();
  await calls(finance).getByRole("list", { name: "Saved searches" }).getByText("finds 1").waitFor();
  await fill(calls(finance), { "Place allowed": "FR" }); await calls(finance).getByText("No call fits this search. 3 are on record.").waitFor();
  await calls(finance).getByRole("button", { name: "Show every call" }).click(); await row(finance, "Late pilots").waitFor();

  // A second person records that the notice changed. The first person's decision has to be looked at again.
  const checker = await as("audit");
  await calls(checker).getByRole("button", { name: "Quiet pilots" }).click();
  const seen = part(checker, "Quiet pilots"); await seen.getByText("The notice changed", { exact: true }).click();
  await fill(seen, { "Version of the notice": "r1", "Own contribution asked for, in per cent of the budget": "50", "Own contribution: the words of the notice": "Applicants pay half." });
  await seen.getByLabel("The notice you read").setInputFiles(file("call-silent r2")); await seen.getByText(/[0-9a-f]{64}/).waitFor();
  await seen.getByRole("button", { name: "Save the new version" }).click();
  await alert(checker, "The notice says something else now. Give it the new version the funder shows.");
  await fill(seen, { "Version of the notice": "r2" }); await seen.getByRole("button", { name: "Save the new version" }).click();
  await said(checker, "Call saved and compared.");
  const again = seen.getByTestId("decision");
  await again.getByText("Own contribution: it was “Not known”, now “Not met”.").waitFor(); await again.getByText(/The notice changed since version r1: .*own contribution/).waitFor();
  assert.equal(await seen.getByRole("button", { name: "Use this call for an application" }).count(), 0, "an outdated decision starts nothing");
  await row(checker, "Quiet pilots").getByText(/Look again: something changed/).waitFor();
  await checker.screenshot({ path: `${output}/changed.png`, fullPage: true });

  // The first page still shows the old version. Its decision is refused, not stored over the newer facts.
  await call.getByText("Decide again", { exact: true }).click(); await call.locator("textarea[name=note]").fill("Still good."); await call.getByRole("button", { name: "Save this decision" }).click();
  await alert(finance, "Someone else changed this meanwhile. Read the page again.");
  assert.equal((await stored()).entries[0].version, 1);

  // A call that fits goes into an application, with the calculation that is open.
  await calls(finance).getByRole("button", { name: "Late pilots" }).click();
  const late = part(finance, "Late pilots"); await late.getByText("Put it on the shortlist", { exact: true }).click();
  await choose(late, "Decision", "prepare"); await fill(late, { Note: "We can pay a quarter." }); await late.getByRole("button", { name: "Save this decision" }).click();
  await late.getByRole("button", { name: "Use this call for an application" }).click();
  const form = part(finance, "Applications");
  const values = await form.locator("input").evaluateAll(inputs => inputs.map(input => input.value));
  assert.ok(["fictional-fund", "call-late", "r1"].every(value => values.includes(value)), `the call is filled in: ${values}`);

  // A reader sees the list and changes nothing. On a phone the page does not scroll sideways.
  const reader = await as("reader", 390);
  await row(reader, "Quiet pilots").waitFor();
  assert.equal(await calls(reader).locator("form").count(), 0);
  await calls(reader).getByRole("button", { name: "Quiet pilots" }).click(); await part(reader, "Quiet pilots").getByTestId("decision").waitFor();
  assert.equal(await part(reader, "Quiet pilots").locator("details").count(), 0); assert.equal(await part(reader, "Quiet pilots").getByRole("button").count(), 0);
  assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll");
  await reader.screenshot({ path: `${output}/reader-390.png`, fullPage: true });

  // Access that ends takes the whole list off the page at the next action.
  const gone = { kind: "grant_revocation", userId: audit, projectId: project }, trial = await api("finance", "/v1/access-changes/trials", gone);
  assert.equal((await api("finance", "/v1/access-changes", { change: trial.body.plan.change, planSha256: trial.body.planSha256 })).status, 201);
  await seen.getByRole("button", { name: "I read the notice again and nothing changed" }).click();
  await alert(checker, "It does not exist, or you do not have the access this needs."); await calls(checker).waitFor({ state: "detached" });
  assert.equal((await stored()).entries.find(entry => entry.callId === "call-silent").ownerActive, false);

  // The data behind the calculation is withdrawn: its amounts leave, the shortlist stays.
  assert.equal((await fetch(`${fixture}/__fixture/withdraw-data`)).status, 204);
  await late.getByRole("button", { name: "I read the notice again and nothing changed" }).click();
  await row(finance, "Late pilots").getByText("Open a calculation to compare").waitFor();
  assert.doesNotMatch(await finance.locator("body").innerText(), /1,400\.00/);
  await calls(finance).getByRole("button", { name: "Quiet pilots" }).click(); await part(finance, "Quiet pilots").getByText("Nobody is responsible").waitFor();
  await finance.screenshot({ path: `${output}/withheld.png`, fullPage: true });
  assert.deepEqual(errors, []);
  console.log("grant shortlist browser check passed");
} catch (error) {
  console.error("page errors:", errors);
  for (const [i, page] of browser.contexts().flatMap(context => context.pages()).entries()) { console.error("alerts:", await page.getByRole("alert").allInnerTexts(), "status:", await page.getByRole("status").allInnerTexts()); await page.screenshot({ path: `${output}/failure-${i}.png`, fullPage: true }); }
  throw error;
} finally { await browser.close(); }
