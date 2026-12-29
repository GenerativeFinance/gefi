// The browser's half of an upload (#1536): what it sends again, how it reads a header, and how amounts and answers are worded.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { base64, DATED_FIELDS, endsReading, explain, explainException, explainRefusal, fileProblem, formatFor, guessColumn, LEDGER_FIELDS, missingParts, readHeader, toMinor, UPLOAD_LIMITS } from "./dataset-uploads.ts";

const bytes = (text) => new TextEncoder().encode(text), sha = (data) => createHash("sha256").update(data).digest("hex");
const amount = (minor, currency) => `${minor} ${currency}`;

test("an interrupted upload sends only the parts that are missing, and never another file's", async () => {
  const file = new Uint8Array(UPLOAD_LIMITS.part * 2 + 10).map((_, i) => i % 251), cut = (n) => file.slice((n - 1) * UPLOAD_LIMITS.part, n * UPLOAD_LIMITS.part);
  const all = await missingParts(file, []);
  assert.deepEqual(all.map((p) => [p.number, p.bytes.length]), [[1, UPLOAD_LIMITS.part], [2, UPLOAD_LIMITS.part], [3, 10]]);
  assert.deepEqual(Buffer.concat(all.map((p) => p.bytes)), Buffer.from(file));
  const received = [{ number: 2, sha256: sha(cut(2)), bytes: UPLOAD_LIMITS.part }];
  assert.deepEqual((await missingParts(file, received)).map((p) => p.number), [1, 3]);
  await assert.rejects(missingParts(file, [{ ...received[0], sha256: "0".repeat(64) }]), /upload_part_conflict/);
  assert.deepEqual(await missingParts(file.slice(0, UPLOAD_LIMITS.part), [{ number: 1, sha256: sha(cut(1)), bytes: UPLOAD_LIMITS.part }]), []);
});

test("base64 gives back every byte, also across the block size", () => {
  for (const size of [0, 1, 2, 3, 8191, 8192, 8193, 20_000]) { const data = new Uint8Array(size).map((_, i) => (i * 7) % 256); assert.deepEqual(new Uint8Array(Buffer.from(base64(data), "base64")), data); }
});

test("the header is read with the separator that gives the right number of columns", () => {
  assert.deepEqual(readHeader(bytes("a;b;c\n1;2;3"), 3), { delimiter: ";", header: ["a", "b", "c"] });
  assert.deepEqual(readHeader(bytes('"a,1",b\r\n'), 2), { delimiter: ",", header: ["a,1", "b"] });
  assert.equal(readHeader(bytes("a,b"), 3), null);
  assert.equal(readHeader(new Uint8Array([0xff, 0xfe, 44, 65]), 2), null);
  assert.equal(guessColumn("entry_id", ["Entry ID", "Type"]), "Entry ID");
  assert.equal(guessColumn("date", ["Date", "date"]), "", "two candidates are left to the person");
  assert.equal(guessColumn("party", ["Customer"]), "");
});

test("an amount becomes exact minor units or nothing", () => {
  for (const [text, currency, minor] of [["1,250.5", "USD", "125050"], ["-0.01", "EUR", "-1"], ["0", "USD", "0"], ["-0", "USD", "0"], ["1200", "JPY", "1200"], ["1.5", "JPY", null], ["1.005", "USD", null], ["1,25", "USD", null], ["1e3", "USD", null], ["", "USD", null], ["+5", "USD", null]])
    assert.equal(toMinor(text, currency), minor, `${text} ${currency}`);
});

test("a dataset takes a kind of file only when its fields are exactly that kind's", () => {
  const fields = (names) => names.map((name) => ({ name }));
  assert.equal(formatFor(fields([...LEDGER_FIELDS].reverse())), "ledger-csv-v1");
  assert.equal(formatFor(fields(DATED_FIELDS)), "dated-csv-v1");
  assert.equal(formatFor(fields(LEDGER_FIELDS.slice(1))), null);
  assert.equal(formatFor(fields([...LEDGER_FIELDS, "note"])), null);
});

test("answers are explained, and an unknown one is shown as it is", () => {
  assert.equal(explainException("closing_cash_difference:USD:30010", amount), "Closing cash in USD differs from your books by 30010 USD.");
  assert.equal(explainException("row_count:2:3", amount), "The file has 2 rows. You entered 3.");
  assert.match(explainException("brand_new:1", amount), /brand_new:1/);
  assert.equal(explainRefusal({ code: "FORMULA_REFUSED", where: "row 2" }), "A cell holds a formula. Save the file with values only. See row 2.");
  assert.match(explainRefusal({ code: "NEW", where: "" }), /NEW/);
  assert.match(explain("upload_not_allowed_from_admitted"), /Read it again/);
  assert.match(explain("dated_view_invalid_date"), /date is not valid/);
  assert.match(explain("something_else"), /something_else/);
  assert.match(fileProblem(UPLOAD_LIMITS.bytes + 1), /2 MB/); assert.equal(fileProblem(UPLOAD_LIMITS.bytes), null); assert.ok(fileProblem(0));
});

test("losing access clears the page, and a refused action does not", () => {
  for (const [status, code, reading, ends] of [[403, "upload_source_right_missing", true, true], [404, "not_found", true, true], [401, "unauthorized", false, true], [403, "upload_independence_required", false, false], [403, "tenant_forbidden", false, true], [409, "upload_incomplete", false, false], [503, "control_api_unavailable", false, false]])
    assert.equal(endsReading(status, code, reading), ends, `${status} ${code} ${reading}`);
});
