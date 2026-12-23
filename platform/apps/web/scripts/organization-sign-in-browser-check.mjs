// G01-S05 organization sign-in hand-off (/workspace/access/sign-in). No identity service is connected, so the page
// must never sign anyone in or send the e-mail anywhere. At 1440, 390 and 320 px this checks: the Tab order, an
// invalid address (focused alert summary with a link back to the field), a valid address (the "not connected yet"
// heading takes focus, nothing is sent), offline (the e-mail stays, "Back to start" returns focus to the field), the
// return address (a foreign or protocol-relative value falls back to /workspace/access), the service header and no
// horizontal page scroll. No request may go to /api/auth/*.
//   GEFI_MODE=demo npx next start -H 127.0.0.1 -p 3401
//   WEB_TEST_URL=http://127.0.0.1:3401 CHROMIUM_EXECUTABLE_PATH=... node scripts/organization-sign-in-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3401";
const path = "/workspace/access/sign-in";
const email = "analyst@tenant.example";
const browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {});
const passed = [];
const focusedText = (page) => page.evaluate(() => document.activeElement?.textContent?.trim() || document.activeElement?.getAttribute("aria-label") || document.activeElement?.id);
try {
  for (const width of [1440, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    const requests = [];
    page.on("request", (request) => requests.push({ url: request.url(), body: request.postData() ?? "" }));

    await page.goto(`${base}${path}?return=${encodeURIComponent("/workspace/access?project=PRJ-014")}`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { level: 1, name: "Sign in through your organization" }).waitFor();
    assert.equal(await page.title(), "Sign in through your organization — GeFi");
    const returnAddress = page.locator("dt", { hasText: "Return address" }).locator("xpath=following-sibling::dd[1]");
    assert.equal(await returnAddress.innerText(), "/workspace/access?project=PRJ-014", `${width}: return address`);
    await page.locator("header.top").getByText("Signed out", { exact: true }).waitFor({ timeout: 15_000 });
    assert.equal(await page.getByRole("navigation", { name: "Workspace navigation", includeHidden: true }).getByRole("link", { name: "Projects", includeHidden: true }).getAttribute("aria-current"), "page");

    // Tab order: Work email → Find my organization → Request access instead → Cancel.
    const field = page.getByRole("textbox", { name: "Work email" });
    await field.focus();
    for (const name of ["Find my organization", "Request access instead", "Cancel"]) {
      await page.keyboard.press("Tab");
      assert.equal(await focusedText(page), name, `${width}: Tab reaches ${name}`);
    }
    assert.equal(await page.getByRole("link", { name: "Request access instead" }).getAttribute("href"), "/contact?topic=access");
    assert.equal(await page.getByRole("link", { name: "Cancel" }).getAttribute("href"), "/workspace/access");
    const box = await page.getByRole("button", { name: "Find my organization" }).boundingBox();
    assert.ok(box && box.height >= 44, `${width}: submit is at least 44 px tall`);

    // Invalid: the alert summary takes focus and links back to the field.
    await field.fill("name@company");
    await field.press("Enter");
    const alert = page.getByRole("alert", { name: /There is a problem/ });
    await alert.waitFor();
    assert.equal(await alert.evaluate((node) => node === document.activeElement), true, `${width}: summary focused`);
    assert.equal(await field.getAttribute("aria-invalid"), "true");
    await alert.getByRole("link").press("Enter");
    assert.equal(await field.evaluate((node) => node === document.activeElement), true, `${width}: summary link focuses the field`);

    // Valid while online: the honest not-connected state; nothing is sent.
    const before = requests.length;
    await field.fill(email);
    await field.press("Enter");
    const notConnected = page.getByRole("heading", { name: "Organization sign-in is not connected yet" });
    await notConnected.waitFor();
    assert.equal(await notConnected.evaluate((node) => node === document.activeElement), true, `${width}: state heading focused`);
    assert.equal(await page.getByRole("link", { name: "Open the demo workspace" }).getAttribute("href"), "/home");
    assert.equal(await page.getByRole("link", { name: "Request access", exact: true }).getAttribute("href"), "/contact?topic=access");
    assert.equal(await page.getByRole("link", { name: "Sign in with your GeFi account" }).getAttribute("href"), "/sign-in");
    assert.equal(await page.getByText(/tenant\.example/).count(), 0, `${width}: the address appears nowhere outside the field`);
    assert.equal(await page.getByRole("button", { name: /Continue/ }).count() + await page.getByRole("link", { name: /Continue to your organization/ }).count(), 0);
    await page.waitForTimeout(300);
    const sent = requests.slice(before).filter((request) => request.url.includes("/api/") || request.url.includes("tenant.example") || request.body.includes("tenant.example"));
    assert.deepEqual(sent, [], `${width}: nothing is sent after a valid address`);

    // Offline: the e-mail stays in the field and Back to start returns focus to it.
    await context.setOffline(true);
    await field.press("Enter");
    const offline = page.getByRole("heading", { name: "You are offline" });
    await offline.waitFor();
    assert.equal(await offline.evaluate((node) => node === document.activeElement), true, `${width}: offline heading focused`);
    assert.equal(await field.inputValue(), email);
    await page.getByRole("button", { name: "Back to start" }).press("Enter");
    await offline.waitFor({ state: "detached" });
    assert.equal(await field.evaluate((node) => node === document.activeElement), true, `${width}: Back to start focuses the field`);
    assert.equal(await field.inputValue(), email);
    await context.setOffline(false);

    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}: no horizontal scroll`);

    // A foreign or protocol-relative return address is never used.
    for (const raw of ["//evil.example", "https://evil.example/workspace", "/\\evil.example"]) {
      await page.goto(`${base}${path}?return=${encodeURIComponent(raw)}`);
      assert.equal(await returnAddress.innerText(), "/workspace/access", `${width}: ${raw} falls back`);
    }
    assert.deepEqual(requests.filter((request) => new URL(request.url).pathname.startsWith("/api/auth/")), [], `${width}: no sign-in request`);
    await context.close();
    passed.push(width);
  }
} finally {
  await browser.close();
}
console.log(`Organization sign-in hand-off passed at ${passed.join(", ")}px: Tab order, invalid summary, not connected, offline, return address, nothing sent.`);
