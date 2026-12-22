// G03-S01 "Your provider profile" (#100). Needs a running production build:
//   GEFI_MODE=demo next build && next start -p 3517
//   WEB_TEST_URL=http://127.0.0.1:3517 CHROMIUM_EXECUTABLE_PATH=... node scripts/provider-profile-browser-check.mjs
// Checks each ?state at 1440, 390 and 320 px: heading and copy, no count where the profile is not read, no table
// without write permission, "No registered datasets" when empty, named row actions in Tab order, the real offline
// state, no horizontal page scroll, and no write or API request.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3517";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const STATES = {
  enrolled: { title: "You are enrolled as a provider for this workspace", count: "2", table: true, cta: "Connect a source" },
  noprofile: { title: "No provider profile for this workspace yet", count: null, table: true, cta: "Prepare a local draft" },
  pending: { title: "Your enrolment request is waiting for a decision", count: "None · writes wait for enrolment", table: true, cta: "Prepare a local draft" },
  lapsed: { title: "Your provider enrolment is no longer current", count: "2 · still readable", table: true, cta: "See what was refused", alert: true },
  denied: { title: "You can read datasets here but not provide them", count: null, table: false, cta: "Open dataset inputs", alert: true },
  offline: { title: "You are offline", count: null, table: true, cta: "Retry" },
  empty: { title: "You are enrolled and have not registered a dataset yet", count: "0", table: true, cta: "Connect a source" },
  unavailable: { title: "Your provider profile could not be read", count: "Unknown", table: true, cta: "Try again" },
};
const checked = [];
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
    const focusedName = () => page.evaluate(() => {
      const el = document.activeElement;
      return el ? (el.getAttribute("aria-label") || el.textContent || "").trim() : "";
    });
    for (const [key, expected] of Object.entries(STATES)) {
      await page.goto(`${base}/data/provider?state=${key}`);
      await page.getByRole("heading", { level: 1, name: "Your provider profile" }).waitFor();
      const summary = page.getByRole(expected.alert ? "alert" : "status").filter({ hasText: expected.title });
      await summary.waitFor();
      await summary.getByRole("heading", { level: 2, name: expected.title }).waitFor();
      const ctaRole = expected.cta === "Retry" || expected.cta === "Try again" ? "button" : "link";
      const card = page.getByRole("region", { name: expected.title });
      assert.equal(await card.getByRole(ctaRole, { name: expected.cta, exact: true }).count(), 1, `${key}: primary action`);
      await page.getByText("Demo fixture · no enrolment service").waitFor();
      await page.getByText("No enrolment read and no provider dataset read is connected to this page.", { exact: false }).waitFor();

      const tiles = page.locator(".kpi");
      const labels = await tiles.locator(".kl").allInnerTexts();
      const countTile = tiles.filter({ has: page.locator(".kl", { hasText: /^Registered datasets$/ }) });
      if (expected.count === null) assert.equal(await countTile.count(), 0, `${key}: no dataset count shown`);
      else assert.equal((await countTile.locator(".kv").innerText()).trim(), expected.count, `${key}: dataset count`);
      // "Local drafts in this tab" is read from this tab, so 0 there is a known value.
      for (const value of await tiles.filter({ hasNot: page.locator(".kl", { hasText: /^Local drafts in this tab$/ }) }).locator(".kv").allInnerTexts())
        if (["noprofile", "pending", "offline", "unavailable", "denied"].includes(key)) assert.doesNotMatch(value, /^0(\s|$)/, `${key}: no unknown value reads 0`);
      assert.ok(labels.length > 0);

      const region = page.getByRole("region", { name: "Datasets you provide" });
      if (!expected.table) {
        assert.equal(await region.count(), 0, `${key}: no table without write permission`);
      } else {
        await region.waitFor();
        if (key === "empty") await region.getByText("No registered datasets.", { exact: false }).waitFor();
        const rowActions = region.getByRole("link");
        if (key === "enrolled" || key === "lapsed") {
          await region.getByRole("link", { name: "Open version for Billing export", exact: true }).waitFor();
          await region.getByRole("link", { name: "Check rights for Bank statement", exact: true }).waitFor();
          assert.equal(await rowActions.count(), 2, `${key}: one action per registered dataset (no local draft in a fresh tab)`);
          await region.getByText("3 active grants, 1 of them unused").waitFor();
          await region.getByText("Unknown · no policy recorded").waitFor();
          // Tab order: the primary action, then the table region, then each row action.
          const cta = card.getByRole("link", { name: expected.cta, exact: true });
          await cta.focus();
          await page.keyboard.press("Tab");
          assert.equal(await region.evaluate((el) => el === document.activeElement), true, `${key}: the table region follows the primary action`);
          await page.keyboard.press("Tab");
          assert.equal(await focusedName(), "Open version for Billing export");
          await page.keyboard.press("Tab");
          assert.equal(await focusedName(), "Check rights for Bank statement");
          if (width < 640) {
            const box = await region.getByRole("link", { name: "Open version for Billing export" }).boundingBox();
            assert.ok(box && box.height >= 44, `row action is at least 44 px tall at ${width} (${box?.height})`);
          }
          await page.getByRole("navigation", { name: "Provider page actions" }).getByRole("link", { name: "Licensed market data (held)" }).waitFor();
        } else {
          assert.equal(await rowActions.count(), 0, `${key}: a fresh tab holds no local draft, so no row`);
        }
      }
      if (key === "enrolled") {
        await page.getByText("Unavailable · no quality check has run for these versions").waitFor();
        await page.getByText("Not shown here · payments not implemented").waitFor();
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 0, `${key}: no horizontal page scroll at ${width} (${overflow}px)`);
    }

    // The browser's own offline signal wins over the requested state; Retry re-checks it.
    await page.goto(`${base}/data/provider`);
    await page.getByRole("status").filter({ hasText: STATES.enrolled.title }).waitFor();
    await context.setOffline(true);
    await page.getByRole("status").filter({ hasText: STATES.offline.title }).waitFor();
    await page.getByText("Browser offline").waitFor();
    assert.equal(await page.locator(".kpi .kl", { hasText: /^Registered datasets$/ }).count(), 0, "offline: no count");
    await page.getByRole("button", { name: "Retry" }).click();
    await page.getByRole("status").filter({ hasText: "still offline" }).waitFor();
    await context.setOffline(false);
    await page.getByRole("status").filter({ hasText: STATES.enrolled.title }).waitFor();

    // A local draft kept on /data is listed separately and never counted as registered.
    await page.goto(`${base}/data/provider?state=empty`);
    assert.equal((await page.locator(".kpi", { hasText: "Local drafts in this tab" }).locator(".kv").innerText()).trim(), "0 · none in this tab");

    assert.deepEqual(outbound, [], `no write or API request at ${width}`);
    assert.deepEqual(errors, [], `no page error at ${width}`);
    checked.push(width);
    await context.close();
  }
  console.log(`provider profile verified at ${checked.join(", ")} px for ${Object.keys(STATES).length} states`);
} finally {
  await browser.close();
}
