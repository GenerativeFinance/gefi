// #1276: who belongs to an organisation, on the built web app with the real owner API and PostgreSQL. Run it as
// run-record-browser-check.mjs describes. Identity path: fixture bearer tokens, not a login. The join itself goes to the API
// as google-session.ts sends it (scripts/google-join.test.mjs covers that part).
import assert from "node:assert/strict";
import { base, checkLayout, openBrowser, output, pressKey, WIDTHS } from "./pack-browser.mjs";
import { ids, NEWCOMER, startFromEnvironment } from "./round-pack-fixture.mjs";

const api = await startFromEnvironment(), { person, close } = await openBrowser(), href = `${base}/workspace/access/people`;
const card = (page, who) => page.locator(`[data-member="${ids[who]}"]`);
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const role = async (who) => (await api.sql`select role from memberships where user_id=${ids[who]}`)[0].role;
const audited = async (kind) => Number((await api.sql`select count(*) from audit_events where kind=${kind}`)[0].count);
const ready = (page) => page.locator('[data-state="organisation.ready"]').waitFor();
try {
  // 1. Keyboard only: nothing is sent without an address and a role, then the link appears once.
  const owner = await person("analyst"), { page } = owner;
  await page.goto(href); await ready(page);
  assert.equal(await page.locator("[data-member]").count(), 6);
  await pressKey(page, button(page, "Make an invitation"));
  await page.getByText("Enter one complete email address. Nothing was sent.").waitFor();
  const email = page.getByLabel("Email address of their Google account"), invite = page.getByRole("region", { name: "Invite a person" });
  await email.fill(NEWCOMER.email);
  await pressKey(page, button(page, "Make an invitation"));
  await page.getByText("Choose a role first. Nothing was sent.").waitFor();
  assert.equal(await audited("invitation.created"), 0);
  await invite.getByRole("radio", { name: /^Viewer/ }).focus(); await page.keyboard.press("Space");
  await pressKey(page, button(page, "Make an invitation"));
  const link = new URL(await page.getByLabel(`Link for ${NEWCOMER.email}`).inputValue()), token = link.hash.slice(1);
  assert.deepEqual([link.origin, link.pathname, link.search, token.length], [base, "/join", "", 43]);
  await page.locator('[data-invitation="open"]').waitFor();
  await page.screenshot({ path: `${output}/organisation-invited.png`, fullPage: true });

  // 2. Somebody else with the link is refused. The invited person joins, and only then can sign in.
  const accept = (who) => api.app.request("/v1/invitations/acceptances", { method: "POST", headers: { authorization: api.browserToken(who), "content-type": "application/json" }, body: JSON.stringify({ token }) });
  assert.deepEqual([(await accept("outsider")).status, (await api.app.request("/v1/browser-sessions", { method: "POST", headers: { authorization: api.browserToken(NEWCOMER.name) } })).status], [403, 403]);
  assert.equal((await accept(NEWCOMER.name)).status, 201);
  const session = await api.signIn(NEWCOMER.name), whoAmI = () => api.app.request("/v1/auth/me", { headers: session });
  assert.deepEqual((await (await whoAmI()).json()).roles, ["viewer"]);
  await pressKey(page, button(page, "Reload"));
  await page.locator("[data-member]").nth(6).waitFor();
  assert.equal(await page.getByText(token).count() + await page.locator('[data-state="organisation.link"]').count(), 0, "the link is not shown again");

  // The newcomer is signed out everywhere: the open session stops at once, the role stays, and a repeat finds nothing to end.
  const joined = page.locator("[data-member]").filter({ hasText: NEWCOMER.email });
  const named = (await joined.locator("h3").textContent()).trim();
  for (const [text, state] of [[`${named} was signed out of 1 session. They can sign in again.`, 401], [`${named} had no open session. Nothing was changed.`, 401]]) {
    await pressKey(page, button(joined, `Sign out ${named}`));
    await pressKey(page, button(joined, `Sign ${named} out everywhere`));
    await joined.getByText(text).waitFor();
    assert.equal((await whoAmI()).status, state);
  }
  assert.equal(await joined.getAttribute("data-role"), "viewer");
  assert.equal(await button(page.locator(`[data-member="${ids.analyst}"]`), "Sign out Synthetic analyst").count(), 0, "a person signs themselves out in the menu");

  // 3. A lost answer to an invitation: the link is gone, so withdraw it and invite again.
  let lose = "/v1/invitations";
  owner.intercept = async (route, request) => {
    if (!lose || request.method() === "GET" || !new URL(request.url()).pathname.endsWith(lose)) return false;
    lose = null;
    await route.fetch({ headers: { ...request.headers(), authorization: "Bearer gho_packanalyst" } });
    await route.abort("connectionreset");
    return true;
  };
  await email.fill("second@synthetic.test"); await invite.getByRole("radio", { name: /^Analyst/ }).check();
  await pressKey(page, button(page, "Make an invitation"));
  await page.getByText("its link was lost").waitFor();
  await pressKey(page, button(page, "Withdraw the invitation for second@synthetic.test"));
  await page.getByText("The invitation for second@synthetic.test was withdrawn. Its link no longer works.").waitFor();
  await page.locator('[data-invitation="open"]').waitFor({ state: "detached" });

  // 4. A role change whose answer is lost: the repeat records nothing twice.
  lose = ids.outsider;
  await pressKey(page, button(card(page, "outsider"), "Change role of Synthetic outsider"));
  await card(page, "outsider").getByRole("radio", { name: /^Viewer/ }).check();
  await pressKey(page, button(page, "Save role"));
  await page.getByText("No answer came back").waitFor();
  await pressKey(page, button(page, "Save role"));
  await page.getByText("The role of Synthetic outsider is now Viewer.").waitFor();
  assert.deepEqual([await role("outsider"), await audited("member.role_changed")], ["viewer", 1]);

  // 5. An administrator cannot touch an owner, and an old page does not overwrite a newer change.
  const admin = await person("admin", 390);
  await admin.page.goto(href); await ready(admin.page);
  assert.equal(await card(admin.page, "analyst").getByRole("button").count(), 0);
  await pressKey(page, button(card(page, "outsider"), "Change role of Synthetic outsider"));
  await card(page, "outsider").getByRole("radio", { name: /^Developer/ }).check();
  await pressKey(page, button(page, "Save role"));
  await page.getByText("The role of Synthetic outsider is now Developer.").waitFor();
  await pressKey(admin.page, button(card(admin.page, "outsider"), "Remove Synthetic outsider"));
  await pressKey(admin.page, button(admin.page, "Remove Synthetic outsider from the organisation"));
  await admin.page.getByText("Someone else changed this person").waitFor();
  assert.equal(await role("outsider"), "developer");
  await pressKey(admin.page, button(admin.page, "Reload"));
  await card(admin.page, "outsider").getByText("Developer", { exact: true }).waitFor();
  await pressKey(admin.page, button(card(admin.page, "outsider"), "Remove Synthetic outsider"));
  await pressKey(admin.page, button(admin.page, "Remove Synthetic outsider from the organisation"));
  await admin.page.getByText("Synthetic outsider was removed from your organisation.").waitFor();
  assert.deepEqual([await role("outsider"), (await api.call("outsider", "/v1/projects")).status], ["removed", 403]);

  // 6. The last owner stays. Once there are two, one may step down, is told which project that leaves, and loses this page.
  await pressKey(page, button(card(page, "analyst"), "Remove Synthetic analyst"));
  await pressKey(page, button(page, "Remove myself from the organisation"));
  await page.getByText("Your organisation needs at least one owner").waitFor();
  await pressKey(page, button(page, "Reload")); await ready(page);
  await pressKey(page, button(card(page, "admin"), "Change role of Synthetic admin"));
  await card(page, "admin").getByRole("radio", { name: /^Owner/ }).check();
  await pressKey(page, button(page, "Save role"));
  await page.getByText("The role of Synthetic admin is now Owner.").waitFor();
  for (const width of WIDTHS) { await page.setViewportSize({ width, height: 900 }); await checkLayout(page, `organisation ${width}`); await page.screenshot({ path: `${output}/organisation-people-${width}.png`, fullPage: true }); }
  await page.setViewportSize({ width: 720, height: 450 }); // 200% zoom of 1440 px
  await checkLayout(page, "organisation 200%");
  await pressKey(admin.page, button(admin.page, "Reload")); await ready(admin.page);
  await pressKey(admin.page, button(card(admin.page, "analyst"), "Remove Synthetic analyst"));
  await pressKey(admin.page, button(admin.page, "Remove Synthetic analyst from the organisation"));
  await admin.page.getByRole("alert").filter({ hasText: "no owner or administrator" }).getByRole("link", { name: ids.project }).waitFor();
  await page.reload();
  await page.locator('[data-state="organisation.refused"]').waitFor();
  assert.equal(await page.locator("[data-member]").count(), 0);

  // 7. A reader sees no name, an outage recovers by keyboard, and nobody signed in is asked to sign in.
  const reader = await person("reader");
  await reader.page.goto(href);
  await reader.page.locator('[data-state="organisation.refused"]').waitFor();
  admin.intercept = async (route, request) => request.url().endsWith("/v1/members") && (await route.fulfill({ status: 503, json: { error: "down" } }), true);
  await admin.page.reload();
  await admin.page.locator('[data-state="organisation.unavailable"]').waitFor();
  assert.equal(await admin.page.getByText("@example.test").count(), 0);
  admin.intercept = null;
  await pressKey(admin.page, button(admin.page, "Try again")); await ready(admin.page);
  const nobody = await person(null);
  await nobody.page.goto(href);
  await nobody.page.locator('[data-state="organisation.signin"]').waitFor();
  const reviewer = await Promise.all(["/v1/auth/me", "/v1/projects"].map(async (path) => (await api.call("partner", path)).status));
  console.log("organisation people: passed", JSON.stringify({ reviewerLandingReads: reviewer }));
} finally { await close(); await api.close(); }
