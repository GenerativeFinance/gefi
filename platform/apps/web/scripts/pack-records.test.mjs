import assert from "node:assert/strict";
import test from "node:test";
import { packRecords } from "./pack-records.mjs";

const load = async (code) => import(`data:text/javascript,${encodeURIComponent(code)}`);
const record = { text: "naïve €5 — it's a \"test\" \\ `tick` ${not} \u2028", amount: "1234567.89", rows: Array.from({ length: 900 }, (_, id) => ({ id, name: `row ${id}` })) };
const json = JSON.stringify(record), escaped = json.replace(/\\/g, "\\\\");
const literals = { single: `'${escaped.replace(/'/g, "\\'")}'`, double: JSON.stringify(json), template: `\`${escaped.replace(/`/g, "\\`").replace(/\$\{/g, "\\${")}\`` };

for (const [quote, literal] of Object.entries(literals)) test(`a large record in ${quote} quotes comes back unchanged and smaller`, async () => {
  const code = `export const value=JSON.parse(${literal});export const after="kept";`, packed = packRecords(code);
  assert.equal(packed.records, 1);
  assert.ok(packed.code.length < code.length / 2);
  const module = await load(packed.code);
  assert.deepEqual(module.value, record);
  assert.equal(module.after, "kept");
});

test("small records, other calls and templates with values stay as they are", () => {
  const large = "x".repeat(20_000);
  for (const code of ["export const a=JSON.parse('{\"a\":1}');", `export const a=parse('${large}');`, `const v=1;export const a=JSON.parse(\`["${large}",\${v}]\`);`])
    assert.deepEqual(packRecords(code), { code, records: 0 });
});

test("a large literal that is not JSON stops the build", () => {
  assert.throws(() => packRecords(`export const a=JSON.parse('${"x".repeat(20_000)}');`), SyntaxError);
});

test("text that UTF-8 cannot carry stays as it is", () => {
  const code = `export const a=JSON.parse('"${"x".repeat(20_000)}\\ud800"');`;
  assert.deepEqual(packRecords(code), { code, records: 0 });
});
