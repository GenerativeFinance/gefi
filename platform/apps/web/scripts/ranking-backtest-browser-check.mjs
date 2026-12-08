import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3371";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });

try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base + "/evaluation");
  const entry = page.getByRole("link", { name: "Read the retained ranking backtest" });
  await entry.focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(base + "/evaluation/ranking-backtest");
  await page.getByRole("heading", { name: "Multifactor ranking backtest" }).waitFor();

  const outcome = page.getByRole("region", { name: "Final held-out outcome" });
  assert.match(await outcome.innerText(), /Passed · 12 of 12 windows scored · 40 synthetic firms/i);
  assert.match(await outcome.innerText(), /Momentum-only comparator\s+140\.8 bp/);
  assert.match(await outcome.innerText(), /116\.9 bp · 95% interval 20\.0 to 234\.2 bp/);

  const assumptions = page.getByRole("region", { name: "Comparator and assumptions" });
  assert.match(await assumptions.innerText(), /20\.0 bp times each leg's replaced fraction/);
  assert.match(await assumptions.innerText(), /Market impact and borrow rates\s+Unavailable in this report/);
  const table = page.getByRole("table", { name: "Final synthetic rebalance and outcome dates" });
  assert.equal(await table.getByRole("row").count(), 13);
  assert.match(await table.getByRole("row").nth(1).innerText(), /2028-01-04\s+2028-01-05\s+2028-01-25/);
  assert.match(await table.getByRole("row").last().innerText(), /2028-12-04\s+2028-12-05\s+2028-12-25/);
  const report = page.getByRole("link", { name: "Exact final report" });
  assert.match(await report.getAttribute("href"), /\/blob\/d10b11f2[\da-f]{32}\/.*\/final-attempt-1\.json$/);

  const [scrollWidth, viewportWidth] = await page.evaluate(() => [
    document.documentElement.scrollWidth, document.documentElement.clientWidth,
  ]);
  assert.ok(scrollWidth <= viewportWidth, "backtest detail fits the mobile viewport");
  assert.deepEqual(errors, []);
  console.log("390 px ranking backtest: keyboard navigation, outcome, comparator, costs, unavailable assumptions, 12 windows, pinned report, and reflow passed");
} finally {
  await browser.close();
}
