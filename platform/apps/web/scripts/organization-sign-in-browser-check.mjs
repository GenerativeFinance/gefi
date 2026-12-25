// G01-S05 organization sign-in hand-off (/workspace/access/sign-in). No identity service is connected, so the page
// must never sign anyone in or send the e-mail anywhere. At 1440, 390 and 320 px this checks: the "not connected yet"
// panel and its ways on, there from the start and above the form, the Tab order, an invalid address (focused alert
// summary with a link back to the field), a valid address (the panel's heading takes focus, nothing is sent), offline
// (the e-mail stays, "Back to start" returns focus to the field), the closed disclosure with the return address (a
// foreign or protocol-relative value falls back to /workspace/access), the service header and no horizontal page
// scroll. No request may go to /api/auth/*.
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
    // How it will work, and the return address, are one closed disclosure that the keyboard opens.
    const disclosure = page.locator("details", { hasText: "How organization sign-in works" });
    const returnAddress = disclosure.locator("dt", { hasText: "Return address" }).locator("xpath=following-sibling::dd[1]");
    const readReturnAddress = async () => {
      assert.equal(await returnAddress.isVisible(), false, `${width}: the disclosure is closed at first`);
      await disclosure.locator("summary").press("Enter");
      await returnAddress.waitFor({ state: "visible" });
      return returnAddress.innerText();
    };
    assert.equal(await readReturnAddress(), "/workspace/access?project=PRJ-014", `${width}: return address`);
    await disclosure.locator("summary").press("Enter");
    await returnAddress.waitFor({ state: "hidden" });
    await page.locator("header.top").getByText("Signed out", { exact: true }).waitFor({ timeout: 15_000 });
    assert.equal(await page.getByRole("navigation", { name: "Workspace navigation", includeHidden: true }).getByRole("link", { name: "Projects", includeHidden: true }).getAttribute("aria-current"), "page");

    // Nobody has to type an address to learn that it cannot be used: the panel and its ways on come first.
    const field = page.getByRole("textbox", { name: "Work email" });
    const notConnected = page.getByRole("heading", { name: "Organization sign-in is not connected yet" });
    const waysOn = [["Open the demo workspace", "/home"], ["Request access", "/contact?topic=access"], ["Sign in to My workspace with Google", "/sign-in?next=/workspace/personal"]];
    const checkWaysOn = async (when) => {
      assert.equal(await notConnected.count(), 1, `${width}: ${when}: one panel`);
      assert.ok(await notConnected.isVisible(), `${width}: ${when}: the panel is shown`);
      for (const [name, href] of waysOn) {
        const link = page.getByRole("link", { name, exact: true });
        assert.equal(await link.getAttribute("href"), href, `${width}: ${when}: ${name}`);
        assert.ok((await link.boundingBox()).height >= 44, `${width}: ${when}: ${name} is at least 44 px tall`);
      }
    };
    await checkWaysOn("on arrival");
    assert.ok((await notConnected.boundingBox()).y < (await field.boundingBox()).y, `${width}: the panel is above the form`);
    const member = page.getByRole("link", { name: "sign in with it" });
    assert.equal(await member.getAttribute("href"), "/sign-in", `${width}: a GeFi account given by an organization`);
    assert.equal(await member.evaluate((node) => getComputedStyle(node).textDecorationLine), "underline", `${width}: a link inside a sentence is not told by colour alone`);
    assert.equal(await page.getByText("Nothing has been checked yet.").count(), 1);
    assert.equal(await page.getByText(/Nothing was sent/).count(), 0, `${width}: no outcome is told before the form is used`);

    // Tab order: the panel's three ways on, then Work email → Find my organization → Cancel → the disclosure.
    await notConnected.focus();
    for (const [name] of waysOn) {
      await page.keyboard.press("Tab");
      assert.equal(await focusedText(page), name, `${width}: Tab reaches ${name}`);
    }
    await field.focus();
    for (const name of ["Find my organization", "Cancel", "How organization sign-in works"]) {
      await page.keyboard.press("Tab");
      assert.equal(await focusedText(page), name, `${width}: Tab reaches ${name}`);
    }
    assert.equal(await page.getByRole("link", { name: /^Request access/ }).count(), 1, `${width}: one way to ask for access`);
    assert.equal(await page.getByRole("link", { name: "Cancel" }).getAttribute("href"), "/workspace/access");
    for (const target of [page.getByRole("button", { name: "Find my organization" }), page.getByRole("link", { name: "Cancel" }), disclosure.locator("summary")]) {
      const box = await target.boundingBox();
      assert.ok(box && box.height >= 44, `${width}: ${await target.innerText()} is at least 44 px tall`);
    }

    // Invalid: the alert summary takes focus and links back to the field.
    await field.fill("name@company");
    await field.press("Enter");
    const alert = page.getByRole("alert", { name: /There is a problem/ });
    await alert.waitFor();
    assert.equal(await alert.evaluate((node) => node === document.activeElement), true, `${width}: summary focused`);
    assert.equal(await field.getAttribute("aria-invalid"), "true");
    await alert.getByRole("link").press("Enter");
    assert.equal(await field.evaluate((node) => node === document.activeElement), true, `${width}: summary link focuses the field`);

    // Valid while online: the honest not-connected state; nothing is sent. The heading has focus and says what happened.
    const before = requests.length;
    await field.fill(email);
    await field.press("Enter");
    const outcome = page.getByText("Your e-mail address is written correctly, but it was not looked up. Nothing was sent.");
    await outcome.waitFor();
    assert.equal(await notConnected.evaluate((node) => node === document.activeElement), true, `${width}: state heading focused`);
    assert.equal(await notConnected.getAttribute("aria-describedby"), await outcome.getAttribute("id"), `${width}: the outcome is read with the heading`);
    await checkWaysOn("after a valid address");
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
    assert.equal(await outcome.count(), 0, `${width}: the earlier outcome is gone`);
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
      assert.equal(await readReturnAddress(), "/workspace/access", `${width}: ${raw} falls back`);
    }
    assert.deepEqual(requests.filter((request) => new URL(request.url).pathname.startsWith("/api/auth/")), [], `${width}: no sign-in request`);
    await context.close();
    passed.push(width);
  }
} finally {
  await browser.close();
}
console.log(`Organization sign-in hand-off passed at ${passed.join(", ")}px: not connected and its ways on first, Tab order, invalid summary, valid address, offline, return address, nothing sent.`);
