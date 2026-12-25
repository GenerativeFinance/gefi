import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ZodError } from "zod";
import raw from "./grant-notice-observed.json" with { type: "json" };
import { DATE_UNCERTAINTY, NOTICE_STATES, NOTICE_UNAVAILABLE_ACTIONS, NOT_GIVEN, ageText, bpsText, dateLines, decodeGrantNotices, readGrantNotices, utcText } from "./grant-notice-view.ts";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const PLATFORM = new URL("../../../../../", import.meta.url);
/** Changes one recorded step and gives it a matching digest, so only the schema and agreement checks can refuse it. */
function resealed(id, part, change, group = "steps") {
  const copy = structuredClone(raw);
  const record = copy[group].find((item) => item.id === id)[part];
  const value = JSON.parse(record.json);
  change(value);
  record.json = JSON.stringify(value);
  record.sha256 = sha(record.json);
  return copy;
}
const view = decodeGrantNotices(raw);
const step = (id) => view.steps.find((item) => item.id === id);
const notice = (id) => view.notices.find((item) => item.noticeId === id);

test("the recorded code, fixtures and plan are the committed files", () => {
  for (const { path, sha256 } of [...raw.producers, ...raw.fixtures, raw.plan]) assert.equal(sha(readFileSync(new URL(path, PLATFORM))), sha256, path);
  assert.equal(raw.fixtures.length, 2);
});

test("the closing time keeps the notice's words, its zone and the UTC moment apart", () => {
  const first = notice("SYNTHETIC-US-001").revisions[0];
  assert.equal(first.closes.written, "2026-11-02T17:00:00 as written in the notice, zone America/New_York");
  assert.equal(first.closes.moment, "2 Nov 2026, 22:00 UTC");
  assert.equal(first.award, "USD 10,000.00 to USD 100,000.00");
  assert.equal(first.matching, "At least 25% of the budget");
});

test("fields the forecast does not give are said to be not given, never blank or zero", () => {
  const { latest, word } = notice("SYNTHETIC-EU-001");
  assert.equal(word, "Forecast");
  assert.deepEqual([latest.applicantTypes, latest.matching, latest.award, latest.opens.written], [NOT_GIVEN, NOT_GIVEN, NOT_GIVEN, NOT_GIVEN]);
  assert.equal(latest.opens.moment, "No moment: no date given");
  assert.equal(latest.closes.moment, DATE_UNCERTAINTY.date_only);
  assert.equal(latest.geography, "EEA");
  const text = JSON.stringify(notice("SYNTHETIC-EU-001"));
  assert.doesNotMatch(text, /null|undefined|""/);
});

test("the withdrawn notice still lists every earlier revision", () => {
  const withdrawn = notice("SYNTHETIC-US-001");
  assert.equal(withdrawn.word, "Withdrawn");
  assert.deepEqual(withdrawn.revisions.map((row) => row.revision), ["original", "correction-0", "amendment-1", "amendment-2", "amendment-3", "withdrawal"]);
  assert.deepEqual(withdrawn.revisions.map((row) => row.closes.known), [true, true, true, false, false, false]);
  assert.equal(withdrawn.revisions[2].closes.moment, "16 Nov 2026, 22:00 UTC");
  assert.match(withdrawn.revisions[3].closes.moment, /Time zone not given/);
  assert.match(withdrawn.revisions[4].closes.moment, /happens twice when the clocks go back/);
});

test("each step says what arrived, the result and what each notice then counted as", () => {
  assert.equal(view.steps.length, 11);
  const words = (id) => Object.fromEntries(step(id).notices.map((row) => [row.noticeId, row.word]));
  assert.equal(words("first-refresh-us")["SYNTHETIC-US-001"], "Open and checked");
  assert.equal(words("no-refresh-25-hours")["SYNTHETIC-US-001"], "Not checked recently");
  assert.equal(words("incomplete-refresh")["SYNTHETIC-US-001"], "Refresh incomplete");
  assert.equal(words("absent-from-refresh")["SYNTHETIC-EU-001"], "Forecast");
  assert.equal(words("clock-change-hour")["SYNTHETIC-US-001"], "Closing moment unknown");
  assert.equal(step("conflicting-revision").refused, true);
  assert.match(step("conflicting-revision").result, /^Refused whole: the same revision name arrived with different content\. Nothing changes\.$/);
  assert.equal(step("conflicting-revision").notices.every((row) => row.added === 0), true);
  assert.match(step("absent-from-refresh").arrived, /with no notice\.$/);
  assert.equal(view.maximumAge, "24 hours");
});

test("every state, uncertainty and held function has plain words", () => {
  for (const { word, text } of Object.values(NOTICE_STATES)) assert.ok(word.length > 3 && text.length > 20);
  assert.equal(Object.keys(NOTICE_STATES).length, 13);
  assert.equal(Object.keys(DATE_UNCERTAINTY).length, 8);
  assert.equal(view.dates.length, 9);
  assert.equal(view.dates.filter((row) => row.known).length, 1);
  assert.ok(NOTICE_UNAVAILABLE_ACTIONS.every((item) => item.reason.startsWith("Unavailable.")));
  assert.equal(utcText("2026-11-02T22:00:00Z"), "2 Nov 2026, 22:00 UTC");
  assert.equal(ageText(86400), "24 hours");
  assert.equal(ageText(3600), "1 hour");
  assert.equal(bpsText(2550), "25.5%");
  assert.throws(() => dateLines({ text: "2026-11-02", zone: null, instantUtc: null, uncertainty: null }), /do not agree/);
});

test("an unknown state, uncertainty or refusal code is refused", () => {
  assert.throws(() => decodeGrantNotices(resealed("first-refresh-us", "outcome", (value) => { value.notices[0].state = "probably_open"; })), ZodError);
  assert.throws(() => decodeGrantNotices(resealed("first-refresh-us", "outcome", (value) => { value.notices[0].revisions[0].closes.uncertainty = "roughly"; })), ZodError);
  assert.throws(() => decodeGrantNotices(resealed("conflicting-revision", "outcome", (value) => { value.code = "something_new"; })), ZodError);
  assert.throws(() => decodeGrantNotices(resealed("first-refresh-us", "outcome", (value) => { value.notices[0].revisions[0].extra = 1; })), ZodError);
});

test("a changed schema name, scope or fixture label is refused", () => {
  assert.throws(() => decodeGrantNotices({ ...raw, schema: "gefi.grant-notice-view.v2" }), ZodError);
  assert.throws(() => decodeGrantNotices({ ...raw, scope: "live" }), ZodError);
  assert.throws(() => decodeGrantNotices({ ...raw, fixtures: raw.fixtures.map((file) => ({ ...file, fixture: "issuer response" })) }), ZodError);
});

test("a digest mismatch is refused, and figures that disagree are refused", () => {
  const tampered = structuredClone(raw);
  tampered.steps[0].outcome.json = tampered.steps[0].outcome.json.replace("22:00:00Z", "23:00:00Z");
  assert.throws(() => decodeGrantNotices(tampered), /does not match its digest/);
  // A moment together with a reason for having none.
  assert.throws(() => decodeGrantNotices(resealed("first-refresh-us", "outcome", (value) => { value.notices[0].revisions[0].closes.uncertainty = "date_only"; })), /do not agree/);
  // "Open and checked" for a notice whose closing moment is unknown.
  assert.throws(() => decodeGrantNotices(resealed("zone-missing", "outcome", (value) => { value.notices[1].state = "current_open_notice"; })), /do not agree/);
  // A refused step that changed a history.
  assert.throws(() => decodeGrantNotices(resealed("conflicting-revision", "outcome", (value) => { value.notices[1].revisions.pop(); })), /do not agree/);
  // A withdrawn notice reported as something else.
  assert.throws(() => decodeGrantNotices(resealed("withdrawal", "outcome", (value) => { value.notices[1].state = "notice_stale"; })), /do not agree/);
});

test("an unreadable record gives one plain sentence and no notice", () => {
  assert.deepEqual(readGrantNotices({ ...raw, schema: "other" }), { kind: "unavailable", message: "The recorded notice replay could not be read." });
  const tampered = structuredClone(raw);
  tampered.dates[0].input.sha256 = "0".repeat(64);
  assert.deepEqual(readGrantNotices(tampered), { kind: "unavailable", message: "A recorded step does not match its digest." });
  assert.equal(readGrantNotices().kind, "ready");
});

test("the section has no control or link and carries its labels", () => {
  const source = readFileSync(new URL("../../components/m8/grant-notice-view.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /<(button|input|select|textarea|form|Form|Link|a)\b/);
  assert.match(source, /These are invented notices, not real calls/);
  assert.match(source, /No live source is connected/);
  assert.match(source, /The product has no decided freshness limit/);
  assert.match(source, /invented, so not a link/);
  assert.doesNotMatch(source, /certif|complian/i);
});
