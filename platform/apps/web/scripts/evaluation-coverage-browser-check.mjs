// #103: the recorded exact-cash validation says what "15 of 15" covers, keeps three availability labels independent,
// reads each case before its raw JSON, names a criterion whose values are not on the page, and refuses to place two
// studies with different units side by side.
//   WEB_TEST_URL=http://127.0.0.1:3217 node scripts/evaluation-coverage-browser-check.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3217";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-evaluation-coverage";
mkdirSync(output, { recursive: true });
const route = base + "/evaluation/owner-reference";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [];

try {
  for (const width of [1440, 1024, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on("pageerror", (error) => errors.push(`${width}: ${error}`));
    await page.goto(route, { waitUntil: "networkidle" });
    const reading = page.getByTestId("study-reading");
    assert.equal(
      await reading.getByTestId("study-headline").innerText(),
      "15 of 15 recorded reference cases match the independent hand reference on every criterion that applies to them.",
    );
    assert.match(await reading.innerText(), /not a measured accuracy, return or forecast skill/);
    assert.match(await reading.getByTestId("study-not-covered").innerText(), /No investment performance/);
    assert.match(await reading.getByTestId("study-not-covered").innerText(), /0 training and 0 validation cases/);
    // Availability: three separate labels with separate states.
    assert.match(await page.getByTestId("availability-reference").innerText(), /Published reference check\s+Passed/);
    assert.match(await page.getByTestId("availability-experiment").innerText(), /Full experiment\s+Pending · not run/);
    assert.match(await page.getByTestId("availability-project").innerText(), /Project capability\s+Blocked/);

    // Readable case table first; raw JSON closed below it.
    const table = page.getByRole("region", { name: "Case result by criterion" });
    await table.getByRole("table", { name: "Result of each criterion for constant-burn" }).waitFor();
    assert.match(await table.getByRole("row", { name: /Period closing balances/ }).innerText(), /Matched\s+USD minor units\s+Inspect expected and observed values below/);
    assert.match(await table.getByRole("row", { name: /Complete serialized artifact/ }).innerText(), /Matched\s+exact serialized values\s+Not available on this page/);
    await page.getByRole("heading", { name: "Values unavailable for Complete serialized artifact" }).waitFor();
    const raw = page.getByTestId("case-raw-values");
    assert.equal(await raw.evaluate((el) => el.open), false, "raw JSON starts closed");
    assert.ok((await table.boundingBox()).y < (await raw.boundingBox()).y, "readable table precedes raw JSON");
    const doc = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert.ok(doc[0] <= doc[1] + 1, `${width}: no horizontal page scroll (${doc})`);
    await page.screenshot({ path: `${output}/coverage-${width}.png`, fullPage: width <= 390 });

    // Incompatible comparison, then recovery by choosing a matching study (here the same one is refused as well).
    await page.getByRole("combobox", { name: /^Other study/ }).selectOption("vc-portfolio-owner-reference");
    await page.getByRole("button", { name: "Check comparison" }).click();
    await page.waitForURL(/compare=vc-portfolio-owner-reference/);
    await page.getByRole("heading", { name: "These studies cannot be compared" }).waitFor();
    const diff = page.getByRole("region", { name: "Comparison differences" });
    assert.match(await diff.getByRole("row", { name: /Period basis/ }).innerText(), /Owner-declared calendar month periods\s+Owner-declared valuation as-of date/);
    assert.match(await diff.getByRole("row", { name: /Period closing balances/ }).innerText(), /USD minor units\s+Not measured/);
    await page.screenshot({ path: `${output}/incompatible-${width}.png`, fullPage: false });
    await page.goto(route + "?compare=cash-owner-reference", { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Same study selected twice" }).waitFor();
    await page.goto(route + "?compare=missing", { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Study to compare unavailable" }).waitFor();

    // A criterion that does not apply to a case is shown as such, not as a match.
    await page.goto(route + "?profile=vc-portfolio-owner-reference&observation=explicit-dated-fx", { waitUntil: "networkidle" });
    assert.match(
      await page.getByRole("region", { name: "Case result by criterion" }).getByRole("row", { name: /Position units and exact multiples/ }).innerText(),
      /Not applicable\s+—\s+Not recorded for this case/,
    );
    assert.equal(await page.getByRole("heading", { name: /^Values unavailable/ }).count(), 0);
    await page.close();
    console.log(`evaluation coverage verified at ${width}px`);
  }

  // Keyboard: Tab from the case selector reaches Read case, then the readable table region (focus ring) before the raw JSON summary.
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  await page.goto(route, { waitUntil: "networkidle" });
  await page.getByLabel("Reference case").focus();
  const order = [];
  for (let i = 0; i < 6 && !order.at(-1)?.name.startsWith("Expected and observed"); i += 1) {
    await page.keyboard.press("Tab");
    order.push(
      await page.evaluate(() => ({
        name: document.activeElement.getAttribute("aria-label") || document.activeElement.textContent.trim().slice(0, 40),
        outline: getComputedStyle(document.activeElement).outlineStyle,
      })),
    );
  }
  assert.equal(order[0].name, "Read case");
  assert.equal(order[1].name, "Case result by criterion");
  assert.notEqual(order[1].outline, "none");
  assert.ok(order.findIndex((o) => o.name.startsWith("Expected and observed")) > 1, JSON.stringify(order));
  await page.keyboard.press("Enter");
  assert.equal(await page.getByTestId("case-raw-values").evaluate((el) => el.open), true);
  console.log("keyboard order verified:", order.map((o) => o.name).join(" → "));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
