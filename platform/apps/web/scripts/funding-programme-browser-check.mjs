// #110: funding instruments, derived amounts and the simulated sponsor → contributor → reviewer journey,
// at 1440, 1024 and 390 px, using the keyboard for the journey. Then the four reference sections (#1566, #1567, #1569,
// #1573) at 1440, 390 and 320 px: the funding scope rule and the recorded grant notice, eligibility and award records.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-funding-programme";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
const requests = [];
page.on("pageerror", (error) => errors.push(String(error)));
page.on("request", (request) => {
  if (request.method() !== "GET") requests.push(`${request.method()} ${request.url()}`);
});
const checks = [];
const text = (testid) => page.getByTestId(testid).innerText();

try {
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/funding");
    const programme = page.getByTestId("funding-programme");
    const instrument = (name) => programme.getByRole("group", { name: "Funding instrument" }).getByRole("button", { name: new RegExp(`^${name}`) });

    // Task bounty is the default view: platform totals and a filter that can be empty without hiding the platform total.
    assert.equal(await instrument("Task bounty").getAttribute("aria-pressed"), "true");
    assert.match(await text("bounty-platform-total"), /Platform: 5 bounties\. 3 are open, claimed or in review, with USD 9,000\.00 in demo pledges\. None is escrowed\./);
    await page.getByLabel("Show", { exact: true }).selectOption("disputed");
    await page.getByTestId("bounty-filter-empty").waitFor();
    assert.match(await text("bounty-filter-empty"), /5 bounties exist outside this filter/);
    assert.match(await text("bounty-platform-total"), /Platform: 5 bounties/);
    await page.getByRole("button", { name: "Show all bounties" }).click();
    assert.match(await text("bounty-shown"), /Showing 5 of 5/);
    assert.match(await text("bounty-BNT-0004"), /Deadline passed/);
    assert.match(await text("bounty-BNT-0005"), /Withdrawn/);
    assert.match(await text("bounty-BNT-0008"), /Claimed[\s\S]*Priya Nair/);

    // Journey, keyboard only from here on. Each action moves focus to the result.
    const actor = page.getByLabel("Act as (demo participant)");
    const result = page.getByTestId("journey-result");
    const press = async (name) => {
      const button = page.getByTestId("bounty-journey").getByRole("button", { name, exact: true });
      await button.focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.activeElement?.getAttribute("data-testid") === "journey-result");
      return { outcome: await result.getAttribute("data-outcome"), message: await result.innerText() };
    };
    const as = async (id) => {
      await actor.focus();
      await actor.selectOption(id);
    };
    const step = [];

    // Wrong role: a contributor tries to post.
    await as("mateo");
    let r = await press("Post the bounty");
    assert.equal(r.outcome, "no_permission");
    assert.match(await text("journey-status"), /Draft · not posted/);
    step.push(r);
    await as("sponsor");
    step.push(await press("Post the bounty"));
    // Ineligible contributor, then the eligible one.
    await as("lena");
    r = await press("Claim it");
    assert.equal(r.outcome, "ineligible");
    step.push(r);
    await as("mateo");
    step.push(await press("Claim it"));
    // Failure and recovery: an unreachable artifact keeps the claim; a reachable one submits.
    await page.getByRole("radio", { name: /PR #214/ }).check();
    r = await press("Submit the deliverable");
    assert.equal(r.outcome, "submission_failed");
    assert.match(r.message, /your claim is kept/);
    assert.match(await text("journey-status"), /Claimed · claimant Mateo Silva/);
    step.push(r);
    await page.getByRole("radio", { name: /PR #212/ }).check();
    step.push(await press("Submit the deliverable"));
    // Contributor cannot accept their own work.
    r = await press("Accept the submission");
    assert.equal(r.outcome, "no_permission");
    step.push(r);
    await as("tomas");
    r = await press("Request changes");
    assert.equal(r.outcome, "done");
    assert.match(await text("journey-status"), /Changes requested/);
    step.push(r);
    await as("mateo");
    step.push(await press("Submit the deliverable"));
    await as("tomas");
    r = await press("Accept the submission");
    assert.equal(r.outcome, "done");
    step.push(r);
    const reward = await text("journey-reward");
    assert.match(reward, /USD 2,000\.00: payment integration unavailable\. Nothing was escrowed or paid\./);
    assert.match(await text("journey-status"), /Accepted/);
    assert.doesNotMatch(await page.getByTestId("bounty-journey").innerText(), /\bPaid\b/);
    await page.getByTestId("bounty-journey").getByText(/Simulation log/).click();
    const log = await page.getByTestId("journey-log").locator("tbody tr").allInnerTexts();
    assert.equal(log.length, 10);
    if (width === 1440) await page.screenshot({ path: `${output}/journey-accepted-${width}.png`, fullPage: true });

    // Sponsorship: amounts derived from fixtures, identities listed.
    await instrument("R&D sponsorship").focus();
    await page.keyboard.press("Enter");
    await page.getByTestId("instrument-rd_sponsorship").waitFor();
    assert.match(await text("amount-target"), /USD 30,000\.00/);
    assert.match(await text("amount-committed"), /USD 12,500\.00/);
    assert.match(await text("amount-available"), /USD 0\.00/);
    assert.match(await text("amount-paid"), /USD 0\.00/);
    assert.match(await text("committed-share"), /42% of target committed[\s\S]*PLG-04[\s\S]*has no agreement/);
    const identities = await page.getByTestId("amount-checks").locator("li").allInnerTexts();
    assert.equal(identities.length, 4);
    assert.ok(identities.every((line) => line.startsWith("Holds")), identities.join("\n"));
    await page.screenshot({ path: `${output}/sponsorship-${width}.png`, fullPage: true });

    // Investment: planned and undefined, with no control to contribute.
    await instrument("Investment product").click();
    const planned = page.getByTestId("investment-planned");
    await planned.waitFor();
    assert.equal(await planned.getByRole("button").count(), 0);
    assert.match(await planned.innerText(), /No return, yield or performance figure is shown/);
    await instrument("Licence revenue").click();
    assert.match(await text("instrument-unavailable"), /Payouts/);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `page scrolls sideways by ${overflow}px at ${width}`);
    checks.push({ width, steps: step.map((s) => s.outcome), log, reward, identities });
  }
  // Reference sections. They hold no control at all: no button, link, field or form, at any width and in any demo state.
  const reference = [];
  const SECTIONS = ["funding-scope", "grant-notice", "grant-eligibility", "grant-award"];
  for (const [width, path] of [[1440, "/funding"], [390, "/funding"], [320, "/funding"], [320, "/funding?state=hub.empty"]]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + path);
    // In the "nothing on the project" demo state the programme records are hidden; the reference sections must stay.
    if (path !== "/funding") await page.getByTestId("funding-programme-hidden").waitFor();
    for (const id of SECTIONS) {
      const section = page.getByTestId(id);
      await section.waitFor();
      assert.equal(await section.locator("button, a, input, select, textarea, form").count(), 0, `${id} holds a control`);
      assert.equal(await section.getByRole("heading", { level: 2 }).count(), 1);
      const box = await section.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return { left: rect.left, right: rect.right, inner: node.scrollWidth - node.clientWidth, view: document.documentElement.clientWidth };
      });
      assert.ok(box.left >= 0 && box.right <= box.view + 0.5 && box.inner <= 0, `${id} does not fit at ${width}px: ${JSON.stringify(box)}`);
      for (const summary of await section.locator("summary").all()) assert.ok((await summary.boundingBox()).height >= 44, `${id} summary is under 44px at ${width}`);
      assert.doesNotMatch(await section.innerText(), /certif|complian/i);
      // On a phone a sentence gets the width of the card, never a third of it, and keeps its column name.
      if (width < 640) assert.deepEqual(await section.evaluate((node) => [...node.querySelectorAll("tbody td")].filter((cell) => cell.innerText.length > 60 && (cell.getBoundingClientRect().width < 200 || !cell.dataset.label)).map((cell) => cell.innerText.slice(0, 60))), [], `${id}: squeezed sentences at ${width}`);
    }

    // #1566: six kinds in words, nothing allowed, no scope-review or referral control.
    const scope = page.getByTestId("funding-scope");
    assert.match(await scope.innerText(), /Nothing is allowed today/);
    assert.match(await scope.innerText(), /No server enforces this rule/);
    const kinds = await page.getByTestId("funding-scope-table").locator("tbody tr").allInnerTexts();
    assert.equal(kinds.length, 6);
    assert.deepEqual(kinds.map((row) => row.split(/\n|\t/)[0].trim()), ["Grant", "R&D sponsorship", "Task bounty", "Licensing", "Loan", "Equity"]);
    // Two columns per row: the product as it runs, then the invented notice kept apart. Only the grant row differs.
    for (const row of kinds.slice(1)) assert.match(row, /Not offered: 5 actions\.[\s\S]*Blocked: 11 actions\.[\s\S]*Not offered: 5 actions\.[\s\S]*Blocked: 11 actions\./, row);
    assert.match(kinds[0], /Not offered: 5 actions\.[\s\S]*Blocked: 11 actions\.[\s\S]*Not offered: 4 actions\.[\s\S]*Blocked: 1 action\. No reviewed policy covers this[\s\S]*\(Review\)[\s\S]*Blocked: 11 actions\./);
    assert.doesNotMatch(await page.getByTestId("funding-scope-table").innerText(), /Review only|Allowed|Permitted/);
    assert.match(await text("funding-scope-unavailable-actions"), /Ask for a scope review\. Unavailable\. No route receives such a request, and who decides is not settled\./);
    assert.equal(await page.getByTestId("funding-scope-referral-needs").locator("li").count(), 7);
    assert.match(await text("funding-scope-owner-answer"), /Legal counsel has not reviewed this answer, and nothing in the product applies it\./);

    // #1567: invented notices, zone and UTC on separate lines, withdrawn notice keeps its revisions, export held.
    assert.match(await text("grant-notice-label"), /These are invented notices, not real calls\./);
    assert.match(await text("grant-notice"), /No live source is connected\./);
    assert.match(await text("grant-notice-settings"), /checked recently for 24 hours[\s\S]*The product has no decided freshness limit\./);
    const us = await text("grant-notice-SYNTHETIC-US-001");
    assert.match(us, /withdrawn at the end of the replay/);
    for (const revision of ["original", "correction-0", "amendment-1", "amendment-2", "amendment-3", "withdrawal"]) assert.ok(us.includes(revision), revision);
    assert.match(us, /2026-11-02T17:00:00 as written in the notice, zone America\/New_York/);
    assert.match(us, /2 Nov 2026, 22:00 UTC/);
    assert.match(us, /16 Nov 2026, 22:00 UTC/);
    assert.match(us, /Time zone not given/);
    assert.match(us, /happens twice when the clocks go back/);
    const eu = await text("grant-notice-SYNTHETIC-EU-001");
    assert.match(eu, /forecast at the end of the replay/);
    assert.match(eu, /No time given: a date alone sets no moment/);
    assert.ok((eu.match(/Not given by the notice/g) ?? []).length >= 4, eu);
    assert.match(eu, /EEA \(the notice’s own term, not a list of countries\)/);
    assert.equal(await page.getByTestId("grant-notice-steps").locator("tbody tr").count(), 11);
    assert.match(await text("grant-notice-step-conflicting-revision"), /Refused whole: the same revision name arrived with different content\. Nothing changes\./);
    assert.match(await text("grant-notice-step-incomplete-refresh"), /Refresh incomplete/);
    assert.match(await text("grant-notice-unavailable-actions"), /Export a notice for an application\. Unavailable\./);

    // #1569: unknown and not met are different words; nothing is scored; no save or apply control.
    assert.match(await text("grant-eligibility-label"), /This is a reference replay, not a shortlist\./);
    assert.match(await text("grant-eligibility-all-met"), /SYNTHETIC-US-001, revision original[\s\S]*fixture-profile-a, revision profile-v1[\s\S]*Met/);
    assert.match(await text("grant-eligibility-matching-one-cent-short"), /Not met/);
    assert.match(await text("grant-eligibility-matching-missing"), /Unknown/);
    assert.doesNotMatch(await text("grant-eligibility-matching-missing"), /Not met/);
    assert.match(await text("grant-eligibility-notice-replaced"), /Not assessed: replaced/);
    assert.match(await text("grant-eligibility-forecast-notice"), /Not assessed: forecast/);
    const order = await page.getByTestId("grant-eligibility-order").locator("tbody tr").allInnerTexts();
    assert.match(order[0], /^1\. SYNTHETIC-US-001/);
    assert.match(order[1], /^2\. SYNTHETIC-EU-001[\s\S]*No closing moment/);
    assert.doesNotMatch(await text("grant-eligibility"), /\d+\s?%|probab|likel|ranked/i);
    assert.match(await text("grant-eligibility-unavailable-actions"), /Save a shortlist or a search\. Unavailable\.[\s\S]*Apply\. Unavailable\./);
    // The reasons sit in closed details: opening one with the keyboard shows the reference's own sentence.
    const detail = page.getByTestId("grant-eligibility").locator("summary", { hasText: "The applicant type is not on the notice's list" });
    await detail.focus();
    await page.keyboard.press("Enter");
    await page.getByText("Not met (explicit exclusion)").waitFor();
    assert.match(await text("grant-eligibility"), /The profile value is outside the listed scope\./);

    // #1573: the worked figures, the review state, refusals without figures.
    assert.match(await text("grant-award-label"), /These are invented records, not an award of this project\./);
    assert.match(await text("grant-award-review"), /independent review required\. Nobody has reviewed these figures/);
    const worked = await text("grant-award-worked");
    assert.match(worked, /Of USD 100,000\.00 awarded, USD 40,000\.00 has been received, so USD 60,000\.00 is still outstanding\./);
    assert.match(worked, /USD 15,000\.00 went on eligible costs, so USD 25,000\.00 is unspent\.[\s\S]*unrelated payroll is USD 0\.00\./);
    assert.equal(await page.getByTestId("grant-award-computed").locator("tbody tr").count(), 6);
    assert.match(await text("grant-award-split-two-awards-award-2"), /USD 4,000\.00/);
    const refusedRows = await page.getByTestId("grant-award-refused").locator("tbody tr").allInnerTexts();
    assert.equal(refusedRows.length, 13);
    for (const row of refusedRows) assert.doesNotMatch(row, /USD|EUR/, row);
    assert.match(await text("grant-award-bank-reference-twice"), /same bank reference[\s\S]*DUPLICATE_SETTLEMENT/);
    assert.match(await text("grant-award-unavailable-actions"), /Record an award, a receipt or an expense\. Unavailable\./);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    // 390 and wider must not scroll sideways (as above). At 320 the page's older sections are outside this check, so the
    // figure is recorded and each reference section is held to the viewport on its own.
    if (width >= 390) assert.ok(overflow <= 0, `page scrolls sideways by ${overflow}px at ${width}`);
    await page.getByTestId("grant-notice").screenshot({ path: `${output}/grant-notice-${width}${path === "/funding" ? "" : "-empty"}.png` });
    await page.getByTestId("grant-award").screenshot({ path: `${output}/grant-award-${width}${path === "/funding" ? "" : "-empty"}.png` });
    reference.push({ width, path, kinds: kinds.length, refused: refusedRows.length, overflow });
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(requests.filter((r) => !/\/_next\//.test(r)), []);
  writeFileSync(`${output}/funding-programme.json`, JSON.stringify({ checks, reference, errors, requests }, null, 2));
  console.log(JSON.stringify({ ok: true, widths: checks.map((c) => c.width), steps: checks[0].steps }, null, 2));
} finally {
  await browser.close();
}
