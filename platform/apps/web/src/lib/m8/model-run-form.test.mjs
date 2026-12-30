import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { changeable, columnText, draftAt, draftOf, emptyDraft, filledPlaces, formNode, humanize, inputChanges, isColumn, moneyOf, namedEntries, placeIn, readColumn, readForm, schemaProblems, shifted, unitText, valueOf, withDraft } from "./model-run-form.ts";

const quant = new URL("../../../../../services/quant-engine/", import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, quant), "utf8"));
const tags = readdirSync(new URL("declarations/", quant)).filter(name => name.endsWith(".json") && !name.endsWith("-example.json")).map(name => name.slice(0, -5)).sort();
const producers = readFileSync(new URL("../../../../api/src/valuation-producer.ts", import.meta.url), "utf8");
const runnable = [...producers.matchAll(/^ {2}"([a-z0-9-]+-\d+_\d+_\d+)": \{[\s\S]*?tag: "([^"]+)"(?:, declaration: "([^"]+)")?/gm)].map(match => match[3] ?? match[2]);
const studies = readdirSync(new URL("tests/reference_studies/", quant)).filter(name => name.endsWith("-observed.json"));
const schemaOf = tag => read(`declarations/${tag}.json`).inputSchema;
const kinds = node => [node.kind, ...(node.kind === "object" ? node.fields.flatMap(field => kinds(field.node))
  : node.kind === "list" ? kinds(node.item) : node.kind === "choice" ? node.options.flatMap(option => kinds(option.node)) : [])];

test("draws a form for every published declaration, and typed fields for every version the API can run", () => {
  assert.ok(runnable.length >= 25, `${runnable.length} runnable versions found`);
  for (const tag of tags) assert.doesNotThrow(() => emptyDraft(formNode(schemaOf(tag))), tag);
  for (const tag of runnable) assert.ok(!kinds(formNode(schemaOf(tag))).includes("json"), `${tag} has a field the form cannot draw`);
});

test("reopens recorded study inputs of the runnable versions without changing a value", () => {
  let reopened = 0;
  const covered = new Set();
  for (const name of studies) {
    const study = read(`tests/reference_studies/${name}`);
    for (const { input, observed } of Array.isArray(study.cases) ? study.cases : []) {
      if (!input || !observed) continue;
      for (const tag of runnable) {
        const schema = schemaOf(tag);
        if (schemaProblems(schema, input).length) continue;
        const node = formNode(schema), result = readForm(schema, node, draftOf(node, input));
        assert.deepEqual(result.problems, [], `${name} ${tag}`);
        assert.deepEqual(result.input, input, `${name} ${tag}`);
        reopened += 1;
        covered.add(tag);
      }
    }
  }
  assert.ok(reopened > 100, `${reopened} inputs reopened`);
  // The fund model has its own form (#1290); its studies hold parts of the request, not the whole one.
  assert.deepEqual(runnable.filter(tag => !covered.has(tag)), ["fund-cash-model-1.0.0"]);
});

test("offers a text or nothing for a field of both types, and says in words how a time is written", () => {
  const schema = schemaOf("payment-router-1.0.0"), node = formNode(schema), example = read("declarations/payment-router-1.0.0-example.json").input;
  const field = (from, name) => from.fields.find(item => item.name === name).node, payment = field(node, "payment"), deadline = field(payment, "deadline");
  assert.deepEqual(deadline.options.map(({ label, node: { kind, shape } }) => [label, kind, shape]), [["Supplied", "text", "YYYY-MM-DDTHH:MM:SSZ"], ["Not supplied", "fixed", undefined]]);
  assert.equal(field(field(node, "hops").item, "cutoffTime").shape, "HH:MM");
  for (const value of [null, "2026-06-30T18:00:00Z"]) {
    const input = { ...example, payment: { ...example.payment, deadline: value } };
    assert.deepEqual(readForm(schema, node, draftOf(node, input)), { input, problems: [] });
  }
  const wrong = { ...example, payment: { ...example.payment, paymentId: "pay 1", requestTime: "today" }, hops: [{ ...example.hops[0], cutoffTime: "9:30" }] };
  assert.deepEqual(Object.fromEntries(readForm(schema, node, draftOf(node, wrong)).problems.map(({ path, text }) => [path, text])), {
    "payment.paymentId": "Use only letters, digits and the signs - _ . : without spaces.",
    "payment.requestTime": "Enter a moment in UTC as YYYY-MM-DDTHH:MM:SSZ, such as 2028-02-01T09:30:00Z.",
    "hops.0.cutoffTime": "Enter a time of day as HH:MM, such as 09:30.",
  });
});

test("takes capital letters where a field allows only those, and names the rule when they are missing", () => {
  const schema = schemaOf("trade-doc-recon-1.2.0"), node = formNode(schema), { input } = read("declarations/trade-doc-recon-1.2.0-example.json");
  const textsOf = change => readForm(schema, node, draftOf(node, { ...input, ...change })).problems.map(({ text }) => text);
  assert.deepEqual(textsOf({}), []);
  assert.deepEqual(textsOf({ partySuffixes: ["SARL", "ltd"] }), ["Use only capital letters and digits, without spaces."]);
  assert.deepEqual(textsOf({ quantityUnits: { kg: "1" } }), ["Use only capital letters, without spaces."]);
  assert.deepEqual(textsOf({ currencyMinorDigits: { usd: 2 } }), ["Use a three-letter currency code, such as USD."]);
});

test("takes a passage with its line breaks and spaces, and a name in one line", () => {
  const schema = schemaOf("filing-sentiment-1.1.0"), node = formNode(schema), example = read("declarations/filing-sentiment-1.1.0-example.json").input;
  const field = (from, name) => from.fields.find(item => item.name === name).node, section = field(field(node, "filing"), "sections").item;
  assert.deepEqual([field(section, "text").long, field(section, "title").long], [true, undefined]);
  const input = { ...example, filing: { ...example.filing, sections: [{ ...example.filing.sections[0], text: "\n Gains rose.\n\nDemand fell. \n" }] } };
  assert.deepEqual(readForm(schema, node, draftOf(node, input)), { input, problems: [] });
  input.filing.sections[0].text = " \n ";
  assert.deepEqual(readForm(schema, node, draftOf(node, input)).problems, [{ path: "filing.sections.0.text", text: "Enter a value." }]);
});

test("offers the values that a condition allows for a field without a type of its own", () => {
  const schema = schemaOf("purchase-allocation-1.0.0"), node = formNode(schema);
  const { input } = read("tests/reference_studies/purchase-allocation-2026-12-04-observed.json").cases[0], draft = draftOf(node, input);
  const fields = Object.fromEntries(node.fields.find(field => field.name === "assets").node.item.fields.map(field => [field.name, field.node]));
  assert.deepEqual(fields.amortizationPolicy, { kind: "enum", values: ["none", "straight_line_month_end"] });
  assert.deepEqual(fields.usefulLifeMonths.options.map(option => option.node), [{ kind: "fixed", value: null }, { kind: "number", integer: true }]);
  // Each value is allowed alone. Together they must still agree.
  const index = input.assets.findIndex(asset => asset.amortizationPolicy === "straight_line_month_end");
  assert.ok(readForm(schema, node, withDraft(draft, `assets.${index}.amortizationPolicy`, "none")).problems.length > 0);
});

test("names what is wrong and where, and sends nothing that the schema refuses", () => {
  const schema = schemaOf("project-finance-1.0.0"), node = formNode(schema);
  const { input } = read("tests/reference_studies/project-finance-2026-12-04-observed.json").cases[0], draft = draftOf(node, input);
  const paths = change => readForm(schema, node, change).problems.map(item => item.path);
  assert.ok(readForm(schema, node, emptyDraft(node)).problems.length > 5);
  assert.equal(readForm(schema, node, emptyDraft(node)).input, null);
  assert.deepEqual(paths(withDraft(draft, "openingCashMinor", "1,000")), ["openingCashMinor"]);
  assert.deepEqual(paths(withDraft(draft, "openingCashMinor", "007")), ["openingCashMinor"]);
  assert.deepEqual(paths(withDraft(draft, "periods.1.startDate", "2027-02-30")), ["periods.1.startDate"]);
  assert.deepEqual(paths(withDraft(draft, "facilities.0.spreadPpm", "1.5")), ["facilities.0.spreadPpm"]);
  assert.deepEqual(paths(withDraft(draft, "facilities", { items: [] })), ["facilities"]);
  assert.throws(() => draftOf(node, { ...input, extra: 1 }), /input_shape_mismatch/);
  assert.equal(draftAt(withDraft(draft, "periods.1", undefined), "periods.1.startDate"), input.periods[2].startDate);
});

test("applies the conditions between fields and refuses a rule it does not know", () => {
  const { input } = read("tests/reference_studies/irrbb-2026-12-04-observed.json").cases.find(item => !item.observed.errorCode), schema = schemaOf("irrbb-1.0.0");
  const index = input.instruments.findIndex(item => item.kind === "fixed"), wrong = structuredClone(input);
  wrong.instruments[index].spreadPpm = 100;
  assert.deepEqual(schemaProblems(schema, wrong).map(item => item.path), [`instruments.${index}.spreadPpm`]);
  assert.throws(() => schemaProblems({ type: "string", contentEncoding: "base64" }, "a"), /schema_unsupported/);
  // A text of digits too long for a safe number stays exact as an amount and is refused as a whole number.
  assert.equal(valueOf({ kind: "text", format: "amount" }, "9223372036854775807").value, "9223372036854775807");
  assert.equal(valueOf({ kind: "number", integer: true }, "9223372036854775807").problems.length, 1);
});

test("changes one number by whole percent, and lists what differs", () => {
  assert.deepEqual([shifted("1000", -20), shifted("-999", 10), shifted("9223372036854775807", 0), shifted("3", 10)], ["800", "-1098", "9223372036854775807", "3"]);
  // A field that takes decimals keeps the exact product; one that does not refuses them.
  assert.deepEqual([["0.05", 10], ["-1.25", -20], ["100", 5], ["0.0", 5], ["99.5", -100], ["7", 5]].map(([text, percent]) => shifted(text, percent, true)), ["0.055", "-1", "105", "0", "0", "7.35"]);
  assert.throws(() => shifted("1.5", 10), /not_a_number_to_change/);
  assert.equal(shifted("-1", -100), "0");
  const schema = schemaOf("project-finance-1.0.0"), node = formNode(schema);
  const { input } = read("tests/reference_studies/project-finance-2026-12-04-observed.json").cases[0], draft = draftOf(node, input);
  const paths = changeable(node, draft).map(item => item.path);
  assert.ok(paths.includes("openingCashMinor") && paths.includes("facilities.0.commitmentMinor") && !paths.includes("minorDigits") && !paths.includes("currency"));
  assert.deepEqual(inputChanges(input, readForm(schema, node, withDraft(draft, "openingCashMinor", "5")).input), [{ path: "openingCashMinor", before: input.openingCashMinor, after: "5" }]);
});

test("gives an amount a currency only when the value states exactly one", () => {
  assert.deepEqual(moneyOf({ a: [{ currency: "EUR", minorDigits: 2 }] }), { currency: "EUR", minorDigits: 2 });
  assert.equal(moneyOf({ currency: "EUR", minorDigits: 2, assetCurrency: "USD" }), null);
  assert.equal(moneyOf({ currency: "EUR" }), null);
  assert.deepEqual([humanize("openingCashMinor"), humanize("sponsorIrr"), humanize("endExclusive"), unitText("spreadPpm"), unitText("periods")], ["Opening cash", "Sponsor IRR", "End (not included)", "parts per million", null]);
  assert.deepEqual(["assetIds", "netPnl", "vwap", "pnl", "idsOther"].map(humanize), ["Asset IDs", "Net P&L", "VWAP", "P&L", "IDs other"]);
});

test("reads past a comment in a schema, which states no rule", () => {
  const rule = { type: "string", pattern: "^[A-Z]{3}$" };
  for (const value of ["USD", "usd", 3]) assert.deepEqual(schemaProblems({ ...rule, $comment: "The model checks more." }, value), schemaProblems(rule, value));
});

test("lists the filled values that a scenario can change, choices and dates included", () => {
  const node = formNode({ type: "object", required: ["currency", "rate", "on", "day", "kind", "fixed", "rows", "minorDigits"], properties: { currency: { type: "string", pattern: "^[A-Z]{3}$" },
    rate: { type: "string", pattern: "^-?\\d+(\\.\\d+)?$" }, on: { type: "boolean" }, day: { type: "string", format: "date" }, kind: { enum: ["a", "b"] }, fixed: { const: 1 },
    rows: { type: "array", items: { type: "integer" } }, minorDigits: { type: "integer" } } });
  const draft = draftOf(node, { currency: "EUR", rate: "0.05", on: true, day: "2028-02-01", kind: "b", fixed: 1, rows: [4, 5], minorDigits: 2 });
  assert.deepEqual(filledPlaces(node, draft).map(item => [item.path, item.entry]), [["currency", "EUR"], ["rate", "0.05"], ["on", "true"], ["day", "2028-02-01"], ["kind", "b"], ["rows.0", "4"], ["rows.1", "5"]]);
  assert.deepEqual(changeable(node, draft), [{ path: "rate", decimal: true }, { path: "rows.0", decimal: false }, { path: "rows.1", decimal: false }]);
  assert.deepEqual(filledPlaces(node, emptyDraft(node)), []);
});

test("draws a table of named values as rows, and says which row is wrong", () => {
  const schema = schemaOf("strategy-joint-lots-1.0.0"), node = formNode(schema);
  const { input } = read("tests/reference_studies/strategy-joint-lots-2026-12-27-observed.json").cases[0], draft = draftOf(node, structuredClone(input));
  const upper = "construction.constraints.upper", names = Object.keys(input.construction.constraints.upper);
  const paths = change => readForm(schema, node, change).problems.map(item => item.path);
  assert.deepEqual(draftAt(draft, upper).items.map(item => item.fields.name), names);
  assert.deepEqual(readForm(schema, node, draft).input, input);
  assert.deepEqual(readForm(schema, node, withDraft(draft, `${upper}.0.name`, "other")).input.construction.constraints.upper, { other: input.construction.constraints.upper[names[0]], ...Object.fromEntries(Object.entries(input.construction.constraints.upper).slice(1)) });
  assert.deepEqual(paths(withDraft(draft, `${upper}.0.name`, "")), [`${upper}.0.name`]);
  assert.deepEqual(paths(withDraft(draft, `${upper}.0.name`, "two words")), [`${upper}.0.name`]);
  assert.deepEqual(paths(withDraft(draft, `${upper}.0.value`, "007")), [`${upper}.0.value`]);
  assert.deepEqual(paths(withDraft(draft, `${upper}.1.name`, names[0])), [`${upper}.1.name`]);
  // Each trade limit is named, and at least one is required.
  assert.deepEqual(paths(withDraft(draft, "jointPolicy.maxTradeShares", { items: [] })), ["jointPolicy.maxTradeShares"]);
  // A name with a point in it, and one that starts another name.
  const odd = { type: "object", additionalProperties: { type: "object", required: ["b"], properties: { b: { type: "integer", minimum: 1 } } } }, form = formNode(odd);
  const wrong = draftOf(form, { a: { b: 1 }, "a.b": { b: 0 } });
  assert.deepEqual(readForm(odd, form, wrong).problems.map(item => item.path), ["1.value.b"]);
  // A name that JavaScript treats in its own way stays an ordinary name.
  const plain = { type: "object", additionalProperties: { type: "integer" } }, own = JSON.parse('{"__proto__":3,"b":4}');
  assert.deepEqual(Object.entries(readForm(plain, formNode(plain), draftOf(formNode(plain), own)).input), [["__proto__", 3], ["b", 4]]);
});

test("checks the rules of a table of named values", () => {
  const schema = { type: "object", patternProperties: { "^[a-z]$": { type: "integer" } }, additionalProperties: false, minProperties: 1, maxProperties: 2 };
  const texts = value => schemaProblems(schema, value).map(item => [item.path, item.text]);
  assert.deepEqual(texts({ a: 1 }), []);
  assert.deepEqual(texts({}), [["", "Add at least 1."]]);
  assert.deepEqual(texts({ a: 1, b: 2, c: 3 }), [["", "Use at most 2."]]);
  assert.deepEqual(texts({ a: "1" }), [["a", "This has the wrong type."]]);
  assert.deepEqual(texts({ A: 1 }), [["A", "This field is not allowed here."]]);
  assert.deepEqual(schemaProblems({ type: "object", propertyNames: { pattern: "^[a-z]$" }, additionalProperties: true }, { A: 1 }).map(item => item.path), ["A"]);
});

test("reads a pasted column of a spreadsheet, and refuses a line that it would have to guess", () => {
  const amounts = formNode({ type: "array", maxItems: 4, items: { type: "string", pattern: "^-?[0-9]+(\\.[0-9]+)?$" } });
  assert.deepEqual(readColumn(amounts, "1.5\r\n 2 \n-3\n\n"), { items: ["1.5", "2", "-3"] });
  assert.deepEqual(readColumn(amounts, "1\t2\t3"), { items: ["1", "2", "3"] });
  assert.match(readColumn(amounts, "1\n\n3").error, /^Value 2 is empty\. Every value is needed/);
  assert.match(readColumn(amounts, "1\n1,234").error, /^Value 2 has a comma/);
  assert.match(readColumn(amounts, "1\n$5").error, /^Value 2 is "\$5"\. Enter digits only/);
  assert.match(readColumn(amounts, "1\n2\n3\n4\n5").error, /5 values\. Use at most 4/);
  assert.match(readColumn(amounts, " \n").error, /nothing to read/);
  const gaps = formNode({ type: "array", items: { anyOf: [{ type: "string", pattern: "^[0-9]+$" }, { type: "null" }] } });
  const { items } = readColumn(gaps, "10\nnone\nNULL\n0");
  assert.deepEqual(valueOf(gaps, { items }).value, ["10", null, null, "0"]);
  assert.equal(columnText(gaps.item, items), "10\nnone\nnone\n0");
  assert.match(readColumn(gaps, "10\n\n0").error, /Write "none" where there is no value/);
  const flags = formNode({ type: "array", items: { type: "boolean" } });
  assert.deepEqual(valueOf(flags, readColumn(flags, "Yes\nno\nTRUE\nfalse")).value, [true, false, true, false]);
  assert.match(readColumn(flags, "yes\n1").error, /^Value 2 is "1"\. Choose yes or no/);
  // Names may hold a comma.
  const names = formNode({ type: "array", items: { type: "string" } });
  assert.deepEqual(readColumn(names, "Smith, Ltd"), { items: ["Smith, Ltd"] });
});

test("every list of single values in the recorded inputs reads back from its own text", () => {
  let lists = 0;
  const walk = (node, draft, where) => {
    if (node.kind === "object") for (const field of node.fields) if (draft.fields[field.name] !== undefined) walk(field.node, draft.fields[field.name], `${where}.${field.name}`);
    if (node.kind === "choice" && node.options[draft.option]) walk(node.options[draft.option].node, draft.value, where);
    if (node.kind !== "list") return;
    if (!isColumn(node.item)) return draft.items.forEach((item, index) => walk(node.item, item, `${where}.${index}`));
    if (!draft.items.length) return;
    lists += 1;
    assert.deepEqual(readColumn(node, columnText(node.item, draft.items)), { items: draft.items }, where);
  };
  for (const tag of runnable.filter(item => existsSync(new URL(`declarations/${item}-example.json`, quant)))) {
    const node = formNode(schemaOf(tag)), { input } = read(`declarations/${tag}-example.json`);
    if (input) walk(node, draftOf(node, input), tag);
  }
  assert.ok(lists >= 30, `${lists} lists`);
});

test("finds where the input holds the place that a model named", () => {
  const amount = { type: "string", pattern: "^[0-9]+$" };
  const node = formNode({ type: "object", required: ["periods", "weights"], properties: {
    periods: { type: "array", items: { type: "object", required: ["revenueMinor"], properties: { revenueMinor: amount, taxMinor: amount } } },
    weights: { type: "object", additionalProperties: amount } } });
  const input = { periods: [{ revenueMinor: "1" }, { revenueMinor: "2", taxMinor: "1" }], weights: { a: "1", b: "2" } }, draft = draftOf(node, input);
  const cases = [["periods.1.revenueMinor", ["periods.1.revenueMinor"]], ["periods.0.taxMinor", ["periods.0"]], ["periods.7.revenueMinor", ["periods"]], ["weights", ["weights"]],
    ["taxMinor", ["periods.1.taxMinor"]], ["revenueMinor", ["periods.0.revenueMinor", "periods.1.revenueMinor"]], ["Minor", []], ["toString", []]];
  for (const [place, entries] of cases) assert.deepEqual(namedEntries(input, place), entries, place);
  assert.equal(placeIn(node, draft, "weights.b"), "weights.1.value");
});
