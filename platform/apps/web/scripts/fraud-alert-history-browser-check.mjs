// #123 retained GF-M10 alert decision histories: investigator (evidence) and viewer (restricted)
// demo perspectives, by keyboard, with Back and reload, at 1440, 1024 and 390 px. Synthetic only.
//   WEB_TEST_URL=http://127.0.0.1:3217 CHROMIUM_EXECUTABLE_PATH=... node scripts/fraud-alert-history-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const evidencePattern = /TRAIN_BRIDGE|H_D|H2_D|account:|device:/;
const checked = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const external = [];
    page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
    const main = page.locator("main");
    const history = page.getByRole("region", { name: /^Alert \d: T_/ });
    const timeline = page.getByRole("list", { name: "Alert decision history" });
    async function activate(locator) {
      await locator.focus();
      assert.ok(await locator.evaluate((el) => el === document.activeElement), `focusable at ${width}`);
      const before = page.url();
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => url.href !== before);
      await page.waitForLoadState("networkidle");
    }

    // 1. Entry from the model page by keyboard.
    await page.goto(base + "/models/fraud-graph");
    await activate(page.getByRole("link", { name: "Inspect retained alert decision histories" }));
    await page.getByRole("heading", { name: "Retained alert histories" }).waitFor();
    assert.equal(await page.getByRole("link", { name: /^T_/ }).count(), 4);

    // 2. Investigator: a bridge after the decision is not used by it, and the history stays inconclusive.
    await activate(page.getByRole("link", { name: "T_H: Bridge recorded one second after the decision" }));
    assert.match(page.url(), /\?alert=bridge-after$/);
    await history.waitFor();
    assert.match(await page.getByRole("region", { name: /^Review state/ }).textContent(), /Inconclusive · connected only after the decision.*recorded decision stays as made/);
    const entries = timeline.locator("li");
    assert.deepEqual(await entries.locator("b").allTextContents(), [
      "Alert decision · rank 1 · 5 uncalibrated rule points",
      "Identity check at the decision: separated from training accounts",
      "Device bridge recorded at or after the decision",
      "Identity check at the later cutoff: connected to a training account",
      "By evaluation end: adjudication legit admitted earlier",
    ]);
    assert.doesNotMatch(await entries.nth(0).textContent(), /TRAIN_BRIDGE/, "the decision's evidence excludes the later bridge");
    assert.match(await entries.nth(2).textContent(), /after the decision, not used by it.*TRAIN_BRIDGE: account:TRAIN → device:HD/);
    assert.match(await entries.nth(3).textContent(), /Path account:TRAIN → device:HD → account:H via TRAIN_BRIDGE, H_D/);

    // 3. Restricted viewer: same outcome and times, no evidence identifiers.
    await activate(page.getByRole("navigation", { name: "Demo perspective" }).getByRole("link", { name: "Workspace viewer" }));
    assert.match(page.url(), /\?alert=bridge-after&as=viewer$/);
    await history.waitFor();
    await page.getByRole("note").filter({ hasText: "Evidence detail is withheld for the Workspace viewer perspective" }).waitFor();
    assert.match(await page.getByRole("region", { name: /^Review state/ }).textContent(), /Inconclusive/);
    assert.equal(await entries.count(), 5);
    assert.doesNotMatch(await history.textContent(), evidencePattern);
    assert.equal(await page.getByRole("link", { name: "Workspace viewer" }).getAttribute("aria-current"), "true");

    // 4. Back returns to the investigator view; reload keeps the restricted view.
    await page.goBack();
    await page.waitForURL(/\?alert=bridge-after$/);
    await page.getByRole("link", { name: "Fraud investigator" }).and(page.locator('[aria-current="true"]')).waitFor();
    assert.match(await history.textContent(), /TRAIN_BRIDGE/);
    await page.goForward();
    await page.waitForURL(/as=viewer$/);
    await page.reload();
    await history.waitFor();
    assert.doesNotMatch(await history.textContent(), evidencePattern);

    // 5. Viewer opens the delayed adjudication; it is shown, not counted.
    await activate(page.getByRole("link", { name: "Return to the alert histories" }));
    assert.match(page.url(), /\?as=viewer$/);
    await activate(page.getByRole("link", { name: "T_B: Adjudication admitted exactly at evaluation end" }));
    await history.waitFor();
    assert.match(await page.getByRole("region", { name: /^Review state/ }).textContent(), /Inconclusive · no adjudication counted/);
    assert.match(await entries.last().textContent(), /Delayed adjudication received: fraud.*2026-11-02 09:30:00 UTC.*not counted/);
    assert.match(await entries.first().textContent(), /score is a default, not an observation/);
    assert.doesNotMatch(await history.textContent(), evidencePattern);

    // 6. Investigator on the bridge before the decision: separation failed at the decision.
    await page.goto(base + "/models/fraud-graph/alert-history?alert=bridge-before");
    await history.waitFor();
    assert.match(await page.getByRole("region", { name: /^Review state/ }).textContent(), /Separation failed at the decision/);
    assert.match(await entries.nth(1).textContent(), /sharedDevice: H2_D, H3_D, H_D, TRAIN_BRIDGE/);

    // 7. A forged perspective or unknown alert is unavailable and shows no evidence.
    for (const query of ["?alert=bridge-after&as=admin", "?alert=T_X", "?alert=bridge-after&alert=late-label"]) {
      await page.goto(base + "/models/fraud-graph/alert-history" + query);
      await page.getByText("Alert history unavailable").waitFor();
      assert.equal(await history.count(), 0, query);
      assert.doesNotMatch(await main.textContent(), evidencePattern, query);
    }

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `no horizontal overflow at ${width} (${overflow}px)`);
    if (process.env.SCREENSHOT_DIR) {
      await page.goto(base + "/models/fraud-graph/alert-history?alert=bridge-after");
      await history.screenshot({ path: `${process.env.SCREENSHOT_DIR}/alert-history-${width}.png` });
    }
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    checked.push(width);
    await page.close();
  }
  console.log(`fraud alert history check passed at ${checked.join(", ")}`);
} finally {
  await browser.close();
}
