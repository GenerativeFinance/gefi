// #127 recovery from a retained expired GF-M14 quote to a fresh selection, by keyboard, at
// 1440, 1024 and 390 px. Synthetic retained cases only; no provider, request or payment.
//   WEB_TEST_URL=http://127.0.0.1:3217 CHROMIUM_EXECUTABLE_PATH=... node scripts/payment-quote-recovery-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
// A digest that appears only in the retained replies module, whatever its chunk is called.
const replyMarker = JSON.parse(readFileSync(new URL("../src/lib/m8/payment-quote-recovery-replies.json", import.meta.url), "utf8")).replies[0].inputSha256;

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const checked = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const requests = [];
    page.on("request", (request) => { if (!request.url().startsWith(base)) requests.push(request.url()); });
    // Hold the retained replies chunk once so the pending state is observable.
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    let holding = true;
    // Match the chunk by its content: production builds name chunks by number, not by module path.
    await page.route(/\/_next\/static\/.*\.js(\?|$)/, async (route) => {
      if (!holding) return route.continue();
      const response = await route.fetch();
      const body = await response.text();
      if (holding && body.includes(replyMarker)) { holding = false; await held; }
      await route.fulfill({ response, body });
    });
    await page.goto(base + "/models/cross-border-payment-router");
    const panel = page.getByRole("region", { name: "Recover from an expired quote" });
    await panel.waitFor();
    await page.waitForFunction(() => {
      const input = document.querySelector('input[name="quote-recovery-reply"]');
      return !!input && Object.keys(input).some((key) => key.startsWith("__reactProps"));
    });
    const current = panel.getByRole("article", { name: "Current selection" });
    const outcome = panel.getByLabel("Quote recovery outcome");
    const replaced = panel.getByRole("list", { name: "Replaced selections" });
    const noExecution = async () => {
      assert.equal(await panel.getByRole("button", { name: /pay|send|execute|initiate|confirm|submit payment/i }).count(), 0);
      assert.equal(await panel.locator('[data-executable="true"]').count(), 0);
    };
    const expectCurrent = async (pattern) => assert.match(await current.getByRole("heading").textContent(), pattern);

    // 1. The retained selection is expired and never offered for use.
    await expectCurrent(/Current selection · Expired quote · not usable/);
    assert.match(await current.textContent(), /route D .*quote QD quoted 2026-03-02 08:55:00 UTC, expires 2026-03-02 09:00:00 UTC/);
    assert.equal(await current.getAttribute("data-usable"), "false");
    await noExecution();

    async function readReply(label) {
      const radio = panel.getByRole("radio", { name: new RegExp(label) });
      await panel.getByRole("radio").first().focus();
      for (let i = 0; i < 4 && !(await radio.isChecked()); i++) await page.keyboard.press("ArrowDown");
      assert.ok(await radio.isChecked(), `${label} chosen by arrow keys at ${width}`);
      const button = panel.getByRole("button", { name: "Read retained reply" });
      await page.keyboard.press("Tab");
      assert.ok(await button.evaluate((el) => el === document.activeElement), `button reachable by Tab at ${width}`);
      await page.keyboard.press("Enter");
    }
    const settled = () => page.waitForFunction(() => document.querySelector('[aria-labelledby="quote-recovery-request-heading"]')?.getAttribute("aria-busy") === "false");
    const outcomeFocused = async () => assert.ok(await outcome.evaluate((el) => el === document.activeElement), `focus on the outcome at ${width}`);

    // 2. Pending: the reply is still being read; the selection stays unusable and the controls are disabled.
    await readReply("wrong currency direction");
    await panel.getByText("Reading the retained reply").waitFor();
    assert.ok(await panel.getByRole("button", { name: "Read retained reply" }).isDisabled());
    assert.ok(await panel.locator("fieldset").evaluate((el) => el.disabled));
    await expectCurrent(/Expired quote · not usable/);
    await noExecution();
    release();
    await settled();

    // 3. Refused: the alert names the typed refusal and nothing is selected.
    assert.match(await outcome.getByRole("alert").textContent(), /Reply refused · Refused \(QUOTE_CURRENCY_MISMATCH at hops\[0\]\.fxQuote\)\. Nothing was selected/);
    await outcomeFocused();
    await expectCurrent(/Expired quote · not usable/);
    assert.equal(await replaced.count(), 0);

    // 4. A fresh quote on the same route replaces the expired selection, which is kept as replaced.
    await readReply("Fresh quote on the same route");
    await settled();
    await outcomeFocused();
    await expectCurrent(/Current selection · Fresh at its retained decision time · recommendation only/);
    assert.match(await current.textContent(), /Recommended route D .*quote QD .*expires 2026-03-02 09:00:01 UTC.*EUR 79\.12.*cannot initiate a payment/);
    assert.match(await replaced.textContent(), /Replaced selection 1 · Replaced · not the current selection.*expires 2026-03-02 09:00:00 UTC/);
    await noExecution();

    // 5. The fallback route replaces it in turn; both earlier selections stay unusable.
    await readReply("Fallback route");
    await settled();
    await expectCurrent(/Fresh at its retained decision time/);
    assert.match(await current.textContent(), /Recommended route H1>H2 .*EUR 79\.60/);
    assert.deepEqual(await replaced.getByRole("heading").allTextContents(), [
      "Replaced selection 2 · Replaced · not the current selection",
      "Replaced selection 1 · Replaced · not the current selection",
    ]);
    assert.equal(await panel.locator('[data-usable="true"]').count(), 1, "only the current selection is usable");

    // 6. A second refusal leaves the fallback selection and history in place.
    await readReply("unsupported fee tier table");
    await settled();
    assert.match(await outcome.getByRole("alert").textContent(), /INPUT_FIELDS at hops\[0\]/);
    assert.match(await current.textContent(), /Recommended route H1>H2/);
    assert.equal(await replaced.getByRole("heading").count(), 2);
    await noExecution();

    // 7. Return to the retained start by keyboard, then reload: the retained start is shown again.
    const reset = panel.getByRole("button", { name: "Return to the retained expired selection" });
    await reset.focus();
    await page.keyboard.press("Enter");
    await outcomeFocused();
    await expectCurrent(/Expired quote · not usable/);
    assert.equal(await replaced.count(), 0);
    await page.reload();
    await panel.waitFor();
    await expectCurrent(/Expired quote · not usable/);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `no horizontal overflow at ${width} (${overflow}px)`);
    assert.deepEqual(requests, [], "no request leaves the workspace");
    assert.deepEqual(errors, []);
    if (process.env.SCREENSHOT_DIR) {
      await readReply("Fallback route");
      await settled();
      await panel.screenshot({ path: `${process.env.SCREENSHOT_DIR}/quote-recovery-${width}.png` });
    }
    checked.push(width);
    await page.close();
  }
  console.log(`payment quote recovery check passed at ${checked.join(", ")}`);
} finally {
  await browser.close();
}
