// #101 criterion 1: /evidence shows supported, unsupported, planned, not integrated and unknown capability states for
// the run the reader selects. Idle, simulated and absent records are labelled; no state reads as proof verified.
//   WEB_TEST_URL=http://127.0.0.1:3343 node scripts/run-evidence-states-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3343";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-run-evidence-states";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];
const observed = {};

const rowsOf = (area) =>
  area.locator("tbody tr").evaluateAll((rows) =>
    rows.map((row) => [row.querySelector("th").textContent.trim(), row.querySelector("td .chip").textContent.trim()]));

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    await page.goto(`${base}/evidence`, { waitUntil: "networkidle" });
    const area = page.getByTestId("run-evidence-states");
    const status = area.getByTestId("run-evidence-status");
    const select = area.getByLabel("Run to inspect");

    // Idle: nothing is shown for an unselected run.
    await status.filter({ hasText: "No run selected." }).waitFor();
    assert.equal(await area.locator("table").count(), 0);
    assert.equal(await page.getByText("Capability scope for MDL-0012 / FR-118").count(), 0);

    // Keyboard: focus the select, move to the recorded synthetic cash run.
    await select.focus();
    await select.selectOption("CASH-SYN-RECORDED");
    await status.filter({ hasText: "CASH-SYN-RECORDED: 1 supported, 1 unsupported, 1 planned, 1 not integrated, 2 unknown." }).waitFor();
    await area.getByTestId("run-evidence-mode").getByRole("heading", { name: "Recorded owner fields · synthetic fixture" }).waitFor();
    const recorded = await rowsOf(area);
    assert.deepEqual(recorded, [
      ["Raw-data location", "Unknown"],
      ["Transport / storage protection", "Unknown"],
      ["Output integrity receipt", "Supported"],
      ["Secure aggregation", "Not integrated"],
      ["Differential privacy", "Planned"],
      ["ZK computation verification", "Unsupported"],
    ]);
    assert.equal(new Set(recorded.map(([, state]) => state)).size, 5);
    assert.ok(await area.getByRole("region", { name: /^Capability states for Synthetic cash run · recorded assurance$/ }).isVisible());
    await page.screenshot({ path: `${output}/recorded-${width}.png`, fullPage: false });

    // Simulated.
    await select.selectOption("CASH-SYN-SIMULATED");
    await area.getByTestId("run-evidence-mode").getByRole("heading", { name: "Simulated run" }).waitFor();
    assert.match(await area.locator("tbody").innerText(), /Simulation requested: this run establishes no formal assurance/);

    // A record that claims passed privacy and proof is not shown as supported.
    await select.selectOption("CASH-SYN-PASSED-CLAIM");
    await status.filter({ hasText: "CASH-SYN-PASSED-CLAIM:" }).waitFor();
    const claim = Object.fromEntries(await rowsOf(area));
    assert.equal(claim["Differential privacy"], "Unknown");
    assert.equal(claim["ZK computation verification"], "Unsupported");

    // Absent assurance stays unknown rather than inferred.
    await select.selectOption("CASH-SYN-ABSENT");
    await area.getByTestId("run-evidence-mode").getByRole("heading", { name: "Assurance absent from the record" }).waitFor();
    assert.deepEqual(Object.fromEntries(await rowsOf(area))["Output integrity receipt"], "Unknown");

    // FR-118 remains available as fixture metadata.
    await select.selectOption("FR-118");
    await area.getByTestId("run-evidence-mode").getByRole("heading", { name: "Fixture metadata only" }).waitFor();

    // The selection is in the URL: reload keeps it, and an unknown id is reported, not guessed.
    await page.waitForURL(/[?&]run=FR-118/);
    await page.reload({ waitUntil: "networkidle" });
    await area.getByTestId("run-evidence-mode").getByRole("heading", { name: "Fixture metadata only" }).waitFor();
    assert.equal(await select.inputValue(), "FR-118");
    await page.goto(`${base}/evidence?run=CASH-SYN-MISSING`, { waitUntil: "networkidle" });
    await status.filter({ hasText: "No run named CASH-SYN-MISSING is available here." }).waitFor();
    assert.equal(await area.locator("table").count(), 0);
    await select.selectOption("FR-118");
    await area.locator("table").waitFor();

    // Back to idle clears the table and the status.
    await select.selectOption("");
    await status.filter({ hasText: "No run selected." }).waitFor();
    assert.equal(await area.locator("table").count(), 0);
    await page.waitForURL((url) => !url.searchParams.has("run"));

    // Keyboard-only change from recorded to absent assurance: nothing from the recorded run survives the change.
    await page.goto(`${base}/evidence`, { waitUntil: "networkidle" });
    await select.focus();
    await page.keyboard.press("ArrowDown"); // FR-118
    await page.keyboard.press("ArrowDown"); // CASH-SYN-RECORDED
    await page.waitForURL(/[?&]run=CASH-SYN-RECORDED/);
    await area.getByTestId("run-evidence-mode").getByRole("heading", { name: "Recorded owner fields · synthetic fixture" }).waitFor();
    const receiptDetail = await area.locator("tbody tr", { hasText: "Output integrity receipt" }).locator("td.sm").innerText();
    assert.match(receiptDetail, /^Receipt .* binds artifact SHA-256/);
    for (let i = 0; i < 3; i += 1) await page.keyboard.press("ArrowDown"); // simulated, passed claim, absent
    await page.waitForURL(/[?&]run=CASH-SYN-ABSENT/);
    await area.getByTestId("run-evidence-mode").getByRole("heading", { name: "Assurance absent from the record" }).waitFor();
    assert.equal(await select.evaluate((el) => el === document.activeElement), true, "focus stays on the run select");
    const absentText = await area.innerText();
    assert.equal(absentText.includes(receiptDetail), false, "the recorded receipt binding is cleared");
    assert.doesNotMatch(absentText, /Recorded owner fields|CASH-SYN-RECORDED|Simulation requested|Supported\b(?! for)/);
    assert.match(await area.getByRole("region").getAttribute("aria-labelledby").then((id) => page.locator(`#${id}`).innerText()),
      /assurance absent from the record$/);
    assert.equal((await rowsOf(area)).filter(([, state]) => state === "Supported").length, 0);

    // From the recorded run to a run id that is not available: the earlier mode panel and table go, not only the table.
    await page.goto(`${base}/evidence?run=CASH-SYN-RECORDED`, { waitUntil: "networkidle" });
    await area.locator("table").waitFor();
    await page.goto(`${base}/evidence?run=CASH-SYN-MISSING`, { waitUntil: "networkidle" });
    await status.filter({ hasText: "No run named CASH-SYN-MISSING is available here." }).waitFor();
    assert.equal(await area.getByTestId("run-evidence-mode").count(), 0);
    assert.equal(await area.getByRole("region").count(), 0);
    assert.equal(await select.inputValue(), "");
    assert.equal((await area.innerText()).includes(receiptDetail), false);

    // An unrelated receipt cannot populate the selected run's integrity state (#101, same binding as /reviews/cash).
    await select.selectOption("CASH-SYN-FOREIGN-RECEIPT");
    await status.filter({ hasText: "CASH-SYN-FOREIGN-RECEIPT:" }).waitFor();
    const foreign = area.locator("tbody tr", { hasText: "Output integrity receipt" });
    assert.equal(await foreign.locator(".chip").innerText(), "Unknown");
    assert.match(await foreign.locator("td.sm").innerText(), /names model version cash-runway-v2 .* this run records cash-runway-v1 .* not shown as supporting it/);
    assert.doesNotMatch(await status.innerText(), /\b\d+ supported/);

    // Synthetic provenance is visible with the selection, so a screenshot of the panel carries it.
    await select.selectOption("CASH-SYN-RECORDED");
    await area.getByTestId("run-evidence-mode").getByRole("heading", { name: "Recorded owner fields · synthetic fixture" }).waitFor();
    assert.match(await select.evaluate((el) => el.selectedOptions[0].textContent), /^Synthetic cash run/);
    await area.screenshot({ path: `${output}/recorded-panel-${width}.png` });

    // The only "Failed" verification state is in the closed static reference example, labelled as no live observation.
    const sample = page.locator("details", { has: page.locator("summary", { hasText: "Original static M8 reference example · no live service observation" }) });
    assert.equal(await sample.count(), 1);
    assert.equal(await sample.evaluate((el) => el.open), false);
    const failedChips = page.locator(".chip", { hasText: /^Failed$/ });
    assert.equal(await failedChips.count(), 1);
    assert.equal(await failedChips.evaluate((el) => !!el.closest("details")?.querySelector("summary")?.textContent.includes("Original static M8 reference example")), true);
    assert.equal(await area.locator(".chip", { hasText: /Failed/ }).count(), 0);

    // The legend opens by keyboard, and no element claims verification.
    const legend = area.locator("summary", { hasText: "What each state means" });
    await legend.focus();
    await page.keyboard.press("Enter");
    await area.getByText("Tracked in a named issue; no result exists for this run.").waitFor();
    assert.doesNotMatch(await area.innerText(), /\bVerified\b|proof verified/);

    const doc = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(doc[0] <= doc[1] + 1, `${width}: no horizontal page scroll (${doc})`);
    observed[width] = recorded.map(([m, s]) => `${m}: ${s}`);
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ browser: browser.version(), widths: [1440, 1024, 390], recorded: observed[1440], errors }));
} finally {
  await browser.close();
}
