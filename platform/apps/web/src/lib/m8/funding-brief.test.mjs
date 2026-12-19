import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BRIEF_FIELDS,
  EXAMPLE_BRIEF,
  briefErrors,
  briefPayload,
  briefRows,
  briefSummary,
  formatUsdCents,
  parseUsdCents,
} from "./funding-brief.ts";
import { draftSignature } from "./module-workflows.ts";

test("the example brief is valid and reviews with formatted USD and plain labels", () => {
  assert.deepEqual(briefErrors(EXAMPLE_BRIEF), {});
  const rows = briefRows(briefPayload(EXAMPLE_BRIEF));
  assert.deepEqual(rows.map((row) => row.label), BRIEF_FIELDS.map((field) => field.label));
  assert.equal(rows.find((row) => row.name === "instrument").value, "Task bounty");
  assert.equal(rows.find((row) => row.name === "amount").value, "USD 4,000.00");
  assert.equal(briefSummary(briefPayload(EXAMPLE_BRIEF)), "PRJ-014 · Task bounty · USD 4,000.00");
  for (const row of rows) assert.ok(!/^[a-z]+$/.test(row.label), `raw key shown: ${row.label}`);
});

test("an empty rights field and an invalid budget each get a field-specific message, in form order", () => {
  const errors = briefErrors({ ...EXAMPLE_BRIEF, rights: "  ", amount: "4k" });
  assert.deepEqual(Object.keys(errors), ["amount", "rights"]);
  assert.match(errors.rights, /ownership and rights/);
  assert.match(errors.amount, /above 0 and at most 1,000,000,000/);
  assert.equal(briefErrors({ ...EXAMPLE_BRIEF, amount: "" }).amount, "Enter the requested amount in US dollars.");
});

test("amounts parse exactly into cents and respect the demo limit", () => {
  assert.equal(parseUsdCents("4,000.50"), 400050);
  assert.equal(parseUsdCents("0.1"), 10);
  assert.equal(formatUsdCents(400050), "USD 4,000.50");
  for (const bad of ["", "-1", "1e3", "Infinity", "4,00", "1.234", "$400"]) assert.equal(parseUsdCents(bad), null, bad);
  assert.ok(briefErrors({ ...EXAMPLE_BRIEF, amount: "0" }).amount);
  assert.ok(briefErrors({ ...EXAMPLE_BRIEF, amount: "1,000,000,000.01" }).amount);
  assert.equal(briefErrors({ ...EXAMPLE_BRIEF, amount: "1,000,000,000" }).amount, undefined);
  assert.ok(briefErrors({ ...EXAMPLE_BRIEF, instrument: "investment" }).instrument);
  assert.ok(briefErrors({ ...EXAMPLE_BRIEF, dispute: "x".repeat(1001) }).dispute);
});

test("the same scope and content retains as one brief, whatever the spacing or amount spelling", () => {
  const draft = (input) => ({ kind: "funding", scope: "PRJ-014", payload: briefPayload(input) });
  const first = draftSignature(draft(EXAMPLE_BRIEF));
  assert.equal(draftSignature(draft({ ...EXAMPLE_BRIEF, amount: "4,000.00", reviewer: ` ${EXAMPLE_BRIEF.reviewer} ` })), first);
  assert.notEqual(draftSignature(draft({ ...EXAMPLE_BRIEF, amount: "4001" })), first);
});

test("G09-S02: the subject is a required label on the brief and shows in review", async () => {
  const { SUBJECT_LABELS } = await import("./funding-brief.ts");
  assert.equal(briefErrors({ ...EXAMPLE_BRIEF, subject: "" }).subject, "Choose what the work is about.");
  assert.equal(briefErrors({ ...EXAMPLE_BRIEF, subject: "bot" }).subject, undefined);
  const row = briefRows(briefPayload({ ...EXAMPLE_BRIEF, subject: "bot" })).find((r) => r.name === "subject");
  assert.equal(row.value, SUBJECT_LABELS.bot);
  const errors = briefErrors({ ...EXAMPLE_BRIEF, rights: "", amount: "-5" });
  assert.deepEqual(Object.keys(errors), ["amount", "rights"]);
  assert.equal(errors.amount, "Enter an amount in US dollars above 0 and at most 1,000,000,000, for example 4000 or 4,000.50.");
});
