// #1256 browser check of /workspace/personal ("My workspace") through the production web proxy (`next start` after
// `next build`, GEFI_MODE=demo) and a FAKE owner API (scripts/fixtures/personal-owner.mjs). It does not run the owner
// API, so this proves the page and its client, not a deployment. IDENTITY IS SIMULATED: a bearer word is
// added to the proxied requests; no sign-in happens. Every figure is synthetic.
//   CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium node scripts/personal-workspace-browser-check.mjs
// Covers: 1 signed out, calculate 4% (22 months), choose Save, signed-out state with the draft kept; 2 create the
// workspace, consent by keyboard, save, RUN-0001 v1; 3 a new browser context lists and reopens it with the same
// figures; 4 growth 5% makes v2 (24+ months, $378,073) and v1 still shows −$324,280; 5 a second identity sees an
// empty list and not-found for the first one's address; 6 a deployment that answers 403, 503 or 409 shows the
// unavailable words, no saved label, and the calculator still works; a 401 clears what was shown;
// 7 no sideways overflow at 1440, 390 and 320 px.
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
import { startPersonalOwner } from "./fixtures/personal-owner.mjs";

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

const PROXIED = /\/api\/control\//;
const SAVED = /Saved to My workspace/;
const UNAVAILABLE = "Saving to My workspace is not available on this deployment";
const NOTICE = "Synthetic data only. Do not enter real company figures.";
const report = { identity: "simulated (a bearer word injected by this check; no sign-in)", owner: "fake (scripts/fixtures/personal-owner.mjs)", steps: [] };
const errors = [];
let browser;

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
const posts = () => owner.state.requests.filter((r) => r.method === "POST" && r.path === "/v1/personal/runs").length;
const rowsOf = (subject) => owner.state.people.get(subject)?.rows ?? [];

/** The calculator, signed in or not: type a growth rate, calculate, and choose Save to My workspace. */
async function calculateAndChooseSave(page, growth, expected) {
  await page.goto(`${base}/explore/models/cash-flow-runway#try`);
  await page.getByRole("textbox", { name: "Monthly revenue growth (%)", exact: true }).fill(growth);
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  await page.locator("#try-status").getByText("Calculated in this tab · not saved").waitFor();
  assert.match(await page.locator(".card.dark").innerText(), expected);
  const card = page.getByTestId("local-run");
  const words = await card.innerText();
  assert.match(words, /In this tab · unsaved/);
  assert.match(words, /Run LOCAL-RUN-[0-9a-f-]+ was calculated here/);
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
    // A reload keeps the draft in the tab.
    await page.reload();
    await page.getByTestId("personal-signed-out").waitFor();
    assert.match(await page.getByTestId("personal-draft").innerText(), /4% a month/);
    // The home view, signed out: nothing private, no list.
    await page.goto(`${base}/workspace/personal`);
    await page.getByTestId("personal-signed-out").waitFor();
    assert.equal(await page.getByTestId("personal-runs").count(), 0);
    assert.equal(posts(), 0);
    report.steps.push("1 signed out: 22 months calculated, Save chosen, signed-out state, draft kept, no saved label");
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
    await first.getByRole("button", { name: "Create My workspace" }).click();
    const form = page.getByTestId("personal-consent");
    await form.waitFor();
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
    assert.match(await list.innerText(), /RUN-0001[^\t]{0,40}\s+v1\s+25 Dec 2026, \d\d:\d\d UTC\s+22 months\s+−\$324,280/);
    assert.equal(await list.getByRole("textbox").count(), 0, "a run is chosen from the list, never typed");
    await list.getByRole("link", { name: /RUN-0001/ }).click();
    await page.waitForURL(`${base}/workspace/personal?run=RUN-0001&v=1`);
    const figures = page.getByTestId("personal-run-figures");
    await figures.waitFor();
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
    await page.getByTestId("personal-first-visit").getByRole("button", { name: "Create My workspace" }).click();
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
    report.steps.push("5 simulated identity B: empty list; A's addresses answer as an unknown run");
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
    // The home view and a run address say the same and show no record.
    for (const address of ["/workspace/personal", "/workspace/personal?run=RUN-0001&v=1"]) {
      await page.goto(base + address);
      await page.getByTestId("personal-unavailable").waitFor();
      assert.doesNotMatch(await text(page), /378,073|324,280|Saved to My workspace/, `${mode} ${address}`);
    }
    // The calculator still works.
    await page.getByRole("link", { name: "Back to the calculator" }).click();
    await page.waitForURL(`${base}/explore/models/cash-flow-runway#try`);
    await page.getByRole("textbox", { name: "Monthly revenue growth (%)", exact: true }).fill("5");
    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    await page.locator("#try-status").getByText("Calculated in this tab · not saved").waitFor();
    assert.match(await page.locator(".card.dark").innerText(), /24\+ months/);
    assert.equal(posts(), before, `${mode}: no save was attempted`);
    await context.close();
  }
  report.steps.push("6 fake answering 403, 503 and 409: unavailable words with the reason, no saved label, calculator still works");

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
    // "Check again" after the switch is back on returns to the consent form with the same draft.
    owner.setMode("on");
    await page.getByRole("button", { name: "Check again" }).click();
    await page.getByTestId("personal-consent").waitFor();
    assert.match(await page.getByTestId("personal-draft").innerText(), /2% a month/);
    assert.equal(rowsOf("simulated-subject-a").length, stored, "nothing is saved without a new tick and Save");
    await context.close();
  }

  // 7. No sideways overflow at 390 and 320 px on each view (1440 was checked above).
  for (const width of [390, 320]) {
    const { context, page } = await session("person-a", width);
    await calculateAndChooseSave(page, "4", /22 months/);
    await page.getByTestId("personal-consent").waitFor();
    await fits(page, "save step");
    await page.goto(`${base}/workspace/personal`);
    await page.getByTestId("personal-runs").getByRole("link", { name: /RUN-0001/ }).waitFor();
    await fits(page, "saved runs");
    await page.goto(`${base}/workspace/personal?run=RUN-0001&v=2`);
    await page.getByTestId("personal-difference").waitFor();
    await page.getByTestId("personal-chart").getByText("Exact values").click();
    await fits(page, "run view");
    for (const target of await page.locator("main a:visible, main button:visible, main input[type=text]:visible").all()) {
      const box = await target.boundingBox();
      if (box && box.height > 0) assert.ok(box.height >= 44 || (await target.evaluate((node) => getComputedStyle(node).display === "inline")), `${width}: a control is ${box.height}px high`);
    }
    await page.screenshot({ path: join(evidence, `run-${width}.png`), fullPage: true });
    await context.close();
    const out = await session(null, width);
    await calculateAndChooseSave(out.page, "4", /22 months/);
    await out.page.getByTestId("personal-signed-out").waitFor();
    await fits(out.page, "signed out");
    owner.setMode("off");
    await out.page.reload();
    await out.page.getByTestId("personal-unavailable").waitFor();
    await fits(out.page, "unavailable");
    owner.setMode("on");
    await out.context.close();
  }
  report.steps.push("7 no sideways overflow at 1440, 390 and 320 px; controls at least 44 px high");

  assert.deepEqual(errors, []);
  // Every personal request carried a request key on a write, and no request named a figure in its address.
  for (const request of owner.state.requests) {
    assert.doesNotMatch(request.path, /[?&=]|\d{5,}/, request.path);
    if (request.method === "POST") assert.match(request.idempotencyKey ?? "", /^[0-9a-f-]{36}$/, `${request.path} carried a request key`);
  }
  report.requests = owner.state.requests.length;
  report.savedVersions = rowsOf("simulated-subject-a").map((row) => `RUN-${String(row.runNumber).padStart(4, "0")} v${row.version}`);
  writeFileSync(join(evidence, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  console.log("Identity in this check is simulated and the owner API is a fake. It does not show that any deployment offers My workspace.");
} finally {
  await browser?.close();
  next.kill("SIGTERM");
  await fake.close();
}
