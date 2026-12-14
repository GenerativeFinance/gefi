import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildMomentumExclusions, momentumExclusionSources } from "../../../scripts/build-momentum-exclusions.mjs";
import { explainMomentumAbsence } from "./momentum-exclusions.ts";

const data = JSON.parse(readFileSync(new URL("./momentum-exclusions.json", import.meta.url)));
const report = JSON.parse(readFileSync(new URL("../../../../../evaluation/results/gfm68-point-in-time-replay/final-attempt-2.json", import.meta.url)));
const explain = (origin, instrument, ranking = "combined", records = data.records) => explainMomentumAbsence(records, `attempt-2:${origin}`, instrument, ranking);

test("six exact retained origins and original failed/recovery outcomes survive the absence projection", () => {
  assert.deepEqual(buildMomentumExclusions(), data);
  assert.equal(data.failedOutcome, "failed"); assert.equal(data.recoveryOutcome, "passed");
  assert.deepEqual(data.records.map(row => row.originId), ["p1", "p2", "p3", "p4", "p5", "p6"]);
  for (const [index, record] of data.records.entries()) {
    const original = report.observations[index].screen;
    assert.equal(record.configurationSha256, original.configurationSha256);
    assert.deepEqual(record.rankings, original.rankings);
    assert.equal(record.pointer, `/observations/${index}/screen`);
    for (const [i, excluded] of record.excluded.entries()) {
      assert.equal(excluded.reason, original.excluded[i].reason);
      assert.equal(excluded.pointer, `/observations/${index}/screen/excluded/${i}`);
    }
  }
});

test("a future delisting date does not remove retained membership before the recorded effective date", () => {
  const before = explain("p4", "DELIST");
  assert.equal(before.status, "included"); assert.equal(before.configured.delistDate, "2026-10-05");
  assert.equal(before.record.asOfDate, "2026-10-01"); assert.equal(before.membership.combined, true);
  assert.deepEqual(before.explanations, []);
  const after = explain("p5", "DELIST");
  assert.equal(after.status, "recorded_exclusion"); assert.equal(after.record.asOfDate, "2026-11-01");
  assert.equal(after.membership.combined, false); assert.equal(after.components, null);
  assert.equal(after.explanations[0].reason, "delisted_by_as_of");
  assert.match(after.explanations[0].text, /not a return or settlement outcome/);
  assert.equal(after.strategyVerdict, "unassessed");
  assert.deepEqual(explain("p4", "DELIST"), before);
});

test("insufficient listing history is explained from the saved code and exact input dates only", () => {
  const view = explain("p1", "NEW");
  assert.equal(view.status, "recorded_exclusion");
  assert.equal(view.configured.listedFrom, "2026-06-20"); assert.equal(view.record.windowStart, "2026-05-02");
  assert.equal(view.explanations[0].reason, "insufficient_listing_history");
  assert.match(view.explanations[0].text, /does not measure the strategy's performance/);
  assert.equal(explain("p3", "NEW").status, "included");
});

test("missing combined coverage can coexist with price-only membership and an unknown root reason", () => {
  const view = explain("p1", "DELAY");
  assert.equal(view.status, "reason_unavailable"); assert.deepEqual(view.nativeCodes, []);
  assert.deepEqual(view.membership, { priceOnly: true, surpriseOnly: false, combined: false });
  assert.equal(view.components.priceMomentumRecorded, true); assert.equal(view.components.earningsSurpriseRecorded, false);
  assert.equal(view.components.surprisePercentileRecorded, false); assert.equal(view.components.combinedPercentileRecorded, false);
  assert.match(view.summary, /observations, not an explanation of their cause/);
  assert.deepEqual(view.explanations, []); assert.equal(view.strategyVerdict, "unassessed");
  assert.equal(explain("p1", "DELAY", "priceOnly").status, "included");
  assert.equal(explain("p2", "DELAY").status, "included");
});

test("an unknown instrument stays outside the recorded universe without an invented exclusion", () => {
  const view = explain("p5", "NOT_RECORDED");
  assert.equal(view.status, "reason_unavailable"); assert.equal(view.configured, null); assert.equal(view.components, null);
  assert.deepEqual(view.nativeCodes, []); assert.deepEqual(view.explanations, []);
  assert.deepEqual(view.membership, { priceOnly: false, surpriseOnly: false, combined: false });
  assert.match(view.summary, /does not state why it was not supplied/);
  assert.equal(view.strategyVerdict, "unassessed");
});

test("unmapped or prototype-like reason codes remain unknown instead of becoming a recognized exclusion", () => {
  for (const reason of ["future_vendor_rule", "__proto__", "constructor", "toString"]) {
    const records = structuredClone(data.records); const selected = records.find(row => row.originId === "p5");
    selected.excluded[0].reason = reason;
    const view = explain("p5", "DELIST", "combined", records);
    assert.equal(view.status, "reason_unavailable"); assert.equal(view.unknownCodes[0].reason, reason);
    assert.deepEqual(view.explanations, []);
  }
});

test("a component-specific exclusion cannot suppress an instrument present in another ranked list", () => {
  const records = structuredClone(data.records); const selected = records.find(row => row.originId === "p1");
  selected.excluded.push({ id: "DELAY", reason: "zero_dispersion", pointer: "/synthetic-consumer-control/not-an-archived-row" });
  const price = explain("p1", "DELAY", "priceOnly", records);
  assert.equal(price.status, "included"); assert.deepEqual(price.explanations, []);
  const surprise = explain("p1", "DELAY", "surpriseOnly", records);
  assert.equal(surprise.status, "recorded_exclusion"); assert.match(surprise.explanations[0].text, /No zero surprise is substituted/);
});

test("missing results, invalid ranking IDs and inconsistent universe identity refuse without fallback", () => {
  assert.equal(explainMomentumAbsence(data.records, "missing-result", "DELIST", "combined").status, "unavailable");
  assert.equal(explain("p5", "DELIST", "constructor").status, "unavailable");
  assert.equal(explain("p5", " ").status, "unavailable");
  const records = structuredClone(data.records); records[0].rankings.combined.push("UNKNOWN_INPUT");
  assert.equal(explain("p1", "UNKNOWN_INPUT", "combined", records).status, "unavailable");
});

test("changed or unavailable report bytes cannot silently publish different exclusion explanations", () => {
  assert.throws(() => buildMomentumExclusions(() => { throw new Error("source_unavailable"); }), /source_unavailable/);
  assert.throws(() => buildMomentumExclusions(() => Buffer.from("{}")), /source_changed:guarded/);
  const bytes = new Map(momentumExclusionSources.map(source => [source.path, readFileSync(new URL(`../../../../../${source.path}`, import.meta.url))]));
  assert.throws(() => buildMomentumExclusions(path => path.endsWith("final-attempt-2.json")
    ? Buffer.from(bytes.get(path).toString().replaceAll("delisted_by_as_of", "other_rule")) : bytes.get(path)), /source_changed:guarded/);
});

test("the projection contains no price/action/return arithmetic or evaluation metrics", () => {
  const forbidden = new Set(["prices", "corporateActions", "priceMomentum", "earningsSurprise", "forwardReturns", "terminal", "rankAgreement", "rankCorrelation", "drawdown", "loss", "return"]);
  const inspect = value => { if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) { assert.ok(!forbidden.has(key), key); inspect(item); } };
  inspect(data);
  for (const source of data.sources) assert.equal(source.url, `https://github.com/GenerativeFinance/gefi/blob/${source.revision}/platform/${source.path}`);
});
