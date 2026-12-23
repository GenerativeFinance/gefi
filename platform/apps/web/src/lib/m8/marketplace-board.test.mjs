import assert from "node:assert/strict";
import test from "node:test";
import {
  CLEARED_PREFERENCES, EMPTY_REQUEST, PERIOD_AFTER_AS_OF, PERIOD_ERROR, activeRules, coverage, dayText, daysBetween, daysLeft,
  developerBySlug, developers, entitlementSplit, illustration, isoFromDayText, lastUseInPeriod, money2, percent1, periodUsage, profileVersions, reconciliation,
  requestRefusal, searchDevelopers, statementCsv, statementKind, suggest, suggestionReasons, usableDays, validatePeriod,
  validatePreferences, validateRequest,
} from "./marketplace-board.ts";
import { licenceAct, startLicence } from "./demo-licence.ts";
import { G07_NAV, demoState, g07Href, g07Screen, stateOf } from "./g07-board.ts";

const RUNWAY = { name: "Runway planning", task: "Cash forecasting", domain: "Company finance", runtime: "Any runtime", project: "Yes" };
const FULL = { from: "2026-12-02", to: "2026-12-10" };

test("G07-S04: three developers own the six descriptors, ordered by family name, nothing ranked", () => {
  const list = developers();
  assert.deepEqual(list.map((d) => d.name), ["Kenji Mori", "Priya Nair", "Ana Ribeiro"]);
  assert.deepEqual(list.map((d) => d.models.length), [1, 2, 3]);
  assert.equal(list.reduce((sum, d) => sum + d.models.length, 0), 6);
  assert.equal(list.reduce((sum, d) => sum + d.evaluated.length, 0), 3);
  assert.equal(list.reduce((sum, d) => sum + d.runnable.length, 0), 1);
  const ana = list.find((d) => d.name === "Ana Ribeiro");
  assert.deepEqual(ana.projects, ["PRJ-011", "PRJ-014"]);
  assert.deepEqual(ana.tasks, ["Cash forecasting", "Loan scheduling", "Result explanation"]);
  assert.equal(developerBySlug("kenji-mori").name, "Kenji Mori");
  assert.equal(developerBySlug("kenji-morris"), null);
});

test("G07-S04 acceptance: classifier finds Kenji only; credit finds Ana (PRJ-011) and Kenji; esg finds nobody", () => {
  assert.deepEqual(searchDevelopers("classifier").map((d) => d.name), ["Kenji Mori"]);
  assert.deepEqual(searchDevelopers("credit").map((d) => d.name).sort(), ["Ana Ribeiro", "Kenji Mori"]);
  assert.deepEqual(searchDevelopers("esg"), []);
  assert.equal(searchDevelopers("  ").length, 3);
  assert.deepEqual(searchDevelopers("MDL-0015").map((d) => d.name), ["Priya Nair"]);
});

test("G07-S05: three versions, two with their own evaluation, two reviewed, newest first", () => {
  const rows = profileVersions();
  assert.deepEqual(rows.map((r) => r.version.version), ["0.6", "0.5", "0.4"]);
  assert.deepEqual(rows.map((r) => r.listing), ["Not publishable", "Listed version", "Earlier version"]);
  assert.equal(rows.filter((r) => r.ownEvaluation).length, 2);
  assert.equal(rows.filter((r) => r.reviewed).length, 2);
});

test("G07-S06: preference name and option validation", () => {
  assert.deepEqual(validatePreferences(RUNWAY), []);
  assert.deepEqual(validatePreferences(CLEARED_PREFERENCES).map((e) => e.field), ["pname"]);
  assert.deepEqual(validatePreferences({ ...RUNWAY, name: "-Runway" }).map((e) => e.field), ["pname"]);
  assert.deepEqual(validatePreferences({ ...RUNWAY, name: "R" }).map((e) => e.field), ["pname"]);
  assert.deepEqual(validatePreferences({ ...RUNWAY, name: "x".repeat(41) }).map((e) => e.field), ["pname"]);
  assert.deepEqual(validatePreferences({ ...RUNWAY, task: "Trading" }).map((e) => e.field), ["ptask"]);
  assert.equal(activeRules(CLEARED_PREFERENCES).length, 0);
  assert.deepEqual(activeRules(RUNWAY), ["R1", "R2", "R3"]);
});

test("G07-S07 acceptance: matched rules 3, 2, 2, 1, 0, 0 (total 8), 4 of 6 suggested, ties by ID", () => {
  const s = suggest(RUNWAY);
  assert.deepEqual(s.rows.map((r) => [r.record.id, r.matched]), [
    ["MDL-0007", 3], ["MDL-0009", 2], ["MDL-0018", 2], ["MDL-0015", 1], ["MDL-0010", 0], ["MDL-0012", 0],
  ]);
  assert.equal(s.totalMatched, 8);
  assert.deepEqual(s.columnSums, { R1: 1, R2: 4, R3: 3 });
  assert.equal(s.suggested.length, 4);
  assert.equal(suggestionReasons(s.rows[0]).why, "Task is Cash forecasting · business area is Company finance · belongs to PRJ-014");
  assert.equal(suggestionReasons(s.rows[1]).missed, "Task is Valuation, not Cash forecasting");
});

test("G07-S07 nomatch: runtime filter leaves MDL-0007, which matches neither rule; cleared preferences suggest nothing", () => {
  const s = suggest({ name: "Credit", task: "Credit risk scoring", domain: "Lending", runtime: "Only models that can run here", project: "No" });
  assert.equal(s.rulesActive, 2);
  assert.deepEqual(s.leftByRuntime.map((m) => m.id), ["MDL-0007"]);
  assert.equal(s.suggested.length, 0);
  assert.equal(suggest(CLEARED_PREFERENCES).suggested.length, 0);
});

test("G07-S08: request validation, the ENT-DEMO-0012 refusal, nothing kept when invalid", () => {
  const valid = { use: "Internal research", project: "PRJ-014 Atlas Runway Plan", days: "14", note: "Runway planning for the December board pack." };
  assert.deepEqual(validateRequest(valid), []);
  assert.deepEqual(validateRequest(EMPTY_REQUEST).map((e) => e.field), ["ruse", "rproj", "rdays", "rnote"]);
  assert.deepEqual(validateRequest({ ...valid, days: "15" }).map((e) => e.field), ["rdays"]);
  assert.deepEqual(validateRequest({ ...valid, days: "0" }).map((e) => e.field), ["rdays"]);
  assert.deepEqual(validateRequest({ ...valid, note: "a         b" }).map((e) => e.field), ["rnote"]);
  assert.deepEqual(validateRequest({ ...valid, note: "x".repeat(281) }).map((e) => e.field), ["rnote"]);
  assert.equal(requestRefusal("MDL-0007"), null);
  assert.equal(requestRefusal("MDL-0012"),
    "This workspace already used a demo entitlement for MDL-0012 (ENT-DEMO-0012, ended 30 Nov 2026). A new trial is not offered; ask the publisher about terms.");
});

test("G07-S09: split of the six, days left and usable days", () => {
  assert.deepEqual(entitlementSplit({}), { inForce: 0, paused: 0, expired: 1, none: 5 });
  const trial = licenceAct(startLicence("MDL-0007"), "start_trial").licence;
  assert.deepEqual(entitlementSplit({ "MDL-0007": trial }), { inForce: 1, paused: 0, expired: 1, none: 4 });
  const paused = licenceAct(trial, "pause").licence;
  assert.deepEqual(entitlementSplit({ "MDL-0007": paused }), { inForce: 0, paused: 1, expired: 1, none: 4 });
  const ended = licenceAct(trial, "reach_end").licence;
  assert.deepEqual(entitlementSplit({ "MDL-0007": ended }), { inForce: 0, paused: 0, expired: 2, none: 4 });
  assert.equal(trial.end, "2026-12-21");
  assert.equal(daysLeft("2026-12-21"), 14);
  assert.equal(daysLeft("2026-12-21", "2026-12-10"), 11);
  assert.equal(daysLeft("2026-11-30"), 0);
  assert.equal(daysBetween("2026-11-30", "2026-12-07"), 7);
  assert.equal(usableDays("2026-12-07", "2026-12-21", [{ from: "2026-12-10", to: "2026-12-12" }]), 12);
});

test("G07-S10: 20 permitted uses (14 + 6 + 0), real zeros, missing day gives at least 17", () => {
  const full = periodUsage(FULL);
  assert.equal(full.total, 20);
  assert.deepEqual(full.byGrant, { "GRT-0044": 14, "GRT-0045": 6, "GRT-0046": 0 });
  assert.deepEqual(full.days.map((d) => d.total), [3, 4, 2, 0, 0, 3, 2, 3, 3]);
  assert.equal(full.refused.length, 2);
  assert.equal(full.grantsUsed, 2);
  assert.equal(percent1(full.grantsUsed, 3), "66.7%");
  assert.deepEqual(["GRT-0044", "GRT-0045", "GRT-0046"].map((id) => percent1(full.byGrant[id], full.total)), ["70.0%", "30.0%", "0.0%"]);
  const zero = periodUsage({ from: "2026-12-05", to: "2026-12-06" });
  assert.equal(zero.total, 0);
  assert.equal(zero.atLeast, false);
  assert.deepEqual(zero.refused.map((r) => r.id), ["REQ-0051"]);
  const missing = periodUsage(FULL, ["2026-12-07"]);
  assert.equal(missing.total, 17);
  assert.equal(missing.atLeast, true);
  assert.equal(missing.days.find((d) => d.day === "2026-12-07").total, null);
  assert.equal(periodUsage({ from: "2026-12-02", to: "2026-12-09" }).total, 17);
  assert.equal(percent1(5, 0), "Unavailable");
});

test("G07-S10: period validation and coverage", () => {
  assert.equal(validatePeriod(FULL), null);
  assert.equal(validatePeriod({ from: "2026-12-01", to: "2026-12-05" }), PERIOD_ERROR);
  assert.equal(validatePeriod({ from: "2026-12-06", to: "2026-12-05" }), PERIOD_ERROR);
  assert.equal(validatePeriod({ from: "2026-12-02", to: "2026-12-11" }), PERIOD_AFTER_AS_OF);
  assert.equal(validatePeriod({ from: "2026-02-30", to: "2026-12-05" }), PERIOD_ERROR);
  assert.deepEqual(coverage(), { months: 6, present: 6, missing: 0, share: "100.0%", invoices: 1284 });
  assert.deepEqual(coverage("2025-12", "2026-11"), { months: 12, present: 6, missing: 6, share: "50.0%", invoices: 1284 });
});

test("G07-S11: illustration adds up, GRT-0046 is a real 0.00, reconciliation difference 0", () => {
  const ill = illustration(periodUsage(FULL));
  assert.deepEqual(ill.lines.map((l) => [money2(l.gross), money2(l.fee), money2(l.net)]), [["7.00", "1.40", "5.60"], ["3.00", "0.60", "2.40"], ["0.00", "0.00", "0.00"]]);
  assert.deepEqual([ill.total.gross, ill.total.fee, ill.total.net, ill.total.paid, ill.total.outstanding].map(money2), ["10.00", "2.00", "8.00", "0.00", "8.00"]);
  assert.equal(money2(-140), "−1.40");
  assert.equal(money2(123456), "1,234.56");
  const rec = reconciliation(periodUsage(FULL));
  assert.deepEqual(rec, { events: 22, refused: 2, permitted: 20, lines: [14, 6, 0], statement: 20, difference: 0, complete: true });
  assert.equal(statementKind({ from: "2026-11-01", to: "2026-11-30" }), "none");
  assert.equal(statementKind(FULL), "open");
  assert.equal(statementKind(FULL, ["2026-12-07"]), "incomplete");
  const csv = statementCsv(FULL, periodUsage(FULL));
  assert.match(csv.name, /2026-12-02-to-2026-12-10-usage-only-not-final-demo\.csv$/);
  assert.doesNotMatch(csv.body, /0\.00|paid,|charged|refunded/i);
});

test("G07-S10: last use is taken inside the chosen period, never from a later day", () => {
  assert.equal(lastUseInPeriod("GRT-0044", FULL), "10 Dec 2026 13:40");
  assert.equal(lastUseInPeriod("GRT-0045", FULL), "10 Dec 2026 11:05");
  assert.equal(lastUseInPeriod("GRT-0046", FULL), null);
  assert.equal(lastUseInPeriod("GRT-0044", { from: "2026-12-02", to: "2026-12-04" }), "4 Dec 2026 · time not in the demo fixture");
  assert.equal(lastUseInPeriod("GRT-0045", { from: "2026-12-02", to: "2026-12-04" }), "3 Dec 2026 · time not in the demo fixture");
  assert.equal(lastUseInPeriod("GRT-0044", { from: "2026-12-05", to: "2026-12-06" }), null);
  assert.equal(lastUseInPeriod("GRT-0044", { from: "2026-12-07", to: "2026-12-07" }, ["2026-12-07"]), null);
  assert.equal(isoFromDayText("10 Dec 2026 13:40"), "2026-12-10");
  assert.equal(isoFromDayText("5 Dec 2026 09:12"), "2026-12-05");
  assert.equal(isoFromDayText("Total"), null);
});

test("date text prints one format", () => {
  assert.equal(dayText("2026-12-21"), "21 Dec 2026");
});

test("board data: every spec state exists, hrefs resolve, held screens have a gate, no data-sharing method is named", () => {
  const counts = { market: 7, detail: 11, compare: 6, developers: 7, profile: 8, prefs: 7, foryou: 7, request: 9, entitlements: 12, adoption: 12, statement: 9, licensing: 3, feeds: 3, billing: 4 };
  for (const [key, count] of Object.entries(counts)) assert.equal(g07Screen(key).states.length, count, key);
  for (const key of ["licensing", "feeds", "billing"]) assert.ok(g07Screen(key).gate?.cta, key);
  assert.equal(G07_NAV.length, 10);
  assert.equal(g07Href("detail", "expired"), "/marketplace?model=MDL-0012#marketplace-selection");
  assert.equal(g07Href("detail", "requested"), "/marketplace?model=MDL-0007&detail=requested#marketplace-selection");
  assert.equal(g07Href("compare", "expiredgrant"), "/marketplace/compare?model=MDL-0012&first=0.4&second=0.5");
  assert.equal(g07Href("entitlements", "requested"), "/marketplace/entitlements?state=requested");
  assert.equal(g07Href("foryou", "failed"), "/marketplace?view=for-you&state=failed");
  const dev = g07Screen("developers");
  assert.equal(demoState(dev, "list", ["list", "nomatch"]), null);
  assert.equal(demoState(dev, "denied", ["list", "nomatch"]).title, "This directory is for members of Northwind Analytics (demo)");
  assert.equal(demoState(dev, "nonsense", []), null);
  assert.throws(() => stateOf(dev, "nonsense"));
  for (const key of Object.keys(counts)) assert.doesNotMatch(JSON.stringify(g07Screen(key)), /FZKML|federat/i, key);
});
