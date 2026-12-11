// #99: a changed parameter marks the selected result's draft stale without rewriting the result.
// Edit A-03 in the builder without calculating (typing the recorded value back clears it again): "Draft differs from this run" appears, the selected
// run and its closing cash stay as recorded, and the warning follows the draft to Scenario Studio.
// Back in the builder the draft is kept; calculating creates a new local run and clears the warning;
// editing again marks that new run stale. The warning sits in a polite live region mounted
// before any edit, so it is announced. Reloading an unsaved draft asks first; accepting shows the
// persisted recorded run again. Keyboard only. At 1440 and 390 px. Demo fixtures only.
//   WEB_TEST_URL=http://127.0.0.1:3217 CHROMIUM_EXECUTABLE_PATH=... node scripts/scenario-stale-draft-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3217").replace(/\/$/, "");
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const results = [];
const query = "model=MDL-0007&source=demo&run=RUN-2291&compare=RUN-2292";

try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    const warning = page.getByRole("heading", { name: "Draft differs from this run" });
    const closing = async () => (await page.getByTestId("selected-closing").first().textContent()).trim();
    const runParam = () => new URL(page.url()).searchParams.get("run");
    const growth = page.getByRole("region", { name: "Connected financial demo" }).getByLabel(/Revenue growth · A-03/);
    const openNav = async () => {
      if (width < 700) await page.getByRole("button", { name: "Workspace navigation" }).press("Enter");
    };

    // The recorded run with its own inputs: no warning.
    await page.goto(`${base}/scenarios?${query}`);
    const recorded = await closing();
    assert.equal(await warning.count(), 0, "the recorded run's own inputs are not stale");

    await page.goto(`${base}/models/builder?${query}`);
    assert.equal(await warning.count(), 0);
    assert.equal(await growth.inputValue(), "6");
    assert.equal(await page.getByTestId("draft-state").count(), 1, "the live region is mounted before any edit");

    // Typing the recorded value back makes the draft equal to the run again: no warning.
    await growth.focus();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("3");
    await warning.waitFor();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("6");
    await warning.waitFor({ state: "detached" });

    // Change a parameter without calculating: the draft is stale, the result is unchanged.
    await growth.focus();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("3");
    await warning.waitFor();
    // The warning is announced: it appears inside a live region that was already in the page.
    assert.equal(await page.getByTestId("draft-state").getAttribute("aria-live"), "polite", "the stale warning is in a polite live region");
    assert.equal(await page.getByTestId("draft-state").getByRole("heading", { name: "Draft differs from this run" }).count(), 1);
    assert.equal(runParam(), "RUN-2291", "editing does not replace the selected run");
    assert.match(await page.getByText(/The selected result and its explanation\/review packet retain their original inputs/).innerText(), /old evidence is not rewritten/);

    // The warning follows the draft to Scenario Studio, where the result is still the recorded one.
    await openNav();
    const studio = page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", { name: "Scenario Studio" });
    await studio.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/scenarios\?/);
    await warning.waitFor();
    assert.equal(runParam(), "RUN-2291");
    assert.equal(await closing(), recorded, "the recorded closing cash is not rewritten");

    // Back in the builder the draft is kept; calculating makes a new local run and clears the warning.
    await page.goBack();
    await page.waitForURL(/\/models\/builder\?/);
    await growth.waitFor();
    assert.equal(await growth.inputValue(), "3", "the draft survives the round trip");
    await warning.waitFor();
    await growth.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/run=LOCAL-RUN-/);
    await warning.waitFor({ state: "detached" });
    const localRun = runParam();
    const calculated = await closing();
    assert.notEqual(calculated, recorded, "the new run has its own result");

    // Editing again marks the new run stale in turn.
    await growth.focus();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("4");
    await warning.waitFor();
    assert.equal(runParam(), localRun);
    assert.equal(await closing(), calculated);

    // Reloading with an unsaved draft asks first. Declining keeps the draft; accepting reloads the
    // persisted selection from the URL. Local runs live in tab memory only, so the recorded run is
    // shown again with its own inputs and no stale warning.
    await page.goto(`${base}/models/builder?${query}`);
    await growth.focus();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("3");
    await warning.waitFor();
    const prompts = [];
    const decline = (dialog) => { prompts.push(dialog.type()); dialog.dismiss(); };
    page.once("dialog", decline);
    await page.reload({ timeout: 3000 }).catch(() => {});
    assert.deepEqual(prompts, ["beforeunload"], "an unsaved draft asks before reload");
    assert.equal(await growth.inputValue(), "3", "declining the prompt keeps the draft");
    page.once("dialog", (dialog) => { prompts.push(dialog.type()); dialog.accept(); });
    await page.reload();
    await growth.waitFor();
    assert.equal(prompts.length, 2);
    assert.equal(runParam(), "RUN-2291", "the persisted selection survives reload");
    assert.equal(await growth.inputValue(), "6", "the recorded run's own input is shown");
    assert.equal(await warning.count(), 0, "no stale warning for the recorded inputs");
    assert.equal(await closing(), recorded, "the recorded result is unchanged");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `no horizontal overflow at ${width}px (${overflow})`);
    results.push({ width, recorded, localRun, calculated });
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ results, pageErrors: errors.length }));
} finally {
  await browser.close();
}
