// GF-M15: the recorded synthetic registry corrections on /models/kyb-graph. Needs a running web app at WEB_TEST_URL.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000";
const output = process.env.WEB_TEST_EVIDENCE || join(tmpdir(), "gefi-kyb-correction-browser");
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const cases = [];
try {
  for (const width of [1440, 1024, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const section = page.getByTestId("kyb-corrections");
    const includes = async (locator, texts) => { const text = await locator.innerText(); for (const item of texts) assert.ok(text.includes(item), item); };
    const cells = (id, label) => section.getByTestId(`kyb-correction-${id}`).locator("tbody tr").filter({ has: page.getByRole("rowheader", { name: label, exact: true }) }).locator("td").allInnerTexts();

    await page.goto(`${base}/models/kyb-graph`);
    await section.getByRole("heading", { level: 2, name: "Synthetic registry corrections: what was known then, and what changed later", exact: true }).waitFor();
    await includes(section, ["Synthetic registry records", "Not a KYB check, no person reviewed it", "Does not trace reports or recipients"]);
    await includes(section.getByTestId("kyb-correction-dates"), ["31 January 2026", "1 February 2026", "10 February 2026", "1 January 2026"]);

    const share = "Share of S with no attributed owner", grouped = "Records in the entity called A";
    const link = await cells("link", share), split = await cells("split", share);
    assert.match(link[0], /40% \(2\/5\)/);
    assert.match(link[1], /^Not calculated: the ownership claims conflict/);
    assert.doesNotMatch(link[1], /\b0%/);
    assert.match(split[0], /40% \(2\/5\)/);
    assert.match(split[1], /70% \(7\/10\)[\s\S]*30% held by B plus the 40% held by U/);
    assert.deepEqual(await cells("link", grouped), ["Record A", "Records A and B"]);
    assert.deepEqual(await cells("split", grouped), ["Records A and B", "Record A"]);
    for (const id of ["link", "split"]) assert.deepEqual(await cells(id, "Review"), ["Unreviewed", "Unreviewed: needs a new review"]);

    assert.equal(await section.getByTestId("kyb-correction-rules").getByRole("listitem").count(), 2);
    await includes(section.getByTestId("kyb-correction-register-note"), ["Results not read", "It holds no accuracy result."]);
    await includes(page.locator("[data-register-slug=kyb-graph]"), ["Results not read"]);
    assert.doesNotMatch(await section.innerText(), /\b(approved|verified|compliant|certified|passed)\b/i);
    assert.equal(await section.locator("button, input, select, form").count(), 0);

    // Each table is reachable by keyboard, and any part that does not fit scrolls inside its own region.
    for (const name of ["Two records become one entity", "One entity becomes two"]) {
      const region = section.getByRole("region", { name, exact: true });
      await region.focus();
      assert.ok(await region.evaluate((element) => element === document.activeElement));
      assert.equal(await region.locator("tbody tr").count(), await region.locator("tbody th[scope=row]").count());
    }
    const summary = section.locator("summary");
    assert.ok((await summary.boundingBox()).height >= 44);
    await summary.focus();
    await page.keyboard.press("Enter");
    await includes(section.locator("details"), ["12960486cb44808d5201ce7353d71fd0675668e971f1e54ac82f3304c74f85e1"]);
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(scrollWidth <= width, `${scrollWidth} > ${width}`);
    await section.screenshot({ path: `${output}/kyb-corrections-${width}.png` });

    for (const slug of ["fraud-graph", "credit-oracle"]) {
      await page.goto(`${base}/models/${slug}`);
      await page.getByRole("heading", { level: 1 }).waitFor();
      assert.equal(await section.count(), 0, slug);
    }
    assert.deepEqual(errors, []);
    cases.push({ width, beforeAndAfter: true, missingShareInWords: true, membersShown: true, noControls: true, absentOnOtherModels: true, noOverflow: true });
    await page.close();
  }
  writeFileSync(`${output}/browser.json`, JSON.stringify({ base, cases }, null, 2) + "\n");
  console.log(JSON.stringify(cases, null, 2));
} finally {
  await browser.close();
}
