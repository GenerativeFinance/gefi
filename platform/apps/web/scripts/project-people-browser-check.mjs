// #1276, #1294: who can open a project, on the built web app with the real owner API and PostgreSQL. Run it as
// run-record-browser-check.mjs describes. Identity path: fixture bearer tokens, not a login.
import assert from "node:assert/strict";
import { base, checkLayout, openBrowser, output, pressKey, WIDTHS } from "./pack-browser.mjs";
import { ids, startFromEnvironment } from "./round-pack-fixture.mjs";

const api = await startFromEnvironment(), { person, close } = await openBrowser();
const href = (project) => `${base}/workspace/access/project?${new URLSearchParams({ project })}`;
const card = (page, who, standing) => page.locator(`[data-person="${ids[who]}"]${standing ? `[data-standing="${standing}"]` : ""}`);
const press = (page, who, name) => pressKey(page, card(page, who).getByRole("button", { name, exact: true }));
try {
  const made = await api.call("analyst", "/v1/projects", { method: "POST", headers: { "Idempotency-Key": "people-check" }, body: JSON.stringify({ name: "Access trial" }) });
  assert.equal(made.status, 201);
  const project = (await made.json()).projectId, stored = async (who) => (await api.sql`select permissions, expires_at, revoked_at from domain_project_grants where project_id=${project} and user_id=${ids[who]}`)[0];
  const audited = async () => Number((await api.sql`select count(*) from audit_events where subject_id=${project} and kind like 'project_grant.%'`)[0].count);
  const opens = async (who) => (await (await api.call(who, "/v1/projects")).json()).projectIds.includes(project);

  // 1. Keyboard only: nothing is sent without a choice, then a reader gets access until a stated day.
  const owner = await person("analyst"), { page } = owner;
  await page.goto(href(project));
  await page.locator('[data-state="project-people.ready"]').waitFor();
  assert.deepEqual([await page.locator("[data-person]").count(), await page.locator('[data-standing="current"]').count()], [6, 1]);
  await page.locator("main").getByText("Access trial", { exact: true }).waitFor();
  assert.equal(await opens("reader"), false);
  await press(page, "reader", "Give access for Synthetic reader");
  await press(page, "reader", "Save access");
  await page.getByText("Choose what this person can do. Nothing was sent.").waitFor();
  await card(page, "reader").getByRole("radio", { name: /^Read/ }).focus();
  await page.keyboard.press("Space");
  await card(page, "reader").getByLabel("Last day (optional)").fill("2020-01-01");
  await press(page, "reader", "Save access");
  await page.getByText("Choose a last day that is still to come").waitFor();
  assert.equal(await stored("reader"), undefined);
  const day = `${new Date().getUTCFullYear() + 1}-06-30`;
  await card(page, "reader").getByLabel("Last day (optional)").fill(day);
  await press(page, "reader", "Save access");
  await card(page, "reader", "current").waitFor();
  assert.deepEqual([(await stored("reader")).permissions, new Date((await stored("reader")).expires_at).toISOString()], [["evidence:read", "models:read", "runs:read"], `${day}T23:59:59.000Z`]);
  assert.equal(await opens("reader"), true);
  await page.getByText("Synthetic reader can now open this project.").waitFor();

  // 2. An answer that is lost after the change happened: the repeat records nothing twice.
  let lose = true;
  owner.intercept = async (route, request) => {
    if (!lose || request.method() !== "PUT") return false;
    lose = false;
    await route.fetch({ headers: { ...request.headers(), authorization: "Bearer gho_packanalyst" } });
    await route.abort("connectionreset");
    return true;
  };
  const before = await audited();
  await press(page, "admin", "Give access for Synthetic admin");
  await card(page, "admin").getByRole("radio", { name: /^The same as you/ }).check();
  await press(page, "admin", "Save access");
  await page.getByText("No answer came back").waitFor();
  await press(page, "admin", "Save access");
  await card(page, "admin", "current").waitFor();
  assert.equal(await audited(), before + 1);

  // 3. Two administrators: the second one's change is not overwritten by a page read earlier.
  const other = await person("admin", 390);
  await other.page.goto(href(project));
  await other.page.locator('[data-state="project-people.ready"]').waitFor();
  await press(page, "reader", "Change access for Synthetic reader");
  await card(page, "reader").getByRole("radio", { name: /^Review/ }).check();
  await press(page, "reader", "Save access");
  await page.getByText("Synthetic reader's access was changed.").waitFor();
  await press(other.page, "reader", "Remove access for Synthetic reader");
  await press(other.page, "reader", "Remove Synthetic reader's access");
  await other.page.getByText("Someone else changed this person's access").waitFor();
  assert.equal((await stored("reader")).revoked_at, null);

  // 4. After a reload the removal happens, and the reader's next page shows nothing.
  await other.page.getByRole("button", { name: "Reload", exact: true }).click();
  await card(other.page, "reader").getByText("Review", { exact: true }).waitFor();
  const reader = await person("reader");
  await reader.page.goto(href(project));
  await reader.page.locator('[data-state="project-people.refused"]').waitFor();
  assert.equal(await reader.page.locator("[data-person]").count(), 0);
  await press(other.page, "reader", "Remove access for Synthetic reader");
  await press(other.page, "reader", "Remove Synthetic reader's access");
  await card(other.page, "reader", "removed").waitFor();
  assert.equal(await opens("reader"), false);

  // 5. The last administrator stays: one may leave, then the other is refused. The one who left sees no person.
  await press(other.page, "admin", "Remove access for Synthetic admin");
  await press(other.page, "admin", "Remove my access");
  await other.page.locator('[data-state="G11-S10.noaccess"]').waitFor();
  assert.equal(await other.page.locator("[data-person]").count(), 0);
  await press(page, "analyst", "Remove access for Synthetic analyst");
  await press(page, "analyst", "Remove my access");
  await page.getByText("This would leave the project without an owner or administrator").waitFor();
  assert.equal((await stored("analyst")).revoked_at, null);

  // 6. Unavailable, then recovered by keyboard. A bad link and an ended session show no person.
  owner.intercept = async (route, request) => request.url().endsWith("/grants") && (await route.fulfill({ status: 503, json: { error: "down" } }), true);
  await page.reload();
  await page.locator('[data-state="G11-S10.unavailable"]').waitFor();
  assert.equal(await page.locator("[data-person]").count(), 0);
  owner.intercept = null;
  await pressKey(page, page.getByRole("button", { name: "Try again" }));
  await page.locator('[data-state="project-people.ready"]').waitFor();
  await press(page, "partner", "Give access for Synthetic partner");
  for (const width of WIDTHS) { await page.setViewportSize({ width, height: 900 }); await checkLayout(page, `people ${width}`); await page.screenshot({ path: `${output}/project-people-${width}.png`, fullPage: true }); }
  // 200% zoom of a 1440 px window: half the width in CSS pixels.
  await page.setViewportSize({ width: 720, height: 450 });
  await checkLayout(page, "people 200%");
  await page.goto(`${base}/workspace/access/project`);
  await page.locator('[data-state="G11-S10.invalid"]').waitFor();
  const nobody = await person(null);
  await nobody.page.goto(href(project));
  await nobody.page.locator('[data-state="G11-S10.signin"]').waitFor();
  console.log("project access: passed");
} finally { await close(); await api.close(); }
