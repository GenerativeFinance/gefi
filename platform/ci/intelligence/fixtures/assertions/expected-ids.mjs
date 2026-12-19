// Second implementation of the ga1 identity, for the #1610 fixtures: node:crypto over JSON.stringify of
// [lane, group, file, path, ordinal]. JSON.stringify is the canonical form here because every fixture string is ASCII
// and the array has no object keys to sort. `node expected-ids.mjs` prints each case's ids; `--write` stores them in
// expected.json. The tuples in expected.json are written by hand; only the `id` fields come from this script.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const path = new URL("./expected.json", import.meta.url);
const expected = JSON.parse(readFileSync(path, "utf8"));
const id = (lane, group, a) =>
  "ga1:" + createHash("sha256").update(JSON.stringify([lane, group, a.file, a.path, a.ordinal])).digest("hex").slice(0, 32);
for (const sample of Object.values(expected.samples)) {
  for (const a of sample.assertions) {
    if (!/^[\x20-\x7e]*$/.test(JSON.stringify(a))) throw new Error("fixture strings must be ASCII");
    a.id = id(expected.lane, expected.group, a);
  }
}
if (process.argv.includes("--write")) writeFileSync(path, JSON.stringify(expected, null, 2) + "\n");
else console.log(JSON.stringify(expected.samples, null, 2));
