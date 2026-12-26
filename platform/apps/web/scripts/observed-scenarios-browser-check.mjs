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
    // #1550: who is short, on which day and by how much. A recorded synthetic reference below the comparison.
    await page.goto(base + route + "?baseline=constant-burn&comparison=delayed-collection&runtime=python");
    const need = page.getByTestId("cash-need-reference");
    const lead = need.getByTestId("cash-need-lead");
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    const choose = async (label) => {
      await need.getByLabel("Recorded cash need case").selectOption({ label });
      const show = need.getByRole("button", { name: "Show this case" });
      await show.focus();
      await page.keyboard.press("Enter");
      await need.getByRole("heading", { name: label, exact: true }).waitFor();
      // Focus lands on the chosen case, and the comparison above keeps its own selection.
      await page.waitForFunction(() => document.activeElement?.id === "cash-need-result");
      assert.equal(await page.evaluate(() => document.activeElement.textContent), label);
      const address = new URL(page.url()).searchParams;
      assert.deepEqual([address.get("baseline"), address.get("comparison"), address.get("runtime")], ["constant-burn", "delayed-collection", "python"]);
      assert.equal(await fits(), true, label + " overflows at " + width);
    };
    // The page can show its content a moment after it has loaded.
    await lead.waitFor();
    assert.ok((await need.boundingBox()).y > (await assumptions.boundingBox()).y, "the reference sits below the comparison");
    assert.equal(
      await lead.innerText(),
      "synthetic-co is short of its minimum by USD 45,000.00 on Monday 2027-02-15. The same day still closes at USD 85,000.00, so a closing balance alone would not show it.",
    );
    await need.getByText("It is not a treasury plan or a registered model, and nobody has approved it.", { exact: false }).waitFor();
    await need.getByTestId("cash-need-unavailable-actions").getByText(/You cannot make a payment, send a transfer or arrange funding here/).waitFor();
    assert.equal(await need.locator("button, input:not([type=hidden]), textarea").count(), 1, "the only control besides the selector is its button");
    const company = need.getByRole("region", { name: "Spendable cash, the minimum and the lowest balance" });
    assert.deepEqual(
      (await company.getByRole("row", { name: /^synthetic-co/ }).getByRole("cell").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim()),
      ["USD 125,000.00", "USD 40,000.00", "USD 85,000.00", "USD 10,000.00", "USD −35,000.00", "USD 85,000.00", "USD 45,000.00 on 2027-02-15"],
    );
    assert.equal(await fits(), true);
    await choose("One company: the receipt arrives before payroll");
    assert.match(await lead.innerText(), /^Nobody is short: synthetic-co stays at or above its minimum of USD 10,000\.00/);
    await choose("One company: same-day order not known");
    assert.match(await lead.innerText(), /may be short of its minimum by anything from USD 0\.00 to USD 45,000\.00 on Monday 2027-02-15/);
    await choose("One company: funding in place, one cent short");
    assert.equal(
      (await need.getByTestId("cash-need-funding").innerText()).replace(/\s+/g, " "),
      "Funding of USD 44,999.99 is recorded as in place before the first item. USD 0.01 is left uncovered.",
    );
    await choose("One company: funding in place equals the need");
    assert.match(await need.getByTestId("cash-need-funding").innerText(), /Nothing is left uncovered\.$/);
    await choose("Group: transfer sent Friday, arrives Tuesday");
    assert.equal(
      await lead.innerText(),
      "sub-eu is short of its minimum by EUR 60,000.00 on Monday 2027-02-08. The group total that day is USD 471,000.00.",
    );
    await need.getByTestId("cash-need-group-note").getByText(/A positive group total does not cover a company that is short\./).waitFor();
    await need.getByText(/parent-us sends USD 108,000\.00 on Friday 2027-02-05\. sub-eu receives EUR 100,000\.00 on Tuesday 2027-02-09\./).waitFor();
    await need.getByText(/Exchange rates come from “synthetic-fixing”, a made-up source for this reference, not a market rate/).waitFor();
    const groupDays = need.getByRole("region", { name: "Group total by day, in USD" });
    assert.equal(await groupDays.locator("tbody tr").count(), 14);
    assert.deepEqual(
      (await groupDays.getByRole("row", { name: /^Monday 2027-02-08/ }).getByRole("cell").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim()),
      ["USD 393,250.00", "EUR −50,000.00 USD −54,000.00", "GBP 19,000.00 USD 23,750.00", "USD 108,000.00 fund-eu", "USD 0.00", "USD 0.00", "USD 471,000.00"],
    );
    // Keyboard: the wide tables are reachable scroll regions.
    await groupDays.focus();
    assert.equal(await groupDays.evaluate((element) => element === document.activeElement), true);
    await choose("Group: transfer arrives on the payment day");
    assert.match(await lead.innerText(), /^sub-eu may be short of its minimum by anything from EUR 0\.00 to EUR 60,000\.00 on Monday 2027-02-08\./);
    await choose("Group: transfer arrives before the payment");
    assert.match(await lead.innerText(), /^Nobody is short: every company stays at or above its own minimum/);
    await choose("Group: one exchange rate missing");
    assert.equal(await lead.innerText(), "Results withheld: there is no GBP exchange rate for Saturday 2027-02-06.");
    await need.getByTestId("cash-need-refusal").waitFor();
    assert.equal(await need.getByRole("region", { name: /Group total by day|Each company in its own currency/ }).count(), 0, "a refused case shows no figures");
    // One invoice as known on each date, in a closed block until asked for.
    await choose("One company: payroll leaves before the receipt");
    const invoice = need.getByTestId("cash-need-invoice");
    const invoiceTable = invoice.getByRole("region", { name: "One invoice as known on each date" });
    assert.equal(await invoiceTable.isVisible(), false);
    await invoice.locator("summary").focus();
    await page.keyboard.press("Enter");
    await invoiceTable.waitFor();
    const invoiceRow = async (date) =>
      (await invoiceTable.getByRole("row", { name: new RegExp("^" + date) }).getByRole("cell").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
    assert.deepEqual(await invoiceRow("2027-02-02"), ["0", "4,000 still to come, due 2027-03-01 (promise p1, revision 2)", "0", "6,000", "10,000"]);
    assert.deepEqual(await invoiceRow("2027-02-05"), ["1,500", "2,500 still to come, due 2027-03-01 (promise p1, revision 2)", "0", "6,000", "8,500"]);
    assert.deepEqual(await invoiceRow("2027-02-10"), ["1,500", "2,500 still to come, due 2027-03-01 (promise p1, revision 2)", "2,500", "3,500", "6,000"]);
    assert.match(await invoice.getByTestId("cash-need-accuracy").innerText(), /^Accuracy: not assessed\./);
    assert.equal(await invoice.getByRole("link", { name: "the evidence page" }).getAttribute("href"), "/evaluation/evidence");
    assert.equal(await fits(), true);
    // The comparison form keeps the chosen case, and an unknown or repeated value shows no figures.
    await page.goto(base + route + "?need=group-transfer-arrives-late");
    await need.getByRole("heading", { name: "Group: transfer sent Friday, arrives Tuesday", exact: true }).waitFor();
    await page.getByLabel("Comparison case").selectOption("delayed-collection");
    await submit.click();
    await page.getByRole("heading", { name: "Period comparison unavailable" }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("need"), "group-transfer-arrives-late");
    await need.getByRole("heading", { name: "Group: transfer sent Friday, arrives Tuesday", exact: true }).waitFor();
    for (const query of ["?need=missing", "?need=payroll-first&need=receipt-first"]) {
      await page.goto(base + route + query);
      await need.getByRole("heading", { name: "Cash need case unavailable" }).waitFor();
      assert.equal(await need.getByRole("table").count(), 0);
      assert.equal(await lead.count(), 0);
      await closing.waitFor();
      assert.equal(await fits(), true);
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log("Recorded cash comparison and cash need reference verified at " + width + "px");
  }
} finally {
  await browser.close();
}
