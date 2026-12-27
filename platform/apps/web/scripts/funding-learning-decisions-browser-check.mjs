// G09 · Funding and learning decisions (#110, #111): the board's journey at 1440, 390 and 320 px.
// Overview → brief with subject → requests and pledges → sponsorship chart and draft pledge → bounty search and the
// BNT-0007 review → held money pages → learning paths → held certificates and groups. Checks one h1 per page, no
// sideways scroll, no page errors, no non-GET request, and that every held action is inert.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3609";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-g09-decisions";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const requests = [];
const results = [];

async function layout(page, label) {
  await page.locator("h1").first().waitFor();
  const h1 = await page.locator("h1").count();
  assert.equal(h1, 1, `${label}: one h1, found ${h1}`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, `${label}: page scrolls sideways by ${overflow}px`);
}

async function heldInert(page, label) {
  const action = page.getByTestId("held-action");
  assert.equal(await action.getAttribute("aria-disabled"), "true", `${label}: held action is aria-disabled`);
  const reason = await action.getAttribute("aria-describedby");
  assert.match(await page.locator(`#${reason}`).innerText(), /Unavailable until decided/);
  const before = page.url();
  const sent = requests.length;
  await action.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  await action.click({ force: true });
  assert.equal(page.url(), before, `${label}: held action navigates nowhere`);
  assert.equal(requests.length, sent, `${label}: held action sends nothing`);
  assert.doesNotMatch(await page.locator("main, body").first().innerText(), /\b(Paid to Mateo|Collected USD|Certificate issued|Joined the group)\b/);
}

try {
  for (const width of [1440, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    page.on("request", (request) => {
      if (request.method() !== "GET") requests.push(`${request.method()} ${request.url()}`);
    });
    const text = (id) => page.getByTestId(id).innerText();

    // G09-S01 overview: tiles derived from fixtures, four instruments, eight-word ledger.
    await page.goto(`${base}/funding`);
    await layout(page, `/funding ${width}`);
    const overview = page.getByTestId("funding-overview");
    await overview.waitFor();
    assert.match(await overview.innerText(), /USD 12,500\.00 committed of USD 30,000\.00 target \(42%\)/);
    assert.match(await overview.innerText(), /5 · 3 open, claimed or in review · USD 9,000\.00 in demo pledges/);
    assert.match(await text("funding-overview-state"), /You are looking at demo records/);
    assert.equal(await page.getByTestId("fo-card-licence_revenue").getByRole("link").count(), 0, "licence revenue has no action");
    assert.match(await text("fo-card-licence_revenue"), /Planned\. Nothing to open yet\./);
    assert.equal(await page.getByTestId("fo-ledger").locator("tbody tr").count(), 8);
    // Not-a-member and unavailable are labelled demo states; unavailable never shows 0.
    await page.goto(`${base}/funding?state=hub.unavailable`);
    assert.match(await text("funding-overview-state"), /Demo state · no service exists[\s\S]*Totals could not be read/);
    assert.match(await overview.innerText(), /Unavailable · records did not load/);
    // The records below the overview are withheld too, so the page never shows totals its notice says are absent.
    for (const hub of ["unavailable", "nomember", "empty"]) {
      if (hub !== "unavailable") await page.goto(`${base}/funding?state=hub.${hub}`);
      await page.getByTestId("funding-programme-hidden").waitFor();
      assert.equal(await page.getByTestId("funding-programme").count(), 0, `hub.${hub}: no sponsorship or bounty records`);
      assert.doesNotMatch(await page.locator("main:has(h1)").innerText(), /USD 9,000\.00|USD 12,500\.00|Platform: 5 bounties/, `hub.${hub}: no totals`);
    }
    if (width === 1440) await layout(page, `/funding?state=hub.empty ${width}`);
    // A real reload clears briefs kept in tab memory, and the brief says so (G09-S02 "After a refresh", live).
    await page.goto(`${base}/funding`);
    assert.equal(await page.getByTestId("brief-state").count(), 0, "a first load is not reported as a refresh");
    await page.reload();
    await page.getByTestId("brief-state").filter({ hasText: "Retained briefs for PRJ-014: none" }).waitFor();
    assert.doesNotMatch(await text("brief-state"), /Demo state/);

    // G09-S02 brief: the subject field is pre-chosen from a bot card; invalid brief keeps the rest.
    await page.goto(`${base}/funding/investment`);
    await layout(page, `/funding/investment ${width}`);
    await page.waitForFunction(() => document.activeElement?.tagName === "H1", null, { timeout: 5000 }); // focus lands on the heading
    await heldInert(page, "investment");
    assert.doesNotMatch(await page.locator("main:has(h1)").innerText(), /\d+(\.\d+)?\s?%\s*(return|ROI|yield)/i, "no return figure");
    await page.getByRole("link", { name: "Write a brief" }).nth(1).click();
    await page.waitForURL(/subject=bot/);
    assert.equal(await page.getByLabel("What the work is about", { exact: true }).inputValue(), "bot");
    await page.getByRole("button", { name: "Fill in the example brief" }).click();
    await page.getByLabel("Requested amount (USD)", { exact: true }).fill("-5");
    await page.getByLabel("Ownership and rights", { exact: true }).fill("");
    await page.getByRole("button", { name: "Review the brief" }).click();
    await page.getByRole("heading", { name: "2 problems to fix before review" }).waitFor();
    await page.getByLabel("Requested amount (USD)", { exact: true }).fill("4000");
    await page.getByLabel("Ownership and rights", { exact: true }).fill("Contributor licenses the code under Apache-2.0; Northwind keeps its data");
    await page.getByRole("button", { name: "Review the brief" }).click();
    await page.getByRole("button", { name: "Retain this reviewed brief" }).click();
    await page.getByText(/reviewed and kept in this tab\. Nothing was submitted, awarded or paid\./).waitFor();

    // G09-S03 requests: in-tab briefs, search with three distinct empty states, pledge not collected.
    await page.getByRole("link", { name: "Your requests and pledges" }).first().click();
    await page.waitForURL(/\/funding\/requests/);
    await layout(page, `/funding/requests ${width}`);
    assert.match(await text("requests-state"), /1 brief in this tab\. Refreshing clears them\./);
    // The example brief retained above equals the first example (the example sets the subject back to a model),
    // so keeping the three examples adds two and no duplicate.
    await page.getByRole("button", { name: "Keep the three example briefs in this tab (demo)" }).click();
    assert.match(await text("req-count"), /3 of 3 requests/);
    assert.match(await page.locator("main:has(h1)").innerText(), /USD 17,000\.00 · a request, not money/);
    const search = page.getByLabel("Search your requests");
    await search.fill("derivatives");
    assert.match(await text("req-count"), /0 of 3 requests/);
    assert.match(await text("requests-state"), /No funding requests match[\s\S]*3 briefs exist outside this search/);
    await search.press("Escape");
    assert.match(await text("req-count"), /3 of 3 requests/);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "req-search");
    assert.match(await text("pledge-PLG-01"), /Not available · collection is not connected/);
    assert.doesNotMatch(await page.locator("main:has(h1)").innerText(), /\b0 requests\b/);
    await page.goto(`${base}/funding/requests?state=posted`);
    assert.match(await text("requests-state"), /Demo state · no service exists[\s\S]*Posted as REQ-0012/);

    // G09-S04 sponsorship: chart with exact values, draft pledge preview and refusal, totals unchanged.
    await page.goto(`${base}/funding?instrument=rd_sponsorship`);
    const chart = page.getByTestId("sponsorship-chart");
    await chart.getByRole("button", { name: "Exact values table" }).click();
    assert.equal(await chart.getByRole("button", { name: "Exact values table" }).getAttribute("aria-expanded"), "true");
    assert.match(await chart.locator("table").innerText(), /Target\s+USD 30,000\.00[\s\S]*All pledges\s+USD 20,000\.00[\s\S]*Committed\s+USD 12,500\.00[\s\S]*Available\s+USD 0\.00[\s\S]*Paid\s+USD 0\.00/);
    await page.getByLabel("Pledge amount (USD)").fill("20000");
    await page.getByRole("button", { name: "Keep a draft pledge" }).click();
    await page.waitForFunction(() => document.activeElement?.getAttribute("data-testid") === "pledge-refused");
    assert.match(await text("pledge-refused"), /USD 32,500\.00, above the USD 30,000\.00 target\. The most that can still be committed is USD 17,500\.00/);
    await page.getByLabel("Pledge amount (USD)").fill("2500");
    await page.getByRole("button", { name: "Keep a draft pledge" }).click();
    assert.match(await text("pledge-status"), /Draft pledge kept in this tab\. The totals above did not change\.[\s\S]*committed would be USD 15,000\.00 \(50% of target\)/);
    assert.match(await text("amount-committed"), /USD 12,500\.00/);
    await page.goto(`${base}/funding?state=sponsorship.recorded`);
    assert.match(await text("sponsorship-recorded-note"), /PLG-05 was not recorded[\s\S]*committed USD 12,500\.00 \(42% of target\)/);
    assert.match(await text("amount-committed"), /USD 12,500\.00/);
    await page.goto(`${base}/funding?state=sponsorship.denied`);
    assert.match(await text("sponsorship-state"), /You cannot open this sponsorship/);
    assert.equal(await page.getByTestId("amount-committed").count(), 0, "a non-member sees no amounts");

    // G09-S05 / S06 / S07: search, then the BNT-0007 journey to "Accepted on second review" by keyboard.
    await page.goto(`${base}/funding`);
    await page.getByLabel("Search bounties").fill("receivables");
    assert.match(await text("bounty-shown"), /Showing 1 of 5/);
    await page.getByLabel("Search bounties").press("Escape");
    assert.match(await text("bounty-shown"), /Showing 5 of 5/);
    await page.getByRole("button", { name: "Try the simulated journey, BNT-0007" }).click();
    await page.waitForFunction(() => document.activeElement?.id === "fp-j");
    assert.match(await page.locator("#fp-j").innerText(), /Simulated journey · BNT-0007 Receivables-lag step/);
    const actor = page.getByLabel("Act as (demo participant)");
    const press = async (name) => {
      const button = page.getByTestId("bounty-journey").getByRole("button", { name, exact: true });
      await button.focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.activeElement?.getAttribute("data-testid") === "journey-result");
      return { outcome: await page.getByTestId("journey-result").getAttribute("data-outcome"), message: await text("journey-result") };
    };
    await actor.selectOption("sponsor");
    await press("Post the bounty");
    await actor.selectOption("lena");
    assert.equal((await press("Claim it")).outcome, "ineligible");
    await actor.selectOption("mateo");
    await press("Claim it");
    await page.getByRole("radio", { name: /PR #214/ }).check();
    let r = await press("Submit the deliverable");
    assert.equal(r.outcome, "submission_failed");
    assert.match(r.message, /GeFi cannot read PR #214/);
    await page.getByRole("radio", { name: /PR #212/ }).check();
    assert.match(await text("journey-evidence"), /Evidence attached · not yet submitted/);
    r = await press("Submit the deliverable");
    assert.match(r.message, /Submission 1 linked to PR #212 @ 5be0d14 · MDL-0007 v1.4-draft · RUN-2296\. Waiting for review\./);
    assert.match(await text("journey-review"), /Review the submission · BNT-0007[\s\S]*0 of 1 used/);
    await actor.selectOption("tomas");
    await press("Request changes");
    await actor.selectOption("mateo");
    await press("Submit the deliverable");
    await actor.selectOption("tomas");
    assert.equal((await press("Request changes")).outcome, "not_now");
    await press("Reject the submission");
    await actor.selectOption("mateo");
    await press("Dispute the rejection");
    await actor.selectOption("tomas");
    assert.equal((await press("Overturn: accept on second review")).outcome, "no_permission");
    await actor.selectOption("second");
    r = await press("Overturn: accept on second review");
    assert.match(r.message, /Accepted on second review/);
    assert.match(await text("journey-reward"), /Reward USD 4,000\.00: payment integration unavailable\. Nothing was escrowed or paid\./);
    assert.doesNotMatch(await page.getByTestId("bounty-journey").innerText(), /\bPaid\b/);
    await page.getByTestId("bounty-journey").getByText(/Simulation log/).first().click();
    const log = await page.getByTestId("journey-log").locator("tbody tr").allInnerTexts();
    // The board's 10 steps (8 done, 2 refused) plus two extra refusals exercised here: Lena Park's claim and the
    // second change request.
    assert.equal(log.length, 12);
    assert.equal(log.filter((row) => /Refused/.test(row)).length, 4);
    if (width === 1440) await page.screenshot({ path: `${output}/journey-${width}.png`, fullPage: true });
    // Open review lands on the review heading with steps 1–4 replayed.
    await page.goto(`${base}/funding`);
    await page.getByRole("button", { name: "Open review, BNT-0007" }).click();
    await page.waitForFunction(() => document.activeElement?.id === "fp-review");
    assert.match(await text("journey-status"), /Submission in review · claimant Mateo Silva/);
    await layout(page, `/funding journey ${width}`);

    // Held money pages: decision panels only.
    for (const path of ["/funding/collection", "/funding/payouts"]) {
      await page.goto(base + path);
      await layout(page, `${path} ${width}`);
      await heldInert(page, path);
    }
    assert.match(await page.locator("main:has(h1)").innerText(), /Not available · no payout provider is connected/);

    // G09-S11 / S12: guide → path link, session marks, resume, chart and table.
    await page.goto(`${base}/learn?guide=runway`);
    await layout(page, `/learn ${width}`);
    await page.getByTestId("guide-path-link").getByRole("link").click();
    await page.waitForURL(/\/learn\/paths/);
    await layout(page, `/learn/paths ${width}`);
    assert.match(await text("paths-state"), /No steps marked in this session[\s\S]*0 of 5/);
    await page.getByRole("button", { name: /Mark the example steps/ }).click();
    assert.match(await text("path-LP-01"), /2 of 3 marked · 67%/);
    assert.match(await text("path-LP-02"), /Not started · 0 of 2/);
    assert.match(await text("paths-state"), /Resume LP-01 at step 3/);
    const pathsChart = page.getByTestId("paths-chart");
    await pathsChart.getByRole("button", { name: "Exact values table" }).click();
    assert.match(await pathsChart.locator("table").innerText(), /LP-01\s+2\s+3[\s\S]*LP-02\s+0\s+2/);
    await page.getByRole("link", { name: "Resume at step 3, LP-01" }).click();
    await page.waitForURL(/doc=scenarios/);
    await page.getByTestId("reference-path-step").getByRole("button", { name: "Mark read in this session" }).click();
    await page.goto(`${base}/learn/paths`);
    assert.match(await text("paths-state"), /No steps marked in this session/, "a new load keeps no marks and invents no history");
    await page.reload();
    await page.getByTestId("paths-state").filter({ hasText: "Progress was not saved" }).waitFor();
    assert.match(await text("paths-state"), /0 of 5 steps are marked/);
    assert.doesNotMatch(await text("paths-state"), /Demo state/);
    await page.goto(`${base}/learn/paths?state=saved`);
    assert.match(await text("paths-state"), /Demo state · no service exists[\s\S]*Progress saved to your account/);

    // Held learning pages.
    for (const path of ["/learn/certificates", "/community/groups"]) {
      await page.goto(base + path);
      await layout(page, `${path} ${width}`);
      await heldInert(page, path);
      // Read marks on the certificates page are this tab's own count (a fresh load holds none), never an example.
      if (path === "/learn/certificates") assert.match(await text("certs-read-marks"), /^0 of 5 steps · this session only/);
    }
    assert.match(await page.locator("main:has(h1) dl").first().innerText(), /Report drafts\s+0 · kept in page memory only/);
    // The report draft stays in page memory.
    await page.getByRole("button", { name: /Prepare a report draft for “Why did this changed-assumption/ }).click();
    await page.getByRole("button", { name: "Keep an unsubmitted report draft" }).click();
    await page.getByRole("alert").filter({ hasText: "Describe the concern in up to 2000 characters" }).waitFor();
    await page.getByLabel("Report concern").fill("The prompt does not say which growth rates were compared.");
    await page.getByRole("button", { name: "Keep an unsubmitted report draft" }).click();
    await page.getByText("Kept in page memory only. No moderator was contacted; reloading clears this draft.").waitFor();
    await page.locator("main:has(h1) dl").first().filter({ hasText: /1 · kept in page memory only/ }).waitFor(); // The count follows the message.
    assert.match(await page.locator("main:has(h1) dl").first().innerText(), /Report drafts\s+1 · kept in page memory only/);
    if (width !== 1440) await page.screenshot({ path: `${output}/groups-${width}.png`, fullPage: true });

    // No learning page names a data-sharing method.
    for (const path of ["/learn/paths", "/learn/certificates", "/community/groups"]) {
      await page.goto(base + path);
      assert.doesNotMatch(await page.locator("main:has(h1)").innerText(), /FZKML|federation/i, `${path} names no data-sharing method`);
    }
    results.push({ width, ok: true });
    await page.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(requests.filter((r) => !/\/_next\/|__nextjs|_rsc=/.test(r)), []);
  writeFileSync(`${output}/g09-decisions.json`, JSON.stringify({ results, errors, requests }, null, 2));
  console.log(JSON.stringify({ ok: true, widths: results.map((r) => r.width) }));
} finally {
  await browser.close();
}
