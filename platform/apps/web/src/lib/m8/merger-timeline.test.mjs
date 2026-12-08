import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildMergerTimeline, SOURCES } from "../../../scripts/build-merger-timeline.mjs";
import { readMergerTimeline, mergerAsOf, mergerSource, exactReading } from "./merger-timeline.ts";

const committed = JSON.parse(readFileSync(new URL("./merger-timeline-evidence.json", import.meta.url)));
const read = await readMergerTimeline(committed);
assert.equal(read.state, "available");
const archive = read.archive;
const at = (id, date) => { const v = mergerAsOf(archive, id, date); assert.equal(v.state, "available"); return v; };

test("#823 extract reproduces the exact pinned archive without a producer or scoring run", () => {
  assert.deepEqual(buildMergerTimeline(), committed);
  assert.equal(archive.producer.version, "merger-arbitrage-spread-1.0.0");
  assert.equal(archive.sources.protocol.sha256, SOURCES.protocol.sha256);
  assert.equal(archive.sources.report.sha256, SOURCES.report.sha256);
  assert.deepEqual([archive.deals.length, archive.deals.filter((d) => d.retained).length, archive.brier.cases.length,
    archive.deals.filter((d) => d.unscoredReason).length], [7, 6, 5, 2]);
});
test("missing source and mismatched source bytes refuse extraction", () => {
  assert.throws(() => buildMergerTimeline(() => { throw new Error("ENOENT"); }), /ENOENT/);
  assert.throws(() => buildMergerTimeline(() => Buffer.from("{}")), /merger_source_mismatch:protocol/);
});
test("reader refuses missing, mismatched framework/version, source and result payloads", async () => {
  for (const bad of [null, {}, { ...committed, payload: undefined }, { ...committed, payloadSha256: "0".repeat(64) }])
    assert.equal((await readMergerTimeline(bad)).state, "unavailable");
  for (const change of [
    (v) => { v.payload.producer.version = "merger-arbitrage-spread-2.0.0"; },
    (v) => { v.payload.studyId = "different-study"; },
    (v) => { v.payload.sources.report.sha256 = "0".repeat(64); },
    (v) => { v.payload.deals[0].retained.consideration.numerator = "0"; },
    (v) => { v.payload.brier.cases = []; },
    (v) => { delete v.payload.deals[0].terms[0].publishedDate; },
  ]) {
    const v = structuredClone(committed); change(v);
    assert.equal((await readMergerTimeline(v)).state, "unavailable");
  }
});
test("announcement effective date does not reveal an unpublished case or future signal", () => {
  const early = at("pre-public-announcement", "2027-05-02");
  assert.equal(early.lifecycle, "not_announced");
  assert.equal(early.activeTerms, null);
  assert.equal(early.terminal, null);
  assert.equal(early.result, null);
  assert.equal(early.resultState, "no_public_announcement");
  assert.ok(!JSON.stringify(early).includes("2027-05-05"));
  const publicCase = at("pre-public-announcement", "2027-05-05");
  assert.equal(publicCase.lifecycle, "announced");
  assert.deepEqual([publicCase.activeTerms.effectiveDate, publicCase.activeTerms.publishedDate], ["2027-05-01", "2027-05-05"]);
  assert.equal(publicCase.result, null); // Viewing later cannot invent a missing original run.
});
test("repricing is visible on first publication, never on its earlier effective date", () => {
  for (const day of ["2027-06-01", "2027-06-05", "2027-06-09"]) {
    const v = at("repriced-withdrawn", day);
    assert.equal(v.activeTerms.id, "v1");
    assert.equal(v.terms.length, 1);
    assert.ok(!JSON.stringify(v).includes('"cashPerShare":"14"'));
  }
  const v = at("repriced-withdrawn", "2027-06-10");
  assert.equal(v.lifecycle, "repriced");
  assert.deepEqual([v.activeTerms.id, v.activeTerms.cashPerShare, v.activeTerms.effectiveDate, v.activeTerms.publishedDate], ["v2", "14", "2027-06-01", "2027-06-10"]);
  assert.equal(v.terms.length, 2);
  assert.equal(v.events.find((e) => e.title === "Terms revision v2").sourcePointer, "/deals/4/terms/1");
});
test("recorded repriced signal and identity stay unchanged after amendments and withdrawal", () => {
  const original = at("repriced-withdrawn", "2027-06-05");
  for (const day of ["2027-06-10", "2027-08-01"]) {
    const v = at("repriced-withdrawn", day);
    assert.deepEqual(v.result, original.result);
    assert.equal(v.result.activeTermsId, "v1");
    assert.equal(exactReading(v.result.consideration), "50");
    assert.equal(v.retainedTermsChanged, true);
  }
});
test("already repriced completed case uses the native v2 signal, not the old terms", () => {
  const v = at("repriced-completed", "2027-05-10");
  assert.equal(v.activeTerms.id, "v2");
  assert.equal(v.result.activeTermsId, "v2");
  assert.equal(exactReading(v.result.consideration), "46");
  assert.equal(v.retainedTermsChanged, false);
});
test("delay retains the initial schedule and the first publication of the extension", () => {
  const before = at("delayed-completed", "2027-03-17");
  assert.equal(before.schedule.expectedCloseDate, "2027-05-15");
  const after = at("delayed-completed", "2027-03-18");
  assert.equal(after.lifecycle, "delayed");
  assert.deepEqual([after.schedule.expectedCloseDate, after.schedule.outsideDate], ["2027-07-10", "2027-08-31"]);
  assert.equal(after.events.find((e) => e.title === "Deadline extension").publishedDate, "2027-03-18");
  assert.ok(after.events.some((e) => e.title === "Initial schedule"));
});
test("withdrawal is hidden until public, even after its effective date", () => {
  assert.equal(at("withdrawn", "2027-03-30").terminal, null);
  const v = at("withdrawn", "2027-04-01");
  assert.equal(v.lifecycle, "withdrawn");
  assert.deepEqual([v.terminal.effectiveDate, v.terminal.publishedDate, v.terminal.settledValuePerShare], ["2027-03-30", "2027-04-01", "36"]);
});
test("unresolved settlement stays unavailable, distinct from conditional consideration", () => {
  for (const day of ["2027-06-25", archive.labelCutoff, "2027-09-30"]) {
    const v = at("delayed-unresolved", day);
    assert.equal(v.considerationState, "unresolved");
    assert.equal(v.terminal, null);
    assert.equal(exactReading(v.result.consideration), "47");
    assert.ok(!JSON.stringify(v).includes('"settledValuePerShare":"48"'));
  }
  const later = at("delayed-unresolved", "2027-10-01");
  assert.equal(later.terminal.settledValuePerShare, "48");
  // Later readback must not change the originally unscored population.
  assert.equal(archive.deals.find((d) => d.id === "delayed-unresolved").unscoredReason, "terminal_label_after_evaluation_cutoff");
  assert.equal(archive.brier.resolvedScored, 5);
});
test("recorded signal values do not appear before their original cutoff", () => {
  const early = at("completed", "2027-01-31");
  assert.equal(early.resultState, "signal_cutoff_after_view_date");
  assert.equal(early.result, null);
  assert.equal(early.market, null);
  assert.ok(at("completed", "2027-02-01").result);
});
test("exact scoring rows and earlier-label membership survive serialization unchanged", () => {
  const raw = JSON.parse(readFileSync(new URL("../../../../../evaluation/results/gfm61-merger-availability-v1.json", import.meta.url)));
  assert.deepEqual(archive.brier, raw.brier);
  assert.deepEqual(JSON.parse(JSON.stringify(archive.brier)), raw.brier);
  assert.equal(exactReading(archive.brier.suppliedForecastBrier.exact), "219/1000");
  assert.equal(exactReading(archive.brier.walkForwardBrier.exact), "2/9");
  assert.equal(exactReading(archive.brier.fixedBaselineBrier.exact), "1/4");
  assert.deepEqual(archive.brier.cases.find((r) => r.dealId === "withdrawn").eligibleHistoryDealIds, []);
});
test("all event dates, revision identities and JSON pointers are stable and bounded by the view date", () => {
  for (const d of archive.deals) for (const day of ["2027-01-01", d.cutoff, "2027-12-31"]) {
    const v = at(d.id, day);
    assert.ok(v.events.every((e) => e.publishedDate <= day));
    assert.equal(new Set(v.events.map((e) => e.id)).size, v.events.length);
    assert.deepEqual(mergerAsOf(archive, d.id, day), JSON.parse(JSON.stringify(v)));
  }
});
test("missing cases and invalid dates recover without mutating the frozen archive", () => {
  const before = JSON.stringify(archive);
  for (const day of ["", "2027-02-30", "nonsense", "2027-01-01T00:00:00Z"]) assert.equal(mergerAsOf(archive, "completed", day).state, "unavailable");
  assert.equal(mergerAsOf(archive, "missing", "2027-01-01").state, "unavailable");
  assert.equal(at("completed", "2027-02-01").lifecycle, "announced");
  assert.equal(JSON.stringify(archive), before);
  assert.ok(Object.isFrozen(archive.deals[0].terms[0]));
  assert.throws(() => { archive.deals[0].terms[0].cashPerShare = "0"; }, TypeError);
});
test("source links pin the exact #823 head in the authorized repository", () => {
  for (const kind of ["protocol", "report"]) assert.equal(mergerSource(archive, kind),
    `https://github.com/GenerativeFinance/gefi/blob/b80cdbbf3195b02f6cd059d795f1562417a49735/${archive.sources[kind].path}`);
});
