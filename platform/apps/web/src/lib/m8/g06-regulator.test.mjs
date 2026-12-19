import assert from "node:assert/strict";
import test from "node:test";
import {
  EXPORT_UNAVAILABLE, G06_AUDITS, G06_FLOW, G06_ISSUES, G06_ROUTES, G06_SCREENS, G06_TODAY, HELD_STATE_ACTIONS, auditPack, exportDecision, fieldDefaults,
  analyticsRows, figuresCsv, figuresKv, filterRows, firstBelowZero, formButtons, formCheckedMessage, formatChartValue, g06Href, heldReason, invalidFields, queueTiles,
  resolveView, reviewFigures, rowCells, searchCount, selectState,
} from "./g06-regulator.ts";

const keys = Object.keys(G06_SCREENS);

test("all 14 G06 screens exist with their spec state counts and a route", () => {
  const counts = { entry: 7, queue: 10, scope: 9, modelaudit: 8, dataaudit: 7, evidence: 13, triage: 11, resolution: 9, standards: 7, comms: 10, permissions: 8, activity: 9, analytics: 9, external: 4 };
  assert.deepEqual(keys.sort(), Object.keys(counts).sort());
  for (const [k, n] of Object.entries(counts)) {
    assert.equal(G06_SCREENS[k].states.length, n, k);
    assert.ok(G06_ROUTES[k].startsWith("/"), k);
  }
  assert.equal(G06_SCREENS.permissions.id, "G06-S11");
  assert.equal(G06_FLOW.length, 10);
});

test("every link target in the board resolves to a real screen and a real state", () => {
  const check = (to, st, where) => {
    assert.ok(G06_SCREENS[to], `${where} → ${to}`);
    if (st) assert.ok(G06_SCREENS[to].states.some((s) => s.key === st), `${where} → ${to}.${st}`);
  };
  for (const [k, s] of Object.entries(G06_SCREENS)) {
    for (const st of s.states) {
      if (st.to) check(st.to, st.toSt, `${k}.${st.key}`);
      if (st.next) check(k, st.next, `${k}.${st.key}`);
      for (const c of st.cards ?? []) if (c.to) check(c.to, c.st, `${k}.${st.key} card`);
    }
    for (const c of s.cards ?? []) if (c.to) check(c.to, c.st, `${k} card`);
    for (const r of s.rows ?? []) { const m = r.find((x) => typeof x === "object"); if (m?.to) check(m.to, m.st, `${k} row ${r[0]}`); }
    for (const [, to, , st] of s.actions ?? []) check(to, st, `${k} action`);
    if (s.savedState) check(k, s.savedState, `${k} savedState`);
  }
});

test("hrefs carry the state and land on the embedded section of existing pages", () => {
  assert.equal(g06Href("queue"), "/governance/audits");
  assert.equal(g06Href("evidence", "request61"), "/governance/audits/AUD-0062/evidence?state=request61");
  assert.equal(g06Href("entry", "external"), "/governance?state=external#g06-review");
  assert.equal(g06Href("activity", "confirmed"), "/admin/activity?state=confirmed#g06-review");
});

test("?state= picks a named state; unknown or repeated values fall back to the default", () => {
  const q = G06_SCREENS.queue;
  assert.equal(selectState(q, "stale").key, "stale");
  assert.equal(selectState(q, "nope").key, "loaded");
  assert.equal(selectState(q, ["stale", "empty"]).key, "loaded");
  assert.equal(selectState(q, undefined).key, "loaded");
});

test("removed parts are null or empty, never zero, and state overrides replace the screen", () => {
  const q = G06_SCREENS.queue;
  const loading = resolveView(q, selectState(q, "loading"));
  assert.equal(loading.kv, null);
  assert.deepEqual(loading.rows, []);
  assert.match(loading.ctx, /reading the audit queue/);
  const loaded = resolveView(q, selectState(q, "loaded"));
  assert.equal(loaded.rows.length, 6);
  assert.ok(loaded.isDefault);
  const t = G06_SCREENS.triage;
  const triaged = resolveView(t, selectState(t, "triaged"));
  assert.equal(triaged.kv.find(([k]) => k === "Not triaged")[1], "0");
  const ext = resolveView(G06_SCREENS.entry, selectState(G06_SCREENS.entry, "external"));
  assert.match(ext.identity, /external reviewer · read only/);
  assert.equal(ext.cards.length, 2);
  const ma = G06_SCREENS.modelaudit;
  assert.equal(resolveView(ma, selectState(ma, "blocked")).chart, null);
});

test("queue search matches cells and aliases and reports its count", () => {
  const rows = G06_SCREENS.queue.rows;
  const bank = filterRows(rows, "bank");
  assert.deepEqual(bank.map((r) => r[0]), ["AUD-0062"]);
  assert.equal(searchCount(bank.length, rows.length, "audits", "bank"), "1 of 6 audits match “bank”");
  assert.equal(filterRows(rows, "  ").length, 6);
  assert.equal(filterRows(rows, "zzz").length, 0);
  assert.deepEqual(filterRows(rows, "GOV-0019").map((r) => r[0]), ["AUD-0060"]);
  assert.deepEqual(filterRows(G06_SCREENS.triage.rows, "leakage").map((r) => r[0]), ["ISS-0029"]);
});

test("form checks follow the spec patterns; the author of RUN-2292 cannot be chosen as reviewer", () => {
  const f = G06_SCREENS.scope.fields;
  const v = fieldDefaults(f);
  assert.deepEqual(invalidFields(f, v), []);
  assert.deepEqual(invalidFields(f, { ...v, rev: "Ana Ribeiro (author of RUN-2292)" }), ["rev"]);
  assert.deepEqual(invalidFields(f, { ...v, due: "31 Feb 2027" }), ["due"]);
  assert.deepEqual(invalidFields(f, { ...v, subject: "something" }), ["subject"]);
  const e = G06_SCREENS.evidence.fields;
  assert.deepEqual(invalidFields(e, { ...fieldDefaults(e), ask: "too short", due: "20 Dec 2026" }), ["ask", "due"]);
  for (const k of keys) assert.doesNotMatch(formCheckedMessage(G06_SCREENS[k]), /recorded for|sent to|✓/);
});

test("every write action (record, send, retry a write, reopen) is held with a reason", () => {
  for (const [k, s] of Object.entries(G06_SCREENS)) for (const st of s.states) {
    if (st.next && st.cta && /^(Record|Send|Repeat|Reopen|Triage as|Try again \(attempt|Check the outcome|Check for a receipt)/.test(st.cta)) assert.ok(heldReason(k, st.key), `${k}.${st.key} ${st.cta}`);
  }
  for (const key of Object.keys(HELD_STATE_ACTIONS)) {
    const [k, st] = key.split(".");
    assert.ok(G06_SCREENS[k].states.some((s) => s.key === st), key);
  }
  assert.equal(heldReason("queue", "loaded"), null);
  // In-flight states cannot lead by a working control to "Action recorded" or "Delivered". evidence.queued is the one
  // exception: its button opens a different, already delivered fixture request (COM-0041) and says so in its label.
  const success = /^(Action recorded|Delivered)|^Receipt /;
  assert.match(G06_SCREENS.evidence.states.find((x) => x.key === "queued").cta, /COM-0041/);
  for (const [k, s] of Object.entries(G06_SCREENS)) for (const st of s.states) {
    if (`${k}.${st.key}` === "evidence.queued") continue;
    const next = st.next && s.states.find((x) => x.key === st.next);
    if (next && st.cta && success.test(next.text)) assert.ok(heldReason(k, st.key), `${k}.${st.key} → ${next.key}`);
  }
  assert.match(heldReason("scope", "pending"), /Nothing was recorded/);
  assert.match(heldReason("comms", "queued"), /Nothing was sent or delivered/);
  assert.match(heldReason("comms", "review"), /Nothing is sent/);
});

test("chart values keep the sign, use a true minus and never show a missing value as zero", () => {
  const c = G06_SCREENS.modelaudit.chart;
  assert.equal(formatChartValue(c, -258662), "−258,662");
  assert.equal(formatChartValue(c, 35778), "+35,778");
  assert.equal(formatChartValue(c, null), "— missing");
  assert.equal(formatChartValue({ decimals: 1, suffix: "%" }, 0), "0.0%");
  assert.equal(firstBelowZero(c), "Aug 2028");
  assert.equal(firstBelowZero(c, 1), null);
});

test("queue tiles computed from the audit fixtures match the board", () => {
  const t = queueTiles(G06_AUDITS, G06_TODAY);
  assert.equal(t.open, 5);
  assert.deepEqual(t.overdue, [{ id: "AUD-0060", days: 6 }]);
  assert.deepEqual(t.unassigned, ["AUD-0064"]);
  assert.equal(t.dueWithin7, 2);
  assert.equal(t.closed, 1);
  const kv = Object.fromEntries(G06_SCREENS.queue.kv);
  assert.equal(kv.Open, String(t.open));
  assert.equal(kv.Overdue, `1 (AUD-0060 · ${t.overdue[0].days} days)`);
});

test("review figures: denominators stated, zero denominators never shown as 0%, median needs 5 observations", () => {
  const f = reviewFigures(G06_AUDITS, G06_ISSUES, { start: "2026-09-01", end: "2026-12-10" }, G06_TODAY);
  assert.deepEqual(figuresKv(f), G06_SCREENS.analytics.kv);
  const none = reviewFigures(G06_AUDITS, G06_ISSUES, { start: "2026-06-01", end: "2026-08-31" }, G06_TODAY);
  const nodata = G06_SCREENS.analytics.states.find((s) => s.key === "nodata");
  assert.deepEqual(figuresKv(none), nodata.kv);
  assert.equal(none.completion.pct, null);
  const many = Array.from({ length: 5 }, (_, i) => ({ id: "A" + i, type: "Model audit", opened: "2026-10-01", due: "2026-12-30", closed: `2026-10-${String(11 + i * 2).padStart(2, "0")}`, reviewer: "x" }));
  assert.equal(reviewFigures(many, [], { start: "2026-09-01", end: "2026-12-10" }, G06_TODAY).median, 14);
});

test("the analytics table rows are the counts of the audit and issue fixtures", () => {
  assert.deepEqual(analyticsRows(G06_AUDITS, G06_ISSUES, G06_TODAY), G06_SCREENS.analytics.rows.map(rowCells));
  const tiles = Object.fromEntries(G06_SCREENS.triage.kv);
  const all = analyticsRows(G06_AUDITS, G06_ISSUES, G06_TODAY).find((r) => r[0] === "Issues · all severities");
  assert.equal(tiles.Open, all[3]);
  assert.equal(tiles.Closed, all[2]);
  assert.equal(Object.fromEntries(G06_SCREENS.queue.kv).Open, analyticsRows(G06_AUDITS, [], G06_TODAY)[2][3]);
});

test("a form whose submit would record runs a local check and holds the record button", () => {
  const t = formButtons(G06_SCREENS.triage);
  assert.equal(t.check, "Check triage for ISS-0034");
  assert.equal(t.held.label, "Record triage for ISS-0034");
  assert.match(t.held.reason, /Nothing is recorded/);
  for (const k of ["scope", "evidence", "comms"]) assert.equal(formButtons(G06_SCREENS[k]).held, null, k);
});

test("export is refused for external reviewers and not offered without audits", () => {
  const f = reviewFigures(G06_AUDITS, G06_ISSUES, { start: "2026-09-01", end: "2026-12-10" }, G06_TODAY);
  const none = reviewFigures(G06_AUDITS, G06_ISSUES, { start: "2026-06-01", end: "2026-08-31" }, G06_TODAY);
  assert.equal(exportDecision("internal", f), "export");
  assert.equal(exportDecision("external", f), "exportdenied");
  assert.equal(exportDecision("internal", none), "exportnodata");
  assert.equal(exportDecision("internal", null), "unavailable");
  assert.equal(exportDecision("external", null), "exportdenied");
  assert.match(EXPORT_UNAVAILABLE, /No file is created/);
  const a = G06_SCREENS.analytics;
  const csv = figuresCsv("1 Sep – 10 Dec 2026", a.kv, a.cols, a.rows, [["Window", "A, quoted \"x\"", "u"]]);
  assert.equal(csv.split("\n")[0], "Audits you can read · window 1 Sep – 10 Dec 2026 · Draft · not filed");
  assert.match(csv, /Completion,16\.7% \(1 of 6\)/);
  assert.match(csv, /"A, quoted ""x"""/);
});

test("the local audit pack is labelled draft and not filed", () => {
  const p = auditPack(G06_SCREENS.modelaudit);
  assert.equal(p.label, "Draft · not filed · not acknowledged by any authority");
  assert.ok(p.checklist.rows.length > 0 && p.checklist.rows.every((r) => r.every((c) => typeof c === "string")));
  assert.deepEqual(rowCells(["a", { act: "x" }, "b"]), ["a", "b"]);
});

test("the board never claims something was granted, filed, traded or deployed", () => {
  const text = JSON.stringify(G06_SCREENS);
  assert.doesNotMatch(text, /successfully (granted|filed|submitted|sent)|GeneratedArt|https?:\/\//i);
  const gate = G06_SCREENS.external.gate;
  assert.match(gate.text, /Nothing here grants access, sends or files/);
});
