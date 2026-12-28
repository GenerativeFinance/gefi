// GF-P14 (#94) workspace loading state and recoverable error boundary, at 1440, 1024, 390 and 320 px.
// Needs a production server started with GEFI_RECOVERY_CHECK=1, which enables /programme/recovery-check
// (without it that route is the ordinary not-found page). Checks: the loading status inside the shell;
// a render failure that a keyboard retry recovers, keeping the tab; a repeated failure that refocuses and
// announces each attempt; the offline state; no raw error text; and the not-found page (#999) stays distinct.
//   GEFI_MODE=demo GEFI_RECOVERY_CHECK=1 npx next start -p 3328
//   WEB_TEST_URL=http://127.0.0.1:3328 CHROMIUM_EXECUTABLE_PATH=... node scripts/route-recovery-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3328";
const evidence = process.env.WEB_TEST_EVIDENCE;
if (evidence) mkdirSync(evidence, { recursive: true });
const CHECK = "/programme/recovery-check";
const stamp = Date.now().toString(36);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];

async function noOverflow(page, label) {
  const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  assert.ok(scroll <= client, `${label}: page overflows (${scroll} > ${client})`);
}
const focusedId = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.textContent?.trim() || "");

try {
  for (const width of [1440, 1024, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const open = new Set();
    page.on("request", (request) => open.add(request));
    for (const end of ["requestfinished", "requestfailed"]) page.on(end, (request) => open.delete(request));
    const quiet = async () => { for (let calm = 0; calm < 6; calm = open.size ? 0 : calm + 1) await page.waitForTimeout(50); };
    const shot = async (name) => { if (evidence) await page.screenshot({ path: `${evidence}/${name}-${width}.png`, fullPage: true }); };
    const row = { width };

    // 1. Loading: a held render streams the shell's loading status first, then the page replaces it.
    await page.goto(`${base}${CHECK}?delay=2000&run=${stamp}-load-${width}`, { waitUntil: "commit" });
    const loading = page.locator('[data-recovery="loading"]');
    await loading.waitFor({ timeout: 1500 });
    assert.equal(await loading.getAttribute("role"), "status");
    assert.equal(await loading.getAttribute("aria-busy"), "true");
    assert.equal(await page.locator("#workspace-main").count(), 1, "loading renders inside the shell");
    await noOverflow(page, `loading ${width}`);
    await shot("loading");
    await page.locator("#recovery-check-heading").waitFor();
    assert.equal(await loading.count(), 0, "loading status is replaced by the page");
    row.loading = "status shown, then replaced";

    // 2. One failure, recovered by a keyboard retry in the same tab.
    // Streaming (loading.tsx) has already sent a 200 before the render throws, so the boundary is what is checked.
    await page.goto(`${base}${CHECK}?mode=fail-once&run=${stamp}-once-${width}`);
    await page.locator('[data-recovery="render_failure"]').waitFor();
    assert.equal(await page.locator("[data-missing]").count(), 0, "not the not-found state");
    assert.equal(await page.locator("#recovery-heading").textContent(), "This page did not load");
    assert.equal(await focusedId(page), "recovery-heading", "focus starts on the explanation");
    const text = await page.locator("body").innerText();
    assert.ok(!/injected render failure|recovery check:/i.test(text), "raw error message is not shown");
    assert.match(text, /Error reference \S+/, "digest reference shown");
    assert.equal(await page.locator("#workspace-main").count(), 1, "error renders inside the shell");
    const retry = page.getByRole("button", { name: "Retry loading this page" });
    const box = await retry.boundingBox();
    assert.ok(box && box.height >= 24 && box.width >= 24, "retry target size");
    await noOverflow(page, `error ${width}`);
    await shot("error");
    await page.keyboard.press("Tab");
    assert.equal(await focusedId(page), "Retry loading this page", "Tab from the heading reaches Retry");
    const marker = await page.evaluate(() => (window.__recoveryTab = Math.random()));
    await page.keyboard.press("Enter");
    await page.locator('#recovery-check-heading').waitFor();
    assert.equal(await page.locator("[data-recovered]").getAttribute("data-recovered"), "1");
    assert.equal(await page.evaluate(() => window.__recoveryTab), marker, "retry kept the same document (no reload)");
    row.retry = "keyboard retry recovered without reload";

    // 3. Repeated failure: each retry refocuses the explanation and announces the attempt count.
    await page.goto(`${base}${CHECK}?mode=fail-always&run=${stamp}-always-${width}`);
    await page.locator('[data-recovery="render_failure"]').waitFor();
    const status = page.locator("[data-recovery-status]");
    for (const expected of ["Retry did not load the page.", "Retry did not load the page (2 attempts)."]) {
      await page.getByRole("button", { name: "Retry loading this page" }).focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction((value) => document.querySelector("[data-recovery-status]")?.textContent === value, expected);
      assert.equal(await status.getAttribute("role"), "status");
      await page.waitForFunction(() => document.activeElement?.id === "recovery-heading");
    }
    row.repeated = "2 failed retries announced, focus returned";

    // 4. Offline: named separately; retry stays on the page; reconnecting restores the failure state.
    // The links finish loading ahead first. A click on one whose request was cut is a full page load, and that starts with
    // the loading status of the page it opens: step 5 would then sometimes meet it.
    await quiet();
    await context.setOffline(true);
    await page.locator('[data-recovery="offline"]').waitFor();
    assert.equal(await page.locator("#recovery-heading").textContent(), "You are offline");
    await page.getByRole("button", { name: "Retry when online" }).focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => /Still offline/.test(document.querySelector("[data-recovery-status]")?.textContent ?? ""));
    assert.equal(await focusedId(page), "recovery-heading");
    await noOverflow(page, `offline ${width}`);
    await shot("offline");
    await context.setOffline(false);
    await page.locator('[data-recovery="render_failure"]').waitFor();
    row.offline = "offline named; retry stayed; online restored";

    // 5. Return links are keyboard reachable and leave the failure.
    const home = page.getByRole("navigation", { name: "Recovery" }).getByRole("link", { name: "Return to workspace home" });
    await home.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(`${base}/home`);
    await page.locator('[data-recovery]:not([data-recovery="loading"])').first().waitFor({ state: "detached" }); // The address changes before the page does.
    // The failure is gone by then. Home is rendered for each request (its layout reads the deployment's mode, #1293), so its
    // loading status may stand there first; it must then make way for the page. The message names what else it saw.
    const seen = await page.locator("[data-recovery]").evaluateAll((list) => list.map((node) => node.dataset.recovery));
    assert.deepEqual(seen.filter((state) => state !== "loading"), []);
    await page.getByRole("heading", { level: 1, name: "Home", exact: true }).waitFor();
    assert.equal(await page.locator("[data-recovery]").count(), 0, "nothing of the loading status stays");
    assert.equal(await page.getByRole("heading", { level: 1 }).textContent(), "Home");

    // 6. The #999 not-found page stays distinct from the error boundary.
    const missing = await page.goto(`${base}/models/no-such-model-${stamp}`);
    assert.equal(missing.status(), 404);
    await page.locator("[data-missing]").waitFor();
    assert.equal(await page.locator("[data-recovery]").count(), 0, "not-found does not use the error boundary");
    assert.notEqual(await page.locator("#missing-heading").textContent(), "This page did not load");
    row.notFound = "distinct (data-missing, 404)";

    assert.deepEqual(pageErrors, [], `page errors at ${width}`);
    results.push(row);
    await context.close();
  }
} finally {
  await browser.close();
}
console.table(results);
console.log(`route-recovery: ${results.length} viewports passed`);
