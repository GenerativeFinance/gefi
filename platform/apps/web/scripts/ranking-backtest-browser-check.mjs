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
  // Per-window results (#1549): the table now holds each window's spreads; the dates moved into each window's evidence.
  const summary = page.getByTestId("ranking-window-summary");
  assert.match(await summary.innerText(), /ahead of the momentum-only comparator in 8 of 12 windows and behind in 4\./);
  assert.match(await summary.innerText(), /Ahead does not mean a gain: the model's own net spread was below zero in May 2028 and Nov 2028\./);
  const table = page.getByRole("table", { name: /^Final windows: net decile spread of the model and the comparator/ });
  assert.equal(await table.getByRole("row").count(), 13);
  assert.match(await table.getByRole("row").nth(1).innerText(), /Jan 2028\s+156\.2\s+219\.9\s+−63\.8\s+Comparator/);
  assert.match(await table.getByRole("row").nth(5).innerText(), /May 2028\s+−48\.1\s+−151\.8\s+\+103\.7\s+Model/);
  assert.match(await table.getByRole("row").last().innerText(), /Dec 2028\s+246\.6\s+105\.2\s+\+141\.4\s+Model/);
  assert.equal(await table.getByRole("row").filter({ hasText: /Comparator$/ }).count(), 4);
  const windows = page.getByRole("region", { name: "Study windows" });
  assert.match(await windows.innerText(), /The report gives no interval for a single window, so none is drawn here\./);
  assert.match(await windows.innerText(), /The percentile interval is exploratory on a small declared sample\./);

  // The chart is a list of 12 links whose text carries the figure, so it reads without the bars.
  const bars = windows.getByRole("figure").getByRole("link");
  assert.equal(await bars.count(), 12);
  assert.match(await bars.first().innerText(), /Jan 2028\s+−63\.8 bp · behind/);
  assert.match(await bars.nth(5).innerText(), /Jun 2028\s+\+534\.2 bp · ahead/);
  for (const index of [0, 5]) assert.ok((await bars.nth(index).boundingBox()).height >= 44, "chart rows are 44 px targets");

  // Keyboard: a chart row goes to its table line, the line goes to its evidence, Enter opens it, and the way back returns focus.
  const focused = () => page.evaluate(() => document.activeElement?.id ?? "");
  await bars.nth(1).focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/#window-2028-02$/);
  await page.waitForFunction(() => document.activeElement?.id === "window-2028-02");
  await page.keyboard.press("Enter");
  await page.waitForURL(/#evidence-2028-02$/);
  await page.waitForFunction(() => document.activeElement?.id === "evidence-2028-02");
  const evidence = page.locator("details").filter({ has: page.locator("#evidence-2028-02") });
  assert.equal(await evidence.evaluate((element) => element.open), false);
  await page.keyboard.press("Enter");
  assert.equal(await evidence.evaluate((element) => element.open), true);
  assert.match(await evidence.innerText(), /Feb 2028: comparator ahead by 129\.3 bp/);
  assert.match(await evidence.innerText(), /Filing cutoff\s+2028-02-04/);
  assert.match(await evidence.innerText(), /Outcome dates\s+2028-02-05 to 2028-02-25/);
  assert.match(await evidence.innerText(), /Left out as published after the cutoff\s+1,160 observations/);
  const legs = evidence.getByRole("table", { name: "Feb 2028: model and comparator" });
  assert.match(await legs.getByRole("row", { name: /^Net spread/ }).innerText(), /153\.2 bp\s+282\.4 bp/);
  assert.match(await legs.getByRole("row", { name: /^Bottom group replaced/ }).innerText(), /67%\s+/);
  assert.equal(await evidence.locator("code").count(), 2);
  for (const code of await evidence.locator("code").allInnerTexts()) assert.match(code, /^[a-f0-9]{64}$/);
  await evidence.getByRole("link", { name: "Back to Feb 2028 in the table" }).focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.id === "window-2028-02");
  assert.equal(await focused(), "window-2028-02");

  const attempts = page.getByRole("table", { name: "Both attempts, each on its own synthetic firms and dates" });
  assert.match(await attempts.getByRole("row", { name: /^Development attempt 1/ }).innerText(), /Inconclusive\s+6\s+\+160\.2\s+−49\.7 to \+326\.9/);
  assert.match(await attempts.getByRole("row", { name: /^Final attempt 1/ }).innerText(), /Passed\s+12\s+\+116\.9\s+\+20\.0 to \+234\.2/);
  assert.match(await page.getByRole("region", { name: "Attempts", exact: true }).innerText(), /not added together or averaged/);
  assert.match(await page.getByRole("link", { name: "Exact development report" }).getAttribute("href"), /\/blob\/71253319[\da-f]{32}\/.*\/development-attempt-1\.json$/);
  assert.equal(await page.locator("section.card button, section.card input, section.card select").count(), 0, "a recorded study has no run or compare control");
  const report = page.getByRole("link", { name: "Exact final report" });
  assert.match(await report.getAttribute("href"), /\/blob\/d10b11f2[\da-f]{32}\/.*\/final-attempt-1\.json$/);

  const [scrollWidth, viewportWidth] = await page.evaluate(() => [
    document.documentElement.scrollWidth, document.documentElement.clientWidth,
  ]);
  assert.ok(scrollWidth <= viewportWidth, "backtest detail fits the mobile viewport");
  await page.setViewportSize({ width: 320, height: 700 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "backtest detail fits 320 px");
  assert.deepEqual(errors, []);
  console.log("390 and 320 px ranking backtest: keyboard navigation, outcome, comparator, costs, unavailable assumptions, 12 window results with chart and evidence, both attempts, pinned reports, and reflow passed");
} finally {
  await browser.close();
}
