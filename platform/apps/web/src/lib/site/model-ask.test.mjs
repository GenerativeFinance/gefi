import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ASSISTANT_STATE } from "../m8/assistant-permissions.ts";
import { INVENTORY } from "./inventory.ts";
import { ALLOWED_USE_TOO, EXAMPLE_NOTE, NO_CHECKER, NO_DATA, modelAnswers } from "./model-answers.ts";
import { openingChoice, periodsOf, scalesOf, selectRows } from "./model-chart.ts";
import { askForChart, exampleRequests, proposeView, stem } from "./model-chart-request.ts";
import { MAINTAINER, MAINTAINER_MEANS, NO_CONTRIBUTORS, measureGlance, registerOwnerSentence } from "./model-measure.ts";
import { MODEL_EVIDENCE_REGISTER } from "./model-evidence.ts";
import { MODEL_PARTS, partAnchor, withoutReferences } from "./model-page-parts.ts";
import { INTENDED, fieldUnit, loadModelPage, modelActions } from "./model-page-view.ts";
import { entryName, otherVersionNote, plainText } from "./model-record.ts";
import { roleOf } from "./model-roles.ts";

const pages = [];
for (const address of ["public", "workspace"]) for (const { sourceSlug } of INVENTORY) pages.push(await loadModelPage(sourceSlug, address));
const drawn = pages.filter(({ address, views }) => address === "public" && views.length > 0);
const viewsOf = (id) => drawn.find(({ record }) => record.id === id).views;

/* ---------- ask for a chart ---------- */

/** Request, the view, and what differs from its opening choice. */
const PROPOSED = {
  // Quarters, a line with a recorded range.
  "GF-M01": [
    ["economic growth", "growth-by-quarter"], ["Show me growth over time please", "growth-by-quarter"], ["inflation, fitted axis", "inflation-by-quarter", { scale: "fit" }],
    ["growth: model estimate and published number", "growth-by-quarter", { series: ["estimate", "published"] }], ["inflation range", "inflation-by-quarter", { series: ["lower", "upper"] }],
    ["only the last known number for growth", "growth-by-quarter", { series: ["last-known"] }], ["growth 2044Q1 to 2045Q4", "growth-by-quarter"], ["growth from Q1 2044 to Q4 2045", "growth-by-quarter"],
    ["unemployment as a table", "unemployment-by-quarter", { show: "table" }], ["growth line chart from zero", "growth-by-quarter"],
  ],
  // Named cases with a monthly view in blocks of rows.
  "GF-M02": [["share of money in second asset", "asset-shares", { series: ["second-asset"] }], ["monthly return 200 to 219", "monthly-return", { period: "rows-2" }], ["error of the forecast by method", "forecast-error"]],
  // Weeks with calendar months.
  "GF-M05": [
    ["oil cargo at small port in February 2025", "cargo-small-port", { period: "2025-02" }], ["cargo large port March", "cargo-large-port", { period: "2025-03" }], ["cargo large port 2025", "cargo-large-port"],
    ["average error of the weekly cargo estimate", "average-error"],
  ],
  // Bands and groups, bars.
  "GF-M06": [["defaults by group", "predicted-and-observed-by-group"], ["flagged loans, zoomed in", "flag-limits", { scale: "fit" }]],
  // Dates, several views about cash.
  "GF-M38": [["cash when customers pay late", "cash-late-customers"], ["error of the forecast", "error-by-method"]],
  // A failed forecast test.
  "GF-M49": [["money collected: only the model forecast", "collections-by-week", { series: ["model"] }], ["average error", "error-by-condition"]],
  // Steps in four blocks.
  "GF-M54": [["input prices steps 40 to 79", "input-prices", { period: "rows-2" }], ["false warnings", "warnings-by-method", { series: ["false"] }]],
  // One view only, so a request without a subject has one answer.
  "GF-M62": [["show the chart", "money-after-the-round-trip"], ["money in US dollars", "money-after-the-round-trip"]],
  // Tables only.
  "GF-M80": [["corrected figures", "corrected-figures", { show: "table" }]],
};
test("a written list of requests gives the view, series, rows and axis that the words name", () => {
  for (const [id, list] of Object.entries(PROPOSED)) for (const [request, view, differs = {}] of list) {
    const answer = askForChart(request, viewsOf(id)), at = `${id}: ${request}: ${answer.reason ?? ""}`;
    assert.equal(answer.ok, true, at);
    assert.equal(answer.view.id, view, at);
    const { show = answer.view.form === "table" ? "table" : "chart", ...choice } = differs;
    assert.deepEqual([answer.choice, answer.show], [{ ...openingChoice(answer.view), ...choice }, show], at);
  }
});

const REFUSED = {
  figures: [["GF-M01", "average growth"], ["GF-M02", "average monthly return"], ["GF-M05", "total cargo"], ["GF-M38", "mean cash"], ["GF-M38", "cash trend"], ["GF-M51", "trend"], ["GF-M49", "difference between forecast and payments made"], ["GF-M01", "median inflation"]],
  forecast: [["GF-M38", "cash next year"], ["GF-M38", "forecast cash"], ["GF-M01", "predict growth"], ["GF-M49", "forecast"], ["GF-M38", "future cash"], ["GF-M51", "trend next month"]],
  if: [["GF-M38", "what if costs double"], ["GF-M38", "cash if customers pay late"], ["GF-M01", "inflation with higher growth"], ["GF-M61", "what if the deal fails"]],
  chance: [["GF-M61", "probability of closing"], ["GF-M38", "how likely is a shortage"], ["GF-M01", "confidence of growth"]],
  unit: [["GF-M38", "cash in euros"], ["GF-M38", "cash in dollars"], ["GF-M38", "cash in €"], ["GF-M62", "money in yen"], ["GF-M05", "cargo in percent"]],
  time: [["GF-M38", "cash by week"], ["GF-M07", "days covered over time"], ["GF-M49", "money collected by month"], ["GF-M01", "monthly growth"], ["GF-M49", "money collected in weeks 1 to 4"]],
  period: [["GF-M06", "defaults for group 2"], ["GF-M38", "last 2 cash rows"]],
  form: [["GF-M01", "growth pie chart"], ["GF-M06", "histogram of defaults"], ["GF-M06", "heat map of defaults"], ["GF-M01", "growth as an area chart"], ["GF-M01", "growth on a log scale"]],
  market: [["GF-M54", "real market prices"], ["GF-M51", "live prices"], ["GF-M38", "real-time cash"], ["GF-M68", "S&P 500"], ["GF-M05", "actual oil prices today"]],
  advice: [["GF-M06", "best approval limit"], ["GF-M58", "should I buy this pair"], ["GF-M51", "recommended rule"]],
  without: [["GF-M01", "growth without the model estimate"]],
};
const SAYS = {
  figures: /does not work out averages, totals, trends/, forecast: /Nothing is forecast here/, if: /cannot change an input or try another assumption/, chance: /does not work out probabilities/,
  unit: /never converted\. The units here are: .+/, time: /never added together or split\. They hold: .+/, period: /cut only where the record cuts them/, form: /That form is not offered/,
  market: /no market data and no live data here.+Their data label: (?:Made-up|The record does not state)/, advice: /does not judge what is good or best/, without: /cannot leave something out/,
};
test("a written list of requests is refused with the reason and with what the rows hold", () => {
  for (const [kind, list] of Object.entries(REFUSED)) for (const [id, request] of list) {
    const views = viewsOf(id), answer = askForChart(request, views), at = `${id}: ${request}: ${JSON.stringify(answer.ok ? answer.view.id : answer.reason)}`;
    assert.equal(answer.ok, false, at);
    assert.match(answer.reason, SAYS[kind], at);
    assert.ok(answer.holds.includes(views[0].title), at);
  }
  // Words that the rules do not know, a single row, a form that the rows do not have, a period that is not there, and two views at once.
  const says = (id, request, words) => { const answer = askForChart(request, viewsOf(id)); assert.equal(answer.ok, false, request); assert.match(answer.reason, words, request); };
  says("GF-M38", "pizza", /match nothing in the recorded rows: “pizza”/);
  says("GF-M38", "cash of Tesla", /“tesla”/);
  says("GF-M38", "", /Type what you want to see first/);
  says("GF-M38", "?!", /Type what you want to see first/);
  says("GF-M06", "defaults by group as a line chart", /drawn as bars.+cannot be drawn as lines/);
  says("GF-M01", "growth bar chart", /drawn as lines.+cannot be drawn as bars/);
  says("GF-M06", "defaults by group, fitted axis", /Bars always start at zero/);
  says("GF-M80", "corrected figures as bars", /a table only, because its columns have different units/);
  says("GF-M01", "growth in 2044", /one set of rows, quarter 2044Q1 to 2045Q4/);
  says("GF-M05", "cargo at small port in 2024", /or one of these: 2025-01, 2025-02/);
  says("GF-M01", "growth and inflation", /No single view holds all of these words/);
  says("GF-M01", "show me the data", /Every word of that request fits all views/);
});

test("a request for another time axis, for a count that no view holds, or for words beside the subject of a view draws nothing", () => {
  const cannot = /never added together or split|No recorded view counts this|No single view holds|names these words, but its rows show something else/;
  for (const [id, request] of [
    ["GF-M55", "result before costs by date"], ["GF-M57", "number of pairs traded"], ["GF-M57", "number of trades"], ["GF-M57", "how many trades"], ["GF-M38", "cash by day"], ["GF-M49", "cash gap by week"],
    ["GF-M49", "forecast cash gap"], ["GF-M92", "claims by accident year, chain ladder only"], ["GF-M10", "number of frauds"], ["GF-M10", "how many frauds"], ["GF-M91", "number of homes"], ["GF-M91", "claims by year"],
    ["GF-M83", "accounts still open by year"], ["GF-M82", "value by date"], ["GF-M82", "interest income by year"], ["GF-M20", "worth by day"],
  ]) {
    const answer = askForChart(request, viewsOf(id));
    assert.equal(answer.ok, false, `${id}: ${request}: ${answer.view?.id}`);
    assert.match(answer.reason, cannot, `${id}: ${request}`);
  }
  // The same words are drawn where the rows do go by that time or do count that thing.
  for (const [id, request, view] of [["GF-M10", "number of payments reviewed", null], ["GF-M92", "claims by accident year", null], ["GF-M49", "money collected by week", "collections-by-week"], ["GF-M37", "number of splits", "possible-splits"]]) {
    const answer = askForChart(request, viewsOf(id));
    assert.ok(view === null ? answer.ok || answer.offers.length > 1 : answer.ok && answer.view.id === view, `${id}: ${request}: ${answer.reason}`);
  }
  // A word that is part of a title is no request for market data, and one word of a row name does not name the row.
  assert.match(askForChart("range by history as a line", viewsOf("GF-M92")).reason, /drawn as bars/);
  assert.match(askForChart("cash in the bank at my company", viewsOf("GF-M38")).reason, /match nothing in the recorded rows: “company”/);
});

test("a request that fits several views offers exactly those, and each can be proposed", () => {
  const answer = askForChart("cash in the bank", viewsOf("GF-M38"));
  assert.equal(answer.ok, false);
  assert.deepEqual(answer.offers.map(({ id }) => id), ["cash-by-date", "cash-runs-out", "cash-with-funding", "cash-late-customers"]);
  for (const view of answer.offers) assert.deepEqual(proposeView(view), { ok: true, view, choice: openingChoice(view), show: "chart" });
});

/** Every word that a visitor could take from the page of a model, and words that no page holds. */
const PROBES = ["average", "total", "next year", "if", "in euros", "as a line chart", "fitted axis", "as a table", "only", "2025", "without", "difference", "pizza"];
test("for every model with rows a proposal names only what its file holds, and an unknown word is never passed over", () => {
  assert.equal(drawn.length, 91);
  for (const { record, views } of drawn) {
    const check = (answer, at) => {
      if (!answer.ok) { assert.ok(answer.reason.length > 20 && answer.offers.every((view) => views.includes(view)), at); return; }
      const { view, choice } = answer;
      assert.ok(views.includes(view), at);
      assert.ok(choice.series.every((id) => view.series.some((item) => item.id === id)) && new Set(choice.series).size === choice.series.length && (view.series.length === 0 || choice.series.length > 0), at);
      assert.ok(periodsOf(view).some(({ id }) => id === choice.period) && scalesOf(view).includes(choice.scale), at);
      assert.ok(selectRows(view, choice).rows.length > 0, at);
    };
    for (const view of views) {
      const whole = askForChart(view.title, views), at = `${record.id} ${view.id}`;
      assert.equal(whole.ok && whole.view.id, view.id, `${at}: its own title finds it`);
      assert.deepEqual(whole.choice, openingChoice(view), at);
      for (const probe of PROBES) check(askForChart(`${view.title} ${probe}`, views), `${at} ${probe}`);
      for (const { label } of [...view.series, ...view.columns]) for (const probe of ["", ...PROBES]) check(askForChart(`${label} ${probe}`, views), `${at} ${label} ${probe}`);
      for (const stranger of ["pizza", "tesla", "2199", "bitcoin"]) assert.equal(askForChart(`${view.title} ${stranger}`, views).ok, false, `${at} ${stranger}`);
      for (const kind of ["next year", "what if costs rise", "real market data", "pie chart", "median", "in francs"]) assert.equal(askForChart(`${view.title} ${kind}`, views).ok, false, `${at} ${kind}`);
    }
  }
});

test("each model with rows has three different examples, and each of them works", () => {
  for (const { record, views } of drawn) {
    const examples = exampleRequests(views);
    assert.equal(new Set(examples).size, 3, record.id);
    for (const example of examples) assert.equal(askForChart(example, views).ok, true, `${record.id}: ${example}`);
  }
});

test("words are compared in one form", () => {
  for (const [one, other] of [["prices", "price"], ["companies", "company"], ["losses", "loss"], ["weekly", "weeks"], ["collected", "collections"], ["stopped", "stop"], ["selling", "sell"]]) assert.equal(stem(one), stem(other), one);
  assert.notEqual(stem("cash"), stem("case"));
});

/* ---------- questions about this model ---------- */

/** Every text in an object, at any depth. */
function textsIn(node, found = new Set()) {
  if (typeof node === "string") found.add(withoutReferences(plainText({ text: node })));
  else if (node !== null && typeof node === "object") for (const item of Object.values(node)) textsIn(item, found);
  return found;
}

test("every fixed answer stands word for word in the record, the measures or the run state, or says what is not recorded", () => {
  const parts = new Set(MODEL_PARTS.map(({ id }) => `#${partAnchor(id)}`));
  for (const page of pages) {
    const { record, measured, answer, address } = page, at = `${record.id} ${address}`, answers = modelAnswers(page);
    assert.deepEqual(answers.map(({ id }) => id), ["answers", "give", "get", "tested", "accuracy", "not-for", "people", "data", "run"], at);
    // The page view holds the whole record and all measures. The other texts come from functions that the parts use too.
    const known = textsIn([page, modelActions(page, true), page.passed, NO_CHECKER, NO_DATA, INTENDED, ALLOWED_USE_TOO, measureGlance(measured.accuracy)]);
    for (const side of [record.inputs, record.outputs]) if (side.state !== "absent") side.main.forEach((field) => known.add(fieldUnit(field, side)));
    for (const { versions } of record.otherProhibitedUse) known.add(otherVersionNote(versions));
    for (const use of [record.allowedUse, record.prohibitedUse]) if (use.state !== "absent") use.items.forEach((item) => known.add(entryName(record, item)));
    for (const { label, name } of measured.tests) known.add(`${name} · ${label}`);
    for (const { id, texts, lines, open, link } of answers) {
      assert.ok(texts.length + lines.length > 0 || open !== null, `${at} ${id}: an answer`);
      for (const text of [...texts, ...lines.map((line) => line.text), ...(open ? [open] : [])]) assert.ok(known.has(withoutReferences(text)), `${at} ${id}: ${text}`);
      for (const { name } of lines) assert.ok(name === null || known.has(withoutReferences(name)), `${at} ${id}: ${name}`);
      assert.ok(parts.has(link.href), `${at} ${id}`);
    }
    // The maintainer is GeFi, and the register entry without an owner stays in the answer.
    const { texts: people } = answers.find(({ id }) => id === "people");
    for (const sentence of [MAINTAINER, MAINTAINER_MEANS, registerOwnerSentence(MODEL_EVIDENCE_REGISTER.models.find(({ experimentId }) => experimentId === record.id)), NO_CONTRIBUTORS, NO_CHECKER]) assert.ok(people.includes(sentence), `${at}: ${sentence}`);
    // Failed and inconclusive tests stand beside the closed question, and each is named in the answer.
    const tested = answers.find(({ id }) => id === "tested");
    assert.equal(tested.open, answer.tests, at);
    assert.equal(tested.lines.length, measured.tests.filter(({ outcome }) => outcome !== "passed").length, at);
    // Without a list of prohibited uses the answer prints the whole allowed use, which can also say what is ruled out.
    const notFor = answers.find(({ id }) => id === "not-for");
    if (record.prohibitedUse.state === "absent") {
      assert.ok(notFor.texts.includes(record.prohibitedUse.sentence), at);
      assert.equal(notFor.texts.includes(ALLOWED_USE_TOO), record.allowedUse.state === "recorded", at);
      if (record.allowedUse.state === "recorded") for (const { text } of record.allowedUse.items) assert.ok(notFor.lines.some((line) => withoutReferences(line.text) === withoutReferences(plainText({ text }))), `${at}: ${text}`);
    }
    // A purpose that is no question comes after what the model is designed to do.
    const [first] = answers;
    if (page.lead.purpose || page.summaryFirst) assert.ok(first.texts.some((text) => text.includes(INTENDED)) && first.texts.includes(page.summary ?? page.lead.whole ?? page.lead.text), at);
    assert.equal(answers.find(({ id }) => id === "data").texts[0] === NO_DATA, !page.run.calculator, at);
  }
});

test("the outdated summary of GF-M01 is in no answer of the workspace, and no question or label calls the matcher or the answers an AI", () => {
  const macro = pages.find(({ address, record }) => address === "workspace" && record.id === "GF-M01");
  assert.ok(!JSON.stringify(modelAnswers(macro)).includes("no accuracy study"));
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const panel = read("../../components/site/model-page/ask-panel.tsx"), request = read("../../components/site/model-page/chart-request.tsx");
  assert.ok(panel.includes("From this model’s record. Not an AI answer.") && panel.includes("{ASSISTANT_STATE}"));
  assert.ok(panel.includes("{EXAMPLE_NOTE}") && EXAMPLE_NOTE.endsWith("and no AI answers it."));
  assert.match(ASSISTANT_STATE, /^AI assistance is off\./);
  assert.ok(request.includes("This is a word matcher, not an AI."));
  for (const text of [panel, request]) assert.deepEqual((text.match(/(?:\w+[ ,]+){0,2}\bAI\b/g) ?? []).filter((found) => !/\bnot an AI|Not an AI/.test(found)), []);
  // Nothing typed can be sent or stored.
  assert.doesNotMatch(request, /<form|fetch\(|sendBeacon|localStorage|sessionStorage|\sname=|useRouter|searchParams/);
  // A role is one of the seven or Everyone.
  assert.equal(roleOf("banker").id, "everyone");
});
