// Isolated loopback UI acceptance. No personal profile, credentials, owner API or external network.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:4016";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Loopback only");
const output = process.env.WEB_TEST_EVIDENCE ?? "/tmp/gefi-collaboration-offline";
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
        if (!["127.0.0.1", "localhost"].includes(url.hostname) || url.pathname.startsWith("/api/")) {
          blockedRequests.push({ url: url.origin + url.pathname, ownerApi: url.pathname.startsWith("/api/") });
          return route.abort("blockedbyclient");
        }
        return route.continue();
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(String(error)));
      await page.goto(base + "/collaboration", { waitUntil: "networkidle" });
      const run = page.getByLabel("Source run", { exact: true });
      const discussion = page.getByLabel("Discussion text", { exact: true });
      const remediation = page.getByLabel("Remediation task", { exact: true });
      const review = page.getByRole("button", { name: "Review source-linked task draft", exact: true });
      const keep = page.getByRole("button", { name: "Keep task draft · this session only", exact: true });
      await run.selectOption("RUN-2292");
      await discussion.fill("Inspect the frozen downside result.");
      await remediation.fill("Reconcile RUN-2292 before release.");
      await review.press("Enter");
      await page.locator("#task-review:focus").waitFor();
      await context.setOffline(true);
      await page.getByRole("status").filter({ hasText: "Offline. Your text stays in this tab." }).waitFor();
      await keep.press("Enter");
      await page.locator("#task-block:focus").waitFor();
      assert.match(await page.locator("#task-block").innerText(), /offline/);
      assert.equal(await page.locator("#task-review").count(), 0);
      assert.equal(await page.getByText(/LOCAL-DRAFT-\d+ · task/).count(), 0);
      assert.equal(await run.inputValue(), "RUN-2292");
      assert.equal(await discussion.inputValue(), "Inspect the frozen downside result.");
      assert.equal(await remediation.inputValue(), "Reconcile RUN-2292 before release.");
      const offline = await page.evaluate(() => ({ online: navigator.onLine, width: innerWidth, scrollWidth: document.documentElement.scrollWidth, focus: document.activeElement?.id }));
      assert.equal(offline.online, false);
      assert.ok(offline.scrollWidth <= width + 1);
      await page.screenshot({ path: `${output}/offline-${width}.jpg`, fullPage: true, type: "jpeg", quality: 85 });
      await context.setOffline(false);
      await page.getByRole("status").filter({ hasText: "Back online. Review again to continue" }).waitFor();
      assert.equal(await page.locator("#task-review").count(), 0, "Reconnect must not reopen an old review");
      await review.press("Enter");
      await page.locator("#task-review:focus").waitFor();
      await keep.press("Enter");
      await page.locator("#task-comment:focus").waitFor();
      await page.getByText("LOCAL-DRAFT-1 · task · PRJ-014/RUN-2292", { exact: true }).waitFor();
      assert.deepEqual(errors, []);
      assert.equal(blockedRequests.filter(x => x.ownerApi).length, 0);
      observations.push({ width, offline, sameRunAndTextRetained: true, noDraftKeptOffline: true, freshReviewRequiredAfterReconnect: true, recoveredFocus: "task-comment", classification: "Unsubmitted local draft only", pageErrors: errors, blockedRequests });
    } finally { await context.close(); }
  }
  await writeFile(`${output}/offline-browser-evidence.json`, JSON.stringify({ browser: await browser.version(), classification: "Isolated loopback UI; no owner API, credentials or external service", observations }, null, 2) + "\n");
  console.log(JSON.stringify({ cases: observations.length, widths: observations.map(x => x.width), pageErrors: 0 }));
} finally { await browser.close(); }
