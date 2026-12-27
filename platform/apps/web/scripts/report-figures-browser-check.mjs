// #1552: the recorded GF-M78 figures on /models/board-lp-report-generator. Needs a running web app at WEB_TEST_URL.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000";
const path = "/models/board-lp-report-generator";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
try {
  for (const width of [1440, 1024, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const view = page.getByTestId("report-figures");
    const choice = view.getByLabel("Recorded report case");
    const submit = view.getByRole("button", { name: "Show this case", exact: true });
    const table = view.getByRole("region", { name: "Recorded report figures" });
    const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const includes = async (locator, texts) => { const text = await locator.innerText(); for (const item of texts) assert.ok(text.includes(item), item); };
    const choose = async (id, heading) => {
      await choice.selectOption(id);
      await submit.focus();
      await page.keyboard.press("Enter");
      await view.getByRole("heading", { name: heading, exact: true }).waitFor();
      await page.waitForFunction(() => document.activeElement?.id === "report-figures-result");
      const url = new URL(page.url());
      assert.deepEqual([url.searchParams.get("figures"), url.searchParams.get("q")], [id, "report"]);
      await fits();
    };

    await page.goto(`${base}${path}?q=report`);
    await includes(view, ["invented amounts", "A small number check on them passed", "no version is available to run here", "Fund figures that add up", "not only those inside the reporting period"]);
    assert.equal(await table.getByRole("rowheader").count(), 15);
    assert.ok(await page.evaluate(() => document.activeElement?.id !== "report-figures-result"));
    for (const control of [choice, submit, view.getByRole("link", { name: "Open project documents" })]) assert.ok((await control.boundingBox()).height >= 44);
    await fits();

    await choose("investor-scope", "One investor's net figures");
    await includes(view.getByTestId("report-figures-scope"), ["whole fund", "does not control who may see them"]);
    await choose("mark-correction", "A corrected mark, with investor amounts that add up");
    await includes(view.getByTestId("report-figures-correction"), ["Mark corrected by -0.05 USD; replaces marks-v1.", "not an error by itself"]);
    assert.equal(await view.getByTestId("report-figures-mismatch").count(), 0);
    await choose("allocation-mismatch", "Investor amounts that do not add up");
    await includes(view.getByTestId("report-figures-mismatch"), ["Investor amounts do not add up to the fund total: 0.01 USD apart.", "0.21 USD"]);
    if (process.env.WEB_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.WEB_SCREENSHOT_DIR}/report-figures-${width}.png`, fullPage: true });
    for (const [id, heading, reason] of [
      ["unknown-investor-scope", "An investor who is not in the fund", "Refused: lp-z"],
      ["proof-required-blocked", "A request for a full proof of the calculation", "Blocked: a full proof"],
    ]) {
      await choose(id, heading);
      await includes(view.getByTestId("report-figures-none"), [reason]);
      assert.equal(await table.count(), 0);
    }

    await page.goto(`${base}${path}?figures=other`);
    await view.getByRole("heading", { name: "Report figures unavailable", exact: true }).waitFor();
    assert.equal(await table.count(), 0);
    await fits();
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`Recorded report figures verified at ${width}px`);
  }
} finally {
  await browser.close();
}
