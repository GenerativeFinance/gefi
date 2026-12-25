// #1531 keyboard recovery on /reviews/record: a wrong review ID is a field error with focus on the field, a cut-short
// review link is explained on arrival, and a service refusal keeps its own panel. The service answer is stubbed (403).
//   WEB_TEST_URL=http://127.0.0.1:3217 node scripts/review-form-recovery-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const valid = "123e4567-e89b-12d3-a456-426614174000";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];
const errors = [];

try {
  for (const width of [1440, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    const requests = [];
    await page.route("**/api/control/v1/governance/reviews/**", (route) => {
      requests.push(new URL(route.request().url()).pathname);
      return route.fulfill({ status: 403, contentType: "application/json", body: "{}" });
    });
    const field = page.getByLabel("Review ID", { exact: true });
    const message = page.locator("#review-id-error");
    const service = page.getByRole("heading", { name: "Review record unavailable" });
    const focused = () => field.evaluate((el) => el === document.activeElement);
    const noOverflow = async (state) => assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${width} ${state}: no page overflow`);
    const fieldError = async (state, text) => {
      await message.waitFor();
      assert.match(await message.innerText(), text, state);
      assert.equal(await field.getAttribute("aria-invalid"), "true", state);
      assert.equal(await field.getAttribute("aria-describedby"), "review-id-error", state);
      assert.equal(await service.count(), 0, `${state}: not shown as a service answer`);
      assert.deepEqual(requests, [], `${state}: nothing requested`);
      await noOverflow(state);
    };

    await page.goto(base + "/reviews/record", { waitUntil: "networkidle" });
    assert.equal(await message.count(), 0);
    assert.equal(await field.getAttribute("aria-invalid"), null);

    // Wrong value from the field, then an empty value from the button.
    await field.focus();
    await page.keyboard.type("abc");
    await page.keyboard.press("Enter");
    await fieldError("wrong value", /^Enter the full review ID: 36 characters, such as .*Nothing was requested\.$/);
    assert.ok(await focused(), "focus stays on the field");
    assert.equal(await field.inputValue(), "abc", "what was typed is kept");
    assert.equal(new URL(page.url()).search, "", "the address does not change");
    await page.keyboard.press("End");
    await page.keyboard.press("Backspace");
    assert.equal(await message.count(), 0, "typing clears the message");
    await field.fill("");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Read or refresh review record");
    await page.keyboard.press("Enter");
    await fieldError("empty value", /^Enter the full review ID/);
    assert.ok(await focused(), "focus returns to the field");

    // A valid ID, pasted with spaces around it, that the service refuses keeps the service panel and its focus.
    await field.fill(` ${valid} `);
    await page.keyboard.press("Enter");
    await service.waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Review read outcome");
    assert.equal(await message.count(), 0);
    assert.deepEqual(requests, [`/api/control/v1/governance/reviews/${valid}`]);

    // Links that are cut short, empty or repeated: explained, focus not moved, value not echoed.
    requests.length = 0;
    for (const search of [`?review=${valid.slice(0, 20)}`, "?review=", `?review=${valid}&review=${valid}`]) {
      await page.goto(base + "/reviews/record" + search, { waitUntil: "networkidle" });
      await fieldError(search, /^The link did not contain one complete review ID\. Nothing was requested\./);
      assert.equal(await focused(), false, "arrival does not move focus");
      assert.equal(await field.inputValue(), "");
    }
    results.push({ width, invalid: "field error, focus kept", refused: "service panel", links: "explained" });
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
