import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const source = JSON.parse(
  readFileSync(
    new URL(
      "../../../packages/calc/fixtures/cash-flow-observed.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const base = process.env.WEB_TEST_URL || "http://localhost:3000";
const route = "/scenarios/observed";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
});

async function verifyDownload(
  page,
  baseline,
  comparison,
  runtime,
  compatibility = null,
) {
  const downloadEvent = page.waitForEvent("download");
  await page
    .getByRole("link", { name: "Download selected observations" })
    .click();
  const download = await downloadEvent;
  assert.equal(
    download.suggestedFilename(),
    baseline + "-vs-" + comparison + "-recorded.json",
  );
  const data = JSON.parse(readFileSync(await download.path(), "utf8"));
  const key =
    runtime === "typescript" ? "observedTypeScript" : "observedPython";
  const expected = (id) => {
    const record = source.cases.find((item) => item.id === id);
    return { id, input: record.input, observation: record[key] };
  };
  assert.deepEqual(data.baseline, expected(baseline));
  assert.deepEqual(data.comparison, expected(comparison));
  assert.equal(data.sourceRevision, source.sourceRevision);
  assert.equal(
    data.source,
    await page
      .getByRole("link", { name: "Open source report" })
      .getAttribute("href"),
  );
  assert.equal(data.experimentStatus, source.experimentStatus);
  assert.equal(data.scope, source.scope);
  assert.equal(data.runtime, runtime);
  assert.equal(
    data.runtimeVersion,
    runtime === "typescript" ? source.nodeVersion : source.pythonVersion,
  );
  assert.equal(data.compatibility, compatibility);
}

try {
  for (const width of [1440, 768, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base + route);
    const closing = page.getByRole("region", {
      name: "Matched closing cash by period",
    });
    const assumptions = page.getByRole("region", {
      name: "Recorded assumptions and outcomes",
    });
    const submit = page.getByRole("button", { name: "Compare recorded cases" });
    await closing.waitFor();
    // #1544: the first breach and that day's cash come before the tables.
    const breaches = page.getByTestId("first-breach").getByRole("listitem");
    const breachText = async () =>
      (await breaches.allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
    assert.deepEqual(await breachText(), [
      "Baseline, constant-burn: Cash first falls below its USD 0.00 threshold on 30 April 2026, to USD −20.00. That day USD 10.00 came in and USD 40.00 went out.",
      "Comparison, growth-differs-from-static: Cash does not fall below its USD 0.00 threshold in the recorded period.",
    ]);
    assert.ok(
      (await breaches.first().boundingBox()).y <
        (await assumptions.boundingBox()).y,
    );
    assert.match(
      await closing.getByRole("row", { name: /2026-04-01/ }).innerText(),
      /-2000\s+5250\s+7250/,
    );
    // #99: the matched table states the compared period and its units, not only per-row dates.
    assert.equal(
      (await closing.locator("caption").innerText()).replace(/\s+/g, " "),
      "Recorded closing cash in USD minor units · 4 periods, UTC 2026-01-01 to 2026-05-01 (end exclusive) · Delta is comparison minus baseline",
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.getByLabel("Recorded runtime").focus();
    await page.keyboard.press("Tab");
    assert.equal(
      await submit.evaluate((element) => element === document.activeElement),
      true,
    );
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    assert.equal(
      await assumptions.evaluate(
        (element) => element === document.activeElement,
      ),
      true,
    );
    await page.keyboard.press("Tab");
    assert.equal(
      await closing.evaluate((element) => element === document.activeElement),
      true,
    );
    if (width === 1440)
      await verifyDownload(
        page,
        "constant-burn",
        "growth-differs-from-static",
        "typescript",
      );
    if (width === 390) {
      await page.goto(base + route + "?baseline=missing");
      await page
        .getByRole("heading", { name: "Recorded case unavailable" })
        .waitFor();
      await page
        .getByRole("link", { name: "Reopen the default cases" })
        .click();
      await closing.waitFor();
      await page
        .getByLabel("Comparison case")
        .selectOption("delayed-collection");
      await submit.click();
      await page
        .getByRole("heading", { name: "Period comparison unavailable" })
        .waitFor();
      assert.equal(await closing.count(), 0);
      await assumptions.waitFor();
      // The earlier breach leads, and both lines stay when the periods cannot be compared.
      const refusedLines = await breachText();
      assert.match(refusedLines[0], /^Comparison, delayed-collection: .*31 January 2026/);
      assert.match(refusedLines[1], /^Baseline, constant-burn: .*30 April 2026/);
      await verifyDownload(
        page,
        "constant-burn",
        "delayed-collection",
        "typescript",
        "The UTC horizons or period boundaries differ.",
      );
      await page.getByLabel("Baseline case").selectOption("large-exact-money");
      await page
        .getByLabel("Comparison case")
        .selectOption("zero-burn-zero-cash");
      const runtime = page.getByLabel("Recorded runtime");
      await runtime.selectOption("python");
      await runtime.focus();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await closing.waitFor();
      await assumptions
        .getByText("9007199254740993", { exact: true })
        .waitFor();
      await assumptions
        .getByText("Unbounded under recorded static assumptions", {
          exact: true,
        })
        .waitFor();
      await verifyDownload(
        page,
        "large-exact-money",
        "zero-burn-zero-cash",
        "python",
      );
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log("Recorded cash comparison verified at " + width + "px");
  }
} finally {
  await browser.close();
}
