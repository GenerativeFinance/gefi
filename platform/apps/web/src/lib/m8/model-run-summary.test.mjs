import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { figureRows, figuresOf, firstField, mainFields, mainResults, mainText, orderedTables, readRunSummary } from "./model-run-summary.ts";
import { readable } from "./model-run.ts";

const load = path => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const register = load("../../../../../docs/financial/model-evidence-register.json").models;
const producers = readFileSync(new URL("../../../../api/src/valuation-producer.ts", import.meta.url), "utf8");
const runnable = [...producers.matchAll(/^ {2}"([a-z0-9-]+-\d+_\d+_\d+)": \{[\s\S]*?tag: "([^"]+)"/gm)].map(match => match[2]);
const files = record => ({ "GF-M01": async () => ({ default: record }) });
const record = { version: { version: "x-1.0.0" }, outputs: { main: [{ path: "a.valueMinor", label: "Value", kind: "minor_units" }] }, method: { give: "g", does: "d", get: "e" } };

test("every version the API can run has a summary, and none is shown for another version", async () => {
  assert.ok(runnable.length >= 25);
  for (const version of runnable) {
    const { experimentId } = register.find(model => model.declaredVersions.some(item => item.version === version));
    const summary = await readRunSummary(experimentId, version);
    assert.ok(summary && summary.main.length > 0 && summary.method.does, version);
    assert.equal(await readRunSummary(experimentId, `${version}-other`), null);
  }
  assert.equal(await readRunSummary("GF-M999", "x-1.0.0"), null);
  assert.equal(await readRunSummary("constructor", "x-1.0.0"), null);
});

test("a record that is missing or has another shape gives no summary", async () => {
  assert.equal((await readRunSummary("GF-M01", "x-1.0.0", files(record))).main[0].label, "Value");
  assert.equal(await readRunSummary("GF-M01", "x-1.0.0", files({ ...record, outputs: { state: "absent" } })), null);
  assert.equal(await readRunSummary("GF-M01", "x-1.0.0", { "GF-M01": async () => { throw new Error("gone"); } }), null);
});

test("names the main results of a computed and of a stopped buyout", async () => {
  const summary = await readRunSummary("GF-M23", "lbo-1.0.0");
  const cases = load("../../../../../services/quant-engine/tests/reference_studies/lbo-2026-12-04-observed.json").cases;
  const of = id => mainResults(summary, cases.find(item => item.id === id).observed);
  assert.deepEqual(of("sweep-and-exit").map(item => [item.path, item.value]).filter(([path]) => path !== "irr.annualRate"), [
    ["equityProceedsMinor", "230"], ["solvencyStatus", "covered"], ["moic", { numerator: "23", denominator: "10" }], ["debtServiceCoverage", [{ numerator: "3", denominator: "1" }]]]);
  assert.equal(of("insolvent-exit").find(item => item.path === "solvencyStatus").value, "insolvent");
  // Without funding the model gives null. That is shown as no value, not left out.
  assert.deepEqual(of("unfunded-entry").map(item => [item.path, item.value]), [["equityProceedsMinor", null], ["irr.annualRate", null]]);
});

test("a main result reads in full: percent for a rate, every value of a list, and no value as such", () => {
  const usd = { currency: "USD", minorDigits: 2 }, half = { numerator: "1", denominator: "2" };
  assert.equal(mainText({ name: "annualRate", kind: "rate", value: "0.32287565553288156" }, usd), "0.32287565553288156 (about 32.2876%)");
  assert.equal(mainText({ name: "annualRate", kind: "rate", value: null }, usd), "No value");
  assert.equal(mainText({ name: "debtServiceCoverage", kind: "ratio", value: [half, { numerator: "3", denominator: "1" }, null] }, usd), "1/2 (about 0.5) · 3 · No value");
  assert.equal(mainText({ name: "amortizationByMonthMinor", kind: "minor_units", value: ["100", "-5"] }, usd), "1.00 USD · −0.05 USD");
  assert.equal(mainText({ name: "proForma", kind: "minor_units", value: half }, usd), "1/2 (about 0.5) minor units");
  // An exact value of dozens of digits hides its size. The headline rounds it; a table still shows every digit.
  const long = { numerator: "8107728834008303550602310207", denominator: "66977944574983667968750000000" };
  assert.equal(mainText({ name: "weight", kind: "ratio", value: long }, usd), "about 0.121051");
  assert.equal(mainText({ name: "borrowingRequiredMinor", kind: "minor_units", value: long }, usd), "about 0.121051 minor units");
  assert.equal(mainText({ name: "annualRate", kind: "rate", value: "-0.0909090909090909090909090909090909" }, usd), "about -9.09091%");
  assert.equal(readable("weight", long, usd), `about 0.121051 (exactly ${long.numerator}/${long.denominator})`);
  assert.equal(mainText({ name: "deviationBpsPosted", kind: "basis_points", value: "-40.00" }, usd), "-40.00 basis points");
  assert.equal(mainText({ name: "deviationBpsPosted", kind: "basis_points", value: null }, usd), "No value");
  assert.equal(mainText({ name: "solvencyStatus", kind: "status", value: "covered" }, usd), "Covered");
});

test("rows and groups are no single result, and the tables start with the main fields", () => {
  const summary = { main: [{ path: "rows", label: "Rows" }, { path: "rows[].cashMinor", label: "Cash" }, { path: "group", label: "Group" }, { path: "none", label: "None" }], method: record.method };
  assert.deepEqual(mainResults(summary, { rows: [{ cashMinor: "1" }], group: { a: 1 } }), []);
  const fields = ["openingMinor", "id", "cashMinor"].map(name => ({ name, kind: "integer", unit: "currency_minor" }));
  const tables = ["other[]", "rows[]"].map(path => ({ path, axis: null, fields }));
  const names = shown => shown.map(table => [table.path, table.fields.map(field => field.name)]);
  assert.deepEqual(names(orderedTables(summary, tables, {})), [["rows[]", ["id", "cashMinor", "openingMinor"]], ["other[]", ["id", "openingMinor", "cashMinor"]]]);
  // Every table starts with the column that names the row, also when it holds no main result.
  const idFirst = tables.map(({ path }) => [path, ["id", "openingMinor", "cashMinor"]]);
  assert.deepEqual(names(orderedTables(null, tables, {})), idFirst);
  const asset = ["targetShares", "assetId", "sourceId"].map(name => ({ name, kind: "text", unit: null }));
  assert.deepEqual(names(orderedTables(null, [{ path: "targets[]", axis: null, fields: asset }], {})), [["targets[]", ["assetId", "targetShares", "sourceId"]]]);
  assert.deepEqual(mainFields(null, tables[1]), []);
  // The echoed inputs are not in the shown output, so their tables would wrongly read as empty.
  assert.deepEqual(names(orderedTables(null, [{ path: "input.events[]", axis: null, fields }, ...tables], {})), idFirst);
  // A main result inside a group of a row gets its own column, unless no row has it.
  const nested = { main: [{ path: "rows[].pnl.total", label: "Result", kind: "money" }], method: record.method };
  const half = { numerator: "1", denominator: "2" };
  assert.deepEqual(orderedTables(nested, [tables[1]], { rows: [{ pnl: null }, { pnl: { total: half } }] })[0].fields.slice(0, 2), [fields[1], { name: "pnl.total", kind: "fraction", unit: null }]);
  assert.equal(orderedTables(nested, [tables[1]], { rows: [{ pnl: null }] })[0].fields.length, 3);
  assert.deepEqual(mainResults(null, { valueMinor: "1" }), []);
});

test("sets the figures of several runs side by side, and leaves out what is the same in all", () => {
  const summary = { main: [{ path: "npvMinor", label: "Net value", kind: "minor_units" }, { path: "rows[].closingMinor", label: "Closing", kind: "minor_units" }], method: record.method };
  const tables = [{ path: "rows[]", axis: null, fields: [{ name: "id", kind: "text", unit: null }, { name: "closingMinor", kind: "integer", unit: "currency_minor" }] }];
  const money = { currency: "EUR", minorDigits: 2 }, place = path => path;
  const of = output => ({ figures: figuresOf(summary, tables, output, place), money });
  const base = { npvMinor: "100", same: "x", other: 1, inputSha256: "a", rows: [{ id: "p1", closingMinor: "500" }] };
  assert.deepEqual(figureRows([of(base), of({ ...base, other: 2, inputSha256: "b", rows: [{ id: "p1", closingMinor: "700" }] }), { figures: [], money: null }]), [
    { key: "npvMinor", label: "Net value", cells: ["1.00 EUR", "1.00 EUR", "No value"], changes: ["", "No change", ""] },
    { key: "rows[]#0.closingMinor", label: "Closing: p1", cells: ["5.00 EUR", "7.00 EUR", "No value"], changes: ["", "+2.00 EUR", ""] },
    { key: "same", label: "same", cells: ["x", "x", "No value"], changes: ["", "", ""] }, { key: "other", label: "other", cells: ["1", "2", "No value"], changes: ["", "+1", ""] }]);
  assert.deepEqual(figureRows([of(base), of(base)]).map(row => row.key), ["npvMinor", "rows[]#0.closingMinor"]);
});

test("gives the change from the first run exactly, and none between two currencies", () => {
  const figure = (name, value, kind = null) => [{ key: name, label: name, name, kind, value, main: true }], EUR = { currency: "EUR", minorDigits: 2 };
  const change = (name, from, to, kind, moneys = [EUR, EUR]) => figureRows([{ figures: figure(name, from, kind), money: moneys[0] }, { figures: figure(name, to, kind), money: moneys[1] }])[0].changes[1];
  assert.equal(change("cashMinor", "9007199254740993000", "9007199254740993001"), "+0.01 EUR");
  assert.equal(change("cashMinor", "500", "-250"), "−7.50 EUR");
  assert.equal(change("churnPpm", 100000, 125000), "+2.5%");
  assert.equal(change("price", "0.10", "0.3"), "+0.20");
  assert.equal(change("price", "0.3", "0.25"), "-0.05");
  assert.equal(change("ratio", { numerator: "1", denominator: "3" }, { numerator: "1", denominator: "2" }), "+1/6 (about 0.166667)");
  assert.equal(change("cashMinor", "100", "200", null, [EUR, { currency: "USD", minorDigits: 2 }]), "Other currency");
  assert.equal(change("months", 3, 5, null, [EUR, { currency: "USD", minorDigits: 2 }]), "+2", "a count has no currency");
  for (const [name, from, to] of [["exitDate", "2026-01-01", "2027-01-01"], ["loanId", "1", "2"], ["found", true, false], ["cashMinor", null, "5"], ["price", "1,5", "2,5"]]) assert.equal(change(name, from, to), "", name);
});

test("a run without figures says why, and is no difference by itself", () => {
  const run = { figures: [{ key: "a", label: "A", name: "a", kind: null, value: "1", main: false }], money: null };
  assert.deepEqual(figureRows([run, run, { figures: [], money: null, missing: "Not run yet" }]), []);
  const other = { ...run, figures: [{ ...run.figures[0], value: "2" }] };
  assert.deepEqual(figureRows([run, other, { figures: [], money: null, missing: "Not run yet" }])[0].cells, ["1", "2", "Not run yet"]);
});

test("states basis points once, whether or not the field's name holds the unit", () => {
  assert.equal(mainText({ name: "entrySpreadBps", kind: "basis_points", value: 10 }, null), "10 basis points");
  assert.equal(mainText({ name: "spread", kind: "basis_points", value: 10 }, null), "10 basis points");
});

test("a table first draws a value that moves: a main result, then a closing balance, then the first column", () => {
  const drawn = (field, ...plots) => ({ field, points: plots.map(plot => ({ plot })) });
  const flat = drawn("reserve", 0, 0, 0), rate = drawn("rate", 1, 2), closing = drawn("pool.closingMinor", 9, 5);
  assert.equal(firstField([flat, rate, closing], null), "pool.closingMinor");
  assert.equal(firstField([flat, rate], null), "rate", "a line of zeros is not the first one");
  assert.equal(firstField([rate, closing], "rate"), "rate");
  assert.equal(firstField([flat, rate], "reserve"), "rate", "a main result that never moves is not drawn first");
  assert.equal(firstField([flat, drawn("other", 3, null, 3)], null), "reserve", "without any movement the first one stays");
  assert.equal(firstField([drawn("part", 1, 1), drawn("part", 2, 3)], null), "part", "one moving part is enough");
  assert.equal(firstField([drawn("ageMonths", 4, 5, 6), rate], null), "rate", "a value that only counts up repeats the axis");
  assert.equal(firstField([flat, drawn("ageMonths", 4, 5, 6)], null), "ageMonths", "it still says more than a line that never moves");
  assert.equal(firstField([], null), undefined);
});
