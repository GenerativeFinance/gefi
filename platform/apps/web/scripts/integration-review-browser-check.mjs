// #112: /integration-review separates the safe sample from current authorized access, lists each real operation
// with its evidence, and keeps the historical source inventory behind a closed disclosure.
//   WEB_TEST_URL=http://127.0.0.1:3217 node scripts/integration-review-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { CAPABILITIES, latestObservation } from "../src/lib/m8/capability-register.ts";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-integration-review";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(String(error)));

try {
  for (const width of [1440, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/integration-review", { waitUntil: "networkidle" });
    const sample = page.getByTestId("entry-sample").getByRole("link", { name: "Open the demo sample" });
    const access = page.getByTestId("entry-access").getByRole("link", { name: "Check workspace access" });
    assert.equal(await sample.getAttribute("href"), "/models/builder");
    assert.equal(await access.getAttribute("href"), "/workspace/access");

    const register = page.getByRole("region", { name: "Capability register" });
    assert.equal(await register.getByRole("listitem").count(), CAPABILITIES.length, `${width}: one entry per capability`);
    for (const capability of CAPABILITIES) {
      const text = await page.getByTestId(`observation-${capability.id}`).innerText();
      const seen = latestObservation(capability.id);
      if (seen) {
        assert.ok(text.includes(seen.revision) && text.includes(seen.result === "passed" ? "Passed" : "Failed"), `${capability.id}: ${text}`);
      } else {
        // The unknown state names what is missing (a recorded run of the evidence check), not an unnamed "this revision".
        assert.equal(text.replace(/\s+/g, " ").trim(), `Not observed No recorded run of ${capability.evidence} at any revision`, capability.id);
      }
    }

    const history = page.getByTestId("historical-inventory");
    assert.equal(await history.evaluate((el) => el.open), false, "historical inventory starts closed");
    assert.equal(await page.getByRole("heading", { name: "Backend handoff" }).isVisible(), false);

    const doc = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(doc[0] <= doc[1] + 1, `${width}: no horizontal page scroll (${doc})`);
    await page.screenshot({ path: `${output}/integration-review-${width}.png`, fullPage: width <= 390 });
    console.log(`integration review verified at ${width}px`);
  }

  // Keyboard: from the page heading, Tab reaches the sample entry and then the access entry, each with a visible focus ring.
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto(base + "/integration-review", { waitUntil: "networkidle" });
  await page.getByRole("heading", { level: 1, name: "Integration review" }).click();
  const reached = [];
  for (let i = 0; i < 40 && reached.length < 2; i += 1) {
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => {
      const el = document.activeElement;
      return { text: el?.textContent?.trim(), outline: el ? getComputedStyle(el).outlineStyle : "none" };
    });
    if (["Open the demo sample", "Check workspace access"].includes(focused.text)) reached.push(focused);
  }
  assert.deepEqual(reached.map((f) => f.text), ["Open the demo sample", "Check workspace access"]);
  assert.ok(reached.every((f) => f.outline !== "none"), "both entries show a focus outline");

  // The disclosure opens from the keyboard and reveals the preserved inventory.
  await page.getByTestId("historical-inventory").locator("summary").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Backend handoff" }).waitFor();
  await page.keyboard.press("Enter");

  // Following the access entry lands on the real access reader, not a demo role switch.
  await page.getByRole("link", { name: "Check workspace access" }).click();
  await page.waitForURL(/\/workspace\/access$/);
  console.log("integration review keyboard path and access entry verified");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
