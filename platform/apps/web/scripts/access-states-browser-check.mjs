// G01-S16 (#95, #61): the /onboarding access-states reference at 1440, 390 and 320 px. Checks: the h1 and lede; a
// focusable, labelled table region with 13 rows at 1440 and 390; 11 "Open: …" row actions, none for the two states
// that wait on the access service; stacked tiles and no page scroll at 320; 44px row actions; and an offline status.
//   GEFI_MODE=demo npx next start -p 3432
//   WEB_TEST_URL=http://127.0.0.1:3432 CHROMIUM_EXECUTABLE_PATH=... node scripts/access-states-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3432";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const NAME = "Access states and their recoveries";
const WAITING = ["Invitation expired", "Missing profile"];
const results = [];

async function noOverflow(page, label) {
  const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  assert.ok(scroll <= client, `${label}: page overflows (${scroll} > ${client})`);
}

try {
  for (const width of [1440, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const row = { width };

    const response = await page.goto(`${base}/onboarding`);
    assert.equal(response?.status(), 200);
    // The streamed page replaces the loading shell shortly after load; until then both are in the document.
    await page.locator('[data-recovery="loading"]').waitFor({ state: "detached" });
    assert.equal((await page.locator("main h1").first().textContent())?.trim(), "Workspace setup");
    assert.match(await page.locator("main").innerText(), /Every way access can be missing, what it means and what to do next\./);
    assert.equal(await page.getByRole("heading", { level: 2, name: NAME }).count(), 1);

    const container = width <= 360 ? page.locator(".acs-tiles") : page.getByRole("region", { name: NAME });
    if (width > 360) {
      assert.equal(await container.getAttribute("tabindex"), "0");
      await container.focus();
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), NAME);
      assert.equal(await container.locator("tbody tr").count(), 13);
      assert.equal(await page.locator(".acs-tiles").isVisible(), false, "tiles hidden above 360px");
      row.layout = "table, 13 rows";
    } else {
      assert.equal(await page.getByRole("region", { name: NAME }).count(), 0, "table hidden at 320");
      assert.equal(await container.locator(":scope > li").count(), 13);
      assert.ok(await container.isVisible());
      row.layout = "13 stacked tiles";
    }
    const actions = container.getByRole("link", { name: /^Open: / });
    assert.equal(await actions.count(), 11, "11 row actions");
    for (const state of WAITING) assert.equal(await container.getByRole("link", { name: `Open: ${state}` }).count(), 0, `${state} has no action`);
    for (const action of await actions.all()) {
      const box = await action.boundingBox();
      assert.ok(box && box.height >= 44, `row action 44px tall at ${width}`);
      assert.match(await action.getAttribute("href"), /^\/[a-z]/);
    }
    assert.equal(await container.getByRole("link", { name: "Open: Page missing" }).getAttribute("href"), "/evidence/unknown");
    row.actions = 11;
    await noOverflow(page, `onboarding ${width}`);

    // Offline: the reference stays readable and a polite status says so.
    const notice = page.locator("[data-offline-reference]");
    assert.equal(await notice.getAttribute("role"), "status");
    await context.setOffline(true);
    await page.waitForFunction(() => document.querySelector("[data-offline-reference]")?.getAttribute("data-offline-reference") === "offline");
    assert.match(await notice.innerText(), /You are offline\s+This reference page is static and stays readable\./);
    assert.ok(await container.isVisible(), "the reference stays visible offline");
    await context.setOffline(false);
    await page.waitForFunction(() => document.querySelector("[data-offline-reference]")?.getAttribute("data-offline-reference") === "online");
    row.offline = "status shown, reference kept";

    assert.deepEqual(pageErrors, [], `no page errors at ${width}`);
    results.push(row);
    await context.close();
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
