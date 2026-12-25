import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const base = (process.env.WEB_TEST_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const output = process.env.WEB_TEST_EVIDENCE;
if (output) mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const outcomes = [];
const errors = [];

try {
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [320, 568]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    const posts = [];
    page.on("pageerror", error => errors.push(`${width}: ${error.message}`));
    page.on("request", request => { if (request.method() === "POST") posts.push(request.url()); });
    await page.goto(base + "/models/vc-method-valuation");
    const result = page.getByTestId("vc-valuation-evidence");
    const selector = result.getByLabel("Reference case");
    const identity = result.getByTestId("vc-result-identity");
    const status = result.getByTestId("vc-case-status");
    const terms = result.getByTestId("vc-case-terms");
    const money = result.getByTestId("vc-case-money");
    const rounds = result.getByRole("table", { name: "Dated dilution rounds" });
    const ranges = result.getByRole("region", { name: "Registered valuation ranges" });
    const normalized = async locator => (await locator.innerText()).replace(/\s+/g, " ").trim();
    const expectedIdentity = /GF-M32 · vc-valuation-1\.0\.0 · USD \(2 minor-unit digits\)/;
    await result.getByRole("heading", { name: "Recorded VC valuation results" }).waitFor();
    assert.match(await normalized(result.getByText(/Public synthetic reference cases/)), /Project receipt readback is unavailable in this view/);
    assert.match(await normalized(identity), expectedIdentity);
    assert.match(await normalized(status), /^Feasible$/);
    assert.match(await normalized(money), /Pre-money USD 5\.00 Investment USD 1\.00 Post-money USD 6\.00.*16\.7% \(1\/6\).*10% \(1\/10\)/);
    assert.match(await normalized(terms), /10× MOIC.*2026-01-01 to 2030-12-31.*1,825 days.*60% \(3\/5\)/);
    assert.match(await normalized(rounds), /2027-01-01 20% 80% \(4\/5\).*2028-01-01 25% 60% \(3\/5\)/);
    assert.match(await normalized(ranges.getByRole("row", { name: /Exit multiple from 8×/ })),
      /USD 3\.80 to USD 6\.20.*USD 4\.80 to USD 7\.20/);
    assert.match(await normalized(ranges.getByRole("row", { name: /No future rounds/ })),
      /USD 4\.40 to USD 9\.00.*USD 5\.40 to USD 10\.00/);
    assert.match(await normalized(ranges.getByRole("row", { name: /fixed 10× MOIC/ })), /USD 5\.00 USD 6\.00/);
    assert.match(await normalized(ranges.getByRole("row", { name: /20% annual target/ })),
      /USD 15\.74 to USD 33\.72.*USD 16\.74 to USD 34\.72/);

    await selector.focus();
    await page.keyboard.press("Tab");
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Dated dilution rounds");
    await page.keyboard.press("Tab");
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Registered valuation ranges");
    // #1542: one assumption at a time, with the rows that have no valuation.
    const oneAtATime = result.getByRole("region", { name: "Valuation by changed assumption" });
    await page.keyboard.press("Tab");
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Valuation by changed assumption");
    if (width <= 390) {
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction(() => document.activeElement.scrollLeft > 0);
    }
    for (const label of ["Return target a year", "Exit multiple", "Dilution in the two later rounds", "Exit date"]) {
      await oneAtATime.getByRole("rowheader", { name: label, exact: true }).waitFor();
    }
    const sensitivityRow = name => normalized(oneAtATime.getByRole("row", { name }));
    assert.match(await sensitivityRow(/^10% /), /USD 37\.26 USD \+13\.15 Calculated/);
    assert.match(await sensitivityRow(/^30% USD/), /USD 16\.16 USD −7\.95 Calculated/);
    assert.match(await sensitivityRow(/^150% /), /Not a valuation Not available Infeasible .*pre-money USD −0\.39/);
    assert.match(await sensitivityRow(/^20%, then 100% /), /Not available Not available Undefined/);
    assert.match(await sensitivityRow(/^2030-06-01 /), /Not available Not available Refused .*whole 365-day years/);
    const oneAtATimeText = await normalized(oneAtATime);
    assert.doesNotMatch(await normalized(result.getByTestId("vc-one-at-a-time")), /approv/i);
    await selector.selectOption("annual-rate-target");
    assert.equal(await normalized(oneAtATime), oneAtATimeText);
    assert.match(await normalized(terms), /20% annual · ACT\/365 fixed, whole years.*7776\/3125 exact/);
    assert.match(await normalized(money), /Pre-money USD 23\.11.*Post-money USD 24\.11/);

    await selector.selectOption("full-future-dilution");
    assert.match(await normalized(identity), expectedIdentity);
    assert.match(await normalized(status), /Undefined.*retains no ownership/);
    assert.match(await normalized(money),
      /Pre-money Unavailable Investment USD 1\.00 Post-money Unavailable Required ownership now Unavailable Required ownership at exit Unavailable/);
    assert.match(await normalized(rounds), /2028-01-01 100% 0% \(0\/1\)/);

    await selector.selectOption("ownership-above-one");
    assert.match(await normalized(identity), expectedIdentity);
    assert.match(await normalized(status), /Infeasible.*more than 100% ownership/);
    assert.match(await normalized(money), /Pre-money USD −1\.00 Investment USD 7\.00 Post-money USD 6\.00.*116\.7% \(7\/6\)/);
    if (output) await result.screenshot({ path: join(output, `infeasible-${width}.png`) });
    await selector.selectOption("dilution-after-exit");
    assert.match(await normalized(status), /Input rejected.*before exit/);
    assert.match(await normalized(money), /Pre-money Unavailable.*Post-money Unavailable/);
    await selector.selectOption("reference-two-round-dilution");
    const sources = result.getByText("Study and version evidence", { exact: true });
    await sources.press("Enter");
    assert.match(await normalized(result.locator("details")), /vc-valuation-2026-12-04.*24 reference checks in 15 executions/);
    const registry = result.getByRole("link", { name: "Check authorized project availability" });
    assert.equal(await registry.getAttribute("href"), "/workspace/models");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 0);
    if (width === 1440) {
      await registry.press("Enter");
      await page.getByRole("heading", { name: "Authorized models", exact: true }).waitFor();
    }
    assert.deepEqual(posts, []);
    outcomes.push({ width, height, feasible: "500/600", undefined: "null/null", infeasible: "-100/600",
      annual: "2311/2411", currency: "USD", submissions: posts.length });
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(outcomes));
} finally {
  await browser.close();
}
