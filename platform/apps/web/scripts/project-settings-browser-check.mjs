// #1276 / #82 browser check of /workspace/access/settings ("Project name and archive") through the production web proxy
// (`next start` after `next build`, GEFI_MODE=demo) and a FAKE owner API (scripts/fixtures/project-settings-owner.mjs,
// which a unit test holds to the real routes). IDENTITY IS SIMULATED: a bearer word is added to the proxied requests; no
// sign-in happens. Every person, project and name is synthetic.
//   CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium node scripts/project-settings-browser-check.mjs
// Every state is reached twice, with the pointer and with the keyboard, at 1440, 390 and 320 px. After each part the
// requests that could change something are compared with the ones that part may send, so an archive without the tick, or
// a request sent twice, fails the check. In every state: no sideways scrolling, text of at least 12 px, controls of at
// least 44 px, and with the keyboard a visible ring on a control that nothing covers.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer as reservePort } from "node:net";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { inspect } from "node:util";
import { chromium } from "playwright";
import { PEOPLE, PROJECTS, projectSettingsOwner, startProjectSettingsOwner } from "./fixtures/project-settings-owner.mjs";

const evidence = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-project-settings";
mkdirSync(evidence, { recursive: true });
const fake = await startProjectSettingsOwner();
let port = Number(process.env.WEB_TEST_PORT) || 0;
if (!port) {
  const reservation = reservePort().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
}
const base = `http://127.0.0.1:${port}`;
const next = spawn(process.execPath, [createRequire(import.meta.url).resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  env: { ...process.env, GEFI_MODE: "demo", API_INTERNAL_URL: fake.url, NEXT_TELEMETRY_DISABLED: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
for (const stream of [next.stdout, next.stderr]) stream.on("data", (chunk) => (log += chunk));

const report = { identity: "simulated (a bearer word added by this check; no sign-in)", owner: "fake (scripts/fixtures/project-settings-owner.mjs)", runs: [] };
const errors = [];
let browser;

const LIST = "/workspace/access/settings", [RUNWAY, BUDGET, UNNAMED, FOREIGN] = PROJECTS.map((project) => project.id);
const address = (id) => `${LIST}?project=${id}`;
const WHO_CAN = "Only an owner or administrator of your organization can rename or archive this project.";
const LOST = /^Not confirmed: the project may be archived\n[\s\S]*There was no clear answer to your request, so this page asked for the project again, and the service does not find it\. That is what an archived project answers\./;
const minute = (iso) => `${iso.slice(0, 16).replace("T", " ")} UTC`;
/** Every request that could change something, in the order in which it arrived. */
const writes = () => fake.arrived.filter((request) => request.method !== "GET").map(({ method, path, authorization, text }) => {
  const who = Object.keys(PEOPLE).find((name) => authorization === `Bearer ${PEOPLE[name].token}`) ?? "nobody";
  const { name, expectedRevision } = JSON.parse(text);
  return method === "PUT" ? `${who} names ${name} on ${expectedRevision}` : `${who} ${path.split("/").at(-1)}s ${path.split("/").at(-2)} on ${expectedRevision}`;
});
/** Answers of one kind wait until `release` is called. */
function hold(method) {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  fake.trouble = (asked) => asked === method ? held : undefined;
  return () => { fake.trouble = () => undefined; release(); };
}

/** A new browser context, on one address. `who` can change later: another role is a new grant, null a session that ended. */
async function visit(run, who, path) {
  const { width, hand } = run;
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", ...run.zoom });
  const it = { context, who, page: await context.newPage() }, { page } = it;
  await context.route(/\/api\/(control\/|workspace\/access)/, (route) => route.continue({ headers: { ...route.request().headers(), ...(it.who && { authorization: `Bearer ${PEOPLE[it.who].token}` }) } }));
  page.on("pageerror", (error) => errors.push(`${width} ${hand}: ${error.message}`));

  /** Wherever focus lands, by Tab or because the page moves it, a ring must be visible and nothing may cover the place. */
  const focus = (target) => target.evaluate((node) => {
    if (node !== document.activeElement) return null;
    const style = getComputedStyle(node), box = node.getBoundingClientRect(), top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return { ring: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2, clear: top !== null && (node.contains(top) || top.contains(node)) };
  });
  const reach = async (target) => {
    for (let i = 0; i < 90; i += 1) {
      const at = await focus(target);
      if (at) return assert.deepEqual(at, { ring: true, clear: true }, `focus on ${target} at ${width}`);
      await page.keyboard.press("Tab");
    }
    assert.fail(`${target} is not reached with Tab at ${width}`);
  };
  const mouse = hand === "mouse";
  it.press = async (target) => { if (mouse) return target.click(); await reach(target); await page.keyboard.press("Enter"); };
  it.pressTwice = async (target) => { if (mouse) return target.dblclick(); await reach(target); await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); };
  it.tick = async (target) => { if (mouse) return target.click(); await reach(target); await page.keyboard.press("Space"); };
  it.type = async (value) => {
    if (mouse) await it.field.click(); else await reach(it.field);
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.press("Delete");
    if (value) await page.keyboard.insertText(value);
  };

  const root = page.getByTestId("project-settings"), button = (name) => root.getByRole("button", { name, exact: true });
  Object.assign(it, {
    root, button, field: root.getByLabel("Project name", { exact: true }), status: page.getByTestId("project-settings-status"), note: page.getByTestId("note"),
    done: page.getByTestId("rename-done"), summary: root.locator("summary"), box: root.getByRole("checkbox"), all: root.getByRole("link", { name: "All projects" }),
    archive: root.getByRole("button", { name: /^Archive / }), text: async () => (await root.innerText()).replace(/\n+/g, "\n"), // without the blank lines between paragraphs
  });
  it.goto = async (where, view) => { await page.goto(base + where); await it.is(view); };
  it.is = (view) => page.locator(`[data-testid=project-settings][data-view=${view}]`).waitFor();
  it.focused = async (target, what) => assert.deepEqual(await focus(target), { ring: true, clear: true }, `${what} has visible focus at ${width} with the ${hand}`);
  it.headingFocused = async (name) => { const heading = root.getByRole("heading", { level: 2, name, exact: true }); await heading.waitFor(); await it.focused(heading, name); };
  it.hidden = (value) => page.evaluate((state) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
    document.dispatchEvent(new Event("visibilitychange"));
  }, value ? "hidden" : "visible");
  /** What every state has in common. */
  it.look = async (step) => {
    const at = `${step} at ${width}`;
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${at} scrolls sideways`);
    assert.deepEqual(await page.evaluate(() => {
      const small = [], texts = document.createTreeWalker(document.querySelector("main"), NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const { textContent, parentElement: parent } = texts.currentNode;
        if (textContent.trim() && parent.getClientRects().length && !parent.closest(".sr-only") && parseFloat(getComputedStyle(parent).fontSize) < 12) small.push(textContent.trim());
      }
      return small;
    }), [], `${at}: text under 12 px`);
    for (const target of await root.locator("a:visible, button:visible, input:visible, summary:visible").all()) {
      const { height, inline, name } = await target.evaluate((node) => ({ height: (node.type === "checkbox" ? node.closest("label") : node).getBoundingClientRect().height,
        inline: getComputedStyle(node).display === "inline", name: node.textContent || node.id }));
      assert.ok(height >= 44 || inline, `${at}: "${name}" is ${height} px high`);
    }
    if (mouse) await page.screenshot({ path: join(evidence, `${step.replaceAll(" ", "-")}-${run.zoom ? "zoom" : width}.png`), fullPage: true });
  };
  if (path) await page.goto(base + path);
  return it;
}

/** Each part starts with the same people and projects, and names every write it may send. */
const parts = {
  async "signed out"(run) {
    const it = await visit(run, null, LIST);
    await it.is("signed_out");
    assert.match(await it.status.innerText(), /^A current browser session is required\. /);
    const link = it.root.getByRole("link", { name: "Sign in through your organization" });
    assert.equal(new URL(await link.getAttribute("href"), base).pathname, "/workspace/access/sign-in");
    assert.equal(await it.page.title(), "Project name and archive — GeFi");
    assert.equal(await it.page.getByRole("heading", { level: 1 }).innerText(), "Project name and archive");
    assert.match(await it.page.locator("main").innerText(), /Owners and administrators of an organization can do both, for a project they have access to\./);
    // Opening an address moves no focus, so the first Tab reaches the skip link.
    assert.equal(await it.page.evaluate(() => document.activeElement === document.body), true);
    await it.page.keyboard.press("Tab");
    assert.equal(await it.page.evaluate(() => document.activeElement.textContent.trim()), "Skip to workspace content");
    await it.look("signed out");
    await it.goto(address(RUNWAY), "signed_out");
    assert.ok(decodeURIComponent(await link.getAttribute("href")).endsWith(address(RUNWAY)), "the way back names the same project");
    // The session starts elsewhere; Check again finds it.
    it.who = "viewer";
    await it.press(it.button("Check again"));
    await it.headingFocused("Cash runway plan");
    await it.context.close();
    return [];
  },

  async "no membership and refused roles"(run) {
    for (const who of ["guest", "reviewer", "support"]) {
      const it = await visit(run, who, address(RUNWAY));
      await it.is("denied");
      assert.match(await it.status.innerText(), /^This session does not have workspace access\. .*not a member of the organization, or its role may not read project names\./, who);
      assert.doesNotMatch(await it.text(), /Cash runway plan/);
      await it.look("denied");
      await it.goto(LIST, "denied");
      await it.context.close();
    }
    return [];
  },

  async "the list"(run) {
    const it = await visit(run, "owner", "/workspace/access");
    await it.press(it.page.getByRole("link", { name: "Rename or archive a project" }));
    await it.page.waitForURL(base + LIST);
    await it.is("list");
    const rows = () => it.root.locator("li").evaluateAll((items) => items.map((item) => [...item.querySelectorAll("a > *")].map((cell) => cell.textContent)));
    assert.deepEqual(await rows(), [["Budget review", BUDGET], ["Cash runway plan", RUNWAY], ["No name yet", UNNAMED]], "by name, with the ID beside it");
    assert.ok(!(await it.text()).includes(FOREIGN), "a project without a grant is not listed");
    await it.look("list");
    await it.press(it.root.getByRole("link", { name: /^Cash runway plan/ }));
    await it.page.waitForURL(base + address(RUNWAY));
    await it.headingFocused("Cash runway plan");
    await it.press(it.all);
    await it.headingFocused("Your projects");
    // Someone who goes on to the search field of the header while a slow answer is on its way keeps typing there.
    const release = hold("GET"), search = it.page.getByPlaceholder("Find a workspace page");
    await it.press(it.root.getByRole("link", { name: /^Cash runway plan/ }));
    await it.is("checking");
    await search.focus();
    await it.page.keyboard.type("rep");
    release();
    await it.is("project");
    await it.page.keyboard.type("orts");
    assert.equal(await search.inputValue(), "reports");
    // One name cannot be read. The others stay usable, and Check again reads all of them.
    fake.trouble = (method, path) => path === `/v1/projects/${BUDGET}/name` ? "garble" : undefined;
    await it.goto(LIST, "list");
    assert.deepEqual((await rows()).map(([name]) => name), ["Cash runway plan", "Name could not be read", "No name yet"]);
    await it.look("list with an unread name");
    fake.trouble = () => undefined;
    await it.press(it.button("Check again"));
    await it.root.getByText("Budget review").waitFor();
    await it.focused(it.root.getByRole("heading", { name: "Your projects" }), "the list");
    // An address that names two projects opens neither.
    await it.goto(`${LIST}?project=${RUNWAY}&project=${BUDGET}`, "list");
    assert.match(await it.root.getByRole("alert").innerText(), /^The project link is invalid or ambiguous\./);
    await it.look("ambiguous address");
    // Not granted, never existed: the same words, and no guess at which it is.
    for (const id of [FOREIGN, "never-existed"]) {
      await it.goto(address(id), "missing");
      assert.match(await it.text(), /Project not found\n[\s\S]*It may be archived, it may never have existed, or you may have no access to it\. The service gives the same answer in each case\./);
      assert.doesNotMatch(await it.text(), /Supplier terms/);
    }
    await it.look("not found");
    await it.context.close();
    return [];
  },

  async "read only"(run) {
    for (const who of ["viewer", "analyst", "developer", "regulator"]) {
      const it = await visit(run, who, address(RUNWAY));
      await it.is("project");
      const text = await it.text();
      const given = (version, at, giver) => `Version ${version} · ${at} UTC · by user ID ${PEOPLE[giver].id}`;
      assert.ok(text.includes(`Cash runway plan\nProject ID\n${RUNWAY}\nThis name\n${given(3, "2026-12-04 09:15", "owner")}\n`), text);
      assert.ok(text.endsWith(`Earlier names\nRunway plan\n${given(2, "2026-11-19 14:32", "admin")}\nRunway draft\n${given(1, "2026-11-02 08:00", "owner")}`), text);
      assert.equal(await it.page.getByTestId("who-can").innerText(), WHO_CAN);
      assert.equal(await it.root.locator("button, input, summary").count(), 0, `${who} sees no control`);
      await it.look("read only");
      await it.context.close();
    }
    return [];
  },

  async "a name that is not sent"(run) {
    const it = await visit(run, "owner", address(RUNWAY)), rename = it.button("Rename project"), problem = it.root.locator("#project-name-problem");
    await it.is("project");
    assert.equal(await it.field.inputValue(), "Cash runway plan", "the field starts with the current name");
    assert.match(await it.text(), /The project ID stays the same, so runs, reports and evidence still point to this project\. For now, other pages show this ID and not the name\./);
    await it.look("project");
    await it.press(rename);
    assert.equal(await problem.innerText(), "This is already the name of the project. Nothing was sent.");
    for (const [typed, words] of [["", "Enter a name."], ["   ", "Enter a name."], ["x".repeat(134), "Use at most 120 characters. This name has 134."],
      ["one\ttwo", "Remove the tab or other hidden character from this name."], ["  Cash runway plan ", "This is already the name of the project."]]) {
      await it.type(typed);
      assert.equal(await problem.count(), 0, "typing takes the old remark away");
      await it.press(rename);
      assert.equal(await problem.innerText(), `${words} Nothing was sent.`);
      await it.focused(it.field, "the field");
      assert.match(await it.field.getAttribute("aria-describedby"), /^project-name-problem /);
      if (typed.length > 100) await it.look("name too long");
    }
    await it.context.close();
    return [];
  },

  async "renamed once"(run) {
    const it = await visit(run, "owner", address(RUNWAY));
    await it.is("project");
    await it.type("  Cash runway 2027 ");
    const release = hold("PUT");
    await it.pressTwice(it.button("Rename project"));
    const sending = it.button("Sending…");
    await sending.waitFor();
    assert.equal(await sending.getAttribute("aria-disabled"), "true");
    assert.equal(await it.field.isEditable(), false, "text typed now would be lost");
    await wait(200);
    release();
    await it.done.waitFor();
    assert.equal(await it.done.innerText(), "Renamed. The project is now called “Cash runway 2027” (version 4).");
    assert.equal(await it.root.getByRole("heading", { level: 2 }).innerText(), "Cash runway 2027");
    assert.match(await it.text(), /Earlier names\nCash runway plan\nVersion 3 · 2026-12-04 09:15 UTC · by user ID \S+ \(you\)\nRunway plan\n/);
    if (run.hand === "keyboard") await it.focused(it.button("Rename project"), "the button that was pressed");
    await it.look("renamed");
    // A project without a name gets its first one.
    await it.goto(address(UNNAMED), "project");
    assert.match(await it.text(), /^All projects\n[\s\S]*Project without a name\nProject ID\n[\s\S]*There are no earlier names\./);
    await it.look("no name yet");
    await it.type("Treasury forecast");
    await it.press(it.button("Name project"));
    await it.done.waitFor();
    assert.equal(await it.done.innerText(), "Renamed. The project is now called “Treasury forecast” (version 1).");
    // As the page says, the other pages show the ID and not the name.
    await it.page.goto(`${base}/workspace/access`);
    await it.page.getByRole("cell", { name: UNNAMED }).first().waitFor();
    assert.doesNotMatch(await it.page.locator("body").innerText(), /Treasury forecast|Cash runway 2027/);
    await it.context.close();
    return ["owner names Cash runway 2027 on 3", "owner names Treasury forecast on 0"];
  },

  async "someone else renamed it first"(run) {
    const it = await visit(run, "owner", address(RUNWAY));
    await it.is("project");
    await it.type("Runway for the bank");
    fake.owner.rename(RUNWAY, "Runway for the board", "admin");
    await it.press(it.button("Rename project"));
    await it.note.waitFor();
    assert.equal(await it.note.innerText(), "Not renamed. Someone else renamed the project first. It is now called “Runway for the board” (version 4). Your text is still in the field. To use it instead, choose Rename anyway.");
    assert.equal(await it.root.getByRole("heading", { level: 2 }).innerText(), "Runway for the board");
    assert.equal(await it.field.inputValue(), "Runway for the bank");
    // Focus is on the words, so a repeated Enter sends nothing on top of the other name.
    await it.focused(it.note, "the message");
    await it.page.keyboard.press("Enter");
    await it.look("renamed by someone else");
    await it.type("");
    await it.press(it.button("Rename anyway"));
    assert.equal(await it.root.locator("#project-name-problem").innerText(), "Enter a name. Nothing was sent.");
    assert.match(await it.note.innerText(), /“Runway for the board”/, "the other name stays on the page");
    await it.type("Runway for the bank");
    // The tab is left and opened again: text and choice are still there.
    await it.hidden(true);
    await it.is("checking");
    assert.doesNotMatch(await it.text(), /Runway for the/);
    await it.hidden(false);
    await it.is("project");
    assert.match(await it.note.innerText(), /^The name has changed\. Someone else renamed the project\. It is now called “Runway for the board” \(version 4\)\./);
    await it.press(it.button("Rename anyway"));
    await it.done.waitFor();
    assert.equal(await it.done.innerText(), "Renamed. The project is now called “Runway for the bank” (version 5).");
    // The same name, given by someone else in the meantime, is not a change.
    await it.type("Board runway");
    fake.owner.rename(RUNWAY, "Board runway", "admin");
    await it.press(it.button("Rename project"));
    await it.done.getByText("already has this name").waitFor();
    assert.equal(await it.done.innerText(), "The project already has this name. Your request changed nothing.");
    await it.context.close();
    return ["owner names Runway for the bank on 3", "owner names Runway for the bank on 4", "owner names Board runway on 5"];
  },

  async "a lost answer to a rename"(run) {
    const it = await visit(run, "owner", address(RUNWAY)), rename = it.button("Rename project"), again = it.button("Check again");
    const cut = (kind, then) => { fake.trouble = (method, path) => method === "PUT" ? kind : path.endsWith("/name") ? then?.() : undefined; };
    await it.is("project");
    // Carried out, and the answer was lost. Then answered with something that is no record.
    for (const [kind, name, version] of [["cut_after", "Second plan", 4], ["garble", "Third plan", 5]]) {
      cut(kind);
      await it.type(name);
      await it.press(rename);
      await it.done.getByText(name).waitFor();
      assert.equal(await it.done.innerText(), `Renamed. There was no clear answer to your request, so this page read the name again. The project is now called “${name}” (version ${version}).`);
    }
    // Never arrived at the service: the earlier name is still there, the text is kept, and nothing is sent again by itself.
    cut("cut");
    await it.type("Fourth plan");
    await it.press(rename);
    await it.note.waitFor();
    assert.match(await it.note.innerText(), /^Not renamed so far\. There was no clear answer to your request, so this page read the name again\. It was still the earlier one\./);
    assert.equal(await it.root.getByRole("heading", { level: 2 }).innerText(), "Third plan");
    assert.equal(await it.field.inputValue(), "Fourth plan");
    await it.focused(it.note, "the message");
    await it.look("not renamed so far");
    // Carried out, and the name cannot be read again either: nothing is claimed until it can be read.
    cut("cut_after", () => "cut");
    await it.press(rename);
    await it.note.getByText("Not confirmed.").waitFor();
    assert.match(await it.note.innerText(), /The project may have the new name or still the earlier one\./);
    assert.equal(await it.done.count(), 0);
    await it.look("rename not confirmed");
    await it.press(again);
    await wait(100);
    await it.note.getByText("Not confirmed.").waitFor();
    fake.trouble = () => undefined;
    await it.type("A later idea");
    await it.press(again);
    await it.done.waitFor();
    assert.equal(await it.field.inputValue(), "A later idea", "what was typed since then stays");
    assert.equal(await it.done.innerText(), "Renamed. There was no clear answer to your request, so this page read the name again. The project is now called “Fourth plan” (version 6).");
    // Carried out, then renamed by someone else before the name was read again.
    cut("cut_after", () => void (fake.owner.project(RUNWAY).names.length === 7 && fake.owner.rename(RUNWAY, "Their plan", "admin")));
    await it.type("Fifth plan");
    await it.press(rename);
    await it.note.waitFor();
    assert.match(await it.note.innerText(), /^Renamed, then renamed again\. “Fifth plan” was recorded as version 7\. Someone else renamed the project after that\. It is now called “Their plan” \(version 8\)\./);
    await it.context.close();
    return ["Second plan on 3", "Third plan on 4", "Fourth plan on 5", "Fourth plan on 5", "Fifth plan on 6"].map((line) => `owner names ${line}`);
  },

  async "a rename that ends the page"(run) {
    const sent = [];
    // The role changed, the session ended, or the project was archived while the page was open.
    for (const [change, view, words] of [
      [(it) => { fake.owner.state.people.owner.role = "viewer"; void it; }, "project", /Nothing was changed\. The service answered that your role does not allow this\. Only an owner or administrator/],
      [(it) => { it.who = null; }, "expired", /^All projects\nYour session has ended\. The project was not renamed by your request\. [\s\S]*Sign in through your organization to continue\./],
      [() => { fake.owner.handle("POST", `/v1/projects/${RUNWAY}/archive`, `Bearer ${PEOPLE.admin.token}`); }, "missing", /Project not found\nThe project was not renamed by your request\. The service does not find the project any more\. That is what an archived project answers, so it may have been archived in the meantime\./],
    ]) {
      fake.owner = projectSettingsOwner();
      const it = await visit(run, "owner", address(RUNWAY));
      await it.is("project");
      await it.type("One more plan");
      change(it);
      await it.press(it.button("Rename project"));
      await it.is(view);
      await it.root.getByText(view === "project" ? "Nothing was changed." : "The project was not renamed by your request.").waitFor();
      assert.match(await it.text(), words);
      if (view !== "project") assert.doesNotMatch(await it.text(), /Cash runway plan/, "no name is left on the page");
      if (view === "project") {
        assert.equal(await it.root.locator("button, input, summary").count(), 0, "no control is left that must fail");
        await it.focused(it.page.getByTestId("who-can"), "the answer");
      } else await it.focused(view === "expired" ? it.status : it.root.getByRole("heading", { level: 2 }), view);
      await it.look(`rename ${view === "project" ? "not allowed" : view}`);
      sent.push(view === "expired" ? "nobody names One more plan on 3" : "owner names One more plan on 3");
      await it.context.close();
    }
    return sent;
  },

  async "archive, only with the tick"(run) {
    const it = await visit(run, "owner", address(RUNWAY));
    await it.is("project");
    assert.equal(await it.archive.count(), 0, "closed until it is asked for");
    await it.press(it.summary);
    const facts = await it.root.locator("details").innerText();
    for (const words of ["Closed\nIt leaves every list. Nobody can open it, read its runs or start a new one, not even you.",
      "Kept\nIts records and its activity entries. Archiving deletes nothing, but organization activity no longer shows the entries about its runs and models.",
      "No way back\nNeither this site nor the service can open it again.",
      `Archive “Cash runway plan” (project ID ${RUNWAY}). I know that it cannot be opened again.`]) assert.ok(facts.includes(words), words);
    assert.equal(await it.archive.innerText(), "Archive “Cash runway plan”");
    assert.equal(await it.box.isChecked(), false);
    await it.look("archive open");
    const problem = it.root.locator("#project-archive-problem");
    await it.press(it.archive);
    assert.equal(await problem.innerText(), "Tick the box first. Nothing was sent.");
    assert.equal(await it.box.getAttribute("aria-describedby"), "project-archive-problem");
    await it.focused(it.box, "the box");
    await it.look("archive without the tick");
    // Enter on the box never sends, ticked or not. Closing the part empties the box.
    await it.page.keyboard.press("Enter");
    await it.tick(it.box);
    assert.equal(await it.box.isChecked(), true);
    assert.equal(await problem.count(), 0);
    await it.look("archive with the tick");
    await it.box.focus();
    await it.page.keyboard.press("Enter");
    await it.press(it.summary);
    await it.press(it.summary);
    assert.equal(await it.box.isChecked(), false, "closing empties the box");
    // The box was ticked for one name. A new name empties it, too.
    await it.tick(it.box);
    await it.type("Runway 2026, final");
    await it.press(it.button("Rename project"));
    await it.done.waitFor();
    assert.equal(await it.archive.count(), 0, "a new name closes the part");
    await it.press(it.summary);
    assert.equal(await it.box.isChecked(), false, "a new name empties the box");
    await it.tick(it.box);
    const release = hold("POST");
    await it.pressTwice(it.archive);
    await it.button("Sending…").waitFor();
    await it.tick(it.box);
    assert.equal(await it.box.isChecked(), true, "emptying the box now would look like calling the request back");
    await wait(200);
    release();
    await it.is("archived");
    await it.headingFocused("“Runway 2026, final” was archived");
    assert.equal(await it.page.evaluate(() => String(getSelection())), "", "a double click selects no text");
    const { archivedAt } = fake.owner.project(RUNWAY);
    assert.equal(await it.text(), `“Runway 2026, final” was archived\nThe project is closed for everyone. Its records and its activity entries are kept.\nProject ID\n${RUNWAY}\nArchived\n${minute(archivedAt)} (the service’s time)\nAll projects`);
    await it.look("archived");
    // Leaving the tab does not take the confirmation away. The session is checked again first: once it has ended, or
    // someone else has signed in, the name is not shown.
    const leaveAndReturn = async () => { await it.hidden(true); await it.is("checking"); assert.doesNotMatch(await it.text(), /Runway 2026/); await it.hidden(false); };
    await leaveAndReturn();
    await it.headingFocused("“Runway 2026, final” was archived");
    it.who = null;
    await leaveAndReturn();
    await it.is("expired");
    assert.doesNotMatch(await it.text(), /Runway 2026/);
    it.who = "owner";
    await it.press(it.button("Check again"));
    await it.headingFocused("“Runway 2026, final” was archived");
    it.who = "admin";
    await leaveAndReturn();
    await it.headingFocused("Project not found");
    assert.doesNotMatch(await it.text(), /Runway 2026/);
    it.who = "owner";
    await it.press(it.all);
    await it.headingFocused("Your projects");
    assert.doesNotMatch(await it.text(), /Runway 2026/);
    await it.goto(address(RUNWAY), "missing");
    await it.context.close();
    return ["owner names Runway 2026, final on 3", `owner archives ${RUNWAY} on 4`];
  },

  async "renamed by someone else before the archive"(run) {
    const it = await visit(run, "owner", address(RUNWAY));
    const again = async () => { if (!await it.archive.count()) await it.press(it.summary); await it.tick(it.box); await it.press(it.archive); };
    await it.is("project");
    await it.press(it.summary);
    await it.tick(it.box);
    // The box says “Cash runway plan”. The project behind the ID is another one by now, so the service refuses.
    fake.owner.rename(RUNWAY, "Still in use", "admin");
    await it.press(it.archive);
    await it.note.waitFor();
    assert.equal(await it.note.innerText(), "Not archived. Someone else renamed the project in the meantime. It is now called “Still in use” (version 4). To archive it under this name, open the part above and tick the box again.");
    await it.focused(it.note, "the message");
    assert.equal(await it.root.getByRole("heading", { level: 2 }).innerText(), "Still in use");
    assert.deepEqual([await it.field.inputValue(), await it.button("Rename project").count()], ["Still in use", 1], "nothing was typed, so the field follows");
    await it.look("archive renamed meanwhile");
    // Typed text stays, with a word about the other name.
    await it.type("Half a na");
    fake.owner.rename(RUNWAY, "Closed in May", "admin");
    await again();
    await it.note.nth(1).waitFor();
    const notes = await it.note.allInnerTexts();
    assert.match(notes[0], /^The name has changed\. Someone else renamed the project\. It is now called “Closed in May” \(version 5\)\. Your text is still in the field\./);
    assert.match(notes[1], /^Not archived\. .*“Closed in May” \(version 5\)\. To archive it under this name,/);
    assert.deepEqual([await it.field.inputValue(), await it.button("Rename anyway").count()], ["Half a na", 1]);
    // Refused again, and this time the new name cannot be read: the page says no more than that nothing was changed.
    fake.owner.rename(RUNWAY, "Closed in June", "admin");
    fake.trouble = (method, path) => path.endsWith("/name") ? "cut" : undefined;
    await again();
    await it.note.getByText("Not archived. The service did not accept this request and changed nothing.").waitFor();
    assert.equal(await it.box.isChecked(), false);
    await it.look("archive refused");
    fake.trouble = () => undefined;
    await again();
    await it.note.getByText(/^Not archived\. .*“Closed in June” \(version 6\)\./).waitFor();
    assert.equal(fake.owner.project(RUNWAY).archivedAt, null, "open under every name that the box was not ticked for");
    await again();
    await it.headingFocused("“Closed in June” was archived");
    await it.context.close();
    return [3, 4, 5, 5, 6].map((version) => `owner archives ${RUNWAY} on ${version}`);
  },

  async "a lost answer to an archive"(run) {
    const it = await visit(run, "admin", address(RUNWAY));
    const send = async () => { if (!await it.archive.count()) await it.press(it.summary); await it.tick(it.box); await it.press(it.archive); };
    // The request ends in this way, and so does every read that comes after it.
    const cut = (kind, then) => { let sent = false; fake.trouble = (method, path) => method === "POST" ? (sent = true, kind) : sent && path.endsWith("/name") ? then : undefined; };
    await it.is("project");
    // Never arrived: the project was still open when it was read again. A second try needs a second tick.
    cut("cut");
    await send();
    await it.note.waitFor();
    assert.equal(await it.note.innerText(), "Not archived so far. There was no clear answer to your request, so this page read the project again. It was still open. You can send the request again.");
    await it.focused(it.note, "the message");
    assert.equal(await it.box.isChecked(), false);
    await it.look("not archived so far");
    // Neither the request nor the second read arrives. A name the service records afterwards shows that the project is open.
    cut("cut", "cut");
    await send();
    await it.note.getByText("Not confirmed.").waitFor();
    fake.trouble = () => undefined;
    await it.type("Still open");
    await it.press(it.button("Rename project"));
    await it.done.waitFor();
    assert.equal(await it.note.count(), 0, "the project answered, so the page no longer says that it may be archived");
    // Carried out, and neither answer arrives: nothing is claimed.
    cut("cut_after", "cut");
    await send();
    await it.note.getByText("Not confirmed.").waitFor();
    assert.match(await it.note.innerText(), /It may be archived or still open\./);
    await it.look("archive not confirmed");
    fake.trouble = () => undefined;
    await it.press(it.button("Check again"));
    await it.is("missing");
    await it.headingFocused("Not confirmed: the project may be archived");
    assert.match((await it.text()).replace("All projects\n", ""), LOST);
    assert.equal(await it.root.getByRole("heading", { name: /was archived$/ }).count(), 0, "no record, so it is not called archived");
    assert.doesNotMatch(await it.text(), /is closed for everyone|the service’s time/);
    assert.equal(await it.root.getByRole("link", { name: "organization activity" }).getAttribute("href"), "/admin/activity");
    await it.look("archive may be done");
    // The same after an answer that is no record.
    await it.goto(address(BUDGET), "project");
    cut("garble");
    await send();
    await it.is("missing");
    assert.match((await it.text()).replace("All projects\n", ""), LOST);
    fake.trouble = () => undefined;
    await it.press(it.button("Check again"));
    await it.headingFocused("Not confirmed: the project may be archived");
    assert.match((await it.text()).replace("All projects\n", ""), LOST, "a second look proves no more than the first");
    await it.context.close();
    return [`archives ${RUNWAY} on 3`, `archives ${RUNWAY} on 3`, "names Still open on 3", `archives ${RUNWAY} on 4`, `archives ${BUDGET} on 1`].map((line) => `admin ${line}`);
  },

  async "an archive that ends the page"(run) {
    const sent = [], archived = () => { fake.owner.handle("POST", `/v1/projects/${UNNAMED}/archive`, `Bearer ${PEOPLE.admin.token}`); };
    const gone = /Project not found\nThe project was not archived by your request\. The service does not find the project any more\. That is what an archived project answers, so it may have been archived in the meantime\./;
    // One request each time, which the service refuses. `by`: whose request it is when it arrives.
    for (const [change, view, words, by] of [
      [() => { fake.owner.state.people.owner.role = "analyst"; }, "project", /Nothing was changed\. The service answered that your role does not allow this\./, "owner"],
      [(it) => { it.who = null; }, "expired", /Your session has ended\. The project was not archived by your request\. /, "nobody"],
      [archived, "missing", gone, "owner"],
    ]) {
      Object.assign(fake, { owner: projectSettingsOwner(), trouble: () => undefined });
      const it = await visit(run, "owner", address(UNNAMED));
      await it.is("project");
      await it.press(it.summary);
      assert.ok((await it.root.locator("details").innerText()).includes(`Archive the project without a name (project ID ${UNNAMED}). I know that it cannot be opened again.`));
      await it.tick(it.box);
      change(it);
      await it.press(it.root.getByRole("button", { name: `Archive ${UNNAMED}`, exact: true }));
      await it.root.getByText(view === "project" ? "Nothing was changed." : "The project was not archived by your request.").waitFor();
      await it.is(view);
      assert.match(await it.text(), words);
      assert.equal(await it.root.locator("input, summary").count(), 0);
      await it.look(`archive ${view === "project" ? "not allowed" : view}`);
      sent.push(`${by} archives ${UNNAMED} on 0`);
      await it.context.close();
    }
    return sent;
  },

  async "leaving while the service works"(run) {
    const it = await visit(run, "owner", address(RUNWAY));
    await it.is("project");
    // The tab is away when the answer comes. The answer is still there on return.
    await it.type("Runway, tab away");
    let release = hold("PUT");
    await it.press(it.button("Rename project"));
    await it.button("Sending…").waitFor();
    await it.hidden(true);
    release();
    await it.done.waitFor();
    await it.hidden(false);
    await wait(100);
    assert.equal(await it.done.innerText(), "Renamed. The project is now called “Runway, tab away” (version 4).");
    // The person goes back to the list. It waits for the answer, so it never shows a project that is being archived.
    await it.press(it.summary);
    await it.tick(it.box);
    release = hold("POST");
    await it.press(it.archive);
    await it.button("Sending…").waitFor();
    await it.press(it.all);
    await it.page.waitForURL(base + LIST);
    await it.is("checking");
    await wait(200);
    release();
    await it.headingFocused("Your projects");
    assert.doesNotMatch(await it.text(), /Runway/);
    await it.context.close();
    return ["owner names Runway, tab away on 3", `owner archives ${RUNWAY} on 4`];
  },

  async "service down, offline and back"(run) {
    fake.trouble = () => "cut";
    const it = await visit(run, "owner", address(RUNWAY));
    await it.is("unavailable");
    assert.match(await it.status.innerText(), /^The service behind this page gave no usable answer\. No project is shown rather than something out of date\./);
    await it.look("service down");
    await it.press(it.button("Check again"));
    await it.is("unavailable");
    await it.focused(it.status, "the answer");
    fake.trouble = () => undefined;
    await it.press(it.button("Check again"));
    await it.headingFocused("Cash runway plan");
    // Text that was not sent survives a lost connection and a hidden tab. The records do not.
    await it.type("Half a na");
    await it.context.setOffline(true);
    await it.is("offline");
    assert.match(await it.status.innerText(), /^You are offline\. /);
    assert.doesNotMatch(await it.text(), /Cash runway plan/);
    await it.look("offline");
    await it.context.setOffline(false);
    await it.is("project");
    assert.equal(await it.field.inputValue(), "Half a na");
    await it.focused(it.field, "the field that had it before");
    assert.equal(await it.note.count(), 0);
    // Focus on a control that goes away is not lost either: the message takes it, then the heading.
    await it.context.setOffline(true);
    await it.is("offline");
    await it.press(it.button("Check again"));
    await it.focused(it.status, "the message, which is still the answer");
    await it.context.setOffline(false);
    await it.headingFocused("Cash runway plan");
    await it.summary.focus();
    await it.hidden(true);
    await it.is("checking");
    await it.hidden(false);
    await it.headingFocused("Cash runway plan");
    await it.context.close();
    return [];
  },
};

try {
  let ready = false;
  for (let i = 0; i < 300 && next.exitCode === null && !ready; i++) {
    ready = await fetch(base + LIST).then((r) => r.ok, () => false);
    if (!ready) await wait(100);
  }
  assert.ok(ready, log);
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
  const only = process.argv[2]; // the name of one part, while working on it
  const runs = [1440, 390, 320].flatMap((width) => ["mouse", "keyboard"].map((hand) => ({ width, hand })));
  // 1440 px at 200% zoom: half the CSS pixels, each drawn twice as large.
  runs.push({ width: 720, hand: "mouse", zoom: { viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 } });
  for (const run of runs) {
    const done = [];
    for (const [name, part] of Object.entries(parts)) {
      if (only && name !== only) continue;
      Object.assign(fake, { owner: projectSettingsOwner(), arrived: [], trouble: () => undefined });
      try {
        const allowed = await part(run);
        assert.deepEqual(writes(), allowed, "exactly the writes that were asked for, each once");
      } catch (cause) {
        throw new Error(`"${name}" at ${run.width} px${run.zoom ? " (200% zoom)" : ""} with the ${run.hand}. Writes that arrived: ${JSON.stringify(writes())}`, { cause });
      }
      done.push(name);
    }
    report.runs.push({ width: run.width, zoom: run.zoom ? "200%" : "100%", hand: run.hand, parts: done });
    console.log(`PASS ${run.width} px${run.zoom ? " (1440 px at 200% zoom)" : ""} with the ${run.hand}: ${done.length} parts`);
  }

  // The longest name without a space and the longest ID, on the narrowest screen, and the link on /admin.
  {
    fake.owner = projectSettingsOwner({ projects: [{ id: "p".repeat(128), createdAt: "2026-11-01T08:00:00.000Z", grants: ["owner"],
      names: [["W".repeat(120), "owner", "2026-11-01T08:00:00.000Z"], ["w".repeat(120), "owner", "2026-11-02T08:00:00.000Z"]] }] });
    const it = await visit({ width: 320, hand: "mouse" }, "owner", LIST);
    await it.is("list");
    await it.look("long names list");
    await it.press(it.root.locator("li a"));
    await it.is("project");
    await it.press(it.summary);
    await it.look("long names");
    await it.type("W".repeat(120));
    await it.press(it.button("Rename project"));
    await it.done.waitFor();
    await it.press(it.summary);
    await it.tick(it.box);
    await it.press(it.archive);
    await it.is("archived");
    await it.look("long names archived");
    await it.page.goto(`${base}/admin`);
    await it.page.getByRole("link", { name: "Rename or archive a project" }).click();
    await it.is("list");
    assert.match(await it.text(), /This session has no authorized projects\./);
    await it.look("no projects");
    await it.context.close();
    console.log("PASS the longest names and IDs at 320 px; the link on /admin; a list without projects");
  }
  assert.deepEqual(errors, [], "no script errors on the page");
  report.result = "PASS";
} catch (error) {
  report.result = "FAIL";
  report.error = inspect(error);
  throw error;
} finally {
  writeFileSync(join(evidence, "report.json"), JSON.stringify(report, null, 2));
  await browser?.close();
  next.kill();
  await fake.close();
}
console.log(`PASS project settings browser check; evidence in ${evidence}`);
