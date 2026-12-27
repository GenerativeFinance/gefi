// #95 distinct missing-object states inside the workspace shell: unknown model, malformed version
// identifier and a view the model does not offer, reached by URL and by keyboard, at 1440, 1024
// and 390 px. Each state names its recovery and is not presented as an access decision.
//   WEB_TEST_URL=http://127.0.0.1:3220 CHROMIUM_EXECUTABLE_PATH=... node scripts/workspace-missing-object-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3220";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const checked = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const external = [];
    page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
    const state = page.locator("[data-missing]");
    const heading = page.locator("#missing-heading");
    const recovery = page.getByRole("navigation", { name: "Recovery" });
    async function open(path, status = 404) {
      const response = await page.goto(base + path);
      assert.equal(response.status(), status, `${path} status`);
      await state.waitFor();
    }
    async function activate(locator) {
      await locator.focus();
      assert.ok(await locator.evaluate((el) => el === document.activeElement), `focusable at ${width}`);
      const before = page.url();
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => url.href !== before);
      await page.waitForLoadState("networkidle");
    }

    // 1. Unknown model: named, inside the shell, with a ranked suggestion and the registry.
    await open("/models/renewable-modeler");
    assert.equal(await state.getAttribute("data-missing"), "unknown_model");
    assert.equal(await heading.textContent(), "Model not found");
    assert.match(await state.textContent(), /No model in the registry has the identifier “renewable-modeler”.*not an access decision/);
    assert.equal(await page.locator('nav[aria-label="Workspace navigation"]').count(), 1, "shell kept");
    const links = await recovery.getByRole("link").allTextContents();
    assert.match(links[0], /^Open Renewable Project Modeler/);
    assert.deepEqual(links.slice(-2), ["Browse the model registry", "Check current project access"]);
    for (const path of ["/models/renewable-modeler/compare", "/models/renewable-modeler/versions/v1"]) {
      await open(path);
      assert.equal(await state.getAttribute("data-missing"), "unknown_model", path);
    }

    // 2. Recover by keyboard: the suggestion opens the real model page.
    await open("/models/renewable-modeler");
    await activate(recovery.getByRole("link", { name: /^Open Renewable Project Modeler/ }));
    assert.match(page.url(), /\/models\/renewable-project-modeler$/);
    await page.getByRole("heading", { name: "Recorded renewable results" }).waitFor();

    // 3. A view the model does not offer is distinct; focus starts on the explanation.
    await open("/models/claim-fraud-vision/forecast");
    assert.equal(await state.getAttribute("data-missing"), "unoffered_view");
    assert.equal(await heading.textContent(), "View not offered for this model");
    assert.match(await state.textContent(), /Claim Fraud Vision exists, but it does not offer a “forecast” view/);
    await page.waitForFunction(() => document.activeElement?.id === "missing-heading");
    await activate(recovery.getByRole("link", { name: "Return to Claim Fraud Vision" }));
    assert.match(page.url(), /\/models\/claim-fraud-vision$/);

    // 4. Malformed version for a known model keeps the model; Back returns to the state; Tab reaches recovery.
    await open("/models/renewable-project-modeler/versions/v%201");
    assert.equal(await state.getAttribute("data-missing"), "malformed_version");
    assert.match(await state.textContent(), /Renewable Project Modeler exists, but “v 1” is not a well-formed version identifier/);
    await activate(recovery.getByRole("link", { name: "Return to Renewable Project Modeler" }));
    await page.goBack();
    await state.waitFor();
    assert.equal(await state.getAttribute("data-missing"), "malformed_version");
    await heading.focus();
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Return to Renewable Project Modeler", "Tab from the heading reaches recovery");

    // 5. Access is a separate reader: the access link opens it rather than refusing here.
    await activate(recovery.getByRole("link", { name: "Check current project access" }));
    assert.match(page.url(), /\/workspace\/access$/);

    await open("/models/renewable-modeler");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `no horizontal overflow at ${width} (${overflow}px)`);
    if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/missing-model-${width}.png`, fullPage: width <= 390 });
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    checked.push(width);
    await page.close();
  }
  console.log(`workspace missing-object check passed at ${checked.join(", ")}`);
} finally {
  await browser.close();
}
