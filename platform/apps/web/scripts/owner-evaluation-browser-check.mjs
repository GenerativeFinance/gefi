import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://localhost:3000";
const route = "/evaluation/owner-reference";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});

try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base + "/evaluation");
    await page
      .getByRole("link", { name: "Open recorded financial validation" })
      .click();
    const summary = page.getByRole("region", {
      name: "Recorded study summary",
    });
    const evidence = page.getByRole("region", {
      name: "Recorded case evidence",
    });
    const coverage = page.getByRole("region", {
      name: "Reference check coverage",
    });
    await summary.getByRole("heading", { name: "Exact cash flow" }).waitFor();
    await summary.getByText("15 tested · 0 excluded").waitFor();
    assert.match(
      await summary.innerText(),
      /Numerical reference study\s+passed\s+Full model experiment\s+not run/,
    );
    assert.match(
      await coverage
        .getByRole("row", { name: /Period closing balances/ })
        .innerText(),
      /USD minor units\s+15\s+15/,
    );
    const cases = page.getByLabel("Reference case");
    const read = page.getByRole("button", { name: "Read case" });
    await cases.selectOption("large-exact-money");
    await cases.focus();
    await page.keyboard.press("Tab");
    assert.ok(
      await read.evaluate((element) => element === document.activeElement),
    );
    await page.keyboard.press("Enter");
    await evidence
      .getByRole("heading", { name: "large-exact-money" })
      .waitFor();
    // Raw JSON sits behind a disclosure after the readable per-criterion table (#103).
    await page.getByText("Expected and observed values (raw JSON)").click();
    const values = page.getByRole("region", {
      name: "Case values against baseline",
    });
    assert.match(await values.innerText(), /9007199254740991/);
    await values.focus();
    assert.ok(
      await values.evaluate((element) => element === document.activeElement),
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (process.env.WEB_SCREENSHOT_DIR && width !== 1024)
      await page.screenshot({
        path:
          process.env.WEB_SCREENSHOT_DIR +
          "/owner-evaluation-" +
          width +
          ".png",
      });
    const check = page.getByRole("button", { name: "Check comparison" });
    await page.getByTestId("study-compare").getByRole("combobox").selectOption("vc-portfolio-owner-reference");
    await check.press("Enter");
    await page.getByRole("heading", { name: "These studies cannot be compared" }).waitFor();
    const differences = page.getByRole("region", { name: "Comparison differences" });
    await differences.getByRole("row", { name: /Reference baseline.*session03-independent-cash-hand-reference.*session03-independent-portfolio-hand-reference/ }).waitFor();
    await differences.getByRole("row", { name: /Period basis.*calendar month periods.*valuation as-of date/ }).waitFor();
    await differences.getByRole("row", { name: /Information cutoffs.*2028-02-01.*2027-01-01/ }).waitFor();
    await differences.getByRole("row", { name: /Period closing balances.*USD minor units.*Not measured/ }).waitFor();
    const sources = page.getByRole("navigation", { name: "Compared study sources" });
    await sources.getByRole("link", { name: "Open source · Exact cash flow" }).press("Enter");
    await evidence.getByRole("heading", { name: "large-exact-money" }).waitFor();
    await page.waitForURL((url) => !url.searchParams.has("compare") && url.searchParams.get("observation") === "large-exact-money");
    await page.goBack();
    await sources.getByRole("link", { name: "Open source · Venture portfolio" }).press("Enter");
    await summary.getByRole("heading", { name: "Venture portfolio" }).waitFor();
    await summary.getByText("3 tested · 0 excluded").waitFor();
    assert.match(
      await coverage
        .getByRole("row", { name: /Position units and exact multiples/ })
        .innerText(),
      /2\s+2/,
    );
    await evidence
      .getByRole("heading", { name: "follow-on-partial-exit-and-fund-cash" })
      .waitFor();
    await page.getByText("Expected and observed values (raw JSON)").click();
    await values
      .getByText("Position units and exact multiples · Matched", {
        exact: true,
      })
      .click();
    assert.match(await values.innerText(), /"numerator":\s*"5"/);
    if (width === 390) {
      await page.goto(base + route + "?profile=missing");
      await page
        .getByRole("heading", { name: "Reference study unavailable" })
        .waitFor();
      await page.getByRole("link", { name: "Open the default study" }).click();
      await summary.getByRole("heading", { name: "Exact cash flow" }).waitFor();
      await page.goto(base + route + "?observation=missing");
      await page
        .getByRole("heading", { name: "Reference case unavailable" })
        .waitFor();
      await cases.selectOption("constant-burn");
      await read.click();
      await evidence.getByRole("heading", { name: "constant-burn" }).waitFor();
      await page.getByText("Source and method details").click();
      const source = await page
        .getByRole("link", {
          name: "gefi_quant.cash_artifact.cash_flow_artifact",
        })
        .getAttribute("href");
      assert.match(
        source,
        /53fe1fe[0-9a-f]+\/platform\/evaluation\/owner_references\.py$/,
      );
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log("Recorded financial validation verified at " + width + "px");
  }
} finally {
  await browser.close();
}
