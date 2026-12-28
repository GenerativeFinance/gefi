// #1557: an owner gives a member time-limited access to export the audit history. The member fixes an export, loses the connection, goes on, and
// checks and saves it. A changed copy is refused, a protected record closes the export, and so does the end of the access. In the browser, through
// the real web relay and the real API on PostgreSQL. It uses institutional-reports-fixture-server.mts (see its header). Everything is made up.
//   API_INTERNAL_URL=http://127.0.0.1:4404 next start …; then
//   WEB_TEST_URL=http://127.0.0.1:3000 FIXTURE_URL=http://127.0.0.1:4404 node scripts/audit-exports-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000", fixture = process.env.FIXTURE_URL || "http://127.0.0.1:4404";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-audit-exports";
mkdirSync(output, { recursive: true });
const api = async (person, path, body) => { const answer = await fetch(fixture + path, { method: body ? "POST" : "GET", headers: { authorization: `Bearer gho_${person}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: answer.status, body: await answer.json() }; };
const { project, base: approved } = await (await fetch(`${fixture}/__fixture/facts`)).json();
const run = approved.runId ?? approved.id ?? approved;
const day = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const people = (await api("finance", "/v1/members")).body.items, idOf = name => people.find(row => row.displayName === name).userId;

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }), errors = [];
async function as(person, width = 1280) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 })).newPage(); page.setDefaultTimeout(10_000);
  page.on("pageerror", error => errors.push(`${person}: ${error}`));
  for (const path of ["control", "workspace"]) await page.route(`${base}/api/${path}/**`, route => route.continue({ headers: { ...route.request().headers(), authorization: `Bearer gho_${person}` } }));
  await open(page);
  return page;
}
const open = async page => { await page.goto(`${base}/admin/activity/exports`, { waitUntil: "networkidle" }); await page.waitForTimeout(700); };
const part = (page, name) => page.getByRole("region", { name, exact: true }), said = (page, text) => page.getByRole("status").getByText(text).waitFor(), alert = (page, text) => page.getByRole("alert").getByText(text).waitFor();
const form = (page, name) => page.getByRole("form", { name, exact: true });
const saved = (text, name = "export.json") => ({ name, mimeType: "application/json", buffer: Buffer.from(text) });

try {
  // Without access there is nothing to export, and a member does not see who has it.
  const auditor = await as("reader", 390);
  await part(auditor, "Your exports").getByText("Nobody has given you access to export the audit history.").waitFor();
  for (const name of ["Who may export the audit history", "Records kept out of exports"]) assert.equal(await part(auditor, name).count(), 0, name);

  // An owner gives it. They cannot choose themself, nor go past 90 days.
  const owner = await as("finance"), who = part(owner, "Who may export the audit history"), give = form(owner, "Give access");
  await who.getByText("Give someone access for a limited time").click();
  assert.ok(!(await give.getByRole("combobox", { name: "Person" }).locator("option").allInnerTexts()).includes("finance"));
  const fillGrant = async until => { await give.getByRole("combobox", { name: "Person" }).selectOption(idOf("reader")); for (const kind of ["Projects", "Cash calculations"]) await give.getByRole("checkbox", { name: kind, exact: true }).check();
    await give.getByLabel("Version of the policy that allows it").fill("policy-1"); await give.getByLabel("From, in UTC").fill(day(0)); await give.getByLabel("Until the end of, in UTC, at most 90 days").fill(until); await give.getByLabel("Reason").fill("Yearly review"); await give.getByRole("button", { name: "Give access" }).click(); };
  await fillGrant(day(200)); await alert(owner, "at most 90 days");
  await fillGrant(day(30)); await said(owner, "They can make exports now.");
  await who.getByRole("list", { name: "Access given" }).getByText("reader: Active").waitFor();

  // The member fixes an export of what they were given.
  await open(auditor);
  await auditor.getByText("Make an export", { exact: true }).click(); await form(auditor, "Make an export").getByRole("button", { name: "Fix the export now" }).click();
  await said(auditor, "The export is fixed.");
  const first = auditor.getByRole("article").first();
  await first.getByText("A part of the history, not all of it. Left out: records you were not given.").waitFor();
  assert.equal(await first.getByRole("button", { name: "Save the export as a file" }).count(), 0, "nothing is saved before it is checked");

  // The connection is lost in the middle. A second access, with small pages, shows that reading goes on where it stopped.
  assert.equal((await api("finance", "/v1/audit-exports/grants", { auditorId: idOf("audit"), policyRevision: "policy-1", from: `${day(0)}T00:00:00Z`, until: `${day(10)}T00:00:00Z`, subjectTypes: ["project", "evidence_review", "cash_run", "institutional_report"], pageLimit: 2, reason: "Small pages" })).status, 201);
  const second = await as("audit"), asked = []; let served = 0, down = true;
  await second.route(`${base}/api/control/v1/audit-exports/*/pages`, async route => { asked.push(route.request().postDataJSON().after); if (served >= 2 && down) return route.abort(); served++; return route.fallback(); });
  await second.getByText("Make an export", { exact: true }).click(); await form(second, "Make an export").getByRole("button", { name: "Fix the export now" }).click(); await said(second, "The export is fixed.");
  const card = second.getByRole("article").first(), total = Number(/: (\d+) records/.exec(await card.getByRole("heading").innerText())[1]);
  assert.ok(total > 6, `${total} records`);
  await card.getByRole("button", { name: "Read and check it" }).click();
  await card.getByText(`4 of ${total} records are confirmed, and nothing is lost.`).waitFor();
  down = false; await card.getByRole("button", { name: "Go on from record 5" }).click();
  await card.getByText(`All ${total} records are here, in order and unchanged.`).waitFor();
  assert.deepEqual(asked, [0, 2, 4, ...Array.from({ length: Math.ceil((total - 4) / 2) }, (_, i) => 4 + 2 * i)], "each part is asked for once, and only the lost one again");

  // The saved file verifies with the noted SHA-256, holds no identifier, and a changed copy does not pass.
  const [download] = await Promise.all([second.waitForEvent("download"), card.getByRole("button", { name: "Save the export as a file" }).click()]);
  const text = readFileSync(await download.path(), "utf8"), noted = await card.locator("code").first().innerText();
  assert.equal(JSON.parse(text).rows.length, total); assert.equal(asked.splice(-1)[0], total, "saving asks whether the access still holds");
  for (const person of people) assert.ok(!text.includes(person.userId), "no person's identifier"); assert.ok(!text.includes(project));
  await second.screenshot({ path: `${output}/export.png`, fullPage: true });
  const outsider = await as("nobody"), check = part(outsider, "Check a saved export"), result = check.getByRole("status");
  const checkFile = async (file, digest) => { await check.getByLabel("The file").setInputFiles(file); await check.getByLabel("The SHA-256 noted when it was made").fill(digest); await check.getByRole("button", { name: "Check it" }).click(); };
  await checkFile(saved(text), noted); await result.getByText(`Unchanged and complete: ${total} records.`).waitFor();
  const changed = JSON.parse(text); changed.rows[2].result = "approve_all";
  await checkFile(saved(JSON.stringify(changed)), noted); await result.getByText("This record was changed: number 3.").waitFor();
  await checkFile(saved(JSON.stringify({ ...JSON.parse(text), rows: JSON.parse(text).rows.slice(0, -1) })), noted); await result.getByText("The end of the export is missing.").waitFor();

  // The member reads theirs too, and it is on their screen.
  const read = first.getByRole("button", { name: "Read and check it" }), save = first.getByRole("button", { name: "Save the export as a file" });
  await read.click(); await first.getByRole("table").waitFor();

  // A legal hold on a record closes the export that holds it, and nothing read so far stays on the page.
  const protect = part(owner, "Records kept out of exports");
  await protect.getByLabel("Identifier of the record").fill(run); await protect.getByRole("combobox", { name: "What to do" }).selectOption("protect"); await protect.getByLabel("Reason").fill("Legal hold"); await protect.getByRole("button", { name: "Record it" }).click();
  await said(owner, "Recorded."); await protect.getByRole("list", { name: "Protected records" }).getByText(run).waitFor();
  await save.click();
  await alert(auditor, "A record in this export was protected after it was made.");
  assert.equal(await first.getByRole("table").count(), 0);
  await protect.getByLabel("Identifier of the record").fill(run); await protect.getByRole("combobox", { name: "What to do" }).selectOption("release"); await protect.getByLabel("Reason").fill("Hold lifted"); await protect.getByRole("button", { name: "Record it" }).click();
  await protect.getByText("None.", { exact: true }).waitFor();
  await read.click(); await first.getByRole("table").waitFor();

  // Access to one project only. Its export has fewer records than the same kinds of the whole organization, and says what it is limited to.
  await who.getByText("Give someone access for a limited time").click(); if (!await give.isVisible()) await who.getByText("Give someone access for a limited time").click();
  await give.getByRole("combobox", { name: "Person" }).selectOption(idOf("chair")); await give.getByRole("combobox", { name: "Which records" }).selectOption(project); for (const kind of ["Projects", "Members", "Reports"]) await give.getByRole("checkbox", { name: kind, exact: true }).check();
  await give.getByText("A limit to one project leaves out members, sign-ins, billing").waitFor(); await give.screenshot({ path: `${output}/one-project.png` });
  await give.getByLabel("Version of the policy that allows it").fill("policy-1"); await give.getByLabel("From, in UTC").fill(day(0)); await give.getByLabel("Until the end of, in UTC, at most 90 days").fill(day(5)); await give.getByLabel("Reason").fill("One project"); await give.getByRole("button", { name: "Give access" }).click();
  await who.getByRole("listitem").filter({ hasText: "chair: Active" }).getByText(`Only project ${project}.`).waitFor();
  const limited = await as("chair", 390), own = part(limited, "Your exports"); await own.getByText(`Only project ${project}.`).waitFor();
  await limited.getByText("Make an export", { exact: true }).click(); await form(limited, "Make an export").getByRole("button", { name: "Fix the export now" }).click(); await said(limited, "The export is fixed.");
  const one = limited.getByRole("article").first(); await one.getByText("It is limited to one project. Left out: records you were not given.").waitFor(); await one.getByRole("button", { name: "Read and check it" }).click(); await one.getByText(/^All \d+ records are here, in order and unchanged/).waitFor();
  assert.equal(await one.getByRole("cell", { name: "Members", exact: true }).count(), 0); assert.ok(await limited.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), "no sideways scrolling at 390 px");
  await one.screenshot({ path: `${output}/one-project-export.png` });

  // The access ends. The export cannot be read again, and no new one can be made.
  await who.getByRole("listitem").filter({ hasText: "reader: Active" }).getByLabel("Reason").fill("Review finished");
  await who.getByRole("listitem").filter({ hasText: "reader: Active" }).getByRole("button", { name: "End this access" }).click();
  await said(owner, "The access ended now."); await who.getByText("reader: Ended by an administrator").waitFor();
  await save.click();
  await alert(auditor, "Your access was ended. This export can no longer be read.");
  await part(auditor, "Your exports").getByText("Ended by an administrator").waitFor(); assert.equal(await first.getByRole("table").count(), 0);
  assert.equal(await auditor.getByText("Make an export", { exact: true }).count(), 0);
  assert.ok(await auditor.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), "no sideways scrolling at 390 px");
  await auditor.screenshot({ path: `${output}/ended.png`, fullPage: true }); await owner.screenshot({ path: `${output}/owner.png`, fullPage: true });
  assert.deepEqual(errors, []);
  console.log("audit exports browser check passed");
} catch (error) {
  console.error("page errors:", errors);
  for (const [i, page] of browser.contexts().flatMap(context => context.pages()).entries()) { console.error("alerts:", await page.getByRole("alert").allInnerTexts(), "status:", await page.getByRole("status").allInnerTexts()); await page.screenshot({ path: `${output}/failed-${i}.png`, fullPage: true }); }
  throw error;
} finally { await browser.close(); }
