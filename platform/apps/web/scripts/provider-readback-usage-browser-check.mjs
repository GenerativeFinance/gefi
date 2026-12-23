// G03-S14 to S17: exact version and readback, grants and revocation, downstream usage, and the held licensed market
// data page (#100, #85, #101). Needs a running app in demo mode, for example:
//   GEFI_MODE=demo next build && next start -p 3518
//   WEB_TEST_URL=http://127.0.0.1:3518 CHROMIUM_EXECUTABLE_PATH=... node scripts/provider-readback-usage-browser-check.mjs
// Checks at 1440, 390 and 320 px: "4 of 4" and "3 of 4" readbacks with the differing row first, the disabled
// "Submit the grant" and Escape back to its opener; grant tiles 3/2/0/0 and 2/2/1/0, Cancel and Escape back to
// "Review revocation for GRT-0044" and the disabled "Revoke GRT-0044"; usage 22 = 20 + 2 with GRT-0046 at 0, two
// "Unavailable" rows, no 0.00 and the exact-values table equal to the chart; "Start stream" disabled and out of the
// tab order; no horizontal page scroll and no write or API request.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3518";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const READBACK = `${base}/data?dataset=DS-0131%401`;
const GRANTS = `${base}/data/sharing/grants?dataset=DS-0131%401`;
const USAGE = `${base}/data/usage?dataset=DS-0131%401`;
const checked = [];

async function noSidewaysScroll(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `${label}: page scrolls sideways by ${overflow}px`);
}
const focusedText = (page) => page.evaluate(() => (document.activeElement?.textContent ?? "").trim());
const hydrated = (page, selector) =>
  page.waitForFunction((s) => { const el = document.querySelector(s); return !!el && Object.keys(el).some((k) => k.startsWith("__react")); }, selector);
const tiles = (page) => page.locator("section[aria-labelledby='h-grants-summary'] .kv").allInnerTexts();

try {
  for (const width of [1440, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    const outbound = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (request.method() !== "GET" || url.pathname.startsWith("/api/")) outbound.push(`${request.method()} ${url.pathname}`);
    });

    // G03-S14 · match
    await page.goto(READBACK);
    await page.getByRole("heading", { name: "Exact version and readback" }).waitFor();
    await page.getByRole("status").filter({ hasText: "4 of 4 identities match" }).waitFor();
    const region = page.getByRole("region", { name: "Readback comparison" });
    assert.equal(await region.locator("tbody tr").count(), 4);
    assert.equal(await region.locator("tbody th[scope=row]").first().innerText(), "Snapshot ID");
    await noSidewaysScroll(page, `${width} readback match`);
    const review = page.getByRole("button", { name: "Review the grant for this version" });
    await hydrated(page, "#h-readback");
    await review.click();
    await page.getByRole("heading", { name: /Version confirmed\. Submit the grant for SNP-0031\?/ }).waitFor();
    assert.match(await focusedText(page), /^Version confirmed/);
    const submit = page.getByRole("button", { name: "Submit the grant" });
    assert.equal(await submit.isDisabled(), true);
    assert.match(await submit.evaluate((b) => document.getElementById(b.getAttribute("aria-describedby")).textContent), /nothing can be sent and nobody gains access/);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.getElementById("readback-grant-commit"));
    assert.equal(await focusedText(page), "Review the grant for this version");
    checked.push(`${width} S14 match, commit point and Escape`);

    // G03-S14 · mismatch
    await page.goto(`${READBACK}&readback=mismatch`);
    await page.getByRole("status").filter({ hasText: "3 of 4 identities match" }).waitFor();
    const first = page.getByRole("region", { name: "Readback comparison" }).locator("tbody tr").first();
    assert.equal(await first.locator("th").innerText(), "Schema SHA-256");
    assert.match(await first.innerText(), /b82d…31f4[\s\S]*b82d…77c0[\s\S]*No/);
    assert.equal(await page.getByRole("button", { name: "Review the grant for this version" }).count(), 0);
    await noSidewaysScroll(page, `${width} readback mismatch`);
    for (const state of ["notfound", "noaccess"]) {
      await page.goto(`${READBACK}&readback=${state}`);
      await page.getByRole("heading", { name: "Exact version and readback" }).waitFor();
      assert.equal(await page.getByRole("region", { name: "Readback comparison" }).count(), 0, state);
    }
    checked.push(`${width} S14 mismatch, notfound, noaccess`);

    // G03-S15 · grants and revocation review
    await page.goto(GRANTS);
    await page.getByRole("heading", { level: 1, name: "Grants, refusals and revocation" }).waitFor();
    assert.deepEqual((await tiles(page)).slice(0, 4), ["3", "2", "0", "0"]);
    await noSidewaysScroll(page, `${width} grants`);
    const rowAction = page.getByRole("button", { name: "Review revocation for GRT-0044" });
    await hydrated(page, "#h-grants-summary");
    await rowAction.click();
    await page.getByRole("heading", { name: "Revoke GRT-0044? Read what it affects first" }).waitFor();
    assert.match(await focusedText(page), /^Revoke GRT-0044\?/);
    const revoke = page.getByRole("button", { name: "Revoke GRT-0044" });
    assert.equal(await revoke.isDisabled(), true);
    await page.getByRole("button", { name: "Cancel" }).click();
    assert.equal(await focusedText(page), "Review revocation for GRT-0044");
    await rowAction.click();
    await page.getByRole("heading", { name: "Revoke GRT-0044? Read what it affects first" }).waitFor();
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.getElementById("grant-revocation-review"));
    assert.equal(await focusedText(page), "Review revocation for GRT-0044");
    await page.goto(`${GRANTS}&state=revoked`);
    await page.getByRole("status").filter({ hasText: "GRT-0044 is revoked" }).waitFor();
    assert.deepEqual((await tiles(page)).slice(0, 4), ["2", "2", "1", "0"]);
    assert.equal(await page.getByRole("region", { name: "Demo record · no request was sent" }).count(), 1);
    await page.goto(`${GRANTS}&state=expired`);
    await page.getByRole("heading", { name: /GRT-0046 expired/ }).waitFor();
    assert.deepEqual((await tiles(page)).slice(0, 4), ["2", "2", "0", "1"]);
    const effects = await page.getByRole("region", { name: "What revoking GRT-0044 affects" }).innerText();
    assert.match(effects, /\+1,196,313; runway 24\+/);
    assert.match(effects, /−1,446,713; runway 19 months/);
    checked.push(`${width} S15 tiles, Cancel/Escape focus return, disabled revoke`);

    // G03-S16 · usage
    await page.goto(USAGE);
    await page.getByRole("heading", { level: 1, name: "How your data has been used" }).waitFor();
    const usageTiles = await page.locator("section[aria-labelledby='h-usage-summary'] .kv").allInnerTexts();
    assert.deepEqual(usageTiles.slice(0, 3).map(Number), [22, 20, 2]);
    assert.equal(usageTiles[0] * 1, usageTiles[1] * 1 + usageTiles[2] * 1);
    const usage = page.getByRole("region", { name: "Usage by grant" });
    const g46 = usage.locator("tbody tr").filter({ has: page.locator("th", { hasText: "GRT-0046" }) });
    assert.match(await g46.innerText(), /\b0\b/);
    assert.equal(await usage.locator("tbody tr").filter({ hasText: "Unavailable" }).count(), 2);
    assert.doesNotMatch(await page.locator("main").innerText(), /(?<!not )0\.00/);
    const exact = await page.evaluate(() => [...document.querySelectorAll("#usage-exact tbody tr")].map((r) => [...r.children].map((c) => c.textContent.trim())));
    assert.deepEqual(exact, [
      ["GRT-0044 direct read", "14", "0"], ["GRT-0045 aggregate", "6", "0"], ["GRT-0046 aggregate", "0", "0"],
      ["REQ-0051 export", "0", "1"], ["REQ-0052 direct read", "0", "1"],
    ]);
    const bars = await page.evaluate(() => [...document.querySelectorAll("svg[aria-labelledby='h-usage-chart'] g text")].map((t) => t.textContent.trim()));
    assert.deepEqual(bars.filter((t) => /permitted$/.test(t)).map((t) => parseInt(t, 10)), exact.map((r) => Number(r[1])));
    assert.deepEqual(bars.filter((t) => /refused$/.test(t)).map((t) => parseInt(t, 10)), exact.map((r) => Number(r[2])));
    if (width === 320) assert.equal(await page.locator("#usage-exact").isVisible(), true, "320: exact table shown by default");
    else {
      assert.equal(await page.locator("#usage-exact").isVisible(), false);
      await hydrated(page, "[aria-controls='usage-exact']");
      await page.getByRole("button", { name: "Exact values table" }).click();
      assert.equal(await page.locator("#usage-exact").isVisible(), true);
    }
    await noSidewaysScroll(page, `${width} usage`);
    await hydrated(page, "input[aria-describedby='usage-period-help']");
    const fromField = page.getByLabel("From (UTC, YYYY-MM-DD)");
    await fromField.fill("2026-12-03");
    await page.getByRole("status").filter({ hasText: "Unavailable · the demo usage records cover 2 Dec to 10 Dec 2026 only" }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-describedby")), "usage-period-help");
    await fromField.fill("2026-12-02");
    await page.getByRole("status").filter({ hasText: "22 recorded events" }).waitFor();
    await page.goto(`${USAGE}&state=statement`);
    await page.getByRole("heading", { name: /usage only/ }).waitFor();
    assert.doesNotMatch(await page.locator("main").innerText(), /(?<!not )0\.00/);
    assert.equal(await page.getByRole("region", { name: "Statement lines" }).locator("tbody tr").filter({ hasText: "Unavailable" }).count(), 3);
    await page.goto(`${base}/data/usage?dataset=DS-0129%401`);
    await page.getByRole("heading", { name: "This version has never been shared" }).waitFor();
    assert.equal(await page.getByRole("region", { name: "Usage by grant" }).count(), 0);
    checked.push(`${width} S16 totals, chart = table, period, statement, not shared`);

    // G03-S17 · held
    await page.goto(`${base}/data/market-data`);
    await page.getByRole("heading", { level: 1, name: "Licensed market data" }).waitFor();
    const stream = page.getByRole("button", { name: "Start stream" });
    assert.equal(await stream.isDisabled(), true);
    const tabbable = [];
    await page.locator("main h1").focus().catch(() => {});
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      tabbable.push(await focusedText(page));
    }
    assert.ok(!tabbable.includes("Start stream"), "Start stream is skipped by Tab");
    assert.equal(await page.getByRole("region", { name: "Elements held" }).locator("tbody tr").count(), 6);
    await noSidewaysScroll(page, `${width} market data`);
    checked.push(`${width} S17 held`);

    assert.deepEqual(outbound, [], `${width}: no write or API request`);
    assert.deepEqual(errors, [], `${width}: no page errors`);
    await context.close();
  }
  console.log(JSON.stringify({ ok: true, checked }, null, 2));
} finally {
  await browser.close();
}
