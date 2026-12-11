// #96: prototype-only controls carry a reason keyboard and screen-reader users can reach. Each dimmed control
// is focusable and described by the shell's one visible note; disabled native inputs point at the same note.
// WEB_TEST_URL=http://127.0.0.1:3000 CHROMIUM_EXECUTABLE_PATH=... node scripts/unavailable-reason-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000";
const NOTE = "prototype-unavailable-note";
const routes = ["/onboarding", "/design-system", "/marketplace", "/reviews", "/data", "/admin", "/reports", "/models/builder", "/funding", "/evidence"];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let total = 0;
    for (const route of routes) {
      await page.goto(base + route);
      // Routes with a loading.tsx stream a fallback shell first; count once the page has replaced it.
      await page.waitForFunction((note) => document.querySelectorAll(`#${note}`).length === 1, NOTE);
      const facts = await page.evaluate((note) => {
        const notes = document.querySelectorAll(`#${note}`);
        const prototypes = [...document.querySelectorAll('[aria-disabled="true"][title^="Prototype"], :disabled[title^="Prototype"]')];
        return {
          notes: notes.length,
          noteText: notes[0]?.textContent.trim() ?? "",
          count: prototypes.length,
          undescribed: prototypes.filter((el) => el.getAttribute("aria-describedby") !== note).map((el) => el.outerHTML.slice(0, 80)),
          unfocusable: prototypes.filter((el) => el.matches("[aria-disabled]") && (el.tabIndex !== 0 || !el.getAttribute("role"))).map((el) => el.textContent.trim().slice(0, 40)),
          nested: prototypes.filter((el) => el.matches("[role]") && el.parentElement.closest("a, button, label, [role=button], [role=link]")).map((el) => el.textContent.trim().slice(0, 40)),
        };
      }, NOTE);
      assert.equal(facts.notes, 1, `${route}@${width}: exactly one #${NOTE}`);
      assert.equal(facts.noteText, "Dimmed module controls are prototype-only and not connected.", `${route}@${width}: note text`);
      assert.ok(facts.count > 0, `${route}@${width}: has prototype-only controls`);
      assert.deepEqual(facts.undescribed, [], `${route}@${width}: every prototype control points at the note`);
      assert.deepEqual(facts.unfocusable, [], `${route}@${width}: every dimmed control has a role and is in the tab order`);
      assert.deepEqual(facts.nested, [], `${route}@${width}: no dimmed control inside another interactive element`);
      total += facts.count;
    }
    // Keyboard: open the static reference example on /reports, then Tab reaches a dimmed control, and Enter on it changes nothing.
    await page.goto(base + "/reports");
    await page.waitForFunction((note) => document.querySelectorAll(`#${note}`).length === 1, NOTE);
    const reference = page.locator("summary", { hasText: "Original static M8 reference example" });
    await reference.focus();
    await page.keyboard.press("Enter");
    const target = page.getByRole("button", { name: "Fix sources", exact: true });
    assert.equal(await target.getAttribute("aria-describedby"), NOTE);
    const label = (await target.innerText()).trim();
    let reached = false;
    for (let i = 0; i < 200 && !reached; i++) {
      await page.keyboard.press("Tab");
      reached = await target.evaluate((el) => el === document.activeElement);
    }
    assert.ok(reached, `${width}: Tab reaches "${label}"`);
    const url = page.url();
    await page.keyboard.press("Enter");
    assert.equal(page.url(), url, `${width}: Enter on a dimmed control does nothing`);
    assert.deepEqual(errors, []);
    console.log(`${width}px: ${total} prototype-only controls across ${routes.length} routes reference the shared note; Tab reaches "${label}"`);
    await page.close();
  }
} finally {
  await browser.close();
}
