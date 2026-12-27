import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ZodError } from "zod";
import raw from "./grant-eligibility-observed.json" with { type: "json" };
import noticeRaw from "./grant-notice-observed.json" with { type: "json" };
import { ELIGIBILITY_REASONS, ELIGIBILITY_UNAVAILABLE_ACTIONS, OUTCOME_WORDS, decodeGrantEligibility, readGrantEligibility } from "./grant-eligibility-view.ts";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const PLATFORM = new URL("../../../../../", import.meta.url);
function resealed(id, part, change, group = "cases") {
  const copy = structuredClone(raw);
  const record = copy[group].find((item) => item.id === id)[part];
  const value = JSON.parse(record.json);
  change(value);
  record.json = JSON.stringify(value);
  record.sha256 = sha(record.json);
  return copy;
}
const view = decodeGrantEligibility(raw);
const byId = (id) => view.cases.find((item) => item.id === id);
const words = (id) => Object.fromEntries(byId(id).conditions.map((row) => [row.noticeField, row.word]));

test("the recorded code and plans are the committed files, and the notice plan is the one the notice section uses", () => {
  for (const { path, sha256 } of [...raw.producers, raw.plan, raw.noticePlan]) assert.equal(sha(readFileSync(new URL(path, PLATFORM))), sha256, path);
  assert.deepEqual(raw.noticePlan, noticeRaw.plan);
});

test("met, not met and unknown are three different words", () => {
  assert.deepEqual(OUTCOME_WORDS, { met: "Met", unmet: "Not met", unknown: "Unknown" });
  assert.equal(byId("all-met").answer, "Met");
  assert.equal(byId("matching-one-cent-short").answer, "Not met");
  assert.equal(byId("matching-missing").answer, "Unknown");
  assert.deepEqual(words("matching-missing"), { geography: "Met", applicantTypes: "Met", "award.currency+minorDigits": "Met", matchingBps: "Unknown" });
  assert.deepEqual(words("currency-differs"), { geography: "Met", applicantTypes: "Met", "award.currency+minorDigits": "Unknown", matchingBps: "Unknown" });
  assert.equal(byId("currency-differs").answer, "Unknown");
});

test("the reference's reason is shown word for word, and only a value outside the list is called an exclusion", () => {
  const outside = byId("applicant-type-outside").conditions.find((row) => row.noticeField === "applicantTypes");
  assert.deepEqual([outside.word, outside.exclusion, outside.reason], ["Not met", true, "The profile value is outside the listed scope."]);
  const short = byId("matching-one-cent-short").conditions.find((row) => row.noticeField === "matchingBps");
  assert.deepEqual([short.word, short.exclusion, short.reason], ["Not met", false, "The stated matching amount is below the notice minimum."]);
  for (const item of view.cases) for (const row of item.conditions) assert.ok(ELIGIBILITY_REASONS.includes(row.reason));
  assert.equal(ELIGIBILITY_REASONS.length, 12);
});

test("each answer names the exact notice revision and fixture profile revision", () => {
  assert.equal(byId("all-met").notice, "SYNTHETIC-US-001, revision original");
  assert.equal(byId("all-met").profile, "fixture-profile-a, revision profile-v1");
  assert.equal(byId("matching-one-cent-short").profile, "fixture-profile-a, revision profile-v2");
  assert.deepEqual(byId("all-met").facts.map((fact) => fact.value), ["US", "university", "USD, 2 decimal places", "USD 40,000.00", "USD 10,000.00"]);
  assert.equal(byId("matching-one-cent-short").facts[4].value, "USD 9,999.99");
  assert.equal(byId("matching-missing").facts[4].value, "Not given in the profile");
  assert.doesNotMatch(JSON.stringify(view), /Atlas Runway Plan|Northwind/);
});

test("a replaced notice and a forecast are not assessed", () => {
  assert.deepEqual([byId("notice-replaced").assessed, byId("notice-replaced").answer, byId("notice-replaced").conditions.length], [false, "Not assessed: replaced", 0]);
  assert.deepEqual([byId("forecast-notice").assessed, byId("forecast-notice").answer, byId("forecast-notice").conditions.length], [false, "Not assessed: forecast", 0]);
});

test("the listing order is closing moment, then source, then notice ID, and no score exists", () => {
  const [found] = view.discovery;
  assert.deepEqual(found.rows.map((row) => [row.position, row.noticeId, row.state]), [[1, "SYNTHETIC-US-001", "Open and checked"], [2, "SYNTHETIC-EU-001", "Forecast"]]);
  assert.equal(found.rows[0].closes, "2 Nov 2026, 22:00 UTC");
  assert.equal(found.rows[1].closes, "No closing moment: the notice gives only 2026-11-02");
  assert.doesNotMatch(JSON.stringify(view), /score|probab|percent|rank/i);
  // The order shown must be the order recorded: swapping the rows is refused.
  assert.throws(() => decodeGrantEligibility(resealed("both-sources", "outcome", (rows) => rows.reverse(), "discovery")), /do not agree/);
});

test("only met, unmet and unknown and the known source states are accepted", () => {
  assert.throws(() => decodeGrantEligibility(resealed("all-met", "outcome", (value) => { value.outcome = "likely"; })), ZodError);
  assert.throws(() => decodeGrantEligibility(resealed("all-met", "outcome", (value) => { value.conditions[0].outcome = "partly"; })), ZodError);
  assert.throws(() => decodeGrantEligibility(resealed("all-met", "outcome", (value) => { value.sourceState = "open_enough"; })), ZodError);
  assert.throws(() => decodeGrantEligibility(resealed("all-met", "outcome", (value) => { value.conditions[0].reason = "Looks fine."; })), ZodError);
  assert.throws(() => decodeGrantEligibility(resealed("all-met", "outcome", (value) => { value.score = 0.8; })), ZodError);
  assert.throws(() => decodeGrantEligibility({ ...raw, schema: "gefi.grant-eligibility-view.v2" }), ZodError);
});

test("answers that disagree with their conditions are refused", () => {
  assert.throws(() => decodeGrantEligibility(resealed("matching-one-cent-short", "outcome", (value) => { value.outcome = "met"; })), /do not agree/);
  assert.throws(() => decodeGrantEligibility(resealed("matching-missing", "outcome", (value) => { value.outcome = "unmet"; })), /do not agree/);
  assert.throws(() => decodeGrantEligibility(resealed("forecast-notice", "outcome", (value) => { value.outcome = "met"; })), /do not agree/);
  assert.throws(() => decodeGrantEligibility(resealed("all-met", "outcome", (value) => { value.profileRevision = "profile-v9"; })), /do not agree/);
  assert.throws(() => decodeGrantEligibility(resealed("all-met", "outcome", (value) => { value.conditions.pop(); })), /do not agree/);
  const tampered = structuredClone(raw);
  tampered.cases[1].outcome.json = tampered.cases[1].outcome.json.replaceAll("unmet", "met");
  assert.deepEqual(readGrantEligibility(tampered), { kind: "unavailable", message: "A recorded case does not match its digest." });
  assert.deepEqual(readGrantEligibility({}), { kind: "unavailable", message: "The recorded eligibility replay could not be read." });
});

test("the section has no control, says what it is not, and holds every unavailable function as text", () => {
  const source = readFileSync(new URL("../../components/m8/grant-eligibility-view.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /<(button|input|select|textarea|form|Form|Link|a)\b/);
  assert.match(source, /This is a reference replay, not a shortlist/);
  assert.match(source, /not an award and not permission to apply/);
  assert.match(source, /No chance of an award is worked out/);
  assert.match(source, /The sponsor&rsquo;s name plays no part/);
  assert.equal(ELIGIBILITY_UNAVAILABLE_ACTIONS.length, 5);
  assert.ok(ELIGIBILITY_UNAVAILABLE_ACTIONS.every((item) => item.reason.startsWith("Unavailable.")));
});

test("a reference sentence beside an answer it never goes with is refused", () => {
  // "Listed in the notice" with "unmet" keeps the overall answer consistent, so only the sentence check catches it.
  assert.throws(() => decodeGrantEligibility(resealed("applicant-type-outside", "outcome", (value) => {
    value.conditions.find((row) => row.noticeField === "applicantTypes").reason = "The profile value is listed in the notice.";
  })), /do not agree/);
  assert.throws(() => decodeGrantEligibility(resealed("matching-missing", "outcome", (value) => {
    value.conditions.find((row) => row.noticeField === "matchingBps").reason = "The stated matching amount meets the notice minimum.";
  })), /do not agree/);
});
