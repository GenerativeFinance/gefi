import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

// Back pressed faster than the server answers. An answer for a page that the person has already left must not put that page
// back on screen under another address, and the page it was for must still open when the person returns to it.
const base = process.env.WEB_TEST_URL ?? "http://127.0.0.1:3000";
const out = process.env.WEB_TEST_EVIDENCE;
if (out) await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", error => errors.push(error.message));
  const heading = page.getByRole("heading", { level: 1 });
  const sidebar = page.getByRole("navigation", { name: "Workspace navigation" });
  const address = () => page.url().slice(base.length);

  // Page answers can be held back; prefetches are left alone.
  let held = null, asked = 0;
  await page.route(url => url.searchParams.has("_rsc"), async route => {
    if (held && !route.request().headers()["next-router-prefetch"]) { asked++; await held.promise; }
    await route.continue();
  });
  const hold = () => { let release; const promise = new Promise(done => { release = done; }); held = { promise, release }; };
  const release = async () => { const { release: open } = held; held = null; open(); await page.waitForLoadState("networkidle"); await page.waitForTimeout(500); };

  await page.goto(`${base}/reports`);
  await page.getByTestId("selected-closing").first().waitFor();
  const reports = await heading.textContent();
  await sidebar.getByRole("link", { name: "Model builder" }).click();
  await page.waitForURL(`${base}/models/builder`);
  const growth = page.getByRole("region", { name: "Connected financial demo" }).getByLabel(/Revenue growth · A-03/);
  await growth.fill("3");
  await growth.press("Enter");
  await page.waitForURL(/\/models\/builder\?.*run=LOCAL-RUN-/);
  const builder = await heading.textContent();
  assert.notEqual(reports, builder);
  await sidebar.getByRole("link", { name: "Reports" }).click();
  await page.waitForURL(/\/reports\?.*run=LOCAL-RUN-/);
  await page.getByTestId("selected-closing").first().waitFor();

  hold();
  await page.goBack(); await page.waitForURL(/\/models\/builder\?.*run=LOCAL-RUN-/);
  await page.goBack(); await page.waitForURL(`${base}/models/builder`);
  await page.goBack(); await page.waitForURL(`${base}/reports`);
  await page.waitForTimeout(300);
  await release();
  console.log("answers held back while going back:", asked);
  if (out) await page.screenshot({ path: `${out}/after-three-times-back.png` });
  assert.equal(address(), "/reports");
  assert.equal(await heading.textContent(), reports, "the page on screen is the page of the address");

  // The page the late answers were for opens when the person returns to it.
  await page.goForward(); await page.waitForURL(`${base}/models/builder`);
  await page.waitForFunction(text => document.querySelector("h1")?.textContent === text, builder, { timeout: 15_000 });
  await page.goForward(); await page.waitForURL(/\/models\/builder\?.*run=LOCAL-RUN-/);
  await page.waitForFunction(text => document.querySelector("h1")?.textContent === text, builder, { timeout: 15_000 });
  await page.getByTestId("selected-closing").first().waitFor();
  await page.goForward(); await page.waitForURL(/\/reports\?.*run=LOCAL-RUN-/);
  await page.waitForFunction(text => document.querySelector("h1")?.textContent === text, reports, { timeout: 15_000 });
  assert.deepEqual(errors, []);
  console.log("back and forward: every address showed its own page");
} finally {
  await browser.close();
}
