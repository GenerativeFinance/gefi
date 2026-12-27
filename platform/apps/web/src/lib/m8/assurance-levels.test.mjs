import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ASSURANCE_NOT_AVAILABLE, ASSURANCE_UNAVAILABLE, REFUSAL_WORDING, readAssuranceLevels } from "./assurance-levels.ts";

const committed = () => JSON.parse(readFileSync(new URL("../../../../../contracts/v1/assurance-levels.json", import.meta.url), "utf8"));
const unavailable = { status: "unavailable", reason: ASSURANCE_UNAVAILABLE };

test("the committed record reads as three levels, sixteen refusals and no supported route", () => {
  const view = readAssuranceLevels();
  assert.equal(view.status, "available");
  assert.deepEqual(view.levels.map((level) => level.name), ["Hosted execution", "Imported evidence", "Self-attestation"]);
  assert.deepEqual(view.levels.map((level) => level.restsOn), committed().levels.map((level) => level.restsOn));
  assert.equal(view.acceptedAs, "Imported evidence");
  assert.equal(view.standingGap, committed().standingGap);
  assert.equal(view.refusals.length, 16);
  assert.deepEqual(view.refusals.map((refusal) => refusal.code), Object.keys(REFUSAL_WORDING).sort());
  for (const refusal of view.refusals) assert.equal(refusal.wording, REFUSAL_WORDING[refusal.code]);
  assert.deepEqual(view.route, { supported: false, reason: "needs one run on each architecture", documentSentence: "No such pair of runs exists, so no route is supported." });
  assert.match(view.source.documentStatus, /^draft; nothing here is enabled/);
});

test("an extra field anywhere makes the record unavailable", () => {
  assert.deepEqual(readAssuranceLevels({ ...committed(), grade: "A" }), unavailable);
  const level = committed(); level.levels[0].badge = "verified";
  assert.deepEqual(readAssuranceLevels(level), unavailable);
  const route = committed(); route.route.enabled = true;
  assert.deepEqual(readAssuranceLevels(route), unavailable);
});

test("a missing, reordered or renamed level makes the record unavailable", () => {
  const missing = committed(); missing.levels.pop();
  assert.deepEqual(readAssuranceLevels(missing), unavailable);
  const reordered = committed(); reordered.levels.reverse();
  assert.deepEqual(readAssuranceLevels(reordered), unavailable);
  const renamed = committed(); renamed.levels[1].id = "hardware_attestation";
  assert.deepEqual(readAssuranceLevels(renamed), unavailable);
});

test("an unknown, missing or repeated refusal code makes the record unavailable", () => {
  const unknown = committed(); unknown.refusalCodes[0] = "receipt_looks_fine";
  assert.deepEqual(readAssuranceLevels(unknown), unavailable);
  const missing = committed(); missing.refusalCodes.pop();
  assert.deepEqual(readAssuranceLevels(missing), unavailable);
  const repeated = committed(); repeated.refusalCodes[1] = repeated.refusalCodes[0];
  assert.deepEqual(readAssuranceLevels(repeated), unavailable);
});

test("a record that supports a route, or accepts a receipt as hosted execution, is not shown", () => {
  const supported = committed(); supported.route.supported = true;
  assert.deepEqual(readAssuranceLevels(supported), unavailable);
  const within = committed(); within.route.outcome = "within_tolerance";
  assert.deepEqual(readAssuranceLevels(within), unavailable);
  const hosted = committed(); hosted.acceptedReceipt.assurance = "hosted_execution";
  assert.deepEqual(readAssuranceLevels(hosted), unavailable);
  const notDraft = committed(); notDraft.source.documentStatus = "approved";
  assert.deepEqual(readAssuranceLevels(notDraft), unavailable);
  for (const value of [null, [], "text", {}]) assert.deepEqual(readAssuranceLevels(value), unavailable);
});

test("the view carries text only: no address, action or grade", () => {
  const text = JSON.stringify([readAssuranceLevels(), ASSURANCE_NOT_AVAILABLE]);
  assert.doesNotMatch(text, /https?:|href|onClick|"action"|"grade"|"badge"/);
  assert.equal(ASSURANCE_NOT_AVAILABLE.length, 3);
  for (const item of ASSURANCE_NOT_AVAILABLE) assert.ok(item.reason.length > 20);
});
