// Bounded local UI test: no personal browser profile, identity, owner API or external service.
// WEB_TEST_URL defaults to the local Learning production build. Optional CHROMIUM_EXECUTABLE_PATH.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3238";
assert.ok(new URL(base).hostname === "127.0.0.1" || new URL(base).hostname === "localhost", "This check is restricted to a loopback test build");
const output = process.env.WEB_TEST_EVIDENCE ?? "/tmp/gefi-learning-offline";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const observations = [];
try {
  for (const width of [1440, 1024, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    try {
      const blockedRequests = [];
      await context.route("**/*", route => {
        const url = new URL(route.request().url());
        if (!["127.0.0.1", "localhost"].includes(url.hostname) || url.pathname.startsWith("/api/control/")) {
          blockedRequests.push({ url: url.origin + url.pathname, ownerApi: url.pathname.startsWith("/api/control/") });
          return route.abort("blockedbyclient");
        }
        return route.continue();
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", e => errors.push(String(e)));
      await page.goto(base + "/learn", { waitUntil: "networkidle" });
      const docs = page.getByRole("region", { name: "Documentation and reference", exact: true });
      await docs.getByRole("link", { name: "Open the labelled baseline example", exact: true }).waitFor();
      await context.setOffline(true);
      const warning = docs.getByRole("status").filter({ hasText: "Your browser reports offline" });
      await warning.waitFor();
      await docs.getByRole("searchbox", { name: "Search documentation", exact: true }).fill("cash pending");
      await docs.getByRole("button", { name: "Review and export an authorized cash result · Project member / reviewer", exact: true }).press("Enter");
      await docs.getByRole("heading", { name: "Review and export an authorized cash result", exact: true }).waitFor();
      assert.equal(await docs.getByRole("navigation", { name: "Related learning actions", exact: true }).getByRole("link").count(), 0);
      assert.match(await docs.innerText(), /Open authorized cash review .* unavailable while offline/);
      assert.equal(await docs.getByRole("heading", { name: "Review and export an authorized cash result", exact: true }).evaluate(e => e === document.activeElement), true);
      const overflow = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
      assert.ok(overflow.scrollWidth <= overflow.clientWidth + 1);
      await page.screenshot({ path: `${output}/offline-${width}.jpg`, fullPage: true, type: "jpeg", quality: 85 });
      const offlineText = await docs.innerText();
      await context.setOffline(false);
      await warning.waitFor({ state: "hidden" });
      await docs.getByRole("link", { name: "Open authorized cash review (current access required)", exact: true }).waitFor();
      assert.equal(await docs.getByRole("heading", { name: "Review and export an authorized cash result", exact: true }).innerText(), "Review and export an authorized cash result");
      // Reconnect restores the action's availability, never a claim of authorization or successful API execution.
      await docs.getByRole("searchbox", { name: "Search documentation", exact: true }).fill("missing-reference-9182");
      await docs.getByRole("button", { name: "Clear documentation search", exact: true }).press("Enter");
      assert.equal(await docs.getByRole("searchbox", { name: "Search documentation", exact: true }).evaluate(e => e === document.activeElement), true);
      assert.deepEqual(errors, []);
      assert.equal(blockedRequests.filter(r => r.ownerApi).length, 0, "Learning check must not attempt an owner API call");
      observations.push({ width, offlineText, ...overflow, searchWorkedOffline: true, linksWithheldOffline: true, sameArticleAfterReconnect: true, linksRestoredWithoutAuthorizationClaim: true, keyboardFocus: true, pageErrors: errors, blockedRequests });
    } finally { await context.close(); }
  }
  await writeFile(`${output}/offline-browser-evidence.json`, JSON.stringify({ browser: await browser.version(), classification: "isolated loopback UI check, no owner API or provisioned login", observations }, null, 2) + "\n");
  console.log(JSON.stringify({ cases: observations.length, widths: observations.map(x => x.width), pageErrors: 0 }));
} finally { await browser.close(); }
