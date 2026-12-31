import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { draftAt, draftOf, formNode, isColumn, readForm, schemaProblems, withDraft } from "./model-run-form.ts";
import { fieldName, LEFT_OUT, LIMITS, matchColumns, readGrid, readRows, rowFields } from "./model-run-rows.ts";

const quant = new URL("../../../../../services/quant-engine/", import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, quant), "utf8"));
const sha = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
/** The node at a path of field names, through the first form of a field that has it. */
const nodeAt = (node, path) => path.split(".").reduce((from, name) => from.fields.find(field => field.name === name).node, node);
const notes = (() => {
  const schema = read("declarations/securitization-1.2.0.json").inputSchema, node = formNode(schema), { input } = read("declarations/securitization-1.2.0-example.json");
  return { schema, node, input, draft: draftOf(node, input), list: nodeAt(node, "tranches"), rows: input.tranches, path: "tranches" };
})();
const loans = (() => {
  const schema = read("declarations/recapitalization-1.0.0.json").inputSchema, node = formNode(schema);
  const { input } = read("tests/reference_studies/recapitalization-2026-12-04-observed.json").cases.find(item => item.input?.oldFacilities?.length && item.observed.computationStatus === "computed");
  return { schema, node, input, draft: draftOf(node, input), list: nodeAt(node, "oldFacilities"), rows: input.oldFacilities, path: "oldFacilities" };
})();
const at = (row, path) => path.split(".").reduce((value, name) => value?.[name], row);
const cellOf = value => value === undefined ? "" : value === null ? "none" : String(value);
const sheet = (fields, rows, end = "\r\n") => [fields.map(field => field.path), ...rows.map(row => fields.map(field => cellOf(at(row, field.path))))].map(cells => cells.join("\t")).join(end);
const parse = (list, text, uses) => {
  const grid = readGrid(text, list.max);
  assert.ok(!("error" in grid), grid.error);
  return readRows(list, grid, uses ?? matchColumns(rowFields(list.item).fields, grid.headers));
};
const errorOf = (text, max = null) => readGrid(text, max).error;
const NOTE = "id\tpriority\topeningBalanceMinor\tcouponPpmAnnual";

test("note classes and loans from a spreadsheet give the same input and digest as the ones entered by hand", () => {
  for (const { schema, node, input, draft, list, rows, path } of [notes, loans]) {
    assert.ok(rows.length >= 1);
    for (const end of ["\r\n", "\n", "\r"]) for (const tail of ["", end, end + end]) {
      const result = parse(list, sheet(rowFields(list.item).fields, rows, end) + tail);
      assert.deepEqual(result.problems, []);
      const sent = readForm(schema, node, withDraft(draft, path, { items: result.items }));
      assert.deepEqual(sent.problems, []);
      assert.equal(sha(sent.input), sha(readForm(schema, node, draft).input));
      assert.deepEqual(sent.input, input);
    }
  }
});

test("reads the rows of every grouped list of every published example, and refuses the others by name", () => {
  let lists = 0, refused = 0;
  const unknown = [];
  const visit = (node, value, tag) => {
    if (node.kind === "object") for (const field of node.fields) { if (value?.[field.name] !== undefined) visit(field.node, value[field.name], tag); }
    if (node.kind !== "list" || isColumn(node.item) || !Array.isArray(value) || !value.length) return;
    const known = rowFields(node.item);
    if ("unsupported" in known) { refused += 1; assert.throws(() => readRows(node, { headers: ["a"], rows: [["1"]] }, ["a"]), /rows_unsupported/); } else {
      const used = known.fields.filter(field => value.some(row => at(row, field.path) !== undefined));
      // A field that this paste cannot fill, such as an optional list, would be lost, so the example must not have one.
      const plain = value.every(row => Object.entries(row).every(([name]) => known.fields.some(field => field.path === name || field.path.startsWith(`${name}.`))));
      if (plain && value.length <= LIMITS.rows && !value.some(row => used.some(field => /[\n\t]|^\s|\s$/.test(cellOf(at(row, field.path)))))) {
        const result = parse(node, sheet(used, value));
        assert.deepEqual(result.problems, [], `${tag}`);
        assert.deepEqual(result.items, draftOf(node, value).items, `${tag}`);
        lists += 1;
      }
    }
    for (const row of value) visit(node.item, row, tag);
  };
  for (const name of readdirSync(new URL("declarations/", quant)).filter(file => file.endsWith("-example.json"))) {
    const tag = name.slice(0, -"-example.json".length), example = read(`declarations/${name}`).input;
    if (!example) continue;
    const schema = read(`declarations/${tag}.json`).inputSchema;
    // The form refuses to check a contract with a rule it does not know, whether the rows are typed or pasted.
    try { schemaProblems(schema, example); } catch { unknown.push(tag); continue; }
    visit(formNode(schema), example, tag);
  }
  const producers = readFileSync(new URL("../../../../api/src/valuation-producer.ts", import.meta.url), "utf8");
  for (const tag of unknown) assert.ok(!producers.includes(`"${tag}"`), `${tag} can be run, but its rows cannot be checked`);
  assert.ok(lists >= 40, `${lists} lists read`);
  assert.ok(refused >= 5, `${refused} lists refused`);
  assert.deepEqual(rowFields(nodeAt(formNode(read("declarations/debt-1.0.0.json").inputSchema), "facilities").item), { unsupported: "Rate path" });
});

test("a header counts only with its unit, and anything unsure is left to the person", () => {
  const { fields } = rowFields(notes.list.item), match = (...headers) => matchColumns(fields, headers);
  assert.deepEqual(fields.map(fieldName), ["ID", "Priority", "Opening balance (minor units)", "Coupon annual (parts per million)"]);
  assert.deepEqual(match("Id", "PRIORITY", "Opening balance (minor units)", "coupon_ppm_annual"), ["id", "priority", "openingBalanceMinor", "couponPpmAnnual"]);
  assert.deepEqual(match("Opening balance", "Coupon annual", "Opening balance (USD)", "Rating"), [null, null, null, null]);
  assert.deepEqual(match("openingBalanceMinor", "Opening balance (minor units)", "id"), [null, null, "id"]);

  const text = "Class\tpriority\tOpening balance\tcouponPpmAnnual\tRating\nA\t1\t100\t50000\tAAA", grid = readGrid(text, 12);
  const unsure = readRows(notes.list, grid, match(...grid.headers));
  assert.equal(unsure.items, null);
  assert.deepEqual(unsure.problems.filter(({ column }) => column !== null).map(({ row, column }) => [row, column]), [[null, 0], [null, 2], [null, 4]]);
  assert.deepEqual(readRows(notes.list, grid, ["id", "priority", "openingBalanceMinor", "couponPpmAnnual", LEFT_OUT]).items, [{ fields: { id: "A", priority: "1", openingBalanceMinor: "100", couponPpmAnnual: "50000" } }]);
  assert.match(readRows(notes.list, grid, ["id", "priority", LEFT_OUT, "couponPpmAnnual", LEFT_OUT]).problems[0].text, /^No column fills Opening balance \(minor units\)\.$/);
  assert.match(readRows(notes.list, grid, ["id", "priority", "openingBalanceMinor", "couponPpmAnnual", "id"]).problems[0].text, /Another column/);
});

test("refuses a grid it cannot read in one way", () => {
  assert.match(errorOf(" \r\n "), /nothing to read/);
  assert.match(errorOf(NOTE), /no rows under them/);
  assert.match(errorOf("id\tID\n1\t2"), /Two columns are named "ID"/);
  assert.match(errorOf("id\t\tpriority\n1\t2\t3"), /Column 2 has no header/);
  assert.match(errorOf("id,priority\nA,1"), /not from a CSV file/);
  assert.match(errorOf("id;priority\nA;1"), /not from a CSV file/);
  assert.match(errorOf("id\tpriority\nA\t1\nB,2"), /Row 2 has 1 cell, but there are 2 headers/);
  assert.match(errorOf("id\tpriority\nA\t1\n\nB\t2"), /Row 2 is empty/);
  assert.match(errorOf("id\tpriority\nA\t1\n\t\n"), /Row 2 is empty/);
  assert.match(errorOf('id\tpriority\n"A\t1'), /Row 1 has a quotation mark/);
  assert.match(errorOf('id\tpriority\n"A\nB"\t1'), /a tab or a line break/);
  assert.deepEqual(readGrid('\uFEFFid\tname\n1\t"Say ""yes"""\n2\t""\n', null), { headers: ["id", "name"], rows: [["1", 'Say "yes"'], ["2", ""]] });
  assert.deepEqual(readGrid("id\tNom\n1\tCrédit 日本 🏦", null).rows, [["1", "Crédit 日本 🏦"]]);
});

test("stops at its limits, and at a smaller one of the list", () => {
  const many = count => `id\n${Array.from({ length: count }, (_, index) => `L${index}`).join("\n")}`;
  assert.equal(readGrid(many(12), 12).rows.length, 12);
  assert.match(errorOf(many(13), 12), /more than 12 rows/);
  assert.equal(readGrid(many(LIMITS.rows), 50000).rows.length, LIMITS.rows);
  assert.match(errorOf(many(LIMITS.rows + 1), 50000), /more than 2000 rows/);
  assert.match(errorOf(`${Array.from({ length: LIMITS.columns + 1 }, (_, index) => `c${index}`).join("\t")}\n`), /more than 64 columns/);
  assert.match(errorOf(`id\n${"a".repeat(LIMITS.cell + 1)}`), /more than 1000 characters/);
  assert.match(errorOf("é".repeat(LIMITS.bytes / 2 + 1)), /larger than 256 KiB/);
});

test("names each wrong cell, keeps digits exact and gives no rows at all when one is wrong", () => {
  const row = (...cells) => parse(notes.list, `${NOTE}\n${cells.join("\t")}`), wrong = (...cells) => row(...cells).problems.map(({ row: line, column, text }) => [line, column, text]);
  assert.deepEqual(row("007", "1", "9223372036854775807", "0").items, [{ fields: { id: "007", priority: "1", openingBalanceMinor: "9223372036854775807", couponPpmAnnual: "0" } }]);
  assert.deepEqual(wrong("A", "1", "1,000", "0"), [[0, 2, 'is "1,000". Use a point for decimals and no other separators.']]);
  assert.deepEqual(wrong("A", "1", "1 000", "0").length, 1);
  assert.deepEqual(wrong("A", "1", "007", "0").map(([line, column]) => [line, column]), [[0, 2]]);
  assert.deepEqual(wrong("A", "1.5", "$5", "").map(([, column]) => column), [1, 2, 3]);
  assert.deepEqual(wrong("=A1", "1", "+5", "@x").map(([, column, text]) => [column, /formula/.test(text)]), [[0, true], [2, true], [3, true]]);
  assert.match(wrong("A", "1", "#REF!", "0")[0][2], /could not calculate/);
  const last = parse(notes.list, `${NOTE}\nA\t1\t100\t0\nB\t2\t100\tlow`);
  assert.equal(last.items, null);
  assert.deepEqual(last.problems.map(({ row: line, column }) => [line, column]), [[1, 3]]);
  // A rule of the contract itself is found too, and the row says which cell.
  assert.equal(row("A", "-1", "100", "0").items, null);
  assert.deepEqual(row("A", "-1", "100", "0").problems.map(({ row: line, column }) => [line, column]), [[0, 1]]);
});

test("reads dates, choices, missing and optional values, and signed amounts", () => {
  const list = formNode({ type: "array", maxItems: 5, items: { type: "object", additionalProperties: false, required: ["id", "due", "kind", "paid", "amountMinor", "end", "fixedTo"], properties: {
    id: { type: "string" }, due: { type: "string", format: "date" }, kind: { enum: ["fixed_rate", "floating"] }, paid: { type: "boolean" }, amountMinor: { type: "string", pattern: "^(0|-?[1-9][0-9]*)$" },
    end: { type: ["string", "null"], format: "date" }, fixedTo: { const: false }, note: { type: "string" }, tags: { type: "array", items: { type: "object", properties: {} } } },
    if: { properties: { kind: { const: "floating" } } }, then: { properties: { paid: { const: false } } } } });
  const headers = "id\tdue\tkind\tpaid\tAmount (minor units)\tend\tnote", good = parse(list, `${headers}\n1\t2028-02-29\tFixed rate\tYES\t-5\tnone\t\n2\t2028-03-01\tfloating\tFALSE\t0\t2028-04-01\tlate`);
  assert.deepEqual(good.problems, []);
  assert.deepEqual(good.items.map(item => item.fields.kind), ["fixed_rate", "floating"]);
  assert.deepEqual([good.items[0].fields.paid, good.items[0].fields.amountMinor, "note" in good.items[0].fields, good.items[1].fields.note], ["true", "-5", false, "late"]);
  const places = text => parse(list, `${headers}\n${text}`).problems.map(({ row, column }) => [row, column]);
  assert.deepEqual(places("1\t01/02/2028\tother\tmaybe\t(5)\t\t"), [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5]]);
  assert.deepEqual(places("1\t2028-02-29\tfloating\tyes\t5\tnone\t"), [[0, 3]], "a condition between two cells of a row");
  assert.deepEqual(parse(list, "id\tdue\tkind\tpaid\tamountMinor\tend\tfixedTo\n1\t2028-02-29\tfloating\tno\t5\tnone\tTRUE").problems.map(({ column }) => column), [6]);
  assert.equal(draftAt({ items: good.items }, "1.due"), "2028-03-01");
});
