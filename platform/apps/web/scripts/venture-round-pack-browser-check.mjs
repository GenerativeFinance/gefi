// #1294: the venture round pack on the built web app, against the real owner API and PostgreSQL, through the whole journey:
// enter inputs, calculate GF-M32, GF-M38 and GF-M31, compare, reopen, ask for a review, approve and export. Run it as
// run-record-browser-check.mjs describes. Identity path: fixture bearer tokens, not a login. At 1440 px every step, the
// reviewer's included, uses the keyboard only, and the check fails if a page receives a pointer press.
import assert from "node:assert/strict";
import { cashForm, roundForm } from "../src/lib/m8/round-pack-inputs.ts";
import { base, checkLayout, focusedText, openBrowser, output, pressKey, WIDTHS } from "./pack-browser.mjs";
import { ids, northwind, people, startFromEnvironment } from "./round-pack-fixture.mjs";

const api = await startFromEnvironment();
const { person, close } = await openBrowser();
const home = `${base}/venture-round-pack?project=${ids.project}`;
const { base: valuation, grid } = northwind.results.valuation, runway = northwind.results.runway.base;
const round = roundForm(valuation.input), cash = cashForm(runway.input);
const plan = { customers: "100", price: "2500", churn: "2", leads: "40", conversion: "10", margin: "70", expense: "380000" };
const figure = (page, part, name) => page.getByTestId(`${part}-results`).locator(`[data-figure="${name}"]`).innerText();
const at = (page, state) => page.locator(`[data-state="${state}"]`).first();
const runs = async () => (await api.sql`select count(*)::int as n from domain_run_attempts where project_id=${ids.project}`)[0].n;
const runId = (page, part) => page.getByTestId(`${part}-results`).locator("[data-run]").getAttribute("data-run");
const fill = async (page, values) => { for (const [id, value] of Object.entries(values)) await page.locator(`[id="${id}"]`).fill(value); };
/** Types into the next field in tab order, so no step needs a mouse. A date field takes its parts in the browser's order. */
async function typeInto(page, field, value) {
  await pressKey(page, field, "Control+A");
  if (/^\d{4}-/.test(value)) { const [year, month, day] = value.split("-"); await page.keyboard.type(`${month}${day}${year}`); } else await page.keyboard.type(value);
  assert.equal(await field.inputValue(), value);
}
const typeKeys = async (page, values) => { for (const [id, value] of Object.entries(values)) await typeInto(page, page.locator(`[id="${id}"]`), value); };
/** Counts pointer presses in every document this person opens. A key press on a button makes a click, but no pointer press. */
const pointerPresses = [];
async function keyboardOnly(who) {
  await who.context.exposeFunction("gefiPointerPress", (target) => { pointerPresses.push(`${who.name}: ${target}`); });
  await who.context.addInitScript(() => addEventListener("pointerdown", (event) => globalThis.gefiPointerPress(event.target?.outerHTML?.slice(0, 120) ?? "page"), true));
  return who;
}
const rounds = Object.fromEntries(round.rounds.flatMap((entry, index) => [[`round-${index + 1}-date`, entry.date], [`round-${index + 1}-dilution`, entry.dilution]]));
const plain = ({ investment, exitMetric, exitMultiple, exitNetDebt, valuationDate, exitDate, target }) => ({ investment, exitMetric, exitMultiple, exitNetDebt, valuationDate, exitDate, target });
const button = (page, name) => page.getByRole("button", { name, exact: true });
const hires = Object.fromEntries(cash.hires.flatMap((hire, index) => [[`hire-${index + 1}-date`, hire.date], [`hire-${index + 1}-cost`, hire.cost]]));
const cashText = Object.fromEntries(Object.entries(cash).filter(([name]) => !["hires", "stalePolicy"].includes(name)));

try {
  for (const width of WIDTHS) {
    const keyboard = width === 1440, analyst = keyboard ? await keyboardOnly(await person("analyst", width)) : await person("analyst", width), { page } = analyst;
    const put = (values) => (keyboard ? typeKeys : fill)(page, values);
    await page.goto(home);
    await at(page, "valuation.empty").waitFor();
    assert.ok(await page.getByText("No dataset: every input entered by you").isVisible());
    // Nothing entered: every field is named, nothing is sent, and the summary takes focus.
    await pressKey(page, button(page, "Calculate the valuation"));
    await at(page, "inputs-invalid").waitFor();
    await page.waitForFunction(() => document.activeElement?.id === "valuation-errors");
    assert.equal(await page.locator("#valuation-errors li").count(), 7);
    await pressKey(page, page.locator("#valuation-errors a").first());
    assert.equal(await page.evaluate(() => document.activeElement?.id), "investment");
    assert.ok(!analyst.seen.some((request) => request.method === "POST"));

    // A round after the exit: the refusal names the rule, every input stays and focus goes to that round.
    await put(plain(round));
    for (const _ of round.rounds) await pressKey(page, page.locator("#add-round"));
    await put({ ...rounds, "round-2-date": "2033-06-01" });
    await pressKey(page, button(page, "Calculate the valuation"));
    await at(page, "G11-S22.dilutionafterexit").waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.id), "round-2-date");
    assert.equal(await page.locator("#investment").inputValue(), "5000000");
    const refused = await runId(page, "valuation");
    assert.equal(await page.getByTestId("range").count(), 0);
    await put({ "round-2-date": rounds["round-2-date"] });
    await at(page, "G11-S20.changed").waitFor();
    await pressKey(page, button(page, "Calculate the valuation again"));
    await page.getByTestId("valuation-results").locator('[data-figure="Implied pre-money"]').waitFor();
    assert.equal(await focusedText(page), "Implied value");
    assert.match(await page.getByTestId("valuation-results").getByRole("status").innerText(), /Implied pre-money USD 5,098,000\.00/);
    for (const [name, value] of Object.entries({ "Implied pre-money": "USD 5,098,000.00", "Implied post-money": "USD 10,098,000.00", "Ownership needed now": "49.5% (2500/5049)",
      "Ownership needed at exit": "33.7% (100/297)", "Exit enterprise value": "USD 150,000,000.00", "Exit equity value": "USD 148,500,000.00" })) assert.equal(await figure(page, "valuation", name), value);
    const accepted = await runId(page, "valuation");
    assert.notEqual(accepted, refused);
    assert.equal((await api.call("analyst", `/v1/projects/${ids.project}/runs/${refused}`)).status, 200);
    assert.ok(new URL(page.url()).searchParams.get("valuation") === accepted);

    // The runway: dates come from the stored run, and the sentence compares them with the valuation's round.
    for (const _ of cash.hires) await pressKey(page, page.locator("#add-hire"));
    await put({ ...cashText, ...hires });
    await pressKey(page, button(page, "Calculate the runway"));
    await at(page, "G11-S24.reaches").waitFor();
    assert.equal(await page.getByTestId("cash-answer").innerText(), "Cash does not reach zero before the next round on 2028-07-01. It falls below your floor on 2028-10-31.");
    for (const [name, value] of Object.entries({ "Static runway": "24.1 months", "Zero-cash date": "Not reached", "First date below the cash floor": "2028-10-31", "Projection ends before": "2029-01-01", "Age of the cash balance": "12 days" }))
      assert.equal(await figure(page, "runway", name), value);
    await checkLayout(page, `pack ${width}`);
    await page.screenshot({ path: `${output}/round-pack-${width}.png`, fullPage: true });
    if (width !== 1440) await page.context().close();
    else globalThis.first = { analyst, accepted };
  }

  // GF-M31 on the same balance, beside GF-M38.
  const { analyst, accepted } = globalThis.first, { page } = analyst;
  await typeKeys(page, plan);
  await pressKey(page, button(page, "Calculate the customer plan"));
  await page.getByTestId("methods").waitFor();
  const startup = await runId(page, "plan");
  const stored = await (await api.call("analyst", `/v1/projects/${ids.project}/runs/${startup}`)).json();
  assert.deepEqual([stored.modelVersionId, stored.input.periods.length, stored.input.openingCashMinor], ["startup-1_0_0", 24, "650000000"]);

  // Range: a lost answer is repeated under its key and stored once; one cell stays "Not run"; every value has its own run.
  await typeKeys(page, { "range-1": "4", "range-2": "8", "range-date": grid.roundSchedule[2].date, "range-dilution": "10" });
  assert.equal(await page.locator("[data-cell]").count(), 12);
  const before = await runs();
  let lose = true;
  analyst.intercept = async (route, request) => {
    if (!lose || request.method() !== "POST") return false;
    lose = false;
    await route.fetch({ headers: { ...request.headers(), authorization: people.analyst.authorization } });
    await route.fulfill({ status: 503, json: { error: "control_api_unavailable" } });
    return true;
  };
  const one = button(page, "Run this cell: 4 times, 0 future rounds");
  await pressKey(page, one);
  await page.getByText("Stopped at 4×").waitFor();
  assert.match(await page.locator('[data-cell="4x0"]').innerText(), /^Not run/);
  await pressKey(page, one);
  await page.locator('[data-cell="4x0"] a').waitFor();
  assert.equal(await runs(), before + 1);
  for (const cell of grid.cells.filter((entry) => !entry.baseCase && !(entry.exitMultiplePpm === 4e6 && entry.roundCount === 0) && !(entry.exitMultiplePpm === 8e6 && entry.roundCount === 3)))
    { await pressKey(page, button(page, `Run this cell: ${cell.exitMultiplePpm / 1e6} times, ${cell.roundCount} future rounds`)); await page.locator(`[data-cell="${cell.exitMultiplePpm / 1e6}x${cell.roundCount}"] a`).waitFor(); }
  const table = async () => Object.fromEntries(await page.locator("[data-cell]").evaluateAll((nodes) => nodes.map((node) => [node.dataset.cell, node.innerText.split("\n")[0].replace(" (base case)", "")])));
  const dollars = (minor) => `USD ${(Number(minor) / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
  const expected = Object.fromEntries(grid.cells.map((cell) => [`${cell.exitMultiplePpm / 1e6}x${cell.roundCount}`, dollars(cell.output.impliedPreMoneyMinor)]));
  assert.deepEqual(await table(), { ...expected, "8x3": "Not run" });

  // The address reopens these runs, read-only, although newer runs of the same model exist.
  await api.run("vc-valuation-1_0_0", { ...valuation.input, investmentMinor: "100" });
  await page.reload();
  await at(page, "G11-S20.reopened").waitFor();
  assert.equal(await runId(page, "valuation"), accepted);
  assert.ok(await page.locator("#investment").isDisabled());
  await page.locator('[data-cell="8x2"] a').waitFor();
  assert.deepEqual(await table(), { ...expected, "8x3": "Not run" });
  assert.equal(await figure(page, "valuation", "Implied pre-money"), "USD 5,098,000.00");
  await pressKey(page, page.locator("summary", { hasText: "Open an earlier valuation" }));
  await page.getByTestId("saved-rounds").locator("li").nth(3).waitFor();

  // Changing the round date after the runway was made: the two are no longer compared. The stored label shows it.
  const shared = page.url();
  const reviewer = await keyboardOnly(await person("partner"));
  await pressKey(page, page.getByTestId("valuation-form").getByRole("button", { name: "Copy these inputs to a new round" }));
  await typeKeys(page, { "round-1-date": "2028-08-01" });
  await pressKey(page, button(page, "Calculate the valuation"));
  await at(page, "G11-S24.datesdiffer").waitFor();

  // #2314: receipts equal to payments. No month count, and what the dated projection shows stays beside it.
  assert.equal(await page.getByTestId("runway-outcome-note").count(), 0);
  await pressKey(page, page.getByTestId("runway-form").getByRole("button", { name: "Copy these inputs to a new round" }));
  await typeKeys(page, { receipts: cashText.payments });
  await pressKey(page, page.getByTestId("runway-form").getByRole("button", { name: /^Calculate the runway/ }));
  await page.getByTestId("runway-outcome-note").first().waitFor();
  assert.equal(await figure(page, "runway", "Static runway"), "No current net burn");
  assert.match((await page.getByTestId("runway-outcome-note").allInnerTexts()).join(" "), /no number of months can be calculated\. .* The dated projection (still reaches zero cash on|does not reach zero cash before) \d{4}-\d{2}-\d{2}\./);

  // Session ended, no answer, then recovery.
  analyst.intercept = async (route, request) => request.method() === "POST" && (await route.abort("connectionreset"), true);
  await pressKey(page, button(page, "Calculate the valuation"));
  await at(page, "G11-S22.unavailable").waitFor();
  assert.equal(await page.locator("#investment").inputValue(), "5000000");
  analyst.intercept = null;
  await pressKey(page, button(page, "Calculate the valuation"));
  await at(page, "G11-S22.unavailable").waitFor({ state: "detached" });

  // Send the reopened pack for review; the reviewer approves the valuation and refuses the runway; the pack shows both.
  await page.goto(shared);
  await page.getByTestId("request-review").waitFor();
  await pressKey(page, page.getByTestId("request-review").getByLabel("Synthetic partner"), "Space");
  await typeInto(page, page.getByLabel("What should they check?"), "Check the exit multiple and the cash floor");
  await pressKey(page, button(page, "Ask for a review"));
  await page.locator('[data-review-of="Runway"][data-state="review-pending"]').waitFor();
  await reviewer.page.goto(shared);
  await reviewer.page.getByTestId("read-only").waitFor();
  assert.equal(await figure(reviewer.page, "valuation", "Implied pre-money"), "USD 5,098,000.00");
  assert.equal(await button(reviewer.page, "Calculate the valuation").count(), 0);
  for (const [name, press, state] of [["valuation", "Approve for numbers", "approved"], ["runway", "Reject", "rejected"]]) {
    await reviewer.page.goto(shared);
    await pressKey(reviewer.page, reviewer.page.getByRole("link", { name: `Open the review of the ${name}` }));
    await typeInto(reviewer.page, reviewer.page.getByLabel("Your reason"), `Decision on the ${name}`);
    await pressKey(reviewer.page, button(reviewer.page, press));
    await reviewer.page.locator(`[data-scope="numerical_validation"][data-state="review-${state}"]`).waitFor();
  }
  await page.reload();
  await page.locator('[data-review-of="Valuation"][data-state="review-approved"]').waitFor();
  await page.locator('[data-review-of="Runway"][data-state="review-rejected"]').waitFor();
  assert.equal(await page.getByTestId("export-panel").count(), 1);
  await pressKey(page, button(page, "Download and check the pack"));
  await page.locator('[data-state="export-ready"]').waitFor();
  await checkLayout(page, "reviewed pack");
  await page.screenshot({ path: `${output}/round-pack-reviewed.png`, fullPage: true });

  // No access, an ended session and a link to another model's run show no figures.
  const outsider = await person("outsider"), runwayId = new URL(shared).searchParams.get("runway");
  await outsider.page.goto(shared);
  await at(outsider.page, "G11-S10.noaccess").waitFor();
  outsider.name = null;
  await outsider.page.goto(shared);
  await at(outsider.page, "G11-S10.signin").waitFor();
  await page.goto(`${home}&valuation=${runwayId}`);
  await at(page, "G11-S10.unavailable").waitFor();
  for (const tab of [outsider.page, page]) assert.equal(await tab.locator("[data-figure]").count(), 0);
  assert.deepEqual(pointerPresses, [], "a step used a pointer");
  console.log(JSON.stringify({ check: "venture-round-pack", result: "passed", widths: WIDTHS, identity: "fixture bearer tokens", input: "keyboard only at 1440 px", refusal: "DILUTION_DATE_ORDER", runs: { valuation: accepted, runway: runwayId, plan: startup } }));
} finally {
  await api.close();
  await close();
}
