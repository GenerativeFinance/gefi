// #110: funding instruments, derived amounts and the simulated sponsor → contributor → reviewer journey,
// at 1440, 1024 and 390 px, using the keyboard for the journey.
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
    await page.getByLabel("Artifact to submit").selectOption("pr-unreachable");
    r = await press("Submit the deliverable");
    assert.equal(r.outcome, "submission_failed");
    assert.match(r.message, /your claim is kept/);
    assert.match(await text("journey-status"), /Claimed · claimant Mateo Silva/);
    step.push(r);
    await page.getByLabel("Artifact to submit").selectOption("pr-reachable");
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
    const log = await page.getByTestId("journey-log").locator("li").allInnerTexts();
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
  assert.deepEqual(errors, []);
  assert.deepEqual(requests.filter((r) => !/\/_next\//.test(r)), []);
  writeFileSync(`${output}/funding-programme.json`, JSON.stringify({ checks, errors, requests }, null, 2));
  console.log(JSON.stringify({ ok: true, widths: checks.map((c) => c.width), steps: checks[0].steps }, null, 2));
} finally {
  await browser.close();
}
