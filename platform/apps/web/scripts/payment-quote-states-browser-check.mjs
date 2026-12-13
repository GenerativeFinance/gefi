// #127: WEB_TEST_URL=http://127.0.0.1:3287 node scripts/payment-quote-states-browser-check.mjs
// Exercises the retained synthetic quote states: expired, unavailable, truncated,
// an unknown example refusal, and return to the current quote after reload.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.env.WEB_TEST_URL || "http://127.0.0.1:3287";
const path = "/models/cross-border-payment-router";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const observations = [];
const cases = [
  ["Expired quote excluded", /Route H1>H2 is shown\. Route D was excluded because its quote had expired/, /EUR 79\.60/, /quote QD expired 2026-03-02 08:59:00 UTC/],
  ["Quote expired", /Every quoted route had expired by the request time/, /Landed amount\s*Unavailable/, /Request a new quote\. An expired quote is never reused or extended/],
  ["Route unavailable", /Every evaluated route is declared unavailable/, /D provider declared unavailable[\s\S]*H2 provider declared unavailable/, /after the declared outage ends/],
  ["Search truncated", /stopped after 1 of at most 1 candidate route\(s\)[\s\S]*not a finding that no route exists/, /Landed amount\s*Unavailable/, /wider search limit/, "Availability undetermined"],
];
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, timezoneId: "America/New_York" });
    const writes = [];
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => { if (request.method() !== "GET") writes.push(request.url()); });
    await page.goto(origin + path, { waitUntil: "networkidle" });
    const region = page.getByRole("region", { name: "Quote availability examples" });
    assert.match(await region.innerText(), /current quote is shown in the corridor readback above/);
    assert.match(await region.getByRole("link", { name: "Read the pinned quote-decision evidence and limitations" }).getAttribute("href"),
      /b95e13346ea72ddfff326a00c03911298be273d8\/platform\/evaluation\/GFM14-QUOTE-DECISION\.md$/);
    const states = [];
    for (const [label, summary, amount, recovery, heading = label] of cases) {
      await region.getByRole("navigation").getByRole("link", { name: label }).press("Enter");
      const state = region.getByRole("region", { name: heading });
      await state.waitFor();
      const text = await state.innerText();
      for (const pattern of [summary, amount, recovery]) assert.match(text, pattern);
      if (label !== "Expired quote excluded") assert.doesNotMatch(text, /Quoted landed amount|Estimated arrival/);
      assert.equal(await region.getByRole("link", { name: label, exact: true }).getAttribute("aria-current"), "true");
      await page.reload({ waitUntil: "networkidle" });
      assert.match(await state.innerText(), summary);
      states.push({ label, url: new URL(page.url()).search });
    }
    await region.getByRole("link", { name: "Return to the current quote" }).press("Enter");
    await region.getByText(/current quote is shown in the corridor readback above/).waitFor();
    assert.equal(await region.getByRole("alert").count(), 0);
    // Readback above is unchanged by the quote examples.
    assert.match(await page.getByRole("region", { name: "Quoted fees and amount" }).innerText(), /EUR 1,855.91/);

    await page.goto(origin + path + "?quote=live-quote", { waitUntil: "networkidle" });
    const alert = region.getByRole("alert");
    assert.match(await alert.innerText(), /live-quote is not in the retained set\. Nothing is shown for it/);
    assert.equal(await region.locator("[data-outcome]").count(), 0);
    await alert.getByRole("link", { name: "Return to the current quote" }).press("Enter");
    await page.waitForURL((url) => url.search === "");
    assert.equal(await region.getByRole("alert").count(), 0);

    const dimensions = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(dimensions[0] <= dimensions[1] + 1, `Horizontal page overflow at ${width}px: ${dimensions}`);
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    observations.push({ width, states, unknownExample: "refused with return link", writes: writes.length });
    await page.close();
  }
  console.log(JSON.stringify({ observations }, null, 2));
} finally {
  await browser.close();
}
