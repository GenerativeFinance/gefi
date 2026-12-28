// #111: help opened from a custom run, the worked example, the way back, and an expired-run recovery.
// Keyboard-only activation for every navigation step; checked at desktop and phone widths.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s14-learning";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});
const errors = [];
const checks = [];
async function press(locator) {
  await locator.focus();
  await locator.page().keyboard.press("Enter");
}
async function noOverflow(page, label) {
  const [scroll, inner] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    window.innerWidth,
  ]);
  assert.ok(scroll <= inner, `${label}: page scrolls sideways (${scroll} > ${inner})`);
}
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", (error) => errors.push(String(error)));

    // Success path: a custom run, opened in Scenarios with its comparison.
    await page.goto(base + "/models/builder?model=MDL-0007&source=demo&run=RUN-2291");
    const fin = page.getByRole("region", { name: "Connected financial demo" });
    const growth = fin.getByLabel(/Revenue growth · A-03/);
    await growth.fill("3");
    await growth.press("Enter");
    await page.waitForURL(/run=LOCAL-RUN-/);
    await press(fin.getByRole("link", { name: "Scenarios", exact: true }));
    await page.waitForURL(/\/scenarios\?.*run=LOCAL-RUN-/);
    const start = new URL(page.url());
    const run = start.searchParams.get("run");
    const compare = start.searchParams.get("compare");
    assert.ok(compare, "the custom run opens with a comparison");
    const closing = await page.getByTestId("selected-closing").textContent();

    await press(page.getByRole("link", { name: "How runway is calculated for Custom 3% growth" }));
    await page.waitForURL(/\/learn\?guide=runway&from-run=LOCAL-RUN-/);
    const help = page.getByTestId("origin-help");
    await help
      .getByRole("heading", {
        name: `Help for Runway · full non-negative months · opened from Custom 3% growth compared with ${compare} · Scenarios`,
      })
      .waitFor();
    await help.getByText("3 means 3% per month and is calculated as 0.03").waitFor();
    assert.equal(await page.getByTestId("origin-lost").count(), 0);
    const choice = page.getByTestId("runway-choice");
    const back = choice.getByRole("link", {
      name: `Return to your analysis: Custom 3% growth compared with ${compare} · Scenarios`,
    });
    const example = choice.getByRole("link", { name: "Open the worked example: RUN-2291 baseline" });
    await back.waitFor();
    assert.equal(new URL(await back.getAttribute("href"), base).searchParams.get("run"), run);
    assert.equal((await page.locator("#workspace-main").innerText()).split(run).length, 2, "the exact ID is shown once");
    await choice.getByRole("button", { name: `Copy ID ${run}` }).waitFor();
    assert.equal(await page.getByTestId("version-mismatch").count(), 0);
    // Discovery, prerequisites and compatibility are visible before choosing.
    const guide = page.getByRole("article", { name: "Open guide" });
    await guide.getByRole("heading", { name: "Before you start" }).waitFor();
    await guide.getByText("Compatibility: MDL-0007 v1.3").waitFor();
    await page.getByText("3 of 3 task guides").waitFor();
    await noOverflow(page, `learn ${width}`);
    await page.screenshot({ path: `${output}/learn-from-run-${width}.png`, fullPage: true });

    await press(example);
    await page.waitForURL(/\/models\/builder\?.*run=RUN-2291.*compare=RUN-2292.*from-run=LOCAL-RUN-/);
    const banner = page.getByTestId("worked-example-banner");
    await banner.waitFor();
    await noOverflow(page, `example ${width}`);
    await page.screenshot({ path: `${output}/worked-example-${width}.png`, fullPage: true });
    await press(banner.getByRole("link", { name: `Return to your analysis: Custom 3% growth compared with ${compare} · Scenarios` }));
    await page.waitForURL(/\/scenarios\?/);
    const returned = new URL(page.url());
    assert.equal(returned.searchParams.get("run"), run);
    assert.equal(returned.searchParams.get("compare"), compare);
    assert.equal(await page.getByTestId("selected-closing").textContent(), closing);
    checks.push(`${width}: custom run → runway help → worked example → back to ${run} vs ${compare} on Scenarios`);

    // Progress persists while the session lasts, and the next guide is discoverable.
    await press(page.getByRole("link", { name: "Return to the runway guide" }));
    await page.waitForURL(/\/learn\?guide=runway/);
    const workbench = page.getByRole("region", { name: "Connected module demo" });
    await press(workbench.getByRole("button", { name: "Mark read in this session" }));
    await page.getByTestId("guide-read").waitFor();
    await press(guide.getByRole("link", { name: "Read proof scope without trusting a badge" }));
    await page.waitForURL(/\/learn\?guide=evidence/);
    await workbench
      .getByRole("listitem")
      .filter({ hasText: "Calculate and inspect a runway demo" })
      .getByText("read in this session")
      .waitFor();
    checks.push(`${width}: mark-read kept across in-session navigation; Next guide link works`);

    // Recovery path: the same help link after the session-only run has gone (fresh page load).
    const learnUrl = `/learn?guide=runway&from-run=${run}&from-view=scenarios&from-compare=${compare}&metric=runway`;
    await page.goto(base + learnUrl);
    const lost = page.getByTestId("origin-lost");
    await lost.getByRole("heading", { name: `Your session-only run ${run} is no longer available` }).waitFor();
    assert.equal(await lost.getAttribute("role"), "alert");
    await lost.getByText(`its comparison with ${compare} on the Scenarios page`).waitFor();
    await lost.getByText("no other run was put in its place").waitFor();
    assert.equal(
      await choice.getByRole("link", { name: /Return to your analysis/ }).count(),
      0,
      "no way back is offered to a run that no longer exists",
    );
    assert.equal(await page.getByTestId("guide-read").count(), 0, "reload clears read progress, as stated");
    await noOverflow(page, `lost ${width}`);
    await page.screenshot({ path: `${output}/run-lost-${width}.png`, fullPage: true });
    // The worked example opened with the stale origin says so instead of offering a dead link.
    await page.goto(
      base +
        `/models/builder?model=MDL-0007&source=demo&run=RUN-2291&compare=RUN-2292&from-run=${run}&from-view=scenarios&from-compare=${compare}`,
    );
    await page
      .getByTestId("worked-example-banner")
      .getByRole("link", { name: "See what was lost and how to recover" })
      .waitFor();
    await page.goto(base + learnUrl);
    await press(
      lost.getByRole("link", { name: "Recalculate a new run in the builder (starts from the baseline inputs)" }),
    );
    await page.waitForURL(/\/models\/builder\?.*run=RUN-2291/);
    await fin.getByLabel(/Revenue growth · A-03/).waitFor();
    checks.push(`${width}: expired ${run} → lost-run alert naming what was lost → recalculate from baseline`);
    await page.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(`${output}/learning-journey.json`, JSON.stringify({ checks, pageErrors: errors.length }, null, 2));
  console.log(JSON.stringify({ checks: checks.length, pageErrors: errors.length, evidence: output }));
} finally {
  await browser.close();
}
