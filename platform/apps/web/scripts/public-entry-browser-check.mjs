// G01 public entry: the home page ways in and session states, the contact form's draft,
// empty and offline states, and the runway example's onward access action.
// Run against an app started with GEFI_MODE=demo; WEB_TEST_URL is its origin.
// Returned and signed-out states are exercised by answering the access check in the
// browser (200 / 401), never by creating a session.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3400").replace(/\/$/, "");
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-public-entry";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const observed = [];
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const answerAccess = (context, status) => context.route("**/api/workspace/access", (route) => route.fulfill({ status, body: "" }));

try {
  // First visit at three widths: five cards, one action each, no horizontal scroll.
  for (const [width, height] of [[1440, 900], [390, 844], [320, 568]]) {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    await page.goto(base + "/");
    const section = page.getByRole("region", { name: "Ways in" });
    await section.waitFor();
    await page.locator('[data-entry-state="firstvisit"]').waitFor();
    const cards = section.locator("[data-entry-card]");
    assert.equal(await cards.count(), 5);
    for (let i = 0; i < 5; i++) assert.equal(await cards.nth(i).getByRole("link").count(), 1, `card ${i} has one action`);
    assert.match(await section.innerText(), /You are not signed in to an organization\./);
    // One person's private space has its own way in: its own page, which says whether this site offers it before any sign-in.
    const personal = section.locator('[data-entry-card="personal"]');
    assert.match(await personal.innerText(), /My workspace · Only you/i);
    assert.equal(await personal.getByRole("link").getAttribute("href"), "/workspace/personal");
    const footer = page.getByRole("contentinfo");
    assert.equal(await footer.getByRole("link", { name: "Sign in", exact: true }).getAttribute("href"), "/sign-in");
    assert.equal(await footer.getByRole("link", { name: "My workspace", exact: true }).getAttribute("href"), "/workspace/personal");
    assert.ok(await overflow(page) <= 0, `${width}: horizontal overflow`);
    // The axis and the note of the sample chart are page text, so a phone does not shrink them.
    const chartText = await page.locator('[data-testid="hero-result"] .sc').locator("span, p").evaluateAll((all) => all.map((node) => parseFloat(getComputedStyle(node).fontSize)));
    assert.ok(chartText.length > 0 && Math.min(...chartText) >= 11, `${width}: chart text is ${Math.min(...chartText)}px`);
    if (width === 1440) {
      const org = page.getByTestId("org-entry");
      assert.equal(await org.innerText(), "Sign in");
      assert.equal(await org.getAttribute("aria-label"), "Sign in");
      assert.equal(await org.getAttribute("href"), "/sign-in");
      const hero = await page.locator('[data-testid="hero-result"]').boundingBox();
      assert.ok(hero.y + hero.height <= height, "hero result still in the first viewport");
    } else {
      const menu = page.getByRole("button", { name: "Menu" });
      // "Sign in" is on the first screen, beside Menu, without opening anything.
      const signIn = page.getByTestId("sign-in-m");
      const signInBox = await signIn.boundingBox();
      const menuBox = await menu.boundingBox();
      assert.equal(await signIn.innerText(), "Sign in");
      assert.equal(await signIn.getAttribute("href"), "/sign-in");
      assert.ok(signInBox.height >= 44 && signInBox.width >= 44, `${width}: Sign in is ${signInBox.width} by ${signInBox.height}px`);
      assert.ok(signInBox.x + signInBox.width <= menuBox.x, `${width}: Sign in overlaps Menu`);
      const logoBox = await page.getByRole("banner").getByRole("link", { name: "GeFi home" }).boundingBox();
      for (const [name, box] of [["Sign in", signInBox], ["the logo", logoBox]]) {
        assert.ok(box.y < menuBox.y + menuBox.height && box.y + box.height > menuBox.y, `${width}: ${name} is not on the Menu row`);
      }
      await menu.focus();
      await page.keyboard.press("Enter");
      const mobileOrg = page.getByTestId("org-entry-m");
      await mobileOrg.waitFor();
      await page.keyboard.press("Tab");
      assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Models", `${width}: Tab goes into the open menu`);
      const box = await mobileOrg.boundingBox();
      assert.ok(box.height >= 44, `${width}: menu sign-in link is ${box.height}px tall`);
      assert.ok(await overflow(page) <= 0, `${width}: open menu overflows`);
      await page.keyboard.press("Escape");
      assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Menu");
    }
    if (width === 320) {
      const dt = await cards.first().locator("dt").first().boundingBox();
      const dd = await cards.first().locator("dd").first().boundingBox();
      assert.ok(dd.y >= dt.y + dt.height - 1, "320: label above value");
    }
    await page.screenshot({ path: `${output}/home-${width}-full.png`, fullPage: true });
    observed.push({ width, state: "firstvisit", cards: 5, overflow: await overflow(page) });
    await context.close();
  }

  // Desktop header: every nav link and header action on one row, each one line (44 px) tall,
  // with the short organization text of each session state.
  const headerCases = [
    ["firstvisit", 401, false, [1024, 1240, 1440]],
    ["returned", 200, false, [1024, 1240]],
    ["expired", 401, true, [961, 1024, 1240]],
  ];
  for (const [state, status, seen, widths] of headerCases) for (const width of widths) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    await answerAccess(context, status);
    if (seen) await context.addInitScript(() => localStorage.setItem("gefi.session-seen", "1"));
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`header ${state} ${width}: ${error}`));
    await page.goto(base + "/");
    await page.locator(`[data-entry-state="${state}"]`).waitFor();
    const boxes = await page.evaluate(() =>
      [...document.querySelectorAll(".hdr .nav > a, .hdr .hacts > *")]
        .filter((el) => getComputedStyle(el).display !== "none")
        .map((el) => { const r = el.getBoundingClientRect(); return { text: el.textContent.trim(), top: r.top, bottom: r.bottom, height: r.height, nav: el.parentElement.classList.contains("nav") }; }),
    );
    const navLinks = boxes.filter((b) => b.nav);
    assert.equal(navLinks.length, 5, `${state} ${width}: five inline nav links`);
    for (const b of navLinks) {
      assert.ok(b.height <= 44, `${state} ${width}: "${b.text}" is ${b.height}px tall`);
      assert.equal(b.top, navLinks[0].top, `${state} ${width}: "${b.text}" is not on the nav row`);
    }
    for (const b of boxes.filter((x) => !x.nav)) {
      assert.ok(b.top < navLinks[0].bottom && b.bottom > navLinks[0].top, `${state} ${width}: "${b.text}" is not on the nav row`);
    }
    assert.ok(await overflow(page) <= 0, `header ${state} ${width}: horizontal overflow`);
    observed.push({ width, state, header: "one row", org: await page.getByTestId("org-entry").innerText() });
    await context.close();
  }

  // Returned: a current session changes the header and is announced once; nothing private shows.
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await answerAccess(context, 200);
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`returned: ${error}`));
    await page.goto(base + "/");
    await page.locator('[data-entry-state="returned"]').waitFor();
    assert.equal(await page.getByTestId("org-entry").getAttribute("aria-label"), "Open your workspace");
    assert.equal(await page.getByTestId("org-entry").innerText(), "Workspace");
    assert.equal(await page.getByTestId("entry-status").innerText(), "Session current. Open your workspace is available.");
    assert.equal(await page.locator('[role="status"]', { hasText: "Session current" }).count(), 1);
    assert.equal(await page.evaluate(() => localStorage.getItem("gefi.session-seen")), "1");
    observed.push({ state: "returned", header: "Open your workspace" });

    // The same browser later gets 401: signed out, once.
    await context.unroute("**/api/workspace/access");
    await answerAccess(context, 401);
    await page.reload();
    await page.locator('[data-entry-state="expired"]').waitFor();
    assert.equal(await page.getByTestId("org-entry").getAttribute("aria-label"), "Go to organization entry");
    assert.match(await page.getByTestId("entry-notice").innerText(), /You are signed out\. The earlier session has ended/);
    assert.equal(await page.evaluate(() => localStorage.getItem("gefi.session-seen")), null);
    await page.reload();
    await page.locator('[data-entry-state="firstvisit"]').waitFor();
    observed.push({ state: "expired", header: "Go to organization entry", afterReload: "firstvisit" });

    // A 403 or 503 supports no claim: default header, no notice.
    await context.unroute("**/api/workspace/access");
    await answerAccess(context, 503);
    await page.reload();
    await page.locator('[data-entry-state="unchecked"]').waitFor();
    await page.waitForTimeout(300);
    assert.equal(await page.getByTestId("entry-notice").count(), 0);
    assert.equal(await page.getByTestId("org-entry").getAttribute("aria-label"), "Sign in");

    // Offline: announced once, focus does not move.
    await page.getByRole("link", { name: "Browse all models" }).focus();
    await context.setOffline(true);
    await page.locator('[data-entry-state="offline"]').waitFor();
    assert.equal(await page.getByTestId("entry-status").innerText(), "You are offline");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Browse all models");
    await context.setOffline(false);
    observed.push({ state: "offline", focusKept: true });
    await context.close();
  }

  // The scroll bar and the space beyond the page take the colours of the page: light here, dark in the workspace, also after a link.
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const around = () => page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.documentElement).scrollbarColor]);
    const light = ["rgb(250, 251, 255)", "rgb(113, 128, 172) rgb(238, 240, 246)"], dark = ["rgb(2, 6, 23)", "rgb(136, 144, 172) rgb(11, 14, 26)"];
    await page.goto(base + "/");
    assert.deepEqual(await around(), light);
    await page.locator('[data-entry-state="firstvisit"]').waitFor();
    await page.locator('[data-entry-card="personal"]').getByRole("link").click();
    await page.getByRole("heading", { level: 1, name: "My workspace" }).waitFor();
    assert.deepEqual(await around(), dark);
    await page.goBack();
    await page.locator(".site h1").waitFor();
    assert.deepEqual(await around(), light);
    observed.push({ state: "scroll bar", public: "light", workspace: "dark" });
    await context.close();
  }

  // Client-side navigation checks access again: an earlier 200 is not reused once the session ends.
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await answerAccess(context, 200);
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`renavigate: ${error}`));
    await page.goto(base + "/");
    await page.locator('[data-entry-state="returned"]').waitFor();
    await context.unroute("**/api/workspace/access");
    await answerAccess(context, 401);
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Pricing" }).click();
    await page.waitForURL(base + "/pricing");
    await page.getByTestId("org-entry").filter({ hasText: "Organization entry" }).waitFor();
    await page.getByRole("banner").getByRole("link", { name: "GeFi home" }).click();
    await page.waitForURL(base + "/");
    await page.locator('[data-entry-state="firstvisit"]').waitFor();
    assert.equal(await page.getByTestId("org-entry").getAttribute("aria-label"), "Sign in");
    observed.push({ state: "renavigate", after: "firstvisit" });
    await context.close();
  }

  // Contact: empty, then draft, then offline (nothing sent, entries kept); step 4 link.
  {
    const context = await browser.newContext({ viewport: { width: 320, height: 568 } });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`contact: ${error}`));
    let posts = 0;
    // The contact form sends through a server action: a POST carrying a Next-Action header.
    page.on("request", (request) => { if (request.method() === "POST" && request.headers()["next-action"]) posts += 1; });
    await page.goto(base + "/contact?topic=access");
    await page.getByRole("heading", { name: "Request access or a call", level: 1 }).waitFor();
    await page.locator('[data-draft-state="empty"]').waitFor();
    assert.match(await page.locator("#c-draft").innerText(), /^Nothing has been sent\./);
    // Offline with empty fields: the field errors come first, focus on the first invalid field.
    await page.waitForLoadState("networkidle"); // let the page finish loading its scripts before the connection drops
    await context.setOffline(true);
    await page.locator('[data-draft-state="offline"]').waitFor();
    await page.getByRole("button", { name: "Send request" }).click();
    await page.getByRole("alert").filter({ hasText: "2 fields need attention." }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.id), "c-name");
    await context.setOffline(false);
    await page.locator('[data-draft-state="empty"]').waitFor();
    await page.getByLabel("Name").fill("Priya Nair");
    await page.getByLabel("Work email").fill("priya.nair@northwind.example");
    await page.locator('[data-draft-state="draft"]').waitFor();
    assert.match(await page.locator("#c-draft").innerText(), /^Ready to send — not sent\./);
    await context.setOffline(true);
    await page.locator('[data-draft-state="offline"]').waitFor();
    await page.getByRole("button", { name: "Send request" }).click();
    await page.waitForTimeout(500);
    assert.equal(posts, 0, "no request is sent offline");
    assert.equal(await page.getByLabel("Name").inputValue(), "Priya Nair");
    assert.match(await page.getByRole("status").filter({ hasText: "You are offline." }).innerText(), /Your entries stay in the page/);
    await context.setOffline(false);
    await page.locator('[data-draft-state="draft"]').waitFor();
    const step4 = page.getByRole("link", { name: "sign in through your organization" });
    assert.equal(await step4.getAttribute("href"), "/workspace/access");
    assert.ok(await overflow(page) <= 0, "contact 320: horizontal overflow");
    await page.screenshot({ path: `${output}/contact-320-full.png`, fullPage: true });
    observed.push({ route: "/contact?topic=access", states: ["empty", "draft", "offline"], posts });
    await context.close();
  }

  // Runway example at 3% growth, and the onward access action.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`runway: ${error}`));
    await page.goto(base + "/explore/models/cash-flow-runway#try");
    const growth = page.getByRole("textbox", { name: "Monthly revenue growth (%)", exact: true });
    await growth.fill("3");
    await page.getByRole("button", { name: "Calculate", exact: true }).click();
    await page.locator("#try-status").getByText("In this tab · unsaved").waitFor();
    const result = await page.locator(".card.dark").innerText();
    assert.match(result, /20 months/);
    assert.match(result, /Sep 2028 \(−179,205 USD\)/);
    assert.match(result, /−927,715 USD/);
    assert.match(result, /−2,124,028 USD/);
    const local = page.getByTestId("local-run");
    assert.match(await local.innerText(), /This run was calculated here from the inputs you typed\. It was not sent anywhere\./);
    assert.match(await page.getByTestId("try-result-id").textContent(), /^LOCAL-RUN-[0-9a-f-]{36}$/);
    await local.getByRole("link", { name: "I want to keep work like this" }).click();
    await page.waitForURL(base + "/contact?topic=access");
    assert.equal(await page.getByRole("radio", { name: /Access to save work/ }).isChecked(), true);
    observed.push({ route: "/explore/models/cash-flow-runway#try", runway: 20, firstBelowZero: "Sep 2028", closing: -927715 });
    await context.close();
  }

  assert.deepEqual(errors, []);
  console.log(JSON.stringify(observed));
} finally {
  await browser.close();
}
