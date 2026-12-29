// #1256 browser check of /workspace/personal ("My workspace") through the production web proxy (`next start` after
// `next build`, GEFI_MODE=demo) and a FAKE owner API (scripts/fixtures/personal-owner.mjs). It does not run the owner
// API, so this proves the page and its client, not a deployment. IDENTITY IS SIMULATED: a bearer word is
// added to the proxied requests; no sign-in happens. Every figure is synthetic.
//   CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium node scripts/personal-workspace-browser-check.mjs
// Covers: 1 signed out, calculate 4% (22 months), choose Save, signed-out state with the draft kept; 2 create the
// workspace, consent by keyboard, save, RUN-0001 v1; 3 a new browser context lists and reopens it with the same
// figures; 4 growth 5% makes v2 (24+ months, $378,073) and v1 still shows −$324,280; 5 a second identity is refused
// while the deployment is full, then sees an empty list and not-found for the first one's address; 6 a deployment
// that answers 403, 503 or 409 shows the unavailable words, no saved label, and the calculator still works; a 401
// clears what was shown; 7 no sideways overflow at 1440, 390 and 320 px.
// Every state names its view in the heading and the tab, says what My workspace is and who can open it, and links to
// the calculator and the models. 8 a service that does not answer: the title agrees with the reason, "Check again"
// keeps focus and says what it found; it is not offered where the answer is a standing one. 9 the sign-in page a
// signed-out person is sent to, where no provider is configured: both ways in, one sentence, and the way back.
// 10 erasing a run removes the figures of every version and nothing else, and no failure reads as erased.
// 12 a stored draft (answered by scripts/fixtures/personal-drafts.mjs): its checks are kept only once every one is ticked,
// its file is downloaded with the service's digest, a changed file is refused, and a new visit still offers the file.
// 11 the home view as one overview: report drafts, projects and history beside the runs, each with its own recovery.
// Private report (?view=report): with two versions saved, v1 is picked from the list (no text field for an id),
// previewed, the owner's checks are ticked and the JSON is downloaded; its source ids and figures equal v1. Choosing
// v2 afterwards blocks the download until it is previewed again. The report is never stored: no write is sent.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer as reservePort } from "node:net";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { INPUT_IDS, NOTICE_VERSION, startPersonalOwner } from "./fixtures/personal-owner.mjs";

// The drafts fixture holds its answers to the shared contract, whose TypeScript sources plain Node reads through this hook.
await import("./ts-extension-hook.mjs");
const { draftService } = await import("./fixtures/personal-drafts.mjs");

const evidence = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-personal-workspace";
mkdirSync(evidence, { recursive: true });
const fake = await startPersonalOwner();
const { owner } = fake;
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
// Also when this check stops at an error: a website left on the port would answer the next run with an owner that is gone.
process.once("exit", () => next.kill("SIGTERM"));

const PROXIED = /\/api\/control\//;
const SAVED = /Saved to My workspace/;
const UNAVAILABLE = "Saving to My workspace is not available on this deployment";
const NOTICE = "Synthetic data only. Do not enter real company figures.";
const report = { identity: "simulated (a bearer word injected by this check; no sign-in)", owner: "fake (scripts/fixtures/personal-owner.mjs)", steps: [] };
const errors = [];
let browser;

const ABOUT = ["A private space for the runs you save and the reports you build from them.", "Only you can open it. It has no members, no invitations and no organization."];
const REPORT_SOURCE = "A private report is built here from a run you saved.";
const NOT_CHECKED = "My workspace could not be checked";
/** The heading and the tab name of each view. */
const VIEWS = {
  save: ["Save a run to My workspace", "Save a run — My workspace — GeFi"],
  report: ["Reports in My workspace", "Reports — My workspace — GeFi"],
  run: ["A saved run in My workspace", "Saved run — My workspace — GeFi"],
  runs: ["My workspace", "My workspace — GeFi"],
};
const CALCULATOR = "/explore/models/cash-flow-runway#try";

/** A new browser context is a new session: its own tab storage and no memory of an earlier one. */
async function session(person, width = 1440) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  if (person) await context.route(PROXIED, (route) => route.continue({ headers: { ...route.request().headers(), authorization: `Bearer ${person}` } }));
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(`${person ?? "signed out"} ${width}: ${error.message}`));
  return { context, page };
}
const fits = async (page, step) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${step} overflows sideways at ${page.viewportSize().width}px`);
const text = (page) => page.locator("main").innerText();
const hasFocus = (target) => target.evaluate((node) => node === document.activeElement);
/** What every state of a view has in common: its one heading, its tab name, what the space is, who can open it, the notice and the ways on. */
async function checkFrame(page, view) {
  const [heading, title] = VIEWS[view];
  const at = `${view} at ${new URL(page.url()).search || "/"} (${await page.getByTestId("personal-workspace").getAttribute("data-access")})`;
  assert.equal(await page.getByRole("heading", { level: 1 }).innerText(), heading, at);
  await page.waitForFunction((expected) => document.title === expected, title);
  assert.deepEqual((await page.getByTestId("personal-about").innerText()).split(/\n+/), ABOUT, at);
  assert.equal(await page.getByTestId("personal-notice").innerText(), NOTICE, at);
  // While a calculation waits in the tab, the way back names it, so the calculator shows it again. Another account does not see its card.
  const waiting = page.getByTestId("personal-draft"), changed = (await page.getByTestId("personal-workspace").getAttribute("data-access")) === "changed";
  const id = await waiting.count() ? (await waiting.textContent()).match(/LOCAL-RUN-[0-9a-f-]{36}/)[0]
    : changed && view === "save" ? await page.evaluate(() => JSON.parse(sessionStorage.getItem("gefi.personal.pending-run") ?? "null")?.localRunId) : null;
  const back = id ? CALCULATOR.replace("#", `?result=${id}#`) : CALCULATOR;
  for (const href of [back, "/explore/models"]) assert.ok(await page.locator(`main a[href="${href}"]:visible`).count() >= 1, `${at}: a link to ${href}`);
}
/** The three figures of the 4% calculation, each on one line: "−" left at the end of a line would make a shortfall read as a surplus. */
async function wholeFigures(page) {
  const lines = await page.getByTestId("personal-draft").locator("p b").evaluateAll((nodes) => nodes.map((node) => [node.textContent, node.getClientRects().length]));
  assert.deepEqual(lines, [["22 months", 1], ["Nov 2028", 1], ["−$324,280", 1]], `whole figures at ${page.viewportSize().width}`);
}
/** Every control in the page is at least 44 px high; a link inside a sentence is exempt. */
async function tall(page, step) {
  for (const target of await page.locator("main a:visible, main button:visible, main input[type=text]:visible").all()) {
    const box = await target.boundingBox();
    if (box && box.height > 0) assert.ok(box.height >= 44 || (await target.evaluate((node) => getComputedStyle(node).display === "inline")), `${step} at ${page.viewportSize().width}: a control is ${box.height}px high`);
  }
}
const posts = () => owner.state.requests.filter((r) => r.method === "POST" && r.path === "/v1/personal/runs").length;
const rowsOf = (subject) => owner.state.people.get(subject)?.rows ?? [];

/** The calculator, signed in or not: type a growth rate, calculate, and choose Save to My workspace. */
async function calculateAndChooseSave(page, growth, expected) {
  await page.goto(`${base}/explore/models/cash-flow-runway#try`);
  await page.getByRole("textbox", { name: "Monthly revenue growth (%)", exact: true }).fill(growth);
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  await page.locator("#try-status").getByText("In this tab · unsaved").waitFor();
  assert.match(await page.locator(".card.dark").innerText(), expected);
  const card = page.getByTestId("local-run");
  const words = await card.innerText();
  assert.match(await page.locator(".card.dark").innerText(), /In this tab · unsaved/);
  assert.match(words, /This run was calculated here from the inputs you typed\. It was not sent anywhere\./);
  assert.match(await page.getByTestId("try-result-id").textContent(), /^LOCAL-RUN-[0-9a-f-]{36}$/);
  assert.match(words, /would copy the six inputs and the name of this example \(example-runway-1\) to My workspace, which only you can open/);
  assert.ok(words.includes(NOTICE));
  assert.equal(await card.getByRole("link", { name: "I want to keep work like this" }).getAttribute("href"), "/contact?topic=access");
  await fits(page, "calculator card");
  await card.getByRole("link", { name: "Save to My workspace" }).click();
  await page.waitForURL(`${base}/workspace/personal?step=save`);
  // No figure travels in the address.
  // Only the path and query are read: the host is 127.0.0.1 with a port, which is not a figure of the run.
  const address = new URL(page.url());
  assert.equal(address.pathname + address.search + address.hash, "/workspace/personal?step=save");
  const draft = page.getByTestId("personal-draft");
  await draft.waitFor();
  return draft;
}

try {
  let ready = false;
  for (let i = 0; i < 150 && next.exitCode === null && !ready; i++) {
    ready = await fetch(`${base}/workspace/personal`).then((r) => r.ok, () => false);
    if (!ready) await wait(100);
  }
  assert.ok(ready, log);
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

  // 1. Signed out: calculate 4%, choose Save, see the signed-out state. The draft is kept; nothing reads as saved.
  {
    const { context, page } = await session(null);
    const draft = await calculateAndChooseSave(page, "4", /22 months/);
    await page.getByTestId("personal-signed-out").waitFor();
    const words = await text(page);
    assert.match(await draft.innerText(), /4% a month/);
    assert.match(await draft.innerText(), /22 months[\s\S]*Nov 2028[\s\S]*−\$324,280/);
    assert.equal(await page.getByTestId("personal-save-state").innerText(), "In this tab · unsaved");
    assert.match(words, /You are signed out/);
    assert.match(words, /Your calculation is still in this tab/);
    assert.ok(words.includes(NOTICE));
    assert.doesNotMatch(words, SAVED);
    assert.equal(await page.getByRole("link", { name: "Sign in", exact: true }).getAttribute("href"), "/sign-in?next=%2Fworkspace%2Fpersonal%3Fstep%3Dsave");
    assert.equal(await page.getByRole("heading", { level: 1 }).count(), 1);
    await checkFrame(page, "save");
    await wholeFigures(page);
    // Arriving by a link puts focus on the heading that names the view. What to do comes before the figures.
    assert.ok(await hasFocus(page.getByRole("heading", { level: 1 })), "focus is on the heading of the save step");
    assert.ok((await page.getByTestId("personal-signed-out").boundingBox()).y < (await draft.boundingBox()).y, "the signed-out panel is above the calculation");
    // A reload keeps the draft in the tab. A full page load moves no focus, so the first Tab reaches the skip link.
    await page.reload();
    await page.getByTestId("personal-signed-out").waitFor();
    assert.match(await page.getByTestId("personal-draft").innerText(), /4% a month/);
    assert.equal(await page.evaluate(() => document.activeElement === document.body), true, "a page load moves no focus");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent.trim()), "Skip to workspace content");
    // The home view, signed out: nothing private, no list. It does not say that nothing has been saved: it cannot know.
    await page.goto(`${base}/workspace/personal`);
    await page.getByTestId("personal-signed-out").waitFor();
    assert.equal(await page.getByTestId("personal-runs").count(), 0);
    await checkFrame(page, "runs");
    assert.equal(await page.getByRole("link", { name: "Sign in", exact: true }).getAttribute("href"), "/sign-in?next=%2Fworkspace%2Fpersonal");
    assert.doesNotMatch(await text(page), /Nothing has been saved/);
    // Signed out is not a dead end: the page names the two ways to keep a result without an account.
    assert.match(await page.getByTestId("personal-signed-out").innerText(), /works without an account:\s+choose Download result \(JSON\) or Keep in this browser there/);
    await page.screenshot({ path: join(evidence, "signed-out-1440.png"), fullPage: true });
    // A person who came for a report is told what it is made from. A named run is not repeated.
    await page.goto(`${base}/workspace/personal?view=report`);
    await page.getByTestId("personal-signed-out").waitFor();
    await checkFrame(page, "report");
    assert.ok((await page.getByTestId("personal-signed-out").innerText()).includes(REPORT_SOURCE));
    await page.goto(`${base}/workspace/personal?run=RUN-0001&v=1`);
    await page.getByTestId("personal-signed-out").waitFor();
    await checkFrame(page, "run");
    assert.doesNotMatch(await text(page), /RUN-0001/);
    assert.equal(posts(), 0);
    report.steps.push("1 signed out: 22 months calculated, Save chosen, signed-out state, draft kept, no saved label; each view named, focus on its heading by link only");
    await context.close();
  }

  // 2. With the simulated identity: first visit, create, consent by keyboard, save, RUN-0001 v1.
  {
    const { context, page } = await session("person-a");
    await calculateAndChooseSave(page, "4", /22 months/);
    const first = page.getByTestId("personal-first-visit");
    await first.waitFor();
    assert.match(await first.innerText(), /My workspace \(Only you\)/);
    assert.ok((await first.innerText()).includes(NOTICE));
    assert.equal(await first.getByRole("link", { name: "Open organization access" }).getAttribute("href"), "/workspace/access");
    assert.equal(owner.state.people.size, 0, "nothing is made before Create");
    await checkFrame(page, "save");
    await first.getByRole("button", { name: "Create My workspace" }).click();
    const form = page.getByTestId("personal-consent");
    await form.waitFor();
    assert.ok(await hasFocus(page.getByRole("heading", { level: 1 })), "the Create button went away with focus, so the heading has it");
    assert.equal(await page.getByTestId("personal-scope").innerText(), "My workspace · Only you · synthetic data only");
    const review = await form.innerText();
    assert.match(review, /Destination\s+My workspace · Only you/);
    assert.match(review, /Version to be created\s+A new run, version 1/);
    assert.ok(review.indexOf(NOTICE) >= 0 && review.indexOf(NOTICE) < review.indexOf("Copy these six inputs to My workspace"), "the notice sits above the consent tick");
    // Without the tick nothing is sent.
    const save = form.getByRole("button", { name: "Save to My workspace" });
    await save.click();
    assert.match(await page.getByTestId("personal-save-problem").innerText(), /Not saved\. Tick the box/);
    assert.equal(posts(), 0);
    // Keyboard: Space ticks, Tab reaches Save, Enter saves.
    const tick = form.getByRole("checkbox", { name: /Copy these six inputs to My workspace/ });
    assert.ok(await tick.evaluate((node) => node === document.activeElement), "focus moved to the consent tick");
    await page.keyboard.press("Space");
    assert.equal(await tick.isChecked(), true);
    await page.keyboard.press("Tab");
    assert.ok(await save.evaluate((node) => node === document.activeElement), "Tab reaches Save");
    await page.keyboard.press("Enter");
    const saved = page.getByTestId("personal-saved");
    await saved.waitFor();
    assert.equal(await saved.getByRole("heading").innerText(), "Saved to My workspace · RUN-0001 v1");
    assert.ok(await saved.getByRole("heading").evaluate((node) => node === document.activeElement), "focus moved to the saved heading");
    assert.match(await saved.innerText(), /Server time of the save: 25 Dec 2026, \d\d:\d\d UTC/);
    assert.equal(await page.getByTestId("personal-saved-compare").innerText(), "The service calculated the same result as this tab.");
    assert.match(await saved.innerText(), /RUN-0001 v1 · saved\s+22 months\s+Nov 2028\s+−\$324,280/);
    assert.equal(await page.getByTestId("personal-save-state").innerText(), "Saved to My workspace · RUN-0001 v1");
    assert.equal(posts(), 1);
    assert.equal(rowsOf("simulated-subject-a").length, 1);
    assert.equal(await page.evaluate(() => sessionStorage.getItem("gefi.personal.pending-run")), null, "the saved draft no longer waits in the tab");
    await fits(page, "saved");
    await page.screenshot({ path: join(evidence, "saved-1440.png"), fullPage: true });
    // The browser's Back after a save: the calculator does not show the saved result as an unsaved one.
    await page.goBack();
    await page.getByTestId("try-lost").getByText("If you saved it, it is in My workspace.").waitFor();
    assert.equal(await page.getByTestId("try-returned").count(), 0);
    report.steps.push("2 simulated identity A: workspace created, consent by keyboard, RUN-0001 v1 saved once");
    await context.close();
  }

  // 3. A new browser context: the run is listed and reopens with the same figures.
  // 4. Growth 5% makes v2; v1 still shows its own figures.
  {
    const { context, page } = await session("person-a");
    await page.goto(`${base}/workspace/personal`);
    const list = page.getByTestId("personal-runs");
    await list.getByRole("link", { name: /RUN-0001/ }).waitFor();
    await checkFrame(page, "runs");
    assert.match(await list.innerText(), /RUN-0001[^\t]{0,40}\s+v1\s+25 Dec 2026, \d\d:\d\d UTC\s+22 months\s+−\$324,280/);
    assert.equal(await list.getByRole("textbox").count(), 0, "a run is chosen from the list, never typed");
    await list.getByRole("link", { name: /RUN-0001/ }).click();
    await page.waitForURL(`${base}/workspace/personal?run=RUN-0001&v=1`);
    const figures = page.getByTestId("personal-run-figures");
    await figures.waitFor();
    await checkFrame(page, "run");
    assert.ok(await hasFocus(page.getByRole("heading", { level: 1 })), "a run opened from the list puts focus on the heading");
    assert.match(await figures.innerText(), /Runway\s+22 months\s+First month below zero\s+Nov 2028\s+Cash, end of Dec 2028\s+−\$324,280/);
    assert.match(await page.getByTestId("personal-reproduced").innerText(), /got the stored result/);
    assert.equal(await page.getByTestId("personal-chart-differs").count(), 0);
    const labels = await page.getByTestId("personal-labels").innerText();
    for (const label of ["Data origin", "Synthetic", "Computation", "example-runway-1 · recalculated by the server", "Verification", "Not reviewed", "Financial environment", "Example only"]) assert.ok(labels.includes(label), label);
    await page.getByTestId("personal-chart").getByText("Exact values").click();
    assert.match(await page.getByTestId("personal-chart").innerText(), /Oct 2028\s+\$49,902\s+Nov 2028\s+−\$140,842/);
    assert.equal(await page.getByTestId("personal-difference").count(), 0, "v1 has no earlier version");
    report.steps.push("3 new session: RUN-0001 v1 listed and reopened with 22 months, Nov 2028, −$324,280");

    const change = page.getByTestId("personal-change");
    // The page says what number it reads before anything is saved: a period is a decimal point, not a separator of thousands.
    const cash = change.getByLabel("Opening cash (USD)"), typed = await cash.inputValue(), readAs = page.getByTestId("personal-change-A-01-reading");
    for (const [text, said] of [["540.000", "Read as $540."], ["540,000", "Read as $540,000."], ["540.5", "Read as $540.5."], ["five", "Not read as a number yet."]]) {
      await cash.fill(text); assert.equal(await readAs.innerText(), said, text);
    }
    await cash.fill(typed);
    await change.getByLabel("Revenue growth (% a month)").fill("5");
    await change.getByRole("button", { name: "Save as v2" }).click();
    assert.match(await page.getByTestId("personal-change-problem").innerText(), /Not saved\. Tick the box/);
    assert.equal(posts(), 1);
    await change.getByRole("checkbox", { name: /as RUN-0001 v2/ }).check();
    await change.getByRole("button", { name: "Save as v2" }).click();
    await page.waitForURL(`${base}/workspace/personal?run=RUN-0001&v=2`);
    await page.getByTestId("personal-version-saved").waitFor();
    assert.match(await page.getByTestId("personal-version-saved").innerText(), /Saved to My workspace · RUN-0001 v2[\s\S]*RUN-0001 v1 was not changed/);
    assert.match(await page.getByTestId("personal-run-figures").innerText(), /Runway\s+24\+ months\s+First month below zero\s+None in the 24 months\s+Cash, end of Dec 2028\s+\$378,073/);
    assert.match(await page.getByTestId("personal-difference").innerText(), /Revenue growth\s+4% a month\s+5% a month[\s\S]*Cash, end of Dec 2028\s+−\$324,280\s+\$378,073/);
    assert.equal(posts(), 2);
    await fits(page, "v2");
    await page.screenshot({ path: join(evidence, "v2-1440.png"), fullPage: true });
    // Unchanged inputs make no version.
    const again = page.getByTestId("personal-change");
    await again.getByRole("checkbox").check();
    await again.getByRole("button", { name: "Save as v3" }).click();
    assert.match(await page.getByTestId("personal-change-problem").innerText(), /Not saved\. These inputs equal RUN-0001 v2/);
    assert.equal(posts(), 2);
    // v1 stays openable and unchanged, and cannot be built on.
    await page.getByRole("navigation", { name: "Versions of RUN-0001" }).getByRole("link", { name: /^v1/ }).click();
    await page.waitForURL(`${base}/workspace/personal?run=RUN-0001&v=1`);
    await page.getByRole("heading", { name: "RUN-0001 · version 1" }).waitFor();
    assert.match(await page.getByTestId("personal-run-figures").innerText(), /22 months[\s\S]*Nov 2028[\s\S]*−\$324,280/);
    assert.equal(await page.getByTestId("personal-change").count(), 0);
    assert.match(await text(page), /A new version is always made from the latest one/);
    const [v1, v2] = rowsOf("simulated-subject-a");
    assert.deepEqual([v1.version, v1.inputs["A-03"], v2.version, v2.inputs["A-03"]], [1, 0.04, 2, 0.05], "v1 was not rewritten");
    // The list shows the latest version.
    await page.getByRole("link", { name: "All saved runs" }).first().click();
    await page.waitForURL(`${base}/workspace/personal`);
    await page.getByTestId("personal-runs").getByText("RUN-0001").first().waitFor();
    assert.match(await page.getByTestId("personal-runs").innerText(), /RUN-0001[^\t]{0,40}\s+v2\s[\s\S]*24\+ months\s+\$378,073/);
    report.steps.push("4 v2 at 5%: 24+ months and $378,073; v1 still −$324,280 and unchanged in the owner");

    // A 401 after records were shown: the page clears them and says signed out.
    await context.unroute(PROXIED);
    await page.getByTestId("personal-runs").getByRole("link", { name: /RUN-0001/ }).click();
    await page.getByTestId("personal-signed-out").waitFor();
    assert.doesNotMatch(await text(page), /378,073|324,280|RUN-0001 ·/);
    report.steps.push("401 after reading: saved figures cleared, signed-out state");
    await context.close();
  }

  // Private report: a saved version is picked from the list, previewed, checked by the owner and downloaded as a
  // file. No report is stored, so this whole block sends no write.
  {
    const { context, page } = await session("person-a");
    const writesBefore = owner.state.requests.filter((r) => r.method !== "GET").length;
    const [v1, v2] = rowsOf("simulated-subject-a");
    const downloads = [];
    page.on("download", (download) => downloads.push(download));
    await page.goto(`${base}/workspace/personal`);
    await page.getByTestId("personal-runs").getByRole("link", { name: "Make a private report" }).click();
    await page.waitForURL(`${base}/workspace/personal?view=report`);
    await page.getByTestId("personal-report").waitFor();
    assert.equal(await page.getByTestId("personal-report-not-stored").innerText(),
      "This report is not stored on the server. It is rebuilt in this browser from the saved run each time, and it leaves this page only as a file you download or a page you print.");
    assert.equal(await page.getByTestId("personal-report-state").innerText(), "private draft · not stored");
    assert.equal(await page.locator("main").getByRole("textbox").count(), 0, "the report page has no text field for an id");
    assert.equal(await page.locator("main input:not([type=radio]):not([type=checkbox]), main textarea, main select").count(), 0);
    assert.equal(await page.getByRole("heading", { level: 1 }).count(), 1);
    await checkFrame(page, "report");
    // Nothing is preselected without an address, and nothing can be downloaded before the review step.
    const runs = page.getByTestId("personal-report-runs");
    assert.equal(await runs.getByRole("radio", { checked: true }).count(), 0);
    const download = page.getByTestId("personal-report-download");
    const note = page.getByTestId("personal-report-note");
    assert.equal(await download.getAttribute("aria-disabled"), "true");
    await download.dispatchEvent("click"); // aria-disabled keeps the button focusable so it can say why; Playwright would wait for it to be enabled
    assert.match(await note.innerText(), /^Not downloaded\. Preview the report first/);
    // Audience: only you. A project audience is shown, cannot be chosen, and says why.
    const audience = page.getByTestId("personal-report-audience");
    assert.equal(await audience.getByRole("radio", { name: /Only you/ }).isChecked(), true);
    assert.equal(await audience.getByRole("radio", { name: /A project audience/ }).isDisabled(), true);
    assert.ok((await audience.innerText()).includes("Sharing with a project needs a stored report and an independent reviewer. That is not available yet."));

    // Pick RUN-0001, then v1, from the lists.
    await runs.getByRole("radio", { name: /RUN-0001/ }).check();
    const versions = page.getByTestId("personal-report-versions");
    await versions.waitFor();
    assert.equal(await versions.getByRole("radio").count(), 2);
    assert.equal(await versions.getByRole("radio", { checked: true }).count(), 0);
    await versions.getByRole("radio", { name: /^v1 ·/ }).check();
    await page.getByTestId("personal-report-preview-button").click();
    const preview = page.getByTestId("personal-report-preview");
    await preview.waitFor();
    assert.ok(await preview.getByRole("heading", { name: "4. Review before export" }).evaluate((node) => node === document.activeElement), "focus moved to the review step");
    assert.equal(await page.getByTestId("personal-report-title").innerText(), "Private report · runway example · RUN-0001 v1");
    // Every figure sits beside the record it came from.
    const figures = await page.getByTestId("personal-report-figures").innerText();
    assert.match(figures, /Runway\s+22 months\s+22 \(full months\)\s+RUN-0001 v1 · summary\.runwayMonths/);
    assert.match(figures, /First month below zero\s+Nov 2028\s+Nov 2028 \(month\)\s+RUN-0001 v1 · summary\.firstNegativeLabel/);
    assert.match(figures, /Cash, end of Dec 2028\s+−\$324,280\s+-324\d+\.\d+ \(USD\)\s+RUN-0001 v1 · summary\.closingCash/);
    assert.match(await page.getByTestId("personal-report-inputs").innerText(), /Revenue growth\s+4% a month\s+0\.04\s+RUN-0001 v1 · inputs\.A-03/);
    const source = await page.getByTestId("personal-report-source").innerText();
    for (const part of ["RUN-0001 v1", v1.recordId, v1.inputDigest, v1.resultDigest, "pilot-notice-1", "synthetic"]) assert.ok(source.includes(part), part);
    const labels = await page.getByTestId("personal-report-labels").innerText();
    for (const label of ["Data origin", "Synthetic", "Computation", "example-runway-1 · recalculated by the server", "Verification", "Unreviewed", "Financial environment", "Example only"]) assert.ok(labels.includes(label), label);
    const previewWords = await preview.innerText();
    for (const word of ["private draft", "unreviewed (self-checked by the owner)", "Audience: Only you", "Sharing: unavailable", NOTICE]) assert.ok(previewWords.includes(word), word);
    assert.equal(await page.getByTestId("personal-report-omitted").count(), 0);
    // The checks are the owner's own; until every one is ticked nothing is downloaded.
    await download.dispatchEvent("click"); // aria-disabled keeps the button focusable so it can say why; Playwright would wait for it to be enabled
    assert.match(await note.innerText(), /^Not downloaded\. Tick every check in the review step first\. 4 of 4 are not ticked/);
    const checks = page.getByTestId("personal-report-checks").getByRole("checkbox");
    assert.equal(await checks.count(), 4);
    // Keyboard: Space ticks the first check.
    await checks.first().focus();
    await page.keyboard.press("Space");
    assert.equal(await checks.first().isChecked(), true);
    for (const box of await checks.all()) await box.check();
    assert.equal(downloads.length, 0);
    assert.equal(await download.getAttribute("aria-disabled"), "false");
    const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
    assert.equal(file.suggestedFilename(), "gefi-private-report-RUN-0001-v1.json");
    assert.match(await note.innerText(), /^Download started: gefi-private-report-RUN-0001-v1\.json\. The file was made in this browser\. Nothing was sent to the service and no report is stored there\./);
    const made = JSON.parse(readFileSync(await file.path(), "utf8"));
    assert.deepEqual([made.reportKind, made.state, made.review, made.sharingAuthorization, made.audience, made.dataClass, made.noticeVersion],
      ["private report", "private draft", "unreviewed (self-checked by the owner)", "unavailable", "Only you", "synthetic", "pilot-notice-1"]);
    assert.deepEqual([made.source.displayId, made.source.version, made.source.recordId, made.source.inputDigest, made.source.resultDigest],
      ["RUN-0001", 1, v1.recordId, v1.inputDigest, v1.resultDigest], "the file's source is v1");
    assert.deepEqual(made.figures.map((figure) => figure.exact), [v1.summary.runwayMonths, v1.summary.firstNegativeLabel, v1.summary.closingCash], "the file's figures are v1's");
    assert.deepEqual(made.figures.map((figure) => figure.text), ["22 months", "Nov 2028", "−$324,280"]);
    assert.deepEqual(Object.fromEntries(made.inputs.map((row) => [row.id, row.exact])), { ...v1.inputs });
    assert.deepEqual(made.selfChecks.map((check) => check.ticked), [true, true, true, true]);
    assert.doesNotMatch(JSON.stringify(made), /approved|reviewed by/i);
    writeFileSync(join(evidence, "private-report-RUN-0001-v1.json"), JSON.stringify(made, null, 2));
    await fits(page, "report preview");
    await page.screenshot({ path: join(evidence, "report-1440.png"), fullPage: true });

    // Choosing v2 after the preview makes it stale: the v1 preview is taken away and the download is blocked.
    await versions.getByRole("radio", { name: /^v2 ·/ }).check();
    await page.getByTestId("personal-report-stale").waitFor();
    assert.equal(await preview.count(), 0);
    assert.equal(await download.getAttribute("aria-disabled"), "true");
    await download.dispatchEvent("click"); // aria-disabled keeps the button focusable so it can say why; Playwright would wait for it to be enabled
    assert.match(await note.innerText(), /^Not downloaded\. The choices above changed after this preview was made/);
    await page.getByTestId("personal-report-print").dispatchEvent("click");
    assert.match(await note.innerText(), /^Not printed\. The choices above changed after this preview was made/);
    assert.equal(downloads.length, 1, "nothing was downloaded from the stale preview");
    // Choosing v1 again does not bring the old preview back: only a new preview opens the download.
    await versions.getByRole("radio", { name: /^v1 ·/ }).check();
    await page.getByTestId("personal-report-stale").waitFor();
    assert.equal(await preview.count(), 0);
    assert.equal(await download.getAttribute("aria-disabled"), "true");
    await versions.getByRole("radio", { name: /^v2 ·/ }).check();
    // Previewed again, with the change from v1 and the monthly table: the checks start unticked.
    const contents = page.getByTestId("personal-report-contents");
    await contents.getByRole("checkbox", { name: /What changed from the version before/ }).check();
    await contents.getByRole("checkbox", { name: /Month-end cash, 24 months/ }).check();
    await page.getByTestId("personal-report-preview-button").click();
    await page.getByTestId("personal-report-preview").getByText("Private report · runway example · RUN-0001 v2").waitFor();
    assert.equal(await page.getByTestId("personal-report-stale").count(), 0);
    assert.match(await page.getByTestId("personal-report-figures").innerText(), /Runway\s+24\+ months\s+none \(full months\)[\s\S]*Cash, end of Dec 2028\s+\$378,073/);
    assert.match(await page.getByTestId("personal-report-difference").innerText(), /Revenue growth\s+4% a month\s+5% a month[\s\S]*Cash, end of Dec 2028\s+−\$324,280\s+\$378,073/);
    assert.equal(await page.getByTestId("personal-report-monthly").getByRole("row").count(), 25);
    assert.equal(await page.getByTestId("personal-report-omitted").count(), 0);
    assert.equal(await page.getByTestId("personal-report-checks").getByRole("checkbox", { checked: true }).count(), 0, "a new preview needs its own checks");
    assert.equal(await download.getAttribute("aria-disabled"), "true");
    for (const box of await page.getByTestId("personal-report-checks").getByRole("checkbox").all()) await box.check();
    const [second] = await Promise.all([page.waitForEvent("download"), download.click()]);
    assert.equal(second.suggestedFilename(), "gefi-private-report-RUN-0001-v2.json");
    const later = JSON.parse(readFileSync(await second.path(), "utf8"));
    assert.deepEqual([later.source.version, later.source.recordId, later.figures[2].exact, later.difference.fromRecordId], [2, v2.recordId, v2.summary.closingCash, v1.recordId]);
    assert.deepEqual(later.contents, ["answer", "inputs", "monthly", "difference", "limits"]);
    // The page never calls the report saved, and nothing was written to the service.
    assert.doesNotMatch(await text(page), SAVED);
    assert.equal(owner.state.requests.filter((r) => r.method !== "GET").length, writesBefore, "the report sent no write");

    // An address only preselects, and only what the list holds.
    await page.goto(`${base}/workspace/personal?run=RUN-0001&v=1`);
    await page.getByRole("link", { name: "Make a private report from v1" }).click();
    await page.waitForURL(`${base}/workspace/personal?view=report&run=RUN-0001&v=1`);
    await page.getByTestId("personal-report-versions").getByRole("radio", { name: /^v1 ·/, checked: true }).waitFor();
    assert.equal(await page.getByTestId("personal-report-preview").count(), 0, "a preselected version is not previewed by itself");
    assert.equal(await page.getByTestId("personal-report-download").getAttribute("aria-disabled"), "true");
    await page.goto(`${base}/workspace/personal?view=report&run=RUN-0777&v=1`);
    await page.getByTestId("personal-report-address").waitFor();
    assert.equal(await page.getByTestId("personal-report-runs").getByRole("radio", { checked: true }).count(), 0);
    assert.equal(await page.getByTestId("personal-report-versions").count(), 0);

    // No sideways overflow at 390 and 320 px with the widest preview open.
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${base}/workspace/personal?view=report&run=RUN-0001&v=2`);
      await page.getByTestId("personal-report-versions").getByRole("radio", { name: /^v2 ·/, checked: true }).waitFor();
      await page.getByTestId("personal-report-contents").getByRole("checkbox", { name: /Month-end cash, 24 months/ }).check();
      await page.getByTestId("personal-report-contents").getByRole("checkbox", { name: /What changed from the version before/ }).check();
      await page.getByTestId("personal-report-preview-button").click();
      await page.getByTestId("personal-report-preview").waitFor();
      await fits(page, "report preview");
      await page.screenshot({ path: join(evidence, `report-${width}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // A 401 while a preview is on screen: the next read clears it.
    await context.unroute(PROXIED);
    await page.getByTestId("personal-report-preview-button").click();
    await page.getByTestId("personal-signed-out").waitFor();
    assert.equal(await page.getByTestId("personal-report").count(), 0);
    assert.doesNotMatch(await text(page), /378,073|324,280|RUN-0001/);
    report.steps.push("private report: v1 picked from the list, previewed, checked and downloaded with v1's ids and figures; v2 blocked until previewed again; no write sent; identity simulated");
    await context.close();
  }

  // 5. A second identity: an empty list, and not-found for the first one's address.
  {
    const { context, page } = await session("person-b");
    await page.goto(`${base}/workspace/personal`);
    await page.getByTestId("personal-first-visit").waitFor();
    await checkFrame(page, "runs");
    await page.goto(`${base}/workspace/personal?view=report`);
    assert.ok((await page.getByTestId("personal-first-visit").innerText()).includes(REPORT_SOURCE));
    // No room for one more workspace: a standing answer. Nothing says that it may change back, and no "Check again" leads round to Create.
    const room = owner.state.workspaceLimit;
    owner.state.workspaceLimit = owner.state.people.size;
    await page.goto(`${base}/workspace/personal`);
    await page.getByTestId("personal-first-visit").getByRole("button", { name: "Create My workspace" }).click();
    const full = page.getByTestId("personal-unavailable");
    await full.waitFor();
    assert.equal(await full.getByRole("heading").innerText(), UNAVAILABLE);
    assert.equal(await page.getByTestId("personal-unavailable-reason").innerText(), "This deployment has reached its limit of personal workspaces and is not creating more.");
    assert.doesNotMatch(await full.innerText(), /offered earlier|change back/);
    assert.equal(await page.getByRole("button", { name: "Check again" }).count(), 0, "asking again cannot help");
    assert.ok(await hasFocus(full.getByRole("heading")), "the Create button went away with focus, so the refusal has it");
    owner.state.workspaceLimit = room;
    await page.goto(`${base}/workspace/personal`);
    const firstVisit = page.getByTestId("personal-first-visit"), createButton = firstVisit.getByRole("button", { name: "Create My workspace" });
    await createButton.waitFor();
    // The store fails once: nothing is called created, the page keeps its button, and choosing it again works.
    const people = owner.state.people.size;
    owner.setMode("store_failed");
    await createButton.click();
    await firstVisit.getByRole("alert").filter({ hasText: "My workspace was not created: the workspace service could not store it just now. You can choose Create again." }).waitFor();
    assert.equal(owner.state.people.size, people);
    owner.setMode("on");
    await createButton.click();
    await page.getByTestId("personal-runs-empty").waitFor();
    assert.equal(await page.getByTestId("personal-runs").getByRole("link", { name: /RUN-/ }).count(), 0);
    for (const address of ["/workspace/personal?run=RUN-0001&v=1", "/workspace/personal?run=RUN-0001&v=2", "/workspace/personal?run=RUN-0777&v=1", "/workspace/personal?run=someone&v=1"]) {
      await page.goto(base + address);
      await page.getByTestId("personal-run-missing").waitFor();
      assert.match(await text(page), /This run is not in your workspace/);
      assert.doesNotMatch(await text(page), /378,073|324,280|months/, address);
    }
    // The report view names nothing of the first identity's either.
    await page.goto(`${base}/workspace/personal?view=report&run=RUN-0001&v=1`);
    await page.getByTestId("personal-report-empty").waitFor();
    assert.doesNotMatch(await text(page), /378,073|324,280|22 months/);
    assert.equal(await page.getByTestId("personal-report-runs").count(), 0);
    assert.equal(rowsOf("simulated-subject-b").length, 0);
    report.steps.push("5 simulated identity B: a full deployment refuses without a retry; empty list; A's addresses answer as an unknown run");
    await context.close();
  }

  // 6. A deployment that does not offer saving (403, 503, 409): unavailable words, no saved label, calculator works.
  for (const [mode, reason] of [
    ["off", "Personal workspaces are not switched on for this deployment."],
    ["no_store", "This deployment has no durable store for personal workspaces."],
    ["demo", "This deployment runs in demo mode, where nothing private is stored."],
  ]) {
    owner.setMode(mode);
    const before = posts();
    const { context, page } = await session("person-a");
    const draft = await calculateAndChooseSave(page, "4", /22 months/);
    const panel = page.getByTestId("personal-unavailable");
    await panel.waitFor();
    assert.equal(await panel.getByRole("heading").innerText(), UNAVAILABLE);
    assert.equal(await page.getByTestId("personal-unavailable-reason").innerText(), reason);
    assert.match(await panel.innerText(), /Your calculation is still in this tab, unsaved\. Nothing was copied\./);
    assert.match(await draft.innerText(), /4% a month/);
    assert.equal(await page.getByTestId("personal-save-state").innerText(), "In this tab · unsaved");
    assert.doesNotMatch(await text(page), SAVED);
    assert.equal(await page.getByTestId("personal-consent").count(), 0);
    assert.equal(await page.getByTestId("personal-scope").count(), 0);
    await checkFrame(page, "save");
    // A standing answer is not worded as an outage, and asking again is not offered. What still works is named.
    const again = page.getByRole("button", { name: "Check again" });
    assert.equal(await again.count(), 0, `${mode}: asking again cannot help`);
    assert.doesNotMatch(await panel.innerText(), /did not answer|could not be checked/);
    assert.match(await page.getByTestId("personal-what-now").innerText(), /go back to the calculator\. It shows this calculation again\.[\s\S]*Download result \(JSON\)[\s\S]*Keep in this browser[\s\S]*Open in the demo workspace/);
    for (const [name, href] of [["Open the demo workspace", "/home"], ["Browse models", "/explore/models"], ["Request access", "/contact?topic=access"]])
      assert.equal(await panel.getByRole("link", { name, exact: true }).getAttribute("href"), href);
    assert.ok((await panel.boundingBox()).y < (await draft.boundingBox()).y, "the refusal is above the calculation");
    // A person who came for a report is told about reports, not about saving.
    await page.goto(`${base}/workspace/personal?view=report`);
    await panel.waitFor();
    await checkFrame(page, "report");
    assert.equal(await panel.getByRole("heading").innerText(), "Private reports are not available on this deployment");
    assert.equal(await page.getByTestId("personal-unavailable-reason").innerText(), reason);
    assert.ok((await panel.innerText()).includes(`${REPORT_SOURCE} None can be shown until My workspace is available.`));
    assert.match(await page.getByTestId("personal-what-now").innerText(), /^To make a report today, calculate the example and choose Open in the demo workspace\./);
    // The home view and a run address say the same and show no record.
    for (const address of ["/workspace/personal", "/workspace/personal?run=RUN-0001&v=1"]) {
      await page.goto(base + address);
      await page.getByTestId("personal-unavailable").waitFor();
      assert.doesNotMatch(await text(page), /378,073|324,280|Saved to My workspace/, `${mode} ${address}`);
      await checkFrame(page, address.includes("run=") ? "run" : "runs");
      assert.equal(await panel.getByRole("heading").innerText(), UNAVAILABLE);
      assert.equal(await again.count(), 0, `${mode} ${address}`);
    }
    // This view holds no calculation, so its link names none: the calculator offers the one sent to the save step, shows it
    // again when asked, names it in the address, and still works.
    const sent = await page.evaluate(() => JSON.parse(sessionStorage.getItem("gefi.personal.pending-run")).localRunId);
    await page.getByRole("link", { name: "Back to the calculator" }).click();
    await page.getByTestId("try-waiting").getByRole("button", { name: "Show it again" }).click();
    await page.waitForURL(`${base}/explore/models/cash-flow-runway?result=${sent}#try`);
    await page.getByTestId("try-returned").waitFor();
    await page.getByRole("textbox", { name: "Monthly revenue growth (%)", exact: true }).fill("5");
    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    await page.locator("#try-status").getByText("In this tab · unsaved").waitFor();
    assert.match(await page.locator(".card.dark").innerText(), /24\+ months/);
    assert.equal(posts(), before, `${mode}: no save was attempted`);
    await context.close();
  }
  // The save step without a calculation, while saving is refused: only the refusal. "Calculate, then save" would lead back here.
  {
    owner.setMode("off");
    const { context, page } = await session("person-a");
    await page.goto(`${base}/workspace/personal?step=save`);
    await page.getByTestId("personal-unavailable").waitFor();
    assert.equal(await page.getByTestId("personal-no-draft").count(), 0);
    assert.equal(await page.getByRole("link", { name: "Open the runway calculator" }).count(), 0);
    assert.match(await page.getByTestId("personal-unavailable").innerText(), /This page copied nothing\. No saved run is shown\./);
    // Once saving is offered, the same address says what the step needs.
    owner.setMode("on");
    await page.reload();
    await page.getByTestId("personal-no-draft").getByRole("link", { name: "Open the runway calculator" }).waitFor();
    assert.equal(await page.getByTestId("personal-unavailable").count(), 0);
    await context.close();
  }
  report.steps.push("6 fake answering 403, 503 and 409: unavailable words with the reason, no saved label, no retry, reports named on the report view, calculator still works");

  // The switch goes off between the consent form and the save: the page changes state; nothing reads as saved.
  {
    owner.setMode("on");
    const { context, page } = await session("person-a");
    await calculateAndChooseSave(page, "2", /19 months/);
    const form = page.getByTestId("personal-consent");
    await form.waitFor();
    owner.setMode("off");
    const stored = rowsOf("simulated-subject-a").length;
    await form.getByRole("checkbox").check();
    await form.getByRole("button", { name: "Save to My workspace" }).click();
    await page.getByTestId("personal-unavailable").waitFor();
    assert.doesNotMatch(await text(page), SAVED);
    assert.equal(await page.getByTestId("personal-save-state").innerText(), "In this tab · unsaved");
    assert.equal(rowsOf("simulated-subject-a").length, stored);
    // The Save button went away with focus: the heading of the refusal has it, and says why asking again is offered here.
    assert.ok(await hasFocus(page.getByTestId("personal-unavailable").getByRole("heading")), "focus is on the refusal");
    assert.match(await page.getByTestId("personal-unavailable").innerText(), /My workspace was offered earlier in this visit/);
    // "Check again" after the switch is back on returns to the consent form with the same draft.
    owner.setMode("on");
    await page.getByRole("button", { name: "Check again" }).click();
    await page.getByTestId("personal-consent").waitFor();
    assert.equal(await page.getByTestId("personal-checked-again").innerText(), "Checked again. My workspace is open.");
    assert.ok(await hasFocus(page.getByRole("heading", { level: 1 })), "the button went away with focus, so the heading has it");
    assert.match(await page.getByTestId("personal-draft").innerText(), /2% a month/);
    assert.equal(rowsOf("simulated-subject-a").length, stored, "nothing is saved without a new tick and Save");
    await context.close();
  }

  // The answer to a save is lost after the service stored it: no part of the page says that nothing was saved, also when
  // the next answer is a refusal. Sent again, it is the stored record and not a second copy.
  {
    const { context, page } = await session("person-b");
    await calculateAndChooseSave(page, "4", /22 months/);
    const form = page.getByTestId("personal-consent"), state = page.getByTestId("personal-save-state");
    const save = async () => { await form.getByRole("checkbox").check(); await form.getByRole("button", { name: "Save to My workspace" }).click(); };
    const UNSURE = "Your last save was not confirmed, so it may already be there.";
    await form.waitFor();
    assert.equal(rowsOf("simulated-subject-b").length, 0);
    await page.route(/\/v1\/personal\/runs\?/, async (route) => {
      await route.fetch({ headers: { ...route.request().headers(), authorization: "Bearer person-b" } });
      await route.abort();
    }, { times: 1 });
    await save();
    await page.getByTestId("personal-save-problem").getByText("Not confirmed.").waitFor();
    assert.equal(await state.innerText(), "In this tab · save not confirmed");
    assert.equal(rowsOf("simulated-subject-b").length, 1, "the service had stored it");
    await form.getByRole("checkbox").uncheck();
    await form.getByRole("button", { name: "Save to My workspace" }).click();
    await page.getByTestId("personal-save-problem").getByText(`Not confirmed. Tick the box to confirm the copy. ${UNSURE}`).waitFor();
    await page.screenshot({ path: join(evidence, "save-not-confirmed-1440.png"), fullPage: true });
    for (const [refuse, allow, panel] of [
      [() => owner.setMode("off"), () => owner.setMode("on"), "personal-unavailable"],
      [() => context.unroute(PROXIED), null, "personal-signed-out"],
    ]) {
      await refuse();
      await save();
      await page.getByTestId(panel).getByText(UNSURE).waitFor();
      assert.doesNotMatch(await text(page), /Nothing was copied|Nothing has been saved|not been sent/);
      assert.equal(await state.innerText(), "In this tab · save not confirmed");
      await page.screenshot({ path: join(evidence, `save-not-confirmed-${panel.replace("personal-", "")}-1440.png`), fullPage: true });
      if (!allow) break;
      allow();
      await page.getByRole("button", { name: "Check again" }).click();
      await form.waitFor();
    }
    await context.route(PROXIED, (route) => route.continue({ headers: { ...route.request().headers(), authorization: "Bearer person-b" } }));
    await page.reload();
    await form.waitFor();
    await save();
    await page.getByTestId("personal-saved").getByText("This request had already been saved. This is the stored record, not a second copy.").waitFor();
    assert.equal(rowsOf("simulated-subject-b").length, 1, "one record");
    await context.close();
    report.steps.push("6b a lost answer to a save: not confirmed in every state, and one record when it is sent again");
  }

  // 7. No sideways overflow at 390 and 320 px on each view (1440 was checked above).
  for (const width of [390, 320]) {
    const { context, page } = await session("person-a", width);
    await calculateAndChooseSave(page, "4", /22 months/);
    await page.getByTestId("personal-consent").waitFor();
    await fits(page, "save step");
    await page.goto(`${base}/workspace/personal`);
    const listed = page.getByTestId("personal-runs").getByRole("link", { name: /RUN-0001/ });
    await listed.waitFor();
    assert.equal(await listed.evaluate((node) => { const name = document.createRange(); name.selectNodeContents(node.firstChild); return name.getClientRects().length; }), 1, `the run name is in one piece at ${width}`);
    await fits(page, "saved runs");
    // The caption of the chart names the lowest month-end cash of v1, in one piece.
    await page.goto(`${base}/workspace/personal?run=RUN-0001&v=1`);
    const lowest = page.getByTestId("personal-chart").locator("p").getByText("−$324,280", { exact: true });
    await lowest.waitFor();
    assert.equal(await lowest.evaluate((node) => node.getClientRects().length), 1, `the lowest cash is in one piece at ${width}`);
    await page.goto(`${base}/workspace/personal?run=RUN-0001&v=2`);
    await page.getByTestId("personal-difference").waitFor();
    await page.getByTestId("personal-chart").getByText("Exact values").click();
    await fits(page, "run view");
    await tall(page, "run view");
    await page.screenshot({ path: join(evidence, `run-${width}.png`), fullPage: true });
    await context.close();
    const out = await session(null, width);
    await calculateAndChooseSave(out.page, "4", /22 months/);
    await out.page.getByTestId("personal-signed-out").waitFor();
    await fits(out.page, "signed out");
    await tall(out.page, "signed out");
    await wholeFigures(out.page);
    await out.page.screenshot({ path: join(evidence, `signed-out-save-${width}.png`), fullPage: true });
    owner.setMode("off");
    await out.page.reload();
    await out.page.getByTestId("personal-unavailable").waitFor();
    await fits(out.page, "unavailable");
    await tall(out.page, "unavailable");
    await out.page.screenshot({ path: join(evidence, `not-offered-save-${width}.png`), fullPage: true });
    await out.page.goto(`${base}/workspace/personal?view=report`);
    await out.page.getByTestId("personal-unavailable").waitFor();
    await fits(out.page, "report unavailable");
    await tall(out.page, "report unavailable");
    await out.page.screenshot({ path: join(evidence, `not-offered-report-${width}.png`), fullPage: true });
    // The page title has the workspace size at this width.
    assert.equal(await out.page.getByRole("heading", { level: 1 }).evaluate((node) => `${getComputedStyle(node).fontSize} ${getComputedStyle(node).fontWeight}`), "20px 700");
    owner.setMode("on");
    await out.context.close();
  }
  report.steps.push("7 no sideways overflow at 1440, 390 and 320 px; controls at least 44 px high");

  // 8. The service does not answer: its connections are dropped, so the website's own proxy answers 503 for it.
  {
    let silent = true;
    fake.server.on("connection", (socket) => { if (silent) socket.destroy(); });
    fake.server.closeAllConnections();
    const { context, page } = await session("person-a");
    await page.goto(`${base}/workspace/personal`);
    const panel = page.getByTestId("personal-unavailable"), reason = page.getByTestId("personal-unavailable-reason");
    const again = panel.getByRole("button", { name: "Check again" }), said = page.getByTestId("personal-checked-again");
    await panel.waitFor();
    await checkFrame(page, "runs");
    // The title agrees with the reason: nothing says that the deployment does not offer it.
    assert.equal(await panel.getByRole("heading").innerText(), NOT_CHECKED);
    assert.equal(await reason.innerText(), "The workspace service did not answer.");
    assert.doesNotMatch(await text(page), /not available on this deployment/);
    assert.equal(await page.getByRole("heading", { level: 1 }).evaluate((node) => `${getComputedStyle(node).fontSize} ${getComputedStyle(node).fontWeight}`), "24px 700");
    await page.screenshot({ path: join(evidence, "no-answer-1440.png"), fullPage: true });
    // By keyboard: focus stays on the button, and one status line that was there before says each step. Twice, so a repeated answer is said again.
    assert.deepEqual([await said.getAttribute("role"), await said.innerText()], ["status", ""]);
    await said.evaluate((line) => { window.said = []; new MutationObserver(() => window.said.push(line.textContent)).observe(line, { childList: true, characterData: true, subtree: true }); });
    await again.focus();
    const NO_ANSWER = ["Checking again.", "Checked again. The workspace service still did not answer."];
    for (const times of [1, 2]) {
      await page.keyboard.press("Enter");
      await page.waitForFunction((n) => window.said.length >= n, times * 2);
      assert.deepEqual(await page.evaluate(() => window.said), Array(times).fill(NO_ANSWER).flat());
      assert.ok(await hasFocus(again), "focus stays on Check again");
      assert.equal(await again.getAttribute("aria-disabled"), "false");
      assert.equal(await panel.getByRole("heading").innerText(), NOT_CHECKED);
    }
    await page.screenshot({ path: join(evidence, "no-answer-checked-again-1440.png"), fullPage: true });
    // The service answers, and the answer is a standing one: the button goes, and focus is on the heading that says so.
    silent = false;
    owner.setMode("off");
    await page.keyboard.press("Enter");
    await panel.getByRole("heading", { name: UNAVAILABLE }).waitFor();
    assert.equal(await said.innerText(), "Checked again. Personal workspaces are not switched on for this deployment.");
    assert.equal(await again.count(), 0);
    assert.ok(await hasFocus(panel.getByRole("heading")), "focus is on the new answer");
    // The report view asks the same question. When the service opens My workspace, focus is on the heading of the view.
    silent = true;
    fake.server.closeAllConnections();
    owner.setMode("on");
    await page.goto(`${base}/workspace/personal?view=report`);
    await panel.waitFor();
    await checkFrame(page, "report");
    assert.equal(await panel.getByRole("heading").innerText(), NOT_CHECKED);
    assert.ok((await panel.innerText()).includes(REPORT_SOURCE));
    silent = false;
    await again.press("Enter");
    await page.getByTestId("personal-report").waitFor();
    assert.equal(await said.innerText(), "Checked again. My workspace is open.");
    assert.ok(await hasFocus(page.getByRole("heading", { level: 1 })), "focus is on the heading of the view");
    // What it said belongs to that view only.
    await page.getByRole("link", { name: "All saved runs" }).first().click();
    await page.getByTestId("personal-runs").waitFor();
    assert.equal(await said.innerText(), "");
    await context.close();
    report.steps.push("8 no answer: title and reason agree, Check again keeps focus and announces each step; a standing answer takes the button away");
  }

  // 9. The sign-in page a signed-out person is sent to. This server has no provider, so nothing offers one.
  for (const width of [1440, 390, 320]) {
    const { context, page } = await session(null, width);
    await calculateAndChooseSave(page, "4", /22 months/);
    await page.getByTestId("personal-signed-out").getByRole("link", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${base}/sign-in?next=%2Fworkspace%2Fpersonal%3Fstep%3Dsave`);
    await page.getByRole("heading", { level: 1, name: "Sign in to GeFi" }).waitFor();
    assert.deepEqual(await page.getByRole("heading").allInnerTexts().then((all) => all.slice(0, 3)), ["Sign in to GeFi", "My workspace · Only you", "Your organization’s projects"]);
    const words = await text(page);
    assert.equal(words.split("Sign-in is temporarily unavailable. Try the sample or request access.").length, 2);
    assert.equal(words.match(/unavailable/gi).length, 1);
    for (const part of ["Your saved runs and the reports you build from them, where this site offers it", "Only you", "Synthetic figures only for now", "No sign-in service is connected to this site today."]) assert.ok(words.includes(part), part);
    assert.equal(await page.locator('main a[href*="/api/auth/"], main form').count(), 0, "no sign-in is offered that cannot work");
    for (const [name, href] of [["Try the sample", "/explore/models/cash-flow-runway"], ["Request access", "/contact?topic=access"], ["Open organization access", "/workspace/access"]])
      assert.equal(await page.locator("main").getByRole("link", { name, exact: true }).getAttribute("href"), href);
    // The two ways in have equal rank: the same heading level and size, side by side on a wide screen, one under the other on a phone.
    const cards = await page.locator("main li.card").evaluateAll((nodes) => nodes.map((node) => { const { x, y, width: w } = node.getBoundingClientRect(); return { x, y, w, title: getComputedStyle(node.querySelector("h2")).fontSize }; }));
    assert.equal(cards.length, 2);
    assert.deepEqual([cards[0].w, cards[0].title], [cards[1].w, cards[1].title]);
    assert.equal(cards[0].y === cards[1].y, width === 1440, `${width}: side by side only on a wide screen`);
    await fits(page, "sign-in");
    await tall(page, "sign-in");
    await page.screenshot({ path: join(evidence, `sign-in-${width}.png`), fullPage: true });
    // The way back leads to the calculation, which still waits in the tab.
    await page.getByRole("link", { name: "Back to your calculation" }).click();
    await page.waitForURL(`${base}/workspace/personal?step=save`);
    assert.match(await page.getByTestId("personal-draft").innerText(), /4% a month/);
    await context.close();
  }
  report.steps.push("9 sign-in page without a provider: both ways in as equal cards, one sentence, 44 px links, back to the calculation; 1440, 390 and 320 px");

  // 9b. One browser, two accounts. Person A's page stays open while person B signs in from another tab, and both have a
  // RUN-0001. Nothing A's page sends reaches B's records, and the page stops showing A's as soon as it finds out.
  {
    let who;
    const { context, page } = await session(null);
    await context.route(PROXIED, (route) => route.continue({ headers: { ...route.request().headers(), ...(who ? { authorization: `Bearer ${who}` } : {}) } }));
    const records = () => ["a", "b"].map((id) => JSON.stringify(rowsOf(`simulated-subject-${id}`))), before = records();
    const other = page.getByTestId("personal-other-account"), run = page.getByTestId("personal-run"), step = page.getByTestId("personal-erase");
    const FIGURES = /[$][\d,]+|\d+\+? months|RUN-0001 v/;
    const openAsA = async (query = "run=RUN-0001&v=2") => {
      who = "person-a";
      await page.goto(`${base}/workspace/personal?${query}`);
      await (query.includes("report") ? page.locator('[data-testid="personal-report-preview-button"][aria-disabled="false"]') : run).waitFor();
      await page.waitForLoadState("networkidle");
    };
    /** What the browser reports when a person comes back to this tab. */
    const comeBack = () => page.evaluate(() => void document.dispatchEvent(new Event("visibilitychange")));
    const cleared = async (about, said = "") => {
      await other.waitFor();
      assert.equal(await page.getByTestId("personal-workspace").getAttribute("data-access"), "changed", about);
      assert.doesNotMatch(await other.innerText(), FIGURES, about);
      for (const view of ["personal-run", "personal-runs", "personal-erase", "personal-change", "personal-report"]) assert.equal(await page.getByTestId(view).count(), 0, `${about}: ${view}`);
      assert.equal(await page.getByTestId("personal-checked-again").innerText(), said, about);
      assert.deepEqual(records(), before, `${about}: nobody's runs changed`);
    };

    await openAsA();
    await step.getByText("See what is removed, then erase").click();
    await step.getByRole("checkbox").check();
    who = "person-b";
    await step.getByRole("button", { name: "Erase RUN-0001" }).click();
    await cleared("erase", "RUN-0001 was not erased.");
    assert.ok(await hasFocus(other.getByRole("heading", { name: "Another account is signed in now" })), "focus is on what happened");
    await checkFrame(page, "run");
    await page.screenshot({ path: join(evidence, "other-account-1440.png"), fullPage: true });

    await openAsA();
    const change = page.getByTestId("personal-change");
    await change.getByLabel("Revenue growth (% a month)").fill("7");
    await change.getByRole("checkbox").check();
    who = "person-b";
    await change.getByRole("button", { name: "Save as v3" }).click();
    await cleared("save a version", "RUN-0001 v3 was not saved.");

    // Coming back to the tab is enough. A lost answer, or the same person coming back, changes nothing on the page.
    for (const query of ["run=RUN-0001&v=2", "view=report&run=RUN-0001&v=1"]) {
      await openAsA(query);
      const shown = page.getByTestId("personal-workspace"), words = await shown.innerText();
      for (const lost of [false, true]) {
        if (lost) await page.route(/\/personal\/workspace\?/, (route) => route.abort(), { times: 1 });
        const answered = page.waitForEvent(lost ? "requestfailed" : "requestfinished", (request) => request.url().includes("/personal/workspace?"));
        await comeBack();
        await answered;
        assert.equal(await shown.innerText(), words, `${query}: ${lost ? "a lost answer" : "the same person"} changes nothing`);
      }
      who = "person-b";
      await comeBack();
      await cleared(query);
    }
    await openAsA();
    who = null;
    await page.evaluate(() => void window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await page.getByTestId("personal-signed-out").waitFor();
    assert.equal(await run.count(), 0, "signed out in another tab, then back from the browser's page cache");

    // The way on starts the page again for the account that is signed in now.
    for (const width of [390, 320, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await openAsA();
      who = "person-b";
      await comeBack();
      await cleared(`at ${width}`);
      await fits(page, "another account");
      await tall(page, "another account");
      if (width !== 1440) await page.screenshot({ path: join(evidence, `other-account-${width}.png`), fullPage: true });
    }
    await other.getByRole("button", { name: "Open My workspace" }).click();
    await page.waitForURL(`${base}/workspace/personal`);
    await page.getByTestId("personal-runs").getByRole("link", { name: /RUN-0001/ }).waitFor();
    assert.match(await page.getByTestId("personal-runs").innerText(), /22 months/, "the list is person B's");
    assert.deepEqual(records(), before);
    await context.close();
    report.steps.push("9b two simulated accounts in one browser: a page left open by A erases and saves nothing for B, and stops showing A's run on the first refusal or when the tab is opened again");
  }

  // 9c. The page finds out while a save is refused, confirmed, on its way or lost, and with a report draft. Here B's page stays
  // open and A signs in, or B signs out. No figure of a saved run stays, and no word denies a save that is stored or may be.
  {
    let who;
    const { context, page } = await session(null);
    await context.route(PROXIED, (route) => route.continue({ headers: { ...route.request().headers(), ...(who ? { authorization: `Bearer ${who}` } : {}) } }));
    const UNSURE = "Your last save was not confirmed, so it may already be there.";
    const FIGURES = /[$][\d,]+|\d+\+? months/, DENIED = /Nothing has been saved|not saved|unsaved|not erased|refused|changed nothing/;
    const stored = () => rowsOf("simulated-subject-b").length, ofA = () => JSON.stringify(rowsOf("simulated-subject-a")), before = ofA();
    const form = page.getByTestId("personal-consent"), card = page.getByTestId("personal-draft"), said = page.getByTestId("personal-checked-again");
    const other = page.getByTestId("personal-other-account"), signedOut = page.getByTestId("personal-signed-out");
    const comeBack = () => page.evaluate(() => void document.dispatchEvent(new Event("visibilitychange")));
    /** The service answers the next request of this kind for whoever is signed in now. The page gets the answer, or loses it, when `end` is called. */
    const keep = async (path) => {
      let end, done;
      const ended = new Promise((resolve) => (end = resolve)), carriedOut = new Promise((resolve) => (done = resolve));
      await page.route(path, async (route) => {
        const response = await route.fetch({ headers: { ...route.request().headers(), ...(who ? { authorization: `Bearer ${who}` } : {}) } });
        done();
        await (await ended === "lost" ? route.abort() : route.fulfill({ response }));
      }, { times: 1 });
      return { carriedOut, end };
    };
    const saveStep = async (growth) => {
      who = "person-b";
      await calculateAndChooseSave(page, growth, /months/);
      await form.getByRole("checkbox").check();
      return form.getByRole("button", { name: "Save to My workspace" });
    };

    let growth = 0;
    for (const [next, panel, width] of [["person-a", other, 320], [null, signedOut, 390]]) for (const order of ["refused", "confirmed", "on its way", "lost", "lost, then confirmed"]) {
      const about = `a save ${order}, then ${next ?? "nobody"} signed in`;
      await page.setViewportSize({ width, height: 900 });
      const press = await saveStep(String(growth += 1)), earlier = stored();
      if (order === "refused") {
        who = next;
        await press.click();
        await panel.getByText(next ? "Your calculation is still in this tab. It was not saved." : "Nothing has been saved.").waitFor();
      } else {
        const answer = await keep(/\/personal\/runs\?/), lost = order.startsWith("lost");
        await press.click();
        await answer.carriedOut;
        if (order !== "on its way") {
          answer.end(lost ? "lost" : "");
          await page.getByTestId(lost ? "personal-save-problem" : "personal-saved").waitFor();
        }
        if (order === "lost, then confirmed") {
          await press.click();
          await page.getByTestId("personal-saved").waitFor();
        }
        who = next;
        await comeBack();
        await panel.waitFor();
        const unsure = panel.getByText(next ? "Your last save was not confirmed, so it may already be in the earlier workspace." : UNSURE);
        if (order === "on its way" || order === "lost") await unsure.waitFor();
        if (order === "on its way") {
          assert.doesNotMatch(await text(page), DENIED, about);
          answer.end();
          await unsure.waitFor({ state: "detached" });
        }
        assert.doesNotMatch(await text(page), DENIED, about);
        if (order !== "lost") {
          // The calculation is a saved run now: it leaves the page, and the way back is the list that holds it.
          assert.equal(await card.count(), 0, about);
          assert.doesNotMatch(await text(page), FIGURES, about);
          assert.doesNotMatch(await text(page), /still in this tab|not confirmed/, about);
          if (!next) assert.equal(await panel.getByRole("link", { name: "Sign in", exact: true }).getAttribute("href"), "/sign-in?next=%2Fworkspace%2Fpersonal");
        }
      }
      // The next account sees no figure at all. Signed out, a calculation that is not known to be saved stays in its own tab.
      if (next) assert.doesNotMatch(await text(page), FIGURES, about);
      else if (order === "refused" || order === "lost") assert.equal(await page.getByTestId("personal-save-state").innerText(), `In this tab · ${order === "lost" ? "save not confirmed" : "unsaved"}`);
      assert.deepEqual([stored() - earlier, ofA()], [order === "refused" ? 0 : 1, before], about);
      await fits(page, about);
      await tall(page, about);
      await page.screenshot({ path: join(evidence, `save-${order.replace(/\W+/g, "-")}-${next ? "other-account" : "signed-out"}-${width}.png`), fullPage: true });
    }

    // B signs out and presses Save, then A signs in. The older answer (401) arrives last and does not bring the calculation back.
    await page.setViewportSize({ width: 1440, height: 900 });
    let press = await saveStep("4.5");
    who = null;
    const older = await keep(/\/personal\/runs\?/);
    await press.click();
    await older.carriedOut;
    who = "person-a";
    await comeBack();
    await other.waitFor();
    older.end();
    await other.getByText("Your calculation is still in this tab. It was not saved.").waitFor();
    assert.doesNotMatch(await text(page), FIGURES);

    // "Check again" names the workspace that was open. It does not open A's in the place of B's page.
    press = await saveStep("4.5");
    const again = page.getByRole("button", { name: "Check again" });
    owner.setMode("off");
    await press.click();
    await again.waitFor();
    owner.setMode("on");
    who = "person-a";
    await again.click();
    await other.waitFor();
    assert.equal(await said.innerText(), "Checked again. Another account is signed in now.");
    assert.doesNotMatch(await text(page), FIGURES);

    // A new version and an erasure that the service carries out while the page is closed: nothing denies them, and the address stays.
    for (const [path, part, start] of [
      [/\/personal\/runs\?/, "personal-change", async (view) => { await view.getByLabel("Revenue growth (% a month)").fill("7"); return "Save as v2"; }],
      [/\/erasure\?/, "personal-erase", async (view) => { await view.getByText("See what is removed, then erase").click(); return "Erase RUN-0002"; }],
    ]) {
      who = "person-b";
      const address = `${base}/workspace/personal?run=RUN-0002`, view = page.getByTestId(part);
      await page.goto(address);
      const button = view.getByRole("button", { name: await start(view) });
      await view.getByRole("checkbox").check();
      const answer = await keep(path);
      await button.click();
      await answer.carriedOut;
      who = "person-a";
      await comeBack();
      await other.waitFor();
      const words = await text(page), arrived = page.waitForEvent("requestfinished", (request) => path.test(request.url()));
      assert.doesNotMatch(words, FIGURES, part);
      assert.doesNotMatch(words, DENIED, part);
      answer.end();
      await arrived;
      await wait(500);
      assert.deepEqual([page.url(), await text(page)], [address, words], `${part}: a late answer moves nothing`);
    }
    assert.deepEqual(rowsOf("simulated-subject-b").filter((row) => row.runNumber === 2).map((row) => [row.version, row.inputs === null]), [[1, true], [2, true]]);

    // A report draft. The fake keeps none, so the list is answered here; every other request reaches the fake.
    let kept;
    const draft = { displayId: "RPT-0001", version: 1, recordId: "5f0c1c1e-0000-4000-8000-000000000001", state: "private_draft", audience: "only_you", dataClass: "synthetic", review: "not_independently_reviewed",
      source: { runId: "RUN-0003", version: 1, recordId: "5f0c1c1e-0000-4000-8000-000000000002", resultDigest: "c".repeat(64), erased: false }, contents: ["answer", "limits"],
      savedAt: "2026-12-25T10:00:00.000Z", previousVersion: null, selfCheck: null, export: { available: false, reason: "self_check_required" } };
    await page.route(/\/personal\/reports\?/, (route) => (route.request().method() === "GET" ? route.fulfill({ json: { reports: kept } }) : route.fallback()));
    for (const [next, panel] of [["person-a", other], [null, signedOut]]) for (const [order, words] of [["reopened", ""], ["saved", "The draft was not saved."], ["saved after a lost answer", UNSURE]]) {
      who = "person-b";
      kept = order === "reopened" ? [draft] : [];
      await page.goto(`${base}/workspace/personal?view=report&run=RUN-0003&v=1`);
      const save = page.getByTestId("personal-report-drafts-save"), state = page.getByTestId("personal-report-state"), none = page.getByText("No draft is kept yet.");
      await save.waitFor();
      assert.deepEqual([await state.innerText(), await none.count()], ["private draft · not saved", kept.length ? 0 : 1]);
      if (words === UNSURE) {
        await page.route(/\/personal\/reports\?/, (route) => route.abort(), { times: 1 });
        await save.click();
        await page.getByTestId("personal-report-drafts-note").getByText("A draft may or may not be stored.").waitFor();
        assert.deepEqual([await state.innerText(), await none.count()], ["private draft · save not confirmed", 0], "nothing denies the draft whose answer was lost");
      }
      who = next;
      await (order === "reopened" ? page.getByRole("button", { name: "Reopen RPT-0001" }) : save).click();
      await panel.waitFor();
      assert.equal(await said.innerText(), words, `a draft ${order}, then ${next ?? "nobody"} signed in`);
      assert.doesNotMatch(await text(page), FIGURES);
    }
    assert.equal(ofA(), before, "nothing of B was written to A's records");
    await context.close();
    report.steps.push("9c the other account is found out while a save is refused, confirmed, on its way, lost, or lost and then confirmed, after Check again and with a report draft: no figure of a saved run stays, and nothing denies a save or an erasure that was carried out");
  }

  // 9d. A first visit. A person without a workspace has no id to name, so the page names the service's mark of that person: what
  // A's page asks for makes and opens nothing for B. The workspaces of the steps above are put aside and put back.
  {
    let who;
    const { context, page } = await session(null, 390);
    await context.route(PROXIED, (route) => route.continue({ headers: { ...route.request().headers(), ...(who ? { authorization: `Bearer ${who}` } : {}) } }));
    const { people } = owner.state, aside = new Map(people), theirs = JSON.stringify(aside.get("simulated-subject-b"));
    const first = page.getByTestId("personal-first-visit"), other = page.getByTestId("personal-other-account"), create = first.getByRole("button", { name: "Create My workspace" });
    const root = page.getByTestId("personal-workspace"), comeBack = () => page.evaluate(() => void document.dispatchEvent(new Event("visibilitychange")));
    const FIGURES = /[$][\d,]+|\d+\+? months/;
    /** A opens the save step with a calculation in the tab. B has a workspace already, or has none either. */
    const visit = async (withB) => {
      people.clear();
      if (withB) people.set("simulated-subject-b", JSON.parse(theirs, (key, value) => (key === "keys" ? new Map() : value)));
      who = "person-a";
      await calculateAndChooseSave(page, "4", /22 months/);
      await first.waitFor();
      return JSON.stringify([...people]);
    };
    const closed = async (about, before) => {
      await other.waitFor();
      assert.equal(await root.getAttribute("data-access"), "changed", about);
      assert.match(await other.innerText(), /Nothing was read or changed in the account that is signed in now\.\s+Your calculation is still in this tab\. It was not saved\./, about);
      assert.doesNotMatch(await text(page), FIGURES, about);
      assert.deepEqual([await first.count(), await page.getByTestId("personal-consent").count(), JSON.stringify([...people])], [0, 0, before], `${about}: nothing is made and nothing is offered`);
    };
    for (const withB of [false, true]) {
      const about = `a first visit, then a person ${withB ? "with" : "without"} a workspace signs in`;
      let before = await visit(withB);
      who = "person-b";
      await create.click();
      await closed(`${about}, Create`, before);
      assert.ok(await hasFocus(other.getByRole("heading")), "focus is on what happened");
      await checkFrame(page, "save");
      await fits(page, about);
      await tall(page, about);
      await page.screenshot({ path: join(evidence, `first-visit-other-account-${withB}.png`), fullPage: true });
      before = await visit(withB);
      who = "person-b";
      await comeBack();
      await closed(`${about}, back in this tab`, before);
    }

    // A signs out in another tab: the page says so, and the calculation stays. A lost answer changes nothing.
    await visit(false);
    const words = await root.innerText();
    await page.route(/\/personal\/workspace\?visitor=/, (route) => route.abort(), { times: 1 });
    const failed = page.waitForEvent("requestfailed", (request) => /visitor=[0-9a-f]{64}$/.test(request.url()));
    await comeBack();
    await failed;
    assert.equal(await root.innerText(), words);
    who = null;
    await comeBack();
    await page.getByTestId("personal-signed-out").waitFor();
    assert.match(await page.getByTestId("personal-draft").innerText(), /22 months/);

    // A's workspace is made, and B signs in before A's page hears of it: the late answer opens nothing.
    await visit(false);
    let end, done;
    const ended = new Promise((resolve) => (end = resolve)), carriedOut = new Promise((resolve) => (done = resolve));
    await page.route(/\/personal\/workspace\?visitor=/, async (route) => {
      const response = await route.fetch({ headers: { ...route.request().headers(), authorization: "Bearer person-a" } });
      done();
      await ended;
      await route.fulfill({ response });
    }, { times: 1 });
    await create.click();
    await carriedOut;
    assert.deepEqual([...people.keys()], ["simulated-subject-a"]);
    who = "person-b";
    await comeBack();
    await other.waitFor();
    const arrived = page.waitForEvent("requestfinished", (request) => request.method() === "POST" && request.url().includes("/personal/workspace?"));
    end();
    await arrived;
    await wait(300);
    assert.equal(await root.getAttribute("data-access"), "changed");
    assert.doesNotMatch(await text(page), FIGURES);

    // A made the workspace in another tab meanwhile: Create opens that one.
    await visit(false);
    const { noticeVersion } = aside.get("simulated-subject-a").view;
    await fetch(`${fake.url}/v1/personal/workspace`, { method: "POST", headers: { authorization: "Bearer person-a", "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, body: JSON.stringify({ noticeVersion }) });
    const made = JSON.stringify([...people]);
    await create.click();
    await page.getByTestId("personal-consent").waitFor();
    assert.equal(JSON.stringify([...people]), made, "the same workspace");
    people.clear();
    for (const [subject, one] of aside) people.set(subject, one);

    // The same person has moved on by the time of an answer. A first save that is confirmed late leaves the newer calculation in
    // the tab, and a new version that is confirmed late leaves the person in the view they chose, where it is listed.
    const late = async (press) => {
      let release, stored;
      const waits = new Promise((resolve) => (release = resolve)), saved = new Promise((resolve) => (stored = resolve));
      await page.route(/\/personal\/runs\?/, async (route) => {
        const response = await route.fetch({ headers: { ...route.request().headers(), authorization: `Bearer ${who}` } });
        stored();
        await waits;
        await route.fulfill({ response });
      }, { times: 1 });
      await press.click();
      await saved;
      await page.evaluate(() => { window.samePage = true; });
      return async () => {
        assert.equal(await page.evaluate(() => window.samePage), true, "the page was not loaded again, so the answer still reaches it");
        const answered = page.waitForEvent("requestfinished", (request) => request.method() === "POST" && request.url().includes("/personal/runs?"));
        release();
        await answered;
        await wait(300);
      };
    };
    who = "person-b";
    await calculateAndChooseSave(page, "4.25", /months/);
    const form = page.getByTestId("personal-consent"), waiting = () => page.evaluate(() => sessionStorage.getItem("gefi.personal.pending-run"));
    await form.getByRole("checkbox").check();
    const older = await waiting(), confirmSave = await late(form.getByRole("button", { name: "Save to My workspace" }));
    await page.getByRole("link", { name: "Cancel and go back to the calculator" }).click();
    await page.waitForURL(/\/explore\/models\/cash-flow-runway/);
    await page.getByRole("textbox", { name: "Monthly revenue growth (%)", exact: true }).fill("2");
    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    await page.getByTestId("local-run").getByRole("link", { name: "Save to My workspace" }).click();
    await form.waitFor();
    const newer = await waiting();
    assert.notEqual(newer, older);
    await confirmSave();
    assert.equal(await waiting(), newer, "the newer calculation still waits in the tab");
    assert.ok(await form.isVisible());

    await page.goto(`${base}/workspace/personal?run=RUN-0003`);
    const change = page.getByTestId("personal-change"), rows = rowsOf("simulated-subject-b").filter((row) => row.runNumber === 3).length;
    await change.getByLabel("Revenue growth (% a month)").fill("7.5");
    await change.getByRole("checkbox").check();
    const confirmVersion = await late(change.getByRole("button", { name: `Save as v${rows + 1}` }));
    await page.getByRole("link", { name: "All saved runs" }).first().click();
    const list = page.getByTestId("personal-runs");
    await list.getByRole("link", { name: /RUN-0003/ }).waitFor();
    const reads = page.waitForEvent("requestfinished", (request) => request.method() === "GET" && request.url().includes("/personal/runs?"));
    await confirmVersion();
    await reads;
    assert.equal(page.url(), `${base}/workspace/personal`, "a late answer moves nobody");
    assert.match(await list.innerText(), new RegExp(`RUN-0003\\s+version ${rows + 1},`), "the list holds the new version");
    await context.close();
    report.steps.push("9d a first visit left open by A makes and opens no workspace for B, with Create, when the tab is opened again and when the answer to Create comes late; signed out keeps the calculation. A save confirmed after the person moved on leaves a newer calculation and the chosen view as they are");
  }

  // 10. Erasing a run: what goes and what stays is read first, then a tick and a press. Every version loses its figures at once.
  {
    const { context, page } = await session("person-a");
    const FIGURES = /[$][\d,]+|\d months/, erasures = () => owner.state.requests.filter((r) => r.path.endsWith("/erasure")).length, earlier = erasures();
    const step = page.getByTestId("personal-erase"), problem = page.getByTestId("personal-erase-problem"), done = page.getByTestId("personal-erased");
    const save = async () => {
      const draft = await calculateAndChooseSave(page, "3", /months/);
      assert.match(await draft.innerText(), /3% a month/);
      const form = page.getByTestId("personal-consent");
      // Said before the save: the ids and digests of a run outlive its figures.
      assert.match(await form.innerText(), /Removing it later\s+Open the saved run and go to “Erase this run” at its end\. Its figures are removed; its number, record IDs, digests \(fingerprints of the figures\) and times stay\./);
      await form.getByRole("checkbox").check();
      await form.getByRole("button", { name: "Save to My workspace" }).click();
      const saved = page.getByTestId("personal-saved");
      await saved.waitFor();
      return saved.getByRole("heading").innerText();
    };
    assert.equal(await save(), "Saved to My workspace · RUN-0002 v1");
    await page.getByRole("link", { name: "Open RUN-0002 v1" }).click();
    await step.waitFor();
    assert.equal(await step.getByRole("checkbox").isVisible(), false, "the step is closed until it is asked for");
    const summary = step.getByText("See what is removed, then erase"), change = page.getByTestId("personal-change");
    await summary.click();
    const words = await step.innerText();
    for (const part of ["Removes the figures of RUN-0002 v1 from My workspace. This cannot be undone.", "Removed", "Kept", "Report drafts", "Not reached"]) assert.ok(words.includes(part), part);
    const tick = step.getByRole("checkbox", { name: "Erase the figures of RUN-0002 v1. I know that this cannot be undone." }), erase = step.getByRole("button", { name: "Erase RUN-0002" });
    const says = async (words) => { await problem.getByText(words).waitFor(); assert.equal(await problem.innerText(), words); };
    await erase.click();
    await says("Not erased. Tick the box to confirm. Nothing was sent and nothing was erased.");
    assert.ok(await hasFocus(tick), "focus is on the tick");
    // While a new version is being saved the run cannot be erased: that version would keep its figures.
    let endSave;
    await page.route(/\/personal\/runs\?/, (route) => { endSave = () => route.abort(); }, { times: 1 });
    await change.getByLabel("Revenue growth (% a month)").fill("5");
    await change.getByRole("checkbox").check();
    await change.getByRole("button", { name: "Save as v2" }).click();
    await change.getByRole("button", { name: "Saving…" }).waitFor();
    await tick.check();
    assert.equal(await erase.getAttribute("aria-disabled"), "true", "one request at a time");
    await tick.press("Enter");
    await endSave();
    await page.getByTestId("personal-change-problem").getByText("Not confirmed.").waitFor();
    assert.equal(erasures(), earlier);
    // The lost save may have been stored, so from here on this form does not say that nothing was saved.
    await change.getByRole("checkbox").uncheck();
    await change.getByRole("button", { name: "Save as v2" }).click();
    await page.getByTestId("personal-change-problem").getByText("Not confirmed. Tick the box to confirm the copy. Your last save was not confirmed, so it may already be there.").waitFor();
    // Signed out in another tab: the run leaves the page, and the page says what became of it.
    await page.route(PROXIED, (route) => route.continue());
    await erase.click();
    await page.getByTestId("personal-signed-out").waitFor();
    assert.equal(await page.getByTestId("personal-checked-again").innerText(), "RUN-0002 was not erased.");
    await page.unroute(PROXIED);
    await page.reload();
    await summary.click();
    // The store fails, then the answer is lost: neither reads as erased, and the run is still there.
    await tick.check();
    owner.setMode("store_failed");
    await erase.click();
    await says("Not erased. The workspace service could not do this just now. Nothing was erased. You can try again.");
    await summary.click();
    assert.ok(await problem.isVisible(), "closing the step does not hide the answer");
    await summary.click();
    owner.setMode("on");
    await page.route(/\/erasure\?/, (route) => route.abort(), { times: 1 });
    await erase.click();
    await says("Not confirmed. The request was cut off or the answer could not be read. The figures may or may not be removed. Trying again is safe: a repeat changes nothing.");
    assert.equal(await done.count(), 0);
    assert.ok(rowsOf("simulated-subject-a").every((row) => row.inputs && !row.erasedAt));
    assert.equal(await problem.evaluate((node) => getComputedStyle(node).borderTopColor), "rgb(248, 113, 113)", "a problem has the problem border, beside its words");
    await page.screenshot({ path: join(evidence, "erase-1440.png"), fullPage: true });
    // The lost try may have erased the run, so from here on nothing says that it was not erased.
    await tick.uncheck();
    await erase.click();
    await says("Not confirmed. Tick the box to confirm. An earlier try to erase RUN-0002 was not confirmed, so its figures may already be removed.");
    // By keyboard, from the tick that has focus now: Space ticks, Tab reaches the button, Enter erases.
    await page.keyboard.press("Space");
    assert.equal(await tick.isChecked(), true);
    await page.keyboard.press("Tab");
    assert.ok(await hasFocus(erase), "Tab reaches Erase");
    await page.keyboard.press("Enter");
    await done.waitFor();
    assert.ok(await hasFocus(done.getByRole("heading", { name: "RUN-0002 was erased" })), "focus is on what happened");
    assert.match(await done.innerText(), /v1: erased 25 Dec 2026, \d\d:\d\d UTC \(the service’s time\)/);
    assert.doesNotMatch(await page.getByTestId("personal-workspace").innerText(), FIGURES, "no figure of the run is left on the page");
    assert.deepEqual(rowsOf("simulated-subject-a").map((row) => [row.runNumber, row.version, row.inputs === null, row.summary === null]), [[1, 1, false, false], [1, 2, false, false], [2, 1, true, true]]);
    await page.screenshot({ path: join(evidence, "erased-1440.png"), fullPage: true });
    // The list and the address of the run no longer show it. The same six inputs can be saved again at the first try.
    await done.getByRole("link", { name: "All saved runs" }).click();
    await page.getByTestId("personal-runs").getByRole("link", { name: /RUN-0001/ }).waitFor();
    assert.equal(await page.getByTestId("personal-runs").getByText("RUN-0002").count(), 0);
    await page.goto(`${base}/workspace/personal?run=RUN-0002&v=1`);
    assert.match(await page.getByTestId("personal-run-missing").innerText(), /A run you erased is not shown either\./);
    assert.equal(await save(), "Saved to My workspace · RUN-0003 v1");
    // Gone to the list before the answer arrives: the list is read again then, and keeps no figure of that run.
    const asked = new Promise((resolve) => void page.route(/\/erasure\?/, resolve));
    await page.getByRole("link", { name: "Open RUN-0003 v1" }).click();
    await summary.click();
    await step.getByRole("checkbox").check();
    await step.getByRole("button", { name: "Erase RUN-0003" }).click();
    const held = await asked;
    await page.getByRole("link", { name: "All saved runs" }).click();
    const row = page.getByTestId("personal-runs").getByRole("link", { name: /RUN-0003/ });
    await row.waitFor();
    await held.fallback();
    await row.waitFor({ state: "detached" });
    assert.equal(await save(), "Saved to My workspace · RUN-0004 v1");
    await context.close();

    // Both versions of one run on a phone, from the page of the older one.
    for (const [width, run, covered, versions] of [[390, "RUN-0001", "RUN-0001 v1 and v2", 2], [320, "RUN-0004", "RUN-0004 v1", 1]]) {
      const phone = await session("person-a", width);
      await phone.page.goto(`${base}/workspace/personal?run=${run}&v=1`);
      const part = phone.page.getByTestId("personal-erase"), after = phone.page.getByTestId("personal-erased");
      await part.getByText("See what is removed, then erase").click();
      await part.getByRole("checkbox", { name: `Erase the figures of ${covered}. I know that this cannot be undone.` }).check();
      await fits(phone.page, "erase step");
      await tall(phone.page, "erase step");
      await phone.page.screenshot({ path: join(evidence, `erase-${width}.png`), fullPage: true });
      await part.getByRole("button", { name: `Erase ${run}` }).click();
      await after.getByText("What My workspace keeps").click();
      assert.equal(await after.locator("li").count(), versions);
      await fits(phone.page, "erased");
      await tall(phone.page, "erased");
      await phone.page.screenshot({ path: join(evidence, `erased-${width}.png`), fullPage: true });
      await phone.context.close();
    }
    assert.ok(rowsOf("simulated-subject-a").every((row) => row.erasedAt && !row.inputs && !row.summary && row.inputDigest && row.resultDigest), "ids and digests stay");
    report.steps.push("10 a run is erased after a tick, by keyboard and on phones, and never while a version is being saved; no failure reads as erased, and after a lost answer none reads as not erased; its ids and digests stay; the same inputs can be saved again");
  }

  // 11. The home view as one overview: saved runs, report drafts, the person's projects and their own history.
  {
    const [status] = owner.handle("POST", "/v1/personal/runs", { authorization: "Bearer person-a", idempotencyKey: "00000000-0000-4000-8000-000000000011", workspace: owner.state.people.get("simulated-subject-a").view.workspaceId },
      { engine: "example-runway-1", inputs: Object.fromEntries(INPUT_IDS.map((id, i) => [id, [250000, 40000, 0.04, 0.7, 90000, 0.01][i]])), dataClass: "synthetic", noticeVersion: NOTICE_VERSION, consent: { copies: "six_inputs", destination: "my_workspace" } });
    assert.equal(status, 201);
    const saved = `RUN-${String(rowsOf("simulated-subject-a").at(-1).runNumber).padStart(4, "0")}`;
    const kept = [{ displayId: "RPT-0001", version: 2, recordId: "5f0c1c1e-0000-4000-8000-000000000011", state: "private_draft", audience: "only_you", dataClass: "synthetic", review: "not_independently_reviewed",
      source: { runId: saved, version: 1, recordId: "5f0c1c1e-0000-4000-8000-000000000012", resultDigest: "c".repeat(64), erased: false }, contents: ["answer", "limits"],
      savedAt: "2026-12-25T10:00:00.000Z", previousVersion: 1, selfCheck: null, export: { available: false, reason: "self_check_required" } }];
    owner.state.projects.set("simulated-subject-a", [{ id: "synthetic-project-one", name: "Synthetic fund one" }, { id: "synthetic-project-two", name: null }]);
    for (const width of [1440, 390, 320]) {
      const { context, page } = await session("person-a", width);
      // The fake keeps no report draft, so that list is answered here.
      await page.route(/\/personal\/reports\?/, (route) => route.fulfill({ json: { reports: kept } }));
      await page.goto(`${base}/workspace/personal`);
      const drafts = page.locator('section[data-testid="personal-drafts"]'), projects = page.locator('section[data-testid="personal-projects"]'), activity = page.locator('section[data-testid="personal-activity"]');
      await drafts.getByRole("rowheader", { name: "RPT-0001 v2" }).waitFor();
      await projects.getByText("Synthetic fund one · synthetic-project-one").waitFor();
      assert.match(await projects.innerText(), /My workspace holds no files, and nothing you save here is added to a project\./);
      for (const [name, path] of [["Files", "/data/uploads"], ["Jobs", "/workspace/jobs"], ["Reports", "/reports/institutional"]]) for (const [id, label] of [["synthetic-project-one", "Synthetic fund one"], ["synthetic-project-two", "synthetic-project-two"]])
        assert.equal(await projects.getByRole("link", { name: `${name} of ${label}`, exact: true }).getAttribute("href"), `${path}?project=${id}`);
      const run = activity.getByRole("link", { name: `Saved run ${saved} v1`, exact: true });
      await run.waitFor();
      const history = await activity.innerText();
      assert.match(history, /Erased the figures of run RUN-0001, up to v\d/);
      assert.match(history, /Created My workspace/);
      assert.doesNotMatch(history, /\$|months/, "a history holds no figure");
      // Nothing is left to open of an erased run, so its saves are named without a link.
      assert.equal(await activity.getByRole("link", { name: /RUN-0001/ }).count(), 0);
      await fits(page, "overview");
      await tall(page, "overview");
      await page.screenshot({ path: join(evidence, `overview-${width}.png`), fullPage: true });
      await run.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL(`${base}/workspace/personal?run=${saved}&v=1`);
      await page.getByTestId("personal-run").waitFor();
      await page.goBack();
      await run.waitFor();
      await context.close();
    }
    // Each list fails and recovers on its own, by keyboard, and focus is never lost. A failed read is not called an empty list.
    const { context, page } = await session("person-a");
    let down = true;
    const paths = { "personal-drafts": /\/personal\/reports\?/, "personal-projects": /\/v1\/projects$/, "personal-activity": /\/personal\/activity\?/ };
    for (const path of Object.values(paths)) await page.route(path, (route) => (down ? route.abort() : path === paths["personal-drafts"] ? route.fulfill({ json: { reports: [] } }) : route.fallback()));
    await page.goto(`${base}/workspace/personal`);
    for (const id of Object.keys(paths)) await page.locator(`section[data-testid="${id}"]`).getByRole("alert").filter({ hasText: "could not be read just now" }).waitFor();
    await page.getByTestId("personal-runs").getByRole("link", { name: new RegExp(saved) }).waitFor();
    for (const id of Object.keys(paths)) {
      const button = page.locator(`section[data-testid="${id}"]`).getByRole("button");
      down = true;
      await button.focus();
      await page.keyboard.press("Enter");
      await button.filter({ hasText: "Read again" }).waitFor();
      assert.ok(await hasFocus(button), `${id}: a second failure keeps focus`);
      down = false;
      await page.keyboard.press("Enter");
      await page.locator(`section[data-testid="${id}"]`).getByRole("alert").waitFor({ state: "detached" });
      assert.ok(await hasFocus(page.locator(`#${id}`)), `${id}: focus goes to the heading of what replaced the button`);
    }
    await page.getByText("No report draft. A report is made from a run you saved.").waitFor();
    // A sign-in without an organization keeps its workspace. A list that arrives after another account signed in is not shown.
    owner.state.projects.delete("simulated-subject-a");
    await page.reload();
    await page.getByText("This sign-in cannot open projects. They belong to an organization, and its administrator gives access.").waitFor();
    assert.equal(await page.getByTestId("personal-workspace").getAttribute("data-access"), "ok");
    owner.state.projects.set("simulated-subject-a", []);
    await page.reload();
    await page.getByText("You have no project yet.").waitFor();
    owner.state.projects.set("simulated-subject-b", [{ id: "synthetic-project-of-b", name: "Synthetic fund of B" }]);
    await page.route(/\/v1\/projects$/, async (route) => {
      // The application header asks for the projects too, before the workspace is open. The other account signs in after that.
      if (!(await page.evaluate(() => document.querySelector('[data-testid="personal-workspace"]')?.getAttribute("data-access") === "ok"))) return route.fallback();
      await context.unroute(PROXIED);
      await context.route(PROXIED, (next) => next.continue({ headers: { ...next.request().headers(), authorization: "Bearer person-b" } }));
      await route.continue({ headers: { ...route.request().headers(), authorization: "Bearer person-b" } });
    });
    await page.reload();
    await page.waitForFunction(() => document.querySelector('[data-testid="personal-workspace"]')?.getAttribute("data-access") === "changed");
    assert.doesNotMatch(await text(page), /fund of B|synthetic-project-of-b/);
    await context.close();
    report.steps.push("11 the home view lists runs, report drafts, projects with links to their files, jobs and reports, and the person's own history; each list fails and recovers alone by keyboard; another account's projects are never shown");
  }

  // 12. A stored draft keeps the person's checks, and the service's own file of it can be downloaded, also on a later visit.
  {
    const kept = rowsOf("simulated-subject-a").filter((row) => !row.erasedAt).map((row) => `RUN-${String(row.runNumber).padStart(4, "0")}`)[0];
    const drafts = draftService({ versions: [`${kept}/1`] });
    const visit = async () => {
      const { context, page } = await session("person-a");
      await page.route(/\/api\/control\/v1\/personal\/reports/, async (route) => {
        const request = route.request(), body = request.postData();
        const [status, answer, more] = drafts.handle(request.method(), new URL(request.url()).pathname.replace("/api/control", ""), { idempotencyKey: request.headers()["idempotency-key"] }, body ? JSON.parse(body) : undefined);
        await route.fulfill({ status, headers: { "content-type": "application/json", ...more }, body: typeof answer === "string" ? answer : JSON.stringify(answer) });
      });
      await page.goto(`${base}/workspace/personal?view=report&run=${kept}&v=1`);
      await page.getByTestId("personal-report-versions").getByRole("radio", { name: /^v1 ·/, checked: true }).waitFor();
      return { context, page, note: page.getByTestId("personal-report-drafts-note"), keep: page.getByTestId("personal-report-keep-checks"), file: page.getByTestId("personal-report-stored-file") };
    };
    const { context, page, note, keep, file } = await visit();
    await page.getByTestId("personal-report-drafts-save").click();
    await note.filter({ hasText: "Saved to My workspace · RPT-0001 v1." }).waitFor();
    // Before every check is ticked the button says why and sends nothing.
    assert.equal(await keep.getAttribute("aria-disabled"), "true");
    await keep.dispatchEvent("click");
    assert.equal(drafts.writes().length, 1);
    assert.equal(await file.count(), 0);
    await page.getByTestId("personal-report-preview-button").click();
    await page.getByTestId("personal-report-checks").waitFor();
    for (const box of await page.getByTestId("personal-report-checks").getByRole("checkbox").all()) await box.check();
    await keep.focus();
    await page.keyboard.press("Enter");
    await note.filter({ hasText: "Your checks are kept with RPT-0001 v1. They are not an independent review." }).waitFor();
    assert.deepEqual(drafts.writes().at(-1).body, { checks: ["source", "figures", "synthetic", "unreviewed"] });
    await page.setViewportSize({ width: 320, height: 900 });
    await fits(page, "kept checks");
    await tall(page, "kept checks");
    await context.close();

    const again = await visit();
    await again.page.getByText(/^You kept your four checks with this version on/).waitFor();
    const [download] = await Promise.all([again.page.waitForEvent("download"), again.file.click()]);
    assert.equal(download.suggestedFilename(), "gefi-stored-report-RPT-0001-v1.json");
    assert.equal(JSON.parse(readFileSync(await download.path(), "utf8")).report.displayId, "RPT-0001");
    assert.match(await again.note.innerText(), /SHA-256 [0-9a-f]{64}$/);
    // A file that was changed on its way is not handed on.
    drafts.state.file = (text) => text.replace("private report", "changed report");
    let given = false;
    again.page.on("download", () => (given = true));
    await again.file.click();
    await again.note.filter({ hasText: "does not match the digest" }).waitFor();
    assert.equal(given, false);
    await again.context.close();
    report.steps.push("12 a stored draft: checks kept by keyboard only when all are ticked, the service's file downloaded on a later visit, a changed file refused");
  }

  assert.deepEqual(errors, []);
  // Every personal request carried a request key on a write, and no request named a figure in its address.
  for (const request of owner.state.requests.filter((sent) => sent.path.startsWith("/v1/personal"))) {
    assert.doesNotMatch(request.path, /[?&=]|\d{5,}/, request.path);
    // Erasing needs no key: a repeat changes nothing.
    if (request.method === "POST" && !request.path.endsWith("/erasure")) assert.match(request.idempotencyKey ?? "", /^[0-9a-f-]{36}$/, `${request.path} carried a request key`);
    // An open view names its workspace. Only finding out which one is open, and making it, cannot.
    if (request.path !== "/v1/personal/workspace") assert.match(request.workspace ?? "", /^[0-9a-f-]{36}$/, `${request.method} ${request.path} named the workspace`);
  }
  report.requests = owner.state.requests.length;
  report.savedVersions = rowsOf("simulated-subject-a").map((row) => `RUN-${String(row.runNumber).padStart(4, "0")} v${row.version}${row.erasedAt ? " (erased)" : ""}`);
  writeFileSync(join(evidence, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  console.log("Identity in this check is simulated and the owner API is a fake. It does not show that any deployment offers My workspace.");
} finally {
  await browser?.close();
  next.kill("SIGTERM");
  await fake.close();
}
