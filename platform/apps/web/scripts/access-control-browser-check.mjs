// #1517: look at a change of access, confirm it, lose the access, approve temporary access as a second person, and review access. In the
// browser, through the real web relay and the real API on PostgreSQL. It uses institutional-reports-fixture-server.mts (see its header).
//   API_INTERNAL_URL=http://127.0.0.1:4404 next start …; then
//   WEB_TEST_URL=http://127.0.0.1:3000 FIXTURE_URL=http://127.0.0.1:4404 node scripts/access-control-browser-check.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000", fixture = process.env.FIXTURE_URL || "http://127.0.0.1:4404";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-access-control";
mkdirSync(output, { recursive: true });
const { people, base: approved, project } = await (await fetch(`${fixture}/__fixture/facts`)).json();
const api = async (person, path, body) => { const answer = await fetch(fixture + path, { method: body ? "POST" : "GET", headers: { authorization: `Bearer gho_${person}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, ...(body && { body: JSON.stringify(body) }) }); return { status: answer.status, body: await answer.json() }; };
// A report that waits for the chair, so that a removal has something to end.
const report = await api("finance", `/v1/projects/${project}/reports`, { audience: "board", runId: approved.runId, cashReviewId: approved.cashReviewId, reviewerIds: [people.chair, people.risk], approvalsRequired: 2, dissent: "blocks" });
assert.equal(report.status, 201);

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }), errors = [];
async function as(person, width = 1280) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 })).newPage(); page.setDefaultTimeout(10_000);
  page.on("pageerror", error => errors.push(`${person}: ${error}`));
  for (const path of ["control", "workspace"]) await page.route(`${base}/api/${path}/**`, route => route.continue({ headers: { ...route.request().headers(), authorization: `Bearer gho_${person}` } }));
  await page.goto(`${base}/admin/access`, { waitUntil: "networkidle" });
  return page;
}
const part = (page, name) => page.getByRole("region", { name, exact: true }), said = (page, text) => page.getByRole("status").getByText(text).waitFor(), alert = (page, text) => page.getByRole("alert").getByText(text).waitFor();
async function look(page, person, kind, more) {
  const form = part(page, "Change someone's access");
  await form.getByRole("combobox", { name: "Person", exact: true }).selectOption(people[person] ?? person);
  await form.getByRole("combobox", { name: "Change", exact: true }).selectOption({ label: kind });
  if (more) await form.getByRole("combobox", { name: /^(New role|Project you manage)$/ }).selectOption(more);
  await form.getByRole("button", { name: "Show what this ends" }).click();
}
const trial = page => page.getByRole("group", { name: "What this change ends" });

try {
  // A member without the role sees no names.
  const chair = await as("chair");
  await alert(chair, "Only an owner or an administrator of the organization can do this.");
  assert.equal(await part(chair, "Change someone's access").count(), 0);

  const finance = await as("finance");
  // The only owner cannot be removed.
  await look(finance, "finance", "Remove from the organization");
  await alert(finance, "This is the last owner. Make someone else an owner first.");

  // Looking changes nothing. The chair still reads the report, and the page names what would end.
  await look(finance, "chair", "Remove from the organization");
  await trial(finance).getByText("Decisions they still had to make").waitFor();
  assert.match(await trial(finance).getByRole("list", { name: "Decisions they still had to make" }).innerText(), new RegExp(report.body.reportId));
  assert.match(await trial(finance).getByRole("list", { name: "Approvals that stop counting" }).innerText(), new RegExp(approved.runId));
  await finance.screenshot({ path: `${output}/what-ends.png`, fullPage: true });
  const reading = () => api("chair", `/v1/projects/${project}/reports/${report.body.reportId}`);
  assert.equal((await reading()).status, 200);

  // Another entry withdraws the trial, so nobody confirms something they did not see.
  await part(finance, "Change someone's access").getByRole("combobox", { name: "Person", exact: true }).selectOption(people.risk);
  assert.equal(await trial(finance).count(), 0);

  // The access changes between looking and confirming: refused, and nothing changed.
  await look(finance, "chair", "Remove from the organization"); await trial(finance).waitFor();
  const first = await api("finance", "/v1/access-changes/trials", { kind: "grant_revocation", userId: people.chair, projectId: "treasury-internal" });
  assert.equal((await api("finance", "/v1/access-changes", { change: first.body.plan.change, planSha256: first.body.planSha256 })).status, 201);
  await trial(finance).getByRole("button", { name: "Make this change now" }).click();
  await alert(finance, "This person's access changed after you looked.");
  assert.equal((await reading()).status, 200);

  // Looked at again and confirmed: the person is out at once, and the receipt says what ended.
  await look(finance, "chair", "Remove from the organization");
  await trial(finance).getByRole("button", { name: "Make this change now" }).click();
  await said(finance, "Done, and recorded.");
  assert.deepEqual(await reading(), { status: 403, body: { error: "membership_required" } });
  const receipts = part(finance, "Change someone's access").getByRole("list", { name: "Recorded changes" });
  await receipts.getByText("Removed from the organization").first().click();
  assert.match(await receipts.innerText(), new RegExp(report.body.reportId));

  // Make a second administrator, take their project access away, and let them ask for it for two hours.
  const second = (await api("finance", "/v1/members")).body.items.find(row => row.displayName === "audit").userId;
  await look(finance, second, "Give another role", "admin");
  await trial(finance).getByRole("button", { name: "Make this change now" }).click();
  await said(finance, "Done, and recorded.");
  // They may also send files for the project. The page says that this ends too.
  const given = await fetch(`${fixture}/v1/projects/${project}/grants/${second}`, { method: "PUT", headers: { authorization: "Bearer gho_finance", "content-type": "application/json" }, body: JSON.stringify({ permissions: ["runs:read", "evidence:read", "datasets:read", "datasets:write"] }) });
  assert.equal(given.status, 200);
  const senders = async () => (await api("finance", `/v1/projects/${project}/dataset-setup`)).body.senders.map(row => row.userId);
  assert.equal((await api("finance", `/v1/projects/${project}/dataset-setup/senders`, { userId: second, may: true, until: null })).status, 200);
  assert.ok((await senders()).includes(second));
  await look(finance, second, "End access to one project", project);
  await trial(finance).getByRole("list", { name: "Data they can no longer send" }).getByText(`Your organization's own files for ${project}`).waitFor();
  await finance.screenshot({ path: `${output}/sending-ends.png`, fullPage: true });
  await trial(finance).getByRole("button", { name: "Make this change now" }).click();
  await receipts.getByText(`Access to ${project} ended`).waitFor();
  assert.ok(!(await senders()).includes(second), "the right to send ended with the access");
  const audit = await as("audit", 390), asking = part(audit, "Temporary access to a project");
  const reports = () => api("audit", `/v1/projects/${project}/reports`);
  assert.notEqual((await reports()).status, 200);
  await asking.getByText("Ask for temporary access", { exact: true }).click();
  await asking.getByLabel("Project identifier").fill(project);
  await asking.getByLabel("Reason (10 characters or more)").fill("Check the month-end report while the lead is away");
  await asking.getByRole("button", { name: "Ask a second person" }).click();
  await said(audit, "Asked.");
  await asking.getByText("You asked for this, so someone else has to decide.").waitFor();
  assert.equal(await asking.getByRole("button", { name: "Record decision" }).count(), 0);
  assert.notEqual((await reports()).status, 200, "asking opens nothing");
  assert.ok(await audit.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), "no sideways scrolling at 390 px");
  await finance.reload({ waitUntil: "networkidle" });
  const deciding = part(finance, "Temporary access to a project");
  await deciding.getByRole("combobox", { name: "Decision", exact: true }).selectOption("approve");
  await deciding.getByLabel("Why (10 characters or more)").fill("Agreed by phone with the project lead");
  await deciding.getByRole("button", { name: "Record decision" }).click();
  await said(finance, "Approved until");
  assert.equal((await reports()).status, 200);
  await finance.screenshot({ path: `${output}/temporary-access.png`, fullPage: true });
  await deciding.getByRole("button", { name: "End this access now" }).click();
  await said(finance, "Ended. The access is closed now.");
  assert.notEqual((await reports()).status, 200);

  // The review names what stands out, and the saved file has the recorded digest.
  const review = part(finance, "Review who has access");
  await review.getByRole("button", { name: "Review and record it" }).click();
  await review.getByRole("list", { name: "Projects to look at" }).getByText("Nobody can manage this project").waitFor();
  const [file] = await Promise.all([finance.waitForEvent("download"), review.getByRole("button", { name: "Save the review as a file" }).click()]), bytes = readFileSync(await file.path());
  assert.ok((await review.innerText()).includes(createHash("sha256").update(bytes).digest("hex")), "the file is what was recorded");
  assert.ok(!bytes.includes("example.test"), "it holds no email address");

  // An administrator who becomes a viewer loses the page at the next action.
  await look(finance, second, "Give another role", "viewer");
  await trial(finance).getByRole("button", { name: "Make this change now" }).click();
  await said(finance, "Done, and recorded.");
  await part(audit, "Review who has access").getByRole("button", { name: "Review and record it" }).click();
  await alert(audit, "Only an owner or an administrator of the organization can do this.");
  assert.equal(await part(audit, "Change someone's access").count(), 0, "names leave the page with the role");
  assert.deepEqual(errors, []);
  console.log("access control browser check passed");
} catch (error) {
  console.error("page errors:", errors);
  for (const [i, page] of browser.contexts().flatMap(context => context.pages()).entries()) { console.error("alerts:", await page.getByRole("alert").allInnerTexts(), "status:", await page.getByRole("status").allInnerTexts()); await page.screenshot({ path: `${output}/failed-${i}.png`, fullPage: true }); }
  throw error;
} finally { await browser.close(); }
