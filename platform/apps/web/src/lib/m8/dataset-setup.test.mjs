// The browser's half of setting up a dataset (#1536): expiry days, words for the terms, and how answers are worded.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { stops, endOfDay, endsReading, explain, lastDay, outputWords, wordsForUse } from "./dataset-setup.ts";

test("a last day covers that whole day in UTC and reads back as the same day", () => {
  assert.equal(endOfDay("2027-02-28"), "2027-03-01T00:00:00.000Z");
  for (const day of ["2027-01-01", "2028-02-29", "2027-12-31"]) assert.equal(lastDay(endOfDay(day)), day);
  for (const wrong of ["", "2027-02-30", "2027-13-01", "tomorrow", "2027-1-1"]) assert.equal(endOfDay(wrong), null, wrong);
});

test("everything the source register allows is said in words", () => {
  const entry = JSON.parse(readFileSync(new URL("../../../../../data-sources/tenant-supplied.json", import.meta.url), "utf8"));
  for (const use of entry.permittedUses) assert.doesNotMatch(wordsForUse(use), /_|^[a-z]+( [a-z]+)?$/, use);
  for (const output of entry.permittedOutputs) assert.match(outputWords(output), /^[A-Z]/, output);
  assert.notEqual(wordsForUse("derived_artifact"), outputWords("derived_artifact"));
  assert.equal(entry.redistribution, false); // The form says that results cannot be passed on.
});

test("every reason why a file may not be used is worded", () => {
  const source = readFileSync(new URL("../../../../api/src/dataset-uses.ts", import.meta.url), "utf8"), reasons = [...source.match(/type UseReason = ([^;]+);/)[1].matchAll(/"([a-z_]+)"/g)].map((match) => match[1]);
  assert.equal(reasons.length, 10);
  for (const reason of reasons.filter((name) => name !== "refused")) assert.doesNotMatch(stops([reason]), /The service refuses it/, reason);
  assert.equal(stops(["terms_ended", "not_in_terms"]), "The permission was ended. The terms do not include it.");
});

test("every refusal of the owner is worded, and a lost right clears the page", () => {
  const source = readFileSync(new URL("../../../../api/src/dataset-setup.ts", import.meta.url), "utf8"), codes = new Set([...source.matchAll(/"(dataset_setup_[a-z_]+)"/g)].map((match) => match[1]));
  assert.ok(codes.size > 10);
  for (const code of codes) assert.doesNotMatch(explain(code), /The service answered/, code);
  assert.match(explain("something_new"), /“something_new”/);
  assert.equal(endsReading(403, "dataset_setup_sender_required", false), false);
  assert.equal(endsReading(403, "membership_required", false), true);
  assert.equal(endsReading(409, "dataset_setup_terms_changed", false), false);
  assert.equal(endsReading(404, "not_found", true), true);
});
