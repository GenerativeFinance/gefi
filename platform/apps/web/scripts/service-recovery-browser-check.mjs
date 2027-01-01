// GF-P14 (#94) inline recovery for failed owner-API requests (401, 403, 409, 429, 503, offline), driven by
// keyboard against the local fixture endpoint at 1440, 1024, 390 and 320 px. The route stays rendered (no
// error boundary), the note draft survives every state, focus moves to the panel heading, a service-asked
// wait keeps Retry inert, and a keyed write is resubmitted with the same idempotency key.
// Needs a production server started with GEFI_RECOVERY_CHECK=1:
//   GEFI_MODE=demo GEFI_RECOVERY_CHECK=1 npx next start -p 3328
//   WEB_TEST_URL=http://127.0.0.1:3328 CHROMIUM_EXECUTABLE_PATH=... node scripts/service-recovery-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { answers } from "./page-ready.mjs";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3328";
const evidence = process.env.WEB_TEST_EVIDENCE;
if (evidence) mkdirSync(evidence, { recursive: true });
const stamp = Date.now().toString(36);
const DRAFT = "Draft written before the request failed";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];

try {
  for (const width of [1440, 1024, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const writes = [];
    page.on("request", (request) => { if (request.url().includes("/api/recovery-check") && request.method() === "POST") writes.push(request.headers()["idempotency-key"]); });
    const row = { width };

    const open = async (status, retryAfter) => {
      const run = `${stamp}-${status}-${width}-${retryAfter ?? "n"}`;
      await page.goto(`${base}/programme/recovery-check?service=${status}&run=${run}${retryAfter ? `&retryAfter=${retryAfter}` : ""}`);
      await page.locator(`[data-service-check="${status}"]`).waitFor();
      await answers(page, "textarea[name=note]");
      await page.locator("textarea[name=note]").fill(`${DRAFT} (${status})`);
      writes.length = 0;
    };
    const press = async (locator) => { await locator.focus(); assert.ok(await locator.evaluate((el) => el === document.activeElement)); await page.keyboard.press("Enter"); };
    const panel = (kind) => page.locator(`[data-service-recovery="${kind}"]`);
    const expectPanel = async (kind, status) => {
      await panel(kind).waitFor();
      assert.equal(await panel(kind).getAttribute("data-status"), String(status));
      await page.waitForFunction((id) => document.activeElement?.id === id, `service-recovery-${kind}-heading`);
      assert.equal(await page.locator("[data-recovery]").count(), 0, "inline state, not the route error boundary");
      assert.equal(await page.locator("#recovery-check-heading").count(), 1, "route content stays rendered");
      const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      assert.ok(scroll <= client, `${kind} ${width}: overflow ${scroll} > ${client}`);
    };
    const draftKept = async (status) => assert.equal(await page.locator("textarea[name=note]").inputValue(), `${DRAFT} (${status})`, `draft kept after ${status}`);
    const retryButton = (kind) => panel(kind).getByRole("button");
    const saved = async () => { await page.waitForFunction(() => /^Saved as version 3\.$/.test(document.querySelector("[data-result]")?.textContent ?? "")); assert.equal(await page.locator("[data-service-recovery]").count(), 0); };
    const shot = async (name) => { if (evidence) await page.screenshot({ path: `${evidence}/service-${name}-${width}.png`, fullPage: true }); };

    // 401: session ended; retry after signing in resubmits the kept note.
    await open(401);
    await press(page.getByRole("button", { name: "Save note" }));
    await expectPanel("sign_in", 401);
    await draftKept(401);
    assert.equal(await panel("sign_in").getByRole("link", { name: "Check current project access" }).count(), 1);
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Submit again after signing in", "Tab from heading reaches the action");
    await page.keyboard.press("Enter");
    await saved();
    row["401"] = "session ended → resubmitted";

    // 403: a refusal, never empty data; no retry button, the access reader is the next step.
    await open(403);
    await press(page.getByRole("button", { name: "Load record" }));
    await expectPanel("denied", 403);
    assert.equal(await retryButton("denied").count(), 0, "no blind retry for 403");
    assert.match(await panel("denied").locator("[data-outcome]").textContent(), /refusal, not an empty result/);
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("href")), "/workspace/access");
    await draftKept(403);
    await shot("403");
    row["403"] = "refused, access link only";

    // 409: load the latest version beside the kept entries, then submit again.
    await open(409);
    await press(page.getByRole("button", { name: "Save note" }));
    await expectPanel("conflict", 409);
    assert.match(await panel("conflict").locator("[data-outcome]").textContent(), /Nothing was overwritten/);
    await press(retryButton("conflict"));
    await page.locator("[data-latest]").waitFor();
    await draftKept(409);
    assert.equal(await page.locator("[data-service-recovery]").count(), 0);
    await press(page.getByRole("button", { name: "Save note" }));
    await saved();
    row["409"] = "latest loaded, entries kept, resubmitted";

    // 429 and 503: Retry stays focusable but inert for the Retry-After wait; a 503 write reuses its key.
    for (const [status, kind] of [[429, "rate_limited"], [503, "unavailable"]]) {
      await open(status, 2);
      await press(page.getByRole("button", { name: "Save note" }));
      await expectPanel(kind, status);
      const retry = retryButton(kind);
      assert.equal(await retry.getAttribute("aria-disabled"), "true");
      assert.match(await panel(kind).locator("[data-wait]").textContent(), /You can retry in [12] seconds?\./);
      if (status === 503) await shot("503-wait");
      await press(retry);
      await page.waitForTimeout(200);
      assert.equal(writes.length, 1, `${status}: no request while waiting`);
      await page.waitForFunction((k) => document.querySelector(`[data-service-recovery="${k}"] [data-wait]`)?.textContent === "You can retry now.", kind, { timeout: 5000 });
      assert.equal(await retry.getAttribute("aria-disabled"), null);
      await press(retry);
      await saved();
      assert.equal(writes.length, 2);
      assert.equal(writes[0], writes[1], `${status}: same idempotency key on resubmission`);
      await draftKept(status);
      row[String(status)] = "waited 2 s, same key resubmitted";
    }

    // 503 on a read: retry repeats the read.
    await open(503, 1);
    await press(page.getByRole("button", { name: "Load record" }));
    await expectPanel("unavailable", 503);
    assert.equal(await retryButton("unavailable").textContent(), "Retry loading");
    await page.waitForFunction(() => document.querySelector("[data-wait]")?.textContent === "You can retry now.", null, { timeout: 4000 });
    await press(retryButton("unavailable"));
    await page.locator("[data-latest]").waitFor();

    // Offline: nothing leaves the browser; reconnect and retry.
    await open(200);
    await context.setOffline(true);
    await press(page.getByRole("button", { name: "Save note" }));
    await expectPanel("offline", "network");
    await draftKept(200);
    await context.setOffline(false);
    await press(retryButton("offline"));
    await saved();
    row.offline = "nothing sent, retried online";

    assert.deepEqual(pageErrors, [], `page errors at ${width}`);
    results.push(row);
    await context.close();
  }
} finally {
  await browser.close();
}
console.table(results);
console.log(`service-recovery: ${results.length} viewports passed`);
