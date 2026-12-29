// #2305: sign-in, invitation, file admission and revocation with a real browser session, on the built web app. No request of the browser is
// intercepted and no bearer is injected: the page opens the sign-in, Google's stand-in answers, and the sealed cookie does the rest.
// Which parts are real is written in session-journey/stack.mjs. Local result only: it says nothing about Google, Cloudflare or a deployment.
//   cd platform/apps/web && GEFI_MODE=demo npx next build
//   cd ../../../infrastructure/cloudflare && pnpm install --frozen-lockfile --filter ./workers/auth
//   cd ../../platform/apps/api && SESSION_JOURNEY_DATABASE_URL=postgres://gefi@127.0.0.1:5432/journey_test CHROMIUM_EXECUTABLE_PATH=... \
//     node_modules/.bin/tsx ../web/scripts/session-journey-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { checkLayout, pressKey } from "./pack-browser.mjs";
import { accounts, ORG, personId, PROJECT, startStack } from "./session-journey/stack.mjs";

const base = "https://gefi.io", output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-session-journey", passed = [], errors = [], strayed = [];
assert.ok(process.env.SESSION_JOURNEY_DATABASE_URL, "SESSION_JOURNEY_DATABASE_URL must name an empty, disposable *_test database");
mkdirSync(output, { recursive: true });
const stack = await startStack(process.env.SESSION_JOURNEY_DATABASE_URL), { sql } = stack;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: stack.browserArgs });
const step = (name) => { passed.push(name); console.log(`ok ${passed.length} ${name}`); };
const count = async (query) => Number((await query)[0].count);

/** One person's browser. Interception is switched off, so no step can answer or change a request to the application. */
async function visitor(label, width = 1280) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: "America/Toronto" });
  context.setDefaultTimeout(15_000);
  context.route = () => { throw new Error("this check does not intercept requests"); };
  const watch = (page) => {
    page.route = context.route;
    page.on("pageerror", (error) => errors.push(`${label}: ${error}`));
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (!["gefi.io", "accounts.google.com"].includes(url.hostname) && url.protocol.startsWith("http")) strayed.push(`${label}: ${url.hostname}`);
      if (request.headers().authorization) strayed.push(`${label}: a page sent its own credential`);
    });
  };
  context.on("page", watch);
  return { label, context, page: await context.newPage() };
}
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const choose = (page, account) => pressKey(page, button(page, accounts[account].email));
/** From the sign-in page, by keyboard, to wherever the callback leads. */
async function signIn({ page }, account, lands = "/workspace/access") {
  await page.goto(`${base}/sign-in`);
  await pressKey(page, page.getByRole("link", { name: "Sign in as a member with Google" }));
  await page.waitForURL("https://accounts.google.com/**");
  await choose(page, account);
  await page.waitForURL((url) => url.origin === base && url.pathname + url.search === lands);
}
const uploads = async ({ page }) => { await page.goto(`${base}/data/uploads`); await page.getByRole("combobox", { name: "Project", exact: true }).locator("option", { hasNotText: "Loading" }).first().waitFor({ state: "attached" }); };
const openProject = async (person) => { await uploads(person); await person.page.getByRole("combobox", { name: "Project", exact: true }).selectOption(PROJECT); };
const files = ({ page }) => page.getByRole("list", { name: "Files" }).getByRole("button");
const project = `${base}/workspace/access/project?project=${PROJECT}`;
const card = (page, userId, standing) => page.locator(`[data-person="${userId}"]${standing ? `[data-standing="${standing}"]` : ""}`);
/** Nothing of the file is left in the page: no party, amount, file name or file list. */
async function showsNothing({ page, label }, when) {
  const text = await page.locator("body").innerText();
  assert.ok(!/Fictional Acme|1,250\.00|Synthetic ledger/.test(text), `${label}: ${when}: figures or names of the file are still on the page`);
  assert.equal(await files({ page }).count(), 0, `${label}: ${when}: the file list is still on the page`);
}
const csv = (name, party) => ({ name, mimeType: "text/csv", buffer: Buffer.from(["Entry,Type,Date,Party,Invoice,Currency,Amount,Reverses", `E1,invoice,2026-01-05,${party},INV-1,USD,"1,250.00",`, `E2,receipt,2026-01-20,${party},INV-1,USD,500.00,`, "E3,disbursement,2026-01-28,Fictional Rent,,USD,300.10,"].join("\r\n") + "\r\n") });
async function sendFile({ page }, chosen) {
  await page.getByText("Send a file", { exact: true }).click();
  const form = page.getByRole("region", { name: "Files in a project" });
  await form.getByRole("combobox", { name: "Dataset", exact: true }).selectOption({ label: "Synthetic ledger" });
  await form.getByLabel(/^File \(CSV/).setInputFiles(chosen);
  await form.getByRole("button", { name: "Send file" }).click();
}

try {
  // 1. Sign-in: the page, Google, the callback, a session in the database, and a cookie that no script can read.
  const owner = await visitor("owner");
  await signIn(owner, "owner");
  const cookies = await owner.context.cookies(base), session = cookies.find((cookie) => cookie.name === "__Host-gefi-session");
  assert.deepEqual([cookies.length, session.httpOnly, session.secure, session.sameSite, session.path], [1, true, true, "Lax", "/"]);
  assert.equal(await owner.page.evaluate(() => document.cookie), "");
  assert.ok(!session.value.includes("eyJhbGciOiJSUzI1NiI"), "the identity token is not readable in the cookie");
  assert.equal(await count(sql`select count(*) from browser_sessions where user_id = ${personId("uploader")} and revoked_at is null`), 1);
  await owner.page.getByRole("combobox", { name: "Project" }).selectOption(PROJECT);
  await owner.page.getByText(new RegExp(`Active project ${PROJECT}`)).waitFor();
  step("sign-in opens one session, kept in a sealed cookie");

  // 2. A sign-in that waited too long, one that was already used, and one from another browser.
  const late = await visitor("late");
  await late.page.goto(`${base}/sign-in`);
  await pressKey(late.page, late.page.getByRole("link", { name: "Sign in as a member with Google" }));
  await late.page.waitForURL("https://accounts.google.com/**");
  const stateOf = new URL(late.page.url()).searchParams.get("state");
  await stack.webClock(11 * 60_000);
  await choose(late.page, "owner");
  await late.page.waitForURL(`${base}/sign-in?error=google`);
  await late.page.getByRole("alert").getByText("Google sign-in could not be completed").waitFor();
  await stack.webClock(0);
  await late.page.goto(`${base}/api/auth/google/callback?state=${stateOf}&code=${"0".repeat(32)}`);
  assert.equal(late.page.url(), `${base}/sign-in?error=google`, "a callback without its own pending sign-in");
  assert.deepEqual([await late.context.cookies(base), await count(sql`select count(*) from browser_sessions`)], [[], 1]);
  await late.context.close();
  step("an expired or foreign callback opens no session");

  // 3. The owner invites one address.
  await owner.page.goto(`${base}/workspace/access/people`);
  await owner.page.locator('[data-state="organisation.ready"]').waitFor();
  await owner.page.getByLabel("Email address of their Google account").fill(accounts.newcomer.email);
  await owner.page.getByRole("region", { name: "Invite a person" }).getByRole("radio", { name: /^Analyst/ }).check();
  await pressKey(owner.page, button(owner.page, "Make an invitation"));
  const link = await owner.page.getByLabel(`Link for ${accounts.newcomer.email}`).inputValue();
  assert.ok(link.startsWith(`${base}/join#`));
  const members = () => count(sql`select count(*) from memberships where organization_id = ${ORG}`), before = await members();
  const join = async ({ page }, account) => { await page.goto("about:blank"); await page.goto(link); await pressKey(page, button(page, "Join with Google")); await page.waitForURL("https://accounts.google.com/**"); await choose(page, account); };

  // 4. Somebody else opens the link: a stranger, then a member who is not the invited person.
  for (const account of ["stranger", "outsider"]) {
    const wrong = await visitor(`wrong ${account}`);
    await join(wrong, account);
    await wrong.page.waitForURL(`${base}/join?error=invitation_identity_mismatch`);
    await wrong.page.getByText("This invitation is for another email address.").waitFor();
    assert.ok(!(await wrong.page.locator("body").innerText()).includes(accounts.newcomer.email), "the invited address is not shown to somebody else");
    assert.deepEqual([await wrong.context.cookies(base), await members()], [[], before]);
    await wrong.context.close();
  }
  assert.equal(await count(sql`select count(*) from users where identity_subject = ${`google|${accounts.stranger.sub}`}`), 0);
  step("the wrong account cannot use the invitation");

  // 5. The invited person joins on a phone, and opening the link again adds nobody.
  const analyst = await visitor("analyst", 390);
  await join(analyst, "newcomer");
  await analyst.page.waitForURL(`${base}/workspace/access`);
  const [{ id: analystId }] = await sql`select id from users where identity_subject = ${`google|${accounts.newcomer.sub}`}`;
  const again = await visitor("again", 320);
  await join(again, "newcomer");
  await again.page.waitForURL(`${base}/workspace/access`);
  assert.deepEqual([await members(), await count(sql`select count(*) from memberships where user_id = ${analystId}`), await count(sql`select count(*) from organization_invitations where accepted_by = ${analystId}`)], [before + 1, 1, 1]);
  await uploads(again);
  assert.deepEqual(await again.page.getByRole("combobox", { name: "Project", exact: true }).locator("option").allInnerTexts(), ["No project available to you"]);
  step("the invitation is accepted once; a second use adds no membership and no project");

  // 6. The owner gives the project. The operator lets the person send files for the provider: no page does that.
  await owner.page.goto(project);
  await owner.page.locator('[data-state="project-people.ready"]').waitFor();
  const give = async () => {
    await pressKey(owner.page, card(owner.page, analystId).getByRole("button", { name: /^Give access/ }));
    await card(owner.page, analystId).getByRole("radio", { name: /^The same as you/ }).check();
    await pressKey(owner.page, button(card(owner.page, analystId), "Save access"));
    await card(owner.page, analystId, "current").waitFor();
  };
  await give();
  await stack.allowProvider(analystId);
  await openProject(analyst);
  await analyst.page.getByText("No files here that you may see.").waitFor();

  // 7. A file is sent and compared, stays out of use, and needs a second person.
  await sendFile(analyst, csv("january.csv", "Fictional Acme"));
  await analyst.page.getByRole("status").getByText("The file arrived complete.").waitFor();
  await analyst.page.getByRole("combobox", { name: "Entry number", exact: true }).selectOption("Entry");
  await analyst.page.getByLabel(/^Number of rows/).fill("3");
  for (const [label, value] of [["Cash at the start in USD", "1,000.00"], ["Owed to you at the start in USD", "0"], ["Cash at the end in USD", "1,199.90"], ["Owed to you at the end in USD", "750.00"]]) await analyst.page.getByLabel(label).fill(value);
  await button(analyst.page, "Compare").click();
  await analyst.page.getByRole("status").getByText("The file agrees with your totals.").waitFor();
  assert.match(await analyst.page.getByTestId("upload-state").innerText(), /Waiting for a second person/);
  const decide = async (person) => {
    await openProject(person);
    await files(person).first().click();
    await button(person.page, "Show the rows as they were read").click();
    await person.page.getByRole("region", { name: "Rows as they were read" }).getByText("Fictional Acme").first().waitFor();
    await person.page.getByRole("combobox", { name: "Your decision" }).selectOption("admit");
    await person.page.getByRole("region", { name: "Decide as the second person" }).getByLabel("Reason", { exact: true }).fill("Agrees with the books");
    await button(person.page, "Record decision").click();
  };
  await decide(analyst);
  await analyst.page.getByRole("alert").getByText("You sent this file, so someone else has to decide.").waitFor();
  const snapshots = () => count(sql`select count(*) from domain_dataset_upload_records where kind = 'reviewed' and outcome = 'admitted'`);
  assert.equal(await snapshots(), 0);
  const controller = await visitor("controller");
  await signIn(controller, "controller");
  await decide(controller);
  await controller.page.getByRole("status").getByText("Accepted. It is now a version of the dataset.").waitFor();
  assert.equal(await snapshots(), 1);
  for (const width of [1440, 390, 320]) { await controller.page.setViewportSize({ width, height: 900 }); await checkLayout(controller.page, `accepted ${width}`); await controller.page.screenshot({ path: `${output}/accepted-${width}.png`, fullPage: true }); }
  step("a file waits for a second person, and the sender cannot be that person");

  // 8. Access is removed while a read is on its way. The read is refused, and everything of the file leaves the page.
  await openProject(analyst);
  await files(analyst).first().click();
  const second = { ...analyst, label: "analyst's second tab", page: await analyst.context.newPage() };
  await openProject(second);
  await files(second).first().waitFor();
  await owner.page.goto(project);
  await pressKey(owner.page, card(owner.page, analystId).getByRole("button", { name: /^Remove access/ }));
  const read = stack.hold("GET", "/rows");
  await button(analyst.page, "Show the rows as they were read").click();
  const refusedRead = await read.here;
  await pressKey(owner.page, card(owner.page, analystId).getByRole("button", { name: /^Remove .* access$/ }).last());
  await card(owner.page, analystId, "removed").waitFor();
  read.release();
  await analyst.page.getByRole("alert").getByText("Not done").waitFor();
  assert.equal(refusedRead.status, 404, "the API itself refused the pending read");
  await showsNothing(analyst, "after the refused read");
  await analyst.page.screenshot({ path: `${output}/removed-390.png`, fullPage: true });
  // The second tab still shows the list it read earlier; its next request is checked again.
  await files(second).first().click();
  await button(second.page, "Show the rows as they were read").click();
  await second.page.getByRole("alert").getByText("Not done").waitFor();
  await showsNothing(second, "second tab");
  for (const [when, act] of [["refresh", (page) => page.reload()], ["direct address", (page) => page.goto(`${base}/data/uploads`)], ["browser back", async (page) => { await page.goto(`${base}/workspace/access`); await page.goBack(); }]]) {
    await act(analyst.page);
    await analyst.page.getByRole("combobox", { name: "Project", exact: true }).locator("option", { hasText: "No project available to you" }).waitFor({ state: "attached" });
    await showsNothing(analyst, when);
  }
  await second.page.close();
  step("removed access stops a pending read, a second tab, a refresh, a direct address and browser back");

  // 9. The session ends while a file is being sent. No part of the file is kept.
  await owner.page.goto(project);
  await owner.page.locator('[data-state="project-people.ready"]').waitFor();
  await give();
  // The right to send files ended with the access, and new access does not bring it back.
  assert.equal(await count(sql`select count(*) from domain_dataset_provider_grants where user_id = ${analystId} and revoked_at is null`), 0);
  await stack.allowProvider(analystId);
  await openProject(analyst);
  const part = stack.hold("POST", "/parts/1");
  await sendFile(analyst, csv("february.csv", "Fictional Birch"));
  const refusedPart = await part.here;
  const ended = await owner.page.evaluate(async (id) => { const answer = await fetch(`/api/control/v1/users/${id}/browser-sessions/revocations`, { method: "POST" }); return [answer.status, await answer.json()]; }, analystId);
  assert.deepEqual(ended, [200, { revoked: 2 }]);
  part.release();
  await analyst.page.getByRole("alert").getByText("You are signed out").waitFor();
  await showsNothing(analyst, "after the session ended");
  // The second upload has its first record, the permission to send, and nothing after it: no part and no bytes.
  assert.equal(refusedPart.status, 401, "the API itself refused the part");
  const pending = await sql`select upload_id, array_agg(kind) as kinds from domain_dataset_upload_records group by upload_id having count(*) = 1`;
  assert.deepEqual(pending.map((row) => row.kinds), [["grant"]]);
  assert.equal(await count(sql`select count(*) from domain_dataset_upload_objects where upload_id = ${pending[0].upload_id}`), 0);
  await analyst.page.screenshot({ path: `${output}/session-ended-390.png`, fullPage: true });
  await analyst.page.goto(`${base}/workspace/access`);
  await analyst.page.getByRole("status").filter({ hasText: /sign in|session/i }).first().waitFor();
  await again.page.goto(`${base}/data/uploads`);
  assert.equal(await again.page.evaluate(async () => (await fetch("/api/control/v1/projects")).status), 401);
  await showsNothing(again, "the other browser of the same person");
  await again.context.close();
  step("a session that ends during an upload stores no part of the file, in any browser of that person");

  // 10. A clean sign-in works again. Then the same browser goes to somebody else, and the first cookie is worth nothing.
  await signIn(analyst, "newcomer");
  await openProject(analyst);
  await files(analyst).first().waitFor();
  const copied = await analyst.context.cookies(base);
  await analyst.page.evaluate(() => { localStorage.setItem("journey-draft", "newcomer"); });
  await analyst.page.goto(`${base}/sign-in`);
  await pressKey(analyst.page, button(analyst.page, "Sign out"));
  // The address was already this one, so wait for what only a signed-out page shows.
  await analyst.page.getByRole("link", { name: "Sign in as a member with Google" }).waitFor();
  assert.deepEqual([await analyst.context.cookies(base), await analyst.page.evaluate(() => localStorage.length)], [[], 0]);
  await analyst.page.goBack();
  await showsNothing(analyst, "back after sign-out");
  const thief = await visitor("copied cookie");
  await thief.context.addCookies(copied);
  await thief.page.goto(`${base}/data/uploads`);
  assert.equal(await thief.page.evaluate(async () => (await fetch("/api/control/v1/projects")).status), 401);
  await showsNothing(thief, "a copied cookie after sign-out");
  await thief.context.close();
  await signIn(analyst, "outsider");
  await uploads(analyst);
  assert.deepEqual(await analyst.page.getByRole("combobox", { name: "Project", exact: true }).locator("option").allInnerTexts(), ["No project available to you"]);
  await showsNothing(analyst, "another person in the same browser");
  step("sign-out ends the session everywhere, and the next person in that browser sees nothing of the last");

  // 11. An account that is turned off, and a person of a second organisation whose names and project are the same words.
  await sql`update users set disabled_at = now() where id = ${personId("controller")}`;
  await controller.page.goto(`${base}/data/uploads`);
  assert.equal(await controller.page.evaluate(async () => (await fetch("/api/control/v1/projects")).status), 401);
  await showsNothing(controller, "turned-off account");
  await signIn(controller, "controller", "/sign-in?error=access");
  assert.deepEqual(await controller.context.cookies(base), []);
  const other = await visitor("second organisation");
  await signIn(other, "other", "/sign-in?error=access");
  await other.page.getByRole("alert").getByText("You are not signed in, and nothing was saved.").waitFor();
  await uploads(other);
  await showsNothing(other, "second organisation");
  assert.deepEqual([await other.context.cookies(base), await count(sql`select count(*) from browser_sessions where organization_id <> ${ORG}`)], [[], 0]);
  step("a turned-off account and the namesake of another organisation get no session");

  // 12. What the run proves about itself: only real sessions reached the API, and nothing left this computer.
  const unsigned = stack.seen.filter((entry) => entry.status < 400 && entry.path.startsWith("/v1/") && !(entry.bearer && (entry.session || ["/v1/browser-sessions", "/v1/invitations/acceptances"].includes(entry.path))));
  assert.deepEqual(unsigned, [], "every accepted request came with a signed identity and a session");
  assert.deepEqual([stack.outbound, strayed, errors, stack.google.refusals], [[], [], [], []], "outbound calls, stray requests, page errors and refusals by the stand-in");
  const outcomes = {};
  for (const { status } of stack.seen) outcomes[status] = (outcomes[status] ?? 0) + 1;
  const events = await sql`select kind, count(*)::int as count from audit_events where organization_id = ${ORG} and kind in ('browser_session.created', 'browser_session.revoked', 'invitation.created', 'invitation.accepted', 'project_grant.granted', 'project_grant.revoked') group by kind order by kind`;
  console.log(`session journey: passed ${JSON.stringify({ steps: passed.length, apiAnswers: outcomes, auditEvents: Object.fromEntries(events.map((row) => [row.kind, row.count])) })}`);
} catch (error) {
  for (const [index, page] of browser.contexts().flatMap((context) => context.pages()).entries()) {
    console.error(index, new URL(page.url()).pathname, await page.getByRole("alert").allInnerTexts().catch(() => []));
    await page.screenshot({ path: `${output}/failed-${index}.png`, fullPage: true }).catch(() => {});
  }
  console.error(JSON.stringify({ errors, strayed, outbound: stack.outbound, refusals: stack.google.refusals, last: stack.seen.slice(-12) }), stack.logs());
  throw error;
} finally { await browser.close(); await stack.close(); }
