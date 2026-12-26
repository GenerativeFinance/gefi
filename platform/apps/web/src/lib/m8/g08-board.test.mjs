import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  acknowledgedShare, chartDescription, deliveryTotals, fieldDefaults, fieldErrors, filterRows, firstError, formatSigned, fractionPercent,
  isLocalState, needsService, publishedDifference, resultCount, rowId, ruleDates, scheduleRuns, screenHref, selectState, SCREEN_KEYS, unroundedDifference,
} from "./g08-board.ts";

const { screens } = JSON.parse(readFileSync(new URL("./g08-board.json", import.meta.url), "utf8"));
const kv = (pairs, label) => pairs.find(([k]) => k === label)?.[1];

test("every board screen is present and each state has a title, message and a known target", () => {
  assert.deepEqual(Object.keys(screens).sort(), [...SCREEN_KEYS].sort());
  const counts = Object.fromEntries(SCREEN_KEYS.map(k => [k, screens[k].states.length]));
  assert.deepEqual(counts, { reports: 7, builder: 15, saved: 12, detail: 7, templates: 8, audience: 8, schedule: 10, delivery: 12, revoke: 7, collab: 7, invites: 14, assign: 14, discuss: 11, reentry: 11 });
  for (const key of SCREEN_KEYS) for (const state of screens[key].states) {
    assert.ok(state.title && state.text, `${key}.${state.key}`);
    if (state.to) assert.ok(SCREEN_KEYS.includes(state.to), `${key}.${state.key} → ${state.to}`);
    if (state.next) assert.ok(screens[key].states.some(s => s.key === state.next), `${key}.${state.key} next ${state.next}`);
    if (state.toSt) assert.ok(screens[state.to].states.some(s => s.key === state.toSt), `${key}.${state.key} → ${state.to}.${state.toSt}`);
  }
});

test("state selection falls back to the first state and links follow the board's targets", () => {
  assert.equal(selectState(screens.saved, "stale").key, "stale");
  assert.equal(selectState(screens.saved, "nope").key, "loaded");
  assert.equal(selectState(screens.saved, undefined).key, "loaded");
  assert.equal(screenHref("detail", "superseded"), "/reports/saved/RPT-0021?version=1&state=superseded");
  assert.equal(screenHref("detail"), "/reports/saved/RPT-0021?version=2");
  assert.equal(screenHref("revoke", "already"), "/reports/saved/RPT-0021/deliveries/DLV-0102/revoke");
  assert.equal(screenHref("builder", "blocked"), "/reports?build=blocked#build-states");
  // With no state named, a link opens the working page: the real form, or the top of Reports. Not a design board.
  assert.equal(screenHref("builder"), "/reports#report-builder");
  assert.equal(screenHref("reports"), "/reports");
  assert.equal(screenHref("reports", "noproject"), "/reports?state=noproject#reports-board");
  assert.equal(screenHref("collab"), "/collaboration#project-board");
  assert.equal(screenHref("reentry", "membershipended"), "/collaboration/return?from=MSG-0204&state=membershipended");
});

test("saved-report tiles add up and only Ready, superseded and status rows carry an action", () => {
  const rows = screens.saved.rows;
  const states = rows.map(r => r[4]);
  const count = (re) => states.filter(s => re.test(s)).length;
  assert.equal(count(/^Ready/), Number(kv(screens.saved.kv, "Ready")));
  assert.equal(count(/^Generating/), 1);
  assert.equal(rows.length, Number(kv(screens.saved.kv, "Total")));
  const generating = rows.find(r => r[4] === "Generating");
  assert.equal(generating[6], "Not downloadable yet");
  assert.equal(rowId(rows[0]), "RPT-0021 v2");
});

test("search is accent-insensitive, uses aliases and says when nothing matches", () => {
  const rows = screens.delivery.rows;
  assert.deepEqual(filterRows(rows, "tomas").map(rowId), ["DLV-0104"]);
  assert.ok(filterRows(rows, "withdrawn").map(rowId).includes("DLV-0102"));
  assert.equal(filterRows(rows, "").length, 8);
  assert.equal(resultCount(0, 6, "reports", "zzz"), "0 of 6 reports match");
  assert.equal(resultCount(6, 6, "reports", ""), "6 of 6 reports");
});

test("delivery totals: 3 acknowledged + 2 pending + 2 failed + 1 revoked = 8, share 37.5%", () => {
  const col = screens.delivery.cols.indexOf("Outcome");
  const t = deliveryTotals(screens.delivery.rows, col);
  assert.deepEqual(t, { Acknowledged: 3, Pending: 2, Failed: 2, Revoked: 1, all: 8 });
  assert.equal(acknowledgedShare(t.Acknowledged, t.all), "37.5% (3 of 8)");
  assert.equal(acknowledgedShare(0, 0), "Unavailable — no deliveries");
  for (const [key, expect] of [["cancelled", [3, 1, 3, 1]], ["revokedconfirmed", [2, 2, 2, 2]]]) {
    const state = screens.delivery.states.find(s => s.key === key);
    const s = deliveryTotals(state.rows, col);
    assert.deepEqual([s.Acknowledged, s.Pending, s.Failed, s.Revoked], expect, key);
    assert.equal(s.all, 8);
    assert.equal(kv(state.kv, "Deliveries"), "8");
    assert.equal(kv(state.kv, "Acknowledged"), String(expect[0]));
  }
  const chart = screens.delivery.chart;
  const byOutcome = chart.labels.map((_, i) => chart.series.reduce((sum, s) => sum + s.values[i], 0));
  assert.deepEqual(byOutcome, [3, 2, 2, 1]);
  assert.ok(chartDescription(chart).includes("Version 2: Acknowledged 2, Pending 2, Failed 2, Revoked 0"));
});

test("invitations and assignments ledgers add up to their tiles", () => {
  assert.equal(screens.invites.rows.length, Number(kv(screens.invites.kv, "Invitations")));
  assert.equal(screens.assign.rows.length, 5);
  assert.equal(screens.discuss.rows.length, Number(kv(screens.discuss.kv, "Messages")));
});

test("money is signed with a true minus, unknown values are an em dash, never 0", () => {
  assert.equal(formatSigned(-1446712.56), "−1,446,713");
  assert.equal(formatSigned(1196313, { plus: true }), "+1,196,313");
  assert.equal(formatSigned(null), "—");
  assert.equal(formatSigned(Number.NaN), "—");
  assert.equal(fractionPercent(0.06), "6%");
  assert.equal(fractionPercent(0.72), "72%");
  // Closing-cash difference: published whole-dollar closings vs unrounded values (open decision #99 / #108).
  assert.equal(publishedDifference(-1446713, 1196313), -2643026);
  assert.equal(unroundedDifference(-927715.4, -1446712.56), 518997);
  assert.equal(publishedDifference(-927715, -1446713), 518998);
});

test("the month-end cash chart ends at the published closings and crosses zero in Aug 2028", () => {
  const chart = screens.detail.chart;
  const [downside, base] = chart.series;
  assert.equal(downside.values.at(-1), -1446713);
  assert.equal(base.values.at(-1), 1196313);
  assert.equal(chart.labels[downside.values.findIndex(v => v < 0)], "Aug 2028");
  assert.equal(downside.values[6], 35778);
});

test("first Monday at 09:00 Europe/Zurich: winter is 08:00 UTC, summer 07:00 UTC, 6 runs to 30 Jun 2027", () => {
  const input = { cadence: "First Monday of each month", time: "09:00", timezone: "Europe/Zurich", end: "2027-06-30" };
  const runs = scheduleRuns(input, "2026-12-10");
  assert.deepEqual(runs.map(r => r.utc), ["4 Jan 2027 08:00 UTC", "1 Feb 2027 08:00 UTC", "1 Mar 2027 08:00 UTC", "5 Apr 2027 07:00 UTC", "3 May 2027 07:00 UTC", "7 Jun 2027 07:00 UTC"]);
  assert.equal(runs[0].local, "Mon 4 Jan 2027 09:00 CET");
  assert.equal(runs[3].local, "Mon 5 Apr 2027 09:00 CEST");
  assert.deepEqual(runs.map(r => r.offset), ["UTC+1", "UTC+1", "UTC+1", "UTC+2", "UTC+2", "UTC+2"]);
  assert.equal(scheduleRuns({ ...input, timezone: "America/New_York" }, "2026-12-10")[0].utc, "4 Jan 2027 14:00 UTC");
  assert.equal(ruleDates("First day of each month", "2026-12-10", "2027-03-01").length, 3);
  assert.equal(ruleDates("Every Monday", "2026-12-10", "2026-12-31").length, 3);
});

test("schedule form: time and channel errors land on their own field only", () => {
  const fields = screens.schedule.fields;
  const values = fieldDefaults(fields);
  assert.deepEqual(fieldErrors("schedule", fields, values), {});
  const bad = fieldErrors("schedule", fields, { ...values, time: "9am" });
  assert.deepEqual(Object.keys(bad), ["time"]);
  const email = fieldErrors("schedule", fields, { ...values, chan: "Email — not available" });
  assert.deepEqual(email, { chan: "Email is not available. Choose In-app notice." });
  assert.deepEqual(Object.keys(fieldErrors("schedule", fields, { ...values, end: "2027-02-30" })), ["end"]);
  assert.deepEqual(Object.keys(fieldErrors("schedule", fields, { ...values, end: "2026-12-11" })), ["end"]);
  assert.deepEqual(fieldErrors("schedule", fields, { ...values, end: "" }), {});
});

test("builder: public link errors on visibility only; recipients are needed only for named recipients", () => {
  const fields = screens.builder.fields;
  const values = fieldDefaults(fields);
  assert.deepEqual(fieldErrors("builder", fields, values), {});
  assert.deepEqual(Object.keys(fieldErrors("builder", fields, { ...values, vis: "Public link — not available" })), ["vis"]);
  assert.deepEqual(Object.keys(fieldErrors("builder", fields, { ...values, rcp: "" })), ["rcp"]);
  assert.deepEqual(fieldErrors("builder", fields, { ...values, vis: "Workspace", rcp: "" }), {});
});

test("assignment: clearing the remediation marks that field only; the discussion keeps its text", () => {
  const fields = screens.assign.fields;
  const values = fieldDefaults(fields);
  const errors = fieldErrors("assign", fields, { ...values, rem: "" });
  assert.deepEqual(Object.keys(errors), ["rem"]);
  assert.equal(errors.rem, "Enter the remediation task: the concrete change a reviewer can check and close.");
  assert.equal(firstError(fields, fieldErrors("assign", fields, { ...values, comment: "", rem: "" })), "comment");
  assert.deepEqual(Object.keys(fieldErrors("assign", fields, { ...values, due: "2026-13-01" })), ["due"]);
});

test("invitation expiry must be after the board clock and within 90 days", () => {
  const fields = screens.invites.fields;
  const values = fieldDefaults(fields);
  assert.deepEqual(fieldErrors("invites", fields, values), {});
  assert.deepEqual(Object.keys(fieldErrors("invites", fields, { ...values, date: "2026-12-01" })), ["date"]);
  assert.deepEqual(Object.keys(fieldErrors("invites", fields, { ...values, date: "2027-06-01" })), ["date"]);
  assert.deepEqual(Object.keys(fieldErrors("invites", fields, { ...values, email: "marta" })), ["email"]);
});

test("revocation needs a reason and the exact delivery ID", () => {
  const fields = screens.revoke.fields;
  const values = fieldDefaults(fields);
  assert.deepEqual(fieldErrors("revoke", fields, values), {});
  assert.deepEqual(fieldErrors("revoke", fields, { ...values, confirm: "dlv-0104" }), { confirm: "Type DLV-0104 exactly." });
  assert.deepEqual(Object.keys(fieldErrors("revoke", fields, { ...values, reason: "short" })), ["reason"]);
});

test("service actions are held, local ones are not", () => {
  for (const cta of ["Save report version", "Check status", "Try again", "Confirm this audience", "Activate schedule", "Cancel delivery", "Submit invitation", "Post message", "Resume", "Request revocation", "I signed in", "Reload project"])
    assert.ok(needsService(cta), cta);
  for (const cta of ["Use my latest run", "Cite RUN-2292 instead", "Generate preview", "I am back online", "Review again", "Back to the editor", "Keep discussing RUN-2292", "Download preview (JSON)"])
    assert.ok(!needsService(cta), cta);
  assert.ok(isLocalState("builder", "ready"));
  assert.ok(isLocalState("saved", "offline"));
  assert.ok(!isLocalState("builder", "saved"));
  assert.ok(!isLocalState("delivery", "acknowledged"));
});

test("no board text claims something was sent, granted or delivered without a receipt in a held state", () => {
  for (const key of SCREEN_KEYS) for (const state of screens[key].states)
    if (/pending|requested/i.test(state.label)) assert.ok(!/\b(was sent|delivered to)\b/i.test(state.title), `${key}.${state.key}`);
});
