// #112: the SEC-0004 security case route on /admin at 1440, 1024 and 390 px, keyboard driven.
// Role denial, stale-version conflict and recovery, cross-module resource visits (Report, Dataset metadata)
// with Back to the same case, reload, and return to the queue opener. Nothing is written anywhere.
// WEB_TEST_URL=http://127.0.0.1:3289 node scripts/admin-security-case-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3289";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const requests = [];
const observations = [];
const ID = "SEC-0004";
const openActions = ["Review the latest account state", "Propose a 7-day suspension", "Mark as false positive"];
const reviewed = ["Propose a 7-day suspension", "Mark as false positive"];
const initialTimeline = ["30 Nov 2026, 22:40 UTC · First failed export of RPT-0012", "30 Nov 2026, 23:12 UTC · 41st failed attempt; rule raised SEC-0004"];
const reviewedTimeline = [...initialTimeline, "This tab · Re-read guest-7731: read-only on PRJ-011 since 23:20 UTC (changed by Kenji Mori)"];
const proposedTimeline = [...reviewedTimeline, "This tab · Sam Okafor proposed a 7-day suspension on PRJ-011"];

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (m) => { if (m.type() === "error" && /hydrat|#418|#423/i.test(m.text())) errors.push(m.text()); });
    page.on("request", (request) => {
      if (request.method() !== "GET" || new URL(request.url()).pathname.endsWith("/v1/audit")) requests.push(`${request.method()} ${request.url()}`);
    });
    const root = page.getByTestId("admin-casework");
    const detail = root.getByTestId(`case-${ID}`);
    const timeline = detail.getByTestId(`timeline-${ID}`);
    const actions = detail.getByRole("group", { name: `Actions for ${ID}` });
    const result = detail.getByTestId(`result-${ID}`);
    const actor = root.getByLabel("Act as (demo perspective)");
    const back = root.getByRole("link", { name: "Back to case queues" });
    const restricted = root.getByText(/^Case restricted for this demo perspective/);
    const focused = (id) => page.waitForFunction((value) => document.activeElement?.id === value, id);
    const press = async (control, key = "Enter") => { await control.focus(); await page.keyboard.press(key); };
    const expectCase = async (entries, actionNames) => {
      await page.waitForURL((url) => url.pathname === "/admin" && url.searchParams.get("case") === ID);
      await root.getByRole("heading", { name: `Security case ${ID}`, exact: true }).waitFor();
      await detail.waitFor();
      for (const resource of ["guest-7731", "RPT-0012", "DS-0102", "PRJ-011"]) await detail.getByText(resource, { exact: true }).waitFor();
      assert.deepEqual(await timeline.getByRole("listitem").allInnerTexts(), entries);
      assert.deepEqual(await actions.getByRole("button").allTextContents(), actionNames);
      for (const other of ["MOD-0031", "SUP-0118", "SUP-0120", "SUP-0123"]) assert.equal(await root.getByTestId(`case-${other}`).count(), 0);
    };
    const chooseActor = async (id) => { await actor.focus(); await actor.selectOption(id); };

    // Role denial: the default demo perspective cannot handle security cases.
    await page.goto(base + `/admin?case=${ID}`);
    await root.getByRole("heading", { name: `Security case ${ID}`, exact: true }).waitFor();
    await focused("ac-title");
    await restricted.waitFor();
    assert.match(await restricted.innerText(), /Kenji Mori does not have “Handle security cases”, so no resources, timeline or actions are shown/);
    assert.equal(await detail.count(), 0);
    assert.equal(await root.getByLabel("Simulate the directory being unavailable").count(), 0);

    // Permitted perspective: stale case version refuses a decision until the latest state is reviewed.
    await chooseActor("sam");
    await expectCase(initialTimeline, openActions);
    await press(actions.getByRole("button", { name: "Propose a 7-day suspension", exact: true }));
    assert.equal(await result.getAttribute("data-outcome"), "conflict");
    assert.ok(await result.evaluate((el) => document.activeElement === el));
    await expectCase(initialTimeline, openActions);
    await press(actions.getByRole("button", { name: openActions[0], exact: true }));
    assert.equal(await result.getAttribute("data-outcome"), "done");
    await expectCase(reviewedTimeline, reviewed);

    // Cross-module resources: open each and come back to the same reviewed case and perspective.
    for (const [label, path] of [["Report", "/reports"], ["Dataset metadata", "/data"]]) {
      await press(detail.getByRole("link", { name: label, exact: true }));
      await page.waitForURL(`**${path}`);
      await page.goBack();
      await expectCase(reviewedTimeline, reviewed);
      assert.equal(await actor.inputValue(), "sam");
    }

    await press(actions.getByRole("button", { name: "Propose a 7-day suspension", exact: true }));
    assert.equal(await result.getAttribute("data-outcome"), "done");
    assert.match(await result.innerText(), /No account was suspended: the account service is not connected/);
    await expectCase(proposedTimeline, []);

    // Reload keeps the completed steps; a perspective without permission is denied again, then recovers.
    await page.reload();
    await focused("ac-title");
    await expectCase(proposedTimeline, []);
    await chooseActor("viewer");
    await restricted.waitFor();
    assert.equal(await detail.count(), 0);
    await chooseActor("sam");
    await expectCase(proposedTimeline, []);

    // Return to the queues lands on this case's opener, which reopens the same detail.
    await press(back);
    await focused("ac-open-security");
    await page.keyboard.press("Enter");
    await focused("ac-title");
    await expectCase(proposedTimeline, []);

    // An unknown or differently cased ID never falls back to SEC-0004.
    for (const wrong of ["sec-0004", "SEC-0005"]) {
      await page.goto(base + `/admin?case=${wrong}`);
      await root.getByRole("heading", { name: "Case unavailable" }).waitFor();
      assert.equal(await detail.count(), 0);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `security detail scrolls sideways by ${overflow}px at ${width}`);
    observations.push({ width, caseId: ID, recovery: ["role-denied", "stale-conflict", "review-latest", "report-back", "dataset-back",
      "reload", "role-denied-after-progress", "queue-return", "unknown-id"] });
    await page.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  console.log(JSON.stringify({ observations, writes: requests.length }, null, 2));
} finally {
  await browser.close();
}
