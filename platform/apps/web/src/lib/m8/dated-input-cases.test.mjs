import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { datedInputView, DatedInputError } from "@gefi/schemas/domain/dated-input-view";
import observed from "./dated-input-observed.json" with { type: "json" };
import {
  chooseDatedInputCase, datedDay, datedInstant, EXCLUSION_WORDS, MISSING_WORDS, readDatedInputCases, REFUSAL_WORDS,
} from "./dated-input-cases.ts";

const sha = text => createHash("sha256").update(text).digest("hex");
const blob = value => { const json = JSON.stringify(value, null, 2) + "\n"; return { json, sha256: sha(json) }; };
/** The stored record with one case's request or outcome rewritten and its record digest made to match again. */
function altered(id, part, change) {
  const copy = structuredClone(observed);
  const item = copy.cases.find(row => row.id === id);
  const value = JSON.parse(item[part].json);
  change(value, item);
  item[part] = blob(value);
  return copy;
}
const UNAVAILABLE = { status: "unavailable", reason: "The recorded dated-input cases could not be verified, so none is shown." };

test("reads all ten recorded cases and puts every decision into words", () => {
  const read = readDatedInputCases();
  assert.equal(read.status, "available");
  const { cases, producers, vectors } = read.data;
  assert.equal(cases.length, 10);
  assert.deepEqual([cases.filter(item => item.kind === "view").length, cases.filter(item => item.kind === "refusal").length], [8, 2]);
  assert.deepEqual([vectors.vectorCount, vectors.refusalCount], [22, 17]);
  assert.deepEqual(producers.map(item => item.path), ["evaluation/dated_input_view.py"]);
  assert.equal(new Set(cases.map(item => item.id)).size, 10);
  for (const item of cases) {
    if (item.kind !== "view") continue;
    for (const row of item.rows) {
      assert.ok(row.decision.words, `${item.id} ${row.deliveryId}`);
      assert.equal(row.decision.used, row.decision.words === "Used.");
    }
    assert.equal(item.rows.filter(row => row.decision.used).length, item.selected.length);
  }
  const words = id => Object.fromEntries(cases.find(item => item.id === id).rows.map(row => [row.deliveryId, row.decision.words]));
  assert.deepEqual(words("published-late-for-an-earlier-period"), { d1: EXCLUSION_WORDS.published_after_cutoff });
  assert.deepEqual(words("published-in-time-but-held-here-late"), { d1: EXCLUSION_WORDS.retrieved_after_cutoff });
  assert.deepEqual(words("corrected-record-delivered-twice"), { d1: EXCLUSION_WORDS.superseded, d3: EXCLUSION_WORDS.duplicate_delivery, d2: "Used." });
  assert.deepEqual(words("retraction-arrives-before-its-target"), { d1: EXCLUSION_WORDS.retracted, d2: EXCLUSION_WORDS.retraction_notice });
  const holiday = cases.find(item => item.id === "holiday-is-not-a-late-delivery");
  assert.deepEqual(holiday.missing, [{ entityId: "acme", period: "2026-04-03", words: MISSING_WORDS.market_closed }]);
  assert.deepEqual(holiday.stale, []);
  const late = cases.find(item => item.id === "published-late-for-an-earlier-period");
  assert.deepEqual(late.stale, [{ entityId: "acme", latestPeriod: null }]);
  const refused = cases.find(item => item.id === "skipped-local-hour");
  assert.deepEqual([refused.code, refused.field, refused.words], ["OFFSET_ZONE_MISMATCH", "publishedAt", REFUSAL_WORDS.OFFSET_ZONE_MISMATCH]);
  assert.equal("viewSha256" in refused, false);
  assert.equal(refused.rows[0].decision, null);
});

test("keeps the earlier and the later view of the same deliveries apart, each with its own digest", () => {
  const { data } = readDatedInputCases();
  const [original, later] = [data.pair.original, data.pair.later].map(id => data.cases.find(item => item.id === id));
  assert.deepEqual(original.rows.map(row => row.deliveryId), later.rows.map(row => row.deliveryId));
  assert.deepEqual(original.selected.map(row => row.revisionId), ["r1"]);
  assert.deepEqual(later.selected.map(row => row.revisionId), ["r2"]);
  assert.notEqual(original.viewSha256, later.viewSha256);
  assert.equal(original.request.cutoff.at.utc, "31 Mar 2026, 00:00:00 UTC");
  assert.equal(later.request.cutoff.at.utc, "3 Apr 2026, 00:00:00 UTC");
});

test("the TypeScript library gives the recorded view digest, row digests and refusal code for every recorded request", async () => {
  // Python wrote the record; this is the second implementation run on the same recorded requests. No service route is involved.
  for (const item of observed.cases) {
    const request = JSON.parse(item.request.json);
    const outcome = JSON.parse(item.outcome.json);
    if (item.kind === "view") {
      assert.deepEqual(await datedInputView(request), outcome.view, item.id);
    } else {
      await assert.rejects(datedInputView(request), error => error instanceof DatedInputError && error.code === outcome.code, item.id);
    }
  }
});

test("shows nothing when a record is changed, even if its record digest is made to match", () => {
  const id = "corrected-record-delivered-twice";
  assert.equal(readDatedInputCases(structuredClone(observed)).status, "available");
  const changes = {
    "unknown key at the top": (() => ({ ...structuredClone(observed), reviewed: true }))(),
    "unknown key in a case": (() => { const copy = structuredClone(observed); copy.cases[0].note = "x"; return copy; })(),
    "record digest does not match the bytes": (() => { const copy = structuredClone(observed); copy.cases[0].outcome.sha256 = "0".repeat(64); return copy; })(),
    "request bytes edited without the digest": (() => { const copy = structuredClone(observed); copy.cases[0].request.json = copy.cases[0].request.json.replace('"10"', '"11"'); return copy; })(),
    "changed view digest": altered(id, "outcome", value => { value.view.viewSha256 = "0".repeat(64); }),
    "changed expected digest": (() => { const copy = structuredClone(observed); copy.cases.find(row => row.id === id).expected.viewSha256 = "0".repeat(64); return copy; })(),
    "missing reason": altered(id, "outcome", value => { delete value.view.excluded[0].reason; }),
    "unknown reason": altered(id, "outcome", value => { value.view.excluded[0].reason = "ignored"; }),
    "a reason swapped for another known one": altered(id, "outcome", value => { value.view.excluded[0].reason = "retracted"; }),
    "a delivery with neither a reason nor a selected row": altered(id, "outcome", value => { value.view.excluded.pop(); }),
    "a request row changed after selection": altered(id, "request", value => { value.rows.find(row => row.deliveryId === "d2").value = "13"; }),
    "an unknown key in a request row": altered(id, "request", value => { value.rows[0].note = "x"; }),
    "a refusal code the page has no words for": altered("skipped-local-hour", "outcome", value => { value.code = "INVALID_VALUE"; }),
    "a refusal code that differs from the expected one": altered("skipped-local-hour", "outcome", value => { value.code = "REVISION_CONFLICT"; }),
    "the paired case reads different deliveries": altered("later-view-of-the-same-tape-takes-the-correction", "request", value => { value.rows.pop(); }),
    "a case listed twice": (() => { const copy = structuredClone(observed); copy.cases.push(structuredClone(copy.cases[0])); return copy; })(),
    "no producer": { ...structuredClone(observed), producers: [] },
    "another schema": { ...structuredClone(observed), schema: "gefi.dated-input-cases-view.v2" },
    "a scope that is not the synthetic reference": { ...structuredClone(observed), scope: "production" },
    "not an object": null,
  };
  for (const [name, source] of Object.entries(changes)) assert.deepEqual(readDatedInputCases(source), UNAVAILABLE, name);
});

test("chooses a case by its id and falls back to the first for an unknown or missing one", () => {
  const { data } = readDatedInputCases();
  assert.equal(chooseDatedInputCase(data, "holiday-is-not-a-late-delivery").id, "holiday-is-not-a-late-delivery");
  assert.equal(chooseDatedInputCase(data, "no-such-case").id, data.cases[0].id);
  assert.equal(chooseDatedInputCase(data, undefined).id, data.cases[0].id);
});

test("prints a moment in UTC with the source's own clock beside it, and never guesses one", () => {
  assert.deepEqual(datedInstant("2026-03-27T18:00:00+01:00"), { utc: "27 Mar 2026, 17:00:00 UTC", iso: "2026-03-27T17:00:00Z", written: "27 Mar 2026, 18:00:00 (UTC+01:00)" });
  assert.deepEqual(datedInstant("2026-03-31T00:00:00Z"), { utc: "31 Mar 2026, 00:00:00 UTC", iso: "2026-03-31T00:00:00Z", written: null });
  // Either side of the spring clock change in Paris: one second apart, shown in instant order.
  assert.equal(datedInstant("2026-03-29T01:59:59+01:00").utc, "29 Mar 2026, 00:59:59 UTC");
  assert.equal(datedInstant("2026-03-29T03:00:00+02:00").utc, "29 Mar 2026, 01:00:00 UTC");
  for (const text of ["2026-03-27T18:00:00", "2026-03-27", "27 March 2026", "2026-13-40T00:00:00Z", ""]) assert.equal(datedInstant(text), null, text);
  assert.equal(datedDay("2026-04-03"), "3 Apr 2026");
});
