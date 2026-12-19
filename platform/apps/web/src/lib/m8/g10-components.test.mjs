// G10 (#96): the reference pages show the board's words and numbers, and the numbers agree with MDL-0007.
import assert from "node:assert/strict";
import test from "node:test";
import { buildG10Reference } from "../../../scripts/build-g10-reference.mjs";
import { G10_SCREENS } from "./g10-reference-data.ts";
import {
  CUSTOM_INPUTS, G10_ROUTES, SAMPLE_INPUTS, countLabel, errorSummaryHeading, filterRows, frameOf, heldActionMessage,
  isExampleOnly, parseInputs, recoveryForState, resultSentence, rowAction, runwayFigures, screenHref, selectState,
  sharedScale, validateInputs, valueOrDash, viewAnnouncement, wholeDollars,
} from "./g10-components.ts";

const MINUS = "\u2212";

test("the copied board data matches the published spec data", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(G10_SCREENS)), buildG10Reference());
  assert.equal(Object.keys(G10_SCREENS).length, 14);
  assert.deepEqual(Object.keys(G10_SCREENS).sort(), Object.keys(G10_ROUTES).sort());
});

test("every state link and card link points at a part and a state that exist", () => {
  for (const screen of Object.values(G10_SCREENS)) {
    for (const state of screen.states) {
      if (state.to) assert.ok(G10_ROUTES[state.to], `${screen.id}.${state.key} → ${state.to}`);
      if (state.to && state.toSt) assert.ok(G10_SCREENS[state.to].states.some((s) => s.key === state.toSt), `${screen.id}.${state.key} → ${state.to}.${state.toSt}`);
      if (state.next) assert.ok(screen.states.some((s) => s.key === state.next), `${screen.id}.${state.key} next ${state.next}`);
      assert.ok(state.to || state.next || ["invalid"].includes(state.key), `${screen.id}.${state.key} has a next step`);
    }
    for (const card of [...(screen.cards ?? []), ...screen.states.flatMap((s) => s.cards ?? [])]) {
      if (card.to) assert.ok(G10_ROUTES[card.to], `${screen.id} card ${card.title}`);
      if (card.to && card.st) assert.ok(G10_SCREENS[card.to].states.some((s) => s.key === card.st), `${screen.id} card ${card.title} → ${card.st}`);
    }
    for (const [, to] of screen.actions) assert.ok(G10_ROUTES[to], `${screen.id} action ${to}`);
  }
  assert.equal(screenHref("retry", "denied"), "/design-system/retry?state=denied");
  assert.equal(screenHref("nowhere"), "/design-system");
  assert.equal(screenHref("paths"), "/learn/keyboard-and-touch");
});

test("state selection falls back to the first state and reports an unknown key", () => {
  const screen = G10_SCREENS.outcome;
  assert.deepEqual(selectState(screen, undefined), { state: screen.states[0], known: true });
  assert.equal(selectState(screen, "stale").state.key, "stale");
  assert.deepEqual(selectState(screen, "bogus"), { state: screen.states[0], known: false });
});

test("a state scopes its own frame: gone hides tiles and table, not-calculated keeps dashes", () => {
  const screen = G10_SCREENS.outcome;
  const gone = frameOf(screen, selectState(screen, "gone").state);
  assert.equal(gone.kv, null);
  assert.equal(gone.rows, null);
  const notrun = frameOf(screen, selectState(screen, "notrun").state);
  assert.ok(notrun.kv.every(([, value]) => !/^0\b/.test(value)), "no fabricated zero");
  assert.ok(notrun.kv.some(([, value]) => value.startsWith("—")));
  const never = frameOf(screen, selectState(screen, "never").state);
  assert.equal(never.kv[0][1], "24+ months");
  assert.match(never.ctx, /RUN-2291/);
  const nodata = frameOf(G10_SCREENS.exact, selectState(G10_SCREENS.exact, "nodata").state);
  assert.equal(nodata.chart, null);
  assert.equal(nodata.kv, null);
});

test("MDL-0007 recalculates the board's runway, shortfall and closing figures", () => {
  const custom = runwayFigures(CUSTOM_INPUTS);
  assert.equal(custom.runway, 20);
  assert.deepEqual([custom.firstBelowZero.label, wholeDollars(custom.firstBelowZero.cash)], ["Sep 2028", `${MINUS}179,205`]);
  assert.equal(wholeDollars(custom.closing), `${MINUS}927,715`);
  const baseline = runwayFigures(SAMPLE_INPUTS);
  assert.equal(baseline.runway, null);
  assert.equal(baseline.runwayText, "24+ months");
  assert.equal(wholeDollars(baseline.closing, { plus: true }), "+1,196,313");
  const downside = runwayFigures({ ...SAMPLE_INPUTS, growth: 0.02 });
  assert.equal(downside.runway, 19);
  assert.equal(wholeDollars(downside.firstBelowZero.cash), `${MINUS}258,662`);
  assert.equal(wholeDollars(downside.closing), `${MINUS}1,446,713`);
  assert.equal(wholeDollars(Math.round(custom.closing) - Math.round(baseline.closing)), `${MINUS}2,124,028`);
  assert.equal(wholeDollars(Math.round(downside.closing) - Math.round(baseline.closing)), `${MINUS}2,643,026`);
  const edge = runwayFigures({ ...SAMPLE_INPUTS, openingCash: 100_000, growth: 0.2 });
  assert.equal(edge.runway, 0);
  assert.equal(wholeDollars(edge.periods[0].cash), `${MINUS}170,400`);
  assert.equal(wholeDollars(edge.closing, { plus: true }), "+40,176,571");
  assert.equal(wholeDollars(Math.round(edge.closing) - Math.round(baseline.closing), { plus: true }), "+38,980,258");
});

test("the chart series are the same month-end values MDL-0007 calculates for 2028", () => {
  const chart = G10_SCREENS.exact.chart;
  const runs = [CUSTOM_INPUTS, SAMPLE_INPUTS, { ...SAMPLE_INPUTS, growth: 0.02 }].map((inputs) => runwayFigures(inputs).periods.slice(12));
  chart.series.forEach((series, index) => {
    assert.deepEqual(series.values, runs[index].map((p) => Math.round(p.cash)), series.name);
  });
  assert.deepEqual(chart.labels, runs[0].map((p) => p.label));
  assert.equal(chart.labels[chart.mark], "Sep 2028");
  assert.deepEqual(sharedScale(chart.series), { min: -1_446_713, max: 2_323_394 });
  assert.equal(chart.series[0].values[8] - chart.series[0].values[7], -254_004);
  assert.equal(viewAnnouncement("table", chart), "Showing exact values table, 12 months, 3 runs.");
  const missing = G10_SCREENS.exact.states.find((s) => s.key === "missing").chart;
  assert.equal(missing.series[0].values[5], null);
  assert.deepEqual(sharedScale(missing.series), { min: -927_715, max: 1_900_334 });
  assert.deepEqual(sharedScale([]), { min: 0, max: 0 });
});

test("unknown values read as a dash with a reason, never as zero", () => {
  assert.equal(valueOrDash(null, "not calculated"), "— · not calculated");
  assert.equal(valueOrDash(Number.NaN, "unavailable"), "— · unavailable");
  assert.equal(valueOrDash(0, "unused"), "0");
  assert.equal(valueOrDash(-5, "unused"), `${MINUS}5`);
});

test("the form validates in form order with the range and an example, and parses commas and a true minus", () => {
  const fields = G10_SCREENS.errors.fields;
  const sample = Object.fromEntries(fields.map(([key, , , value]) => [key, value]));
  assert.deepEqual(validateInputs(fields, sample), []);
  assert.deepEqual(parseInputs(sample), CUSTOM_INPUTS);
  const margin = validateInputs(fields, { ...sample, margin: "110" });
  assert.deepEqual(margin.map((e) => e.key), ["margin"]);
  assert.equal(margin[0].message, "Enter a percentage from 0 to 100, for example 72");
  assert.equal(errorSummaryHeading(margin.length), "1 field needs attention");
  const several = validateInputs(fields, { ...sample, open: "-5", growth: "75", margin: "abc" });
  assert.deepEqual(several.map((e) => e.key), ["open", "growth", "margin"]);
  assert.equal(errorSummaryHeading(several.length), "3 fields need attention");
  assert.deepEqual(validateInputs(fields, { ...sample, open: "5400000", growth: `${MINUS}2.5` }), []);
  assert.equal(parseInputs({ ...sample, growth: `${MINUS}2.5` }).growth, -0.025);
  assert.equal(validateInputs(fields, { ...sample, open: "5,400,000.50" }).length, 1, "decimals are rejected");
  assert.match(resultSentence(runwayFigures(parseInputs(sample))), /runway 20 months; the first month below zero is September 2028 at −179,205/);
});

test("search matches every typed word against row text and task words; counts are singular-aware", () => {
  const rows = G10_SCREENS.index.rows;
  assert.equal(filterRows(rows, "").length, 13);
  assert.deepEqual(filterRows(rows, "retry").map((r) => r[0]), ["Retry with your work kept"]);
  assert.deepEqual(filterRows(rows, "provider").map((r) => rowAction(r).to), ["navigation", "sharing"]);
  assert.equal(filterRows(rows, "zzz nothing").length, 0);
  const runs = G10_SCREENS.rows.rows;
  assert.deepEqual(filterRows(runs, "baseline").map((r) => r[1]), ["RUN-2291"]);
  assert.equal(countLabel(1, "runs"), "1 run");
  assert.equal(countLabel(3, "runs"), "3 runs");
  assert.equal(countLabel(0, "components"), "0 components");
  assert.ok(runs.every((row) => rowAction(row).act === `Open ${row[0]}`), "each row action names its row");
});

test("retry states reuse the merged recovery wording; 403 offers no retry; 503 without a key checks first", () => {
  assert.equal(recoveryForState("unavailable").heading, "The service is unavailable");
  assert.equal(recoveryForState("unavailable").retry.waitSeconds, 10);
  assert.equal(recoveryForState("denied").retry, null);
  assert.equal(recoveryForState("denied").links[0].label, "Check current project access");
  assert.equal(recoveryForState("limited").retry.waitSeconds, 30);
  assert.equal(recoveryForState("unknown").retry.label, "Check whether it was recorded");
  assert.match(recoveryForState("unknown").outcome, /The outcome is unknown/);
  assert.equal(recoveryForState("offline").heading, "You are offline");
  assert.equal(recoveryForState("conflict").retry.label, "Load the latest version");
  assert.equal(recoveryForState("signin").heading, "Your session has ended");
  assert.equal(recoveryForState("recovered"), null);
});

test("example-only states are the ones that assume a service GeFi does not have", () => {
  assert.equal(isExampleOnly("sharing", "pending"), true);
  assert.equal(isExampleOnly("sharing", "compare"), false);
  assert.equal(isExampleOnly("retry", "recovered"), true);
  assert.equal(isExampleOnly("scope", "authorized"), true);
  assert.equal(isExampleOnly("outcome", "result"), false);
});

test("the held panel has every part, and its action only explains itself", () => {
  const gate = G10_SCREENS.held.gate;
  for (const part of ["title", "text", "owner", "needs", "until", "cta"]) assert.ok(gate[part], part);
  assert.equal(gate.options.length, 3);
  assert.equal(heldActionMessage(gate), "Request payout is not available: needs an owner decision. Nothing was sent.");
  for (const [, value] of G10_SCREENS.held.kv) assert.doesNotMatch(value, /^\$?0(\.00)?$/);
});

test("the checks ledger counts 1 checked, 6 partly checked and 8 not validated", () => {
  const statuses = G10_SCREENS.validation.rows.map((row) => row[1]);
  assert.equal(statuses.length, 15);
  assert.equal(statuses.filter((s) => s === "Checked").length, 1);
  assert.equal(statuses.filter((s) => s === "Partly checked").length, 6);
  assert.equal(statuses.filter((s) => /not validated/i.test(s)).length, 8);
  assert.equal(statuses.filter((s) => s.startsWith("NOT validated")).length, 2);
});
