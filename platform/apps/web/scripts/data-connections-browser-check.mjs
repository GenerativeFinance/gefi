// G01-S12 (#100): the Connections page. Sidebar entry, derived counts, the focusable "Connections" region, the
// CN-07 walkthrough link, every ?state= title, the unavailable alert taking focus, the browser offline signal,
// the old /data#reg bookmark, no horizontal scroll at 1440, 390 and 320 px, no writes and no page errors.
//   WEB_TEST_URL=http://127.0.0.1:3510 node scripts/data-connections-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const TITLES = {
  list: "4 connections · 2 healthy · 2 need attention",
  unavailable: "The connection list is unavailable",
  loading: "Loading connections…",
  empty: "No connections yet",
  expired: "CN-07 credential expired",
  unreachable: "CN-11 (Meridian) unreachable",
  denied: "You cannot see connections in this project",
  offline: "You are offline",
};
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const isFocused = (locator) => locator.evaluate((el) => el === document.activeElement);

try {
  for (const width of [1440, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    const writes = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("request", (r) => { if (r.method() !== "GET") writes.push(`${r.method()} ${r.url()}`); });

    // Sidebar entry (desktop only: the narrow layout folds the sidebar into a menu).
    if (width === 1440) {
      await page.goto(base + "/data");
      await page.waitForLoadState("networkidle");
      await page.getByRole("link", { name: "Connections", exact: true }).first().click();
      await page.waitForURL(/\/data\/connections$/);
    } else {
      await page.goto(base + "/data/connections");
    }
    await page.getByRole("heading", { level: 1, name: "Connections" }).waitFor();
    await page.getByRole("heading", { name: TITLES.list }).waitFor();
    const tiles = await page.locator(".kpi").allInnerTexts();
    assert.deepEqual(tiles.map((t) => t.split("\n").pop().trim()), ["4", "2", "2", "Unavailable (not connected)"]);
    const region = page.getByRole("region", { name: "Connections", exact: true });
    await region.focus();
    assert.ok(await isFocused(region), "the Connections region is focusable");
    assert.equal(await region.getByRole("row").count(), 5, "header and four connection rows");
    assert.equal(await region.getByRole("link").count(), 1, "only CN-07 carries a link");
    const walkthrough = region.getByRole("link", { name: "recovery walkthrough" });
    assert.ok((await walkthrough.boundingBox()).height >= 44, "the walkthrough link keeps a 44 px tap height");
    await page.getByRole("region", { name: "Datasets in Atlas Runway Plan (PRJ-014) and their connection" }).getByRole("link", { name: "Dataset rights" }).waitFor();
    assert.ok(await noOverflow(page), `no horizontal overflow at ${width}`);
    await walkthrough.click();
    await page.waitForURL(/\/data\/connector-recovery$/);
    await page.getByRole("heading", { level: 1, name: "Where does the data stay?" }).waitFor();

    for (const [state, title] of Object.entries(TITLES)) {
      if (state === "offline") continue;
      await page.goto(`${base}/data/connections${state === "list" ? "" : `?state=${state}`}`);
      await page.getByRole("heading", { name: title }).waitFor();
      // The dataset table does not depend on connection health, so every state keeps it.
      await page.getByRole("region", { name: "Datasets in Atlas Runway Plan (PRJ-014) and their connection" }).waitFor();
      if (state === "unavailable") {
        const alert = page.getByRole("alert").filter({ hasText: title });
        await alert.waitFor();
        await page.waitForFunction((t) => document.activeElement?.textContent === t, title);
        assert.equal(await page.locator(".kpi").count(), 0, "no count is shown when the list is unavailable");
        await page.getByRole("button", { name: "Retry" }).click();
        await page.getByRole("heading", { name: TITLES.loading }).waitFor();
        assert.equal(await page.getByRole("button", { name: "Demo: show the list" }).count(), 1);
      }
      if (state === "loading") {
        const action = page.getByRole("button", { name: "Demo: show the list" });
        await action.focus();
        await action.press("Enter");
        await page.getByRole("status").filter({ hasText: "4 connections, 2 need attention" }).waitFor();
      }
      if (state === "expired" || state === "unreachable")
        assert.equal(await page.getByRole("region", { name: "Connections", exact: true }).getByRole("row").count(), 2, `${state} shows only its row`);
      if (state === "denied")
        assert.equal(await page.getByRole("link", { name: "Check project access" }).getAttribute("href"), "/workspace/access?project=PRJ-014");
      if (state === "empty")
        assert.deepEqual((await page.locator(".kpi").allInnerTexts()).slice(0, 3).map((t) => t.split("\n").pop().trim()), ["0", "0", "0"]);
      assert.ok(await noOverflow(page), `no horizontal overflow at ${width} for ${state}`);
    }
    await page.goto(base + "/data/connections?state=bogus");
    await page.getByText("Connections example unavailable").waitFor();
    assert.equal(await page.locator(".kpi").count(), 0);

    // The browser's own offline signal: no tiles and no rows shown as current.
    await page.goto(base + "/data/connections");
    await page.getByRole("heading", { name: TITLES.list }).waitFor();
    await page.waitForLoadState("networkidle");
    await context.setOffline(true);
    await page.getByRole("heading", { name: TITLES.offline }).waitFor();
    assert.equal(await page.locator(".kpi").count(), 0);
    assert.equal(await page.getByRole("region", { name: "Connections", exact: true }).count(), 0);
    const retry = page.getByRole("button", { name: "Retry" });
    await retry.focus();
    await retry.press("Enter");
    await page.getByRole("status").filter({ hasText: /still offline/ }).waitFor();
    assert.ok(await isFocused(retry), "Retry keeps focus");
    await context.setOffline(false);
    await page.getByRole("heading", { name: TITLES.list }).waitFor();

    // Old bookmark: /data#reg opens the reference disclosure and focuses "Register a dataset".
    await page.goto(base + "/data#reg");
    await page.waitForFunction(() => document.activeElement?.id === "h-reg");
    assert.ok(await page.locator("details", { has: page.locator("#reg") }).evaluate((d) => d.open));

    assert.deepEqual(writes, [], "no non-GET requests");
    assert.deepEqual(errors, [], "no page errors");
    await context.close();
    console.log(`Connections verified at ${width}px`);
  }
} finally {
  await browser.close();
}
