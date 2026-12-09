// #99 tail view over the recorded 40-path stress pair: lowest/highest paths, beyond-p5/p95 and the
// zero-cash count for both conditions; "Inspect path N" hands off by keyboard to the exact paired path
// table; the tail follows a swap and is withheld with the comparison when the pair is invalid.
// At 1440, 1024 and 390 px. Synthetic recorded fixture only.
//   WEB_TEST_URL=http://127.0.0.1:3222 CHROMIUM_EXECUTABLE_PATH=... node scripts/scenario-tail-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3222";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const checked = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const writes = [];
    page.on("request", (request) => { if (request.method() !== "GET") writes.push(request.url()); });
    const tail = page.getByTestId("scenario-tail");
    const summary = page.getByRole("list", { name: "Tail summary" });
    const stressTable = page.getByRole("region", { name: "Comparison · Stress every month tail paths" });
    const exact = page.locator("#exact-paired-paths");

    // 1. Recorded pair: both conditions named in the summary, with exact extremes and zero counts.
    await page.goto(base + "/scenarios?workedBase=normal&workedCompare=stress");
    await tail.waitFor();
    const text = await summary.textContent();
    assert.match(text, /Base · No stress: lowest 97,704\.38 USD \(path 9\) to highest 97,704\.44 USD \(path 38\), a range of 0\.06 USD\. 0 of 40 paths at or below zero cash\./);
    assert.match(text, /Comparison · Stress every month: lowest 85,763\.48 USD \(path 17\) to highest 85,763\.55 USD \(path 24\), a range of 0\.07 USD\. 0 of 40 paths at or below zero cash\./);
    assert.match(await tail.textContent(), /not evidence of low risk/);
    const ranks = await stressTable.locator("tbody th").allTextContents();
    assert.deepEqual(ranks, ["1 of 40", "2 of 40", "3 of 40", "40 of 40", "39 of 40", "38 of 40"]);
    assert.deepEqual(await stressTable.locator("tbody tr").first().locator("th, td").allTextContents(),
      ["1 of 40", "17", "85,763.48 USD", "below p5", "Inspect path 17"]);

    // 2. Keyboard hand-off: "Inspect path 17" selects it in the exact table and moves focus there.
    const inspect = stressTable.getByRole("button", { name: "Inspect path 17" });
    await inspect.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/workedPath=17/);
    await page.waitForFunction(() => document.activeElement?.id === "exact-paired-paths");
    assert.match(await exact.locator("caption").textContent(), /^Path 17 ·/);
    assert.match(await exact.locator("tbody tr").last().textContent(), /2025-06.*85,763\.48 USD$/);
    assert.equal(await page.getByLabel("Paired trajectory to inspect").inputValue(), "17");

    // 3. Reload keeps the selected path; the full sorted table is reachable from its disclosure.
    await page.reload();
    await tail.waitFor();
    assert.match(await exact.locator("caption").textContent(), /^Path 17 ·/);
    const full = tail.locator("details");
    await full.locator("summary").focus();
    await page.keyboard.press("Enter");
    const sorted = page.getByRole("region", { name: "Sorted closing cash, every recorded path" });
    assert.equal(await sorted.locator("tbody tr").count(), 40);
    assert.deepEqual(await sorted.locator("tbody tr").first().locator("th, td").allTextContents(),
      ["1", "path 9 · 97,704.38 USD", "path 17 · 85,763.48 USD"]);

    // 4. Swap: the tail follows the roles.
    await page.getByRole("button", { name: "Swap recorded stress comparison" }).click();
    await page.waitForURL(/workedBase=stress/);
    await page.getByRole("region", { name: "Base · Stress every month tail paths" }).waitFor();
    assert.match(await summary.textContent(), /^Base · Stress every month: lowest 85,763\.48 USD/);

    // 5. An invalid selection withholds the tail together with the comparison, and recovery restores it.
    await page.goto(base + "/scenarios?workedBase=normal&workedCompare=normal");
    await page.getByRole("button", { name: "Restore the recorded matched pair" }).waitFor();
    assert.equal(await tail.count(), 0);
    await page.getByRole("button", { name: "Restore the recorded matched pair" }).click();
    await tail.waitFor();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `no horizontal overflow at ${width} (${overflow}px)`);
    if (process.env.SCREENSHOT_DIR) await tail.screenshot({ path: `${process.env.SCREENSHOT_DIR}/scenario-tail-${width}.png` });
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    checked.push(width);
    await page.close();
  }
  console.log(`scenario tail check passed at ${checked.join(", ")}`);
} finally {
  await browser.close();
}
