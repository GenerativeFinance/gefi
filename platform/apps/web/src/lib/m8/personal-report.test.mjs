// My workspace (#1256): the private report made from one saved run. It is built only from a run version the service
// returned and reproduced, its labels are fixed, it never reads as reviewed by anybody or as stored, and a choice
// made after the preview blocks the download. The run versions here come from the fake owner API used by the
// browser check (identity simulated, every figure synthetic), read through the real client.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { personalOwner, summarize } from "../../../scripts/fixtures/personal-owner.mjs";
import { ASM_0007_V4, runCashFlow } from "./fixtures.ts";
import { createWorkspace, personalKeys, readRun, readRunVersion, saveRun } from "./personal-workspace.ts";
import {
  CONTENT_CHOICES, DEFAULT_CONTENTS, METHOD_AND_LIMITS, NOT_REPRODUCED_REASON, NOT_STORED_TEXT, PROJECT_AUDIENCE_REASON, SELF_CHECKS,
  STALE_REASON, buildPersonalReport, exportFile, exportState, normalContents, preselected, reportHref, reportLabels, selectionKey, superseded,
} from "./personal-report.ts";

const ATLAS = { "A-01": 5_400_000, "A-02": 180_000, "A-03": 0.04, "A-04": 0.72, "A-05": 400_000, "A-06": 0.01 };
const PREPARED = new Date("2026-12-25T10:00:00.000Z");
const ALL_CHECKS = SELF_CHECKS.map((check) => check.id);
const monthsOf = (inputs) => runCashFlow(ASM_0007_V4, inputs).map((p) => ({ month: p.month, label: p.label, cash: p.cash }));

/** RUN-0001 v1 (growth 4%) and v2 (growth 5%), saved through the client into the fake owner and read back. */
async function savedRun() {
  const owner = personalOwner();
  const fetcher = async (input, init = {}) => {
    const [status, body] = owner.handle(init.method ?? "GET", input.replace("/api/control", ""),
      { authorization: "Bearer person-a", idempotencyKey: init.headers?.["idempotency-key"] }, init.body ? JSON.parse(init.body) : undefined);
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  const items = new Map();
  const keys = personalKeys({ getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, String(value)) });
  assert.equal((await createWorkspace(keys, fetcher)).kind, "ok");
  assert.equal((await saveRun(ATLAS, true, undefined, keys, fetcher)).kind, "ok");
  assert.equal((await saveRun({ ...ATLAS, "A-03": 0.05 }, true, { runId: "RUN-0001", version: 1 }, keys, fetcher)).kind, "ok");
  const one = async (version) => {
    const outcome = await readRunVersion("RUN-0001", version, undefined, fetcher);
    assert.equal(outcome.kind, "ok");
    return outcome.data;
  };
  const list = await readRun("RUN-0001", undefined, fetcher);
  assert.equal(list.kind, "ok");
  return { v1: await one(1), v2: await one(2), listed: list.data.runs, requests: owner.state.requests };
}

test("the report is built from a run version the service returned and reproduced, with fixed labels", async () => {
  const { v1 } = await savedRun();
  const built = buildPersonalReport({ record: v1, contents: DEFAULT_CONTENTS, preparedAt: PREPARED });
  assert.equal(built.ok, true);
  const { report } = built;
  assert.equal(report.schema, "gefi.personal-report/1");
  assert.equal(report.reportKind, "private report");
  assert.equal(report.state, "private draft");
  assert.equal(report.review, "unreviewed (self-checked by the owner)");
  assert.equal(report.sharingAuthorization, "unavailable");
  assert.equal(report.audience, "Only you");
  assert.equal(report.dataClass, "synthetic");
  assert.equal(report.noticeVersion, "pilot-notice-1");
  assert.equal(report.notice, "Synthetic data only. Do not enter real company figures.");
  assert.match(report.storage, /^Not stored on the server\. Rebuilt in the browser from the saved run\.$/);
  assert.equal(report.preparedAt, "2026-12-25T10:00:00.000Z");
  assert.deepEqual(report.source, {
    workspace: "My workspace", displayId: "RUN-0001", version: 1, recordId: v1.recordId, inputDigest: v1.inputDigest, resultDigest: v1.resultDigest,
    engine: "example-runway-1", savedAt: v1.savedAt, previousVersion: null, reproducedWhenRead: true,
  });
  assert.deepEqual(report.labels.map((row) => [row.label, row.value]), [
    ["Data origin", "Synthetic"],
    ["Computation", "example-runway-1 · recalculated by the server"],
    ["Verification", "Unreviewed"],
    ["Financial environment", "Example only"],
  ]);
  assert.deepEqual(report.labels, reportLabels());
  // Every figure is copied from the record, unrounded, and names the field it came from.
  assert.deepEqual(report.figures, [
    { id: "runway", name: "Runway", text: "22 months", exact: 22, unit: "full months", source: "RUN-0001 v1 · summary.runwayMonths" },
    { id: "first-negative", name: "First month below zero", text: "Nov 2028", exact: "Nov 2028", unit: "month", source: "RUN-0001 v1 · summary.firstNegativeLabel" },
    { id: "closing-cash", name: "Cash, end of Dec 2028", text: "−$324,280", exact: v1.summary.closingCash, unit: "USD", source: "RUN-0001 v1 · summary.closingCash" },
  ]);
  assert.equal(report.figures[2].exact, summarize(ATLAS).summary.closingCash);
  assert.deepEqual(report.inputs.map((row) => [row.id, row.exact, row.text, row.source]), [
    ["A-01", 5_400_000, "$5,400,000", "RUN-0001 v1 · inputs.A-01"],
    ["A-02", 180_000, "$180,000 a month", "RUN-0001 v1 · inputs.A-02"],
    ["A-03", 0.04, "4% a month", "RUN-0001 v1 · inputs.A-03"],
    ["A-04", 0.72, "72% of revenue", "RUN-0001 v1 · inputs.A-04"],
    ["A-05", 400_000, "$400,000 a month", "RUN-0001 v1 · inputs.A-05"],
    ["A-06", 0.01, "1% a month", "RUN-0001 v1 · inputs.A-06"],
  ]);
  assert.deepEqual(report.contents, ["answer", "inputs", "limits"]);
  assert.deepEqual(report.omitted, []);
  assert.equal(report.monthly, undefined);
  assert.equal(report.difference, undefined);
  assert.deepEqual(report.methodAndLimits, METHOD_AND_LIMITS);
  assert.deepEqual(report.selfChecks.map((check) => check.ticked), [false, false, false, false]);
});

test("no report from anything but a reproduced run version of the service", async () => {
  const { v1 } = await savedRun();
  const refused = buildPersonalReport({ record: { ...v1, reproduced: false }, contents: DEFAULT_CONTENTS, preparedAt: PREPARED });
  assert.deepEqual(refused, { ok: false, code: "not_reproduced", reason: NOT_REPRODUCED_REASON });
  assert.match(NOT_REPRODUCED_REASON, /did not get the stored result/);
  const unreadable = [
    null, undefined, "RUN-0001", {}, { ...v1, reproduced: "true" }, { ...v1, note: "typed by hand" }, { ...v1, dataClass: "customer" },
    { ...v1, engine: "another-engine" }, { ...v1, recordId: "not-a-record" }, { ...v1, inputs: { ...v1.inputs, "A-07": 1 } },
    { ...v1, summary: { ...v1.summary, runwayMonths: 23 } }, { ...v1, displayId: "RUN-0000" }, { ...v1, version: 2 },
    // A tab calculation has no record id, no digests and no server time.
    { displayId: "RUN-0001", version: 1, inputs: v1.inputs, summary: v1.summary, reproduced: true },
  ];
  for (const record of unreadable) {
    const result = buildPersonalReport({ record, contents: DEFAULT_CONTENTS, preparedAt: PREPARED });
    assert.equal(result.ok, false);
    assert.equal(result.code, "unreadable_record");
    assert.equal("report" in result, false);
  }
});

test("contents are fixed choices; the monthly table and the change are added only when they hold", async () => {
  const { v1, v2 } = await savedRun();
  assert.deepEqual(CONTENT_CHOICES.map((choice) => choice.id), ["answer", "inputs", "monthly", "difference", "limits"]);
  assert.deepEqual(normalContents([]), ["answer", "limits"]);
  assert.deepEqual(normalContents(["difference", "a note typed by hand", "inputs", "inputs"]), ["answer", "inputs", "difference", "limits"]);

  const full = buildPersonalReport({ record: v2, earlier: v1, contents: ["inputs", "monthly", "difference"], monthly: monthsOf(v2.inputs), preparedAt: PREPARED }).report;
  assert.deepEqual(full.contents, ["answer", "inputs", "monthly", "difference", "limits"]);
  assert.deepEqual(full.omitted, []);
  assert.equal(full.monthly.rows.length, 24);
  assert.deepEqual([full.monthly.rows[0].label, full.monthly.rows[23].label], ["Jan 2027", "Dec 2028"]);
  assert.match(full.monthly.origin, /^Calculated in the browser from the stored inputs of RUN-0001 v2\. Not part of the service's record\./);
  assert.deepEqual(full.figures.map((figure) => figure.text), ["24+ months", "None in the 24 months", "$378,073"]);
  assert.deepEqual(full.figures.map((figure) => figure.exact), [null, null, v2.summary.closingCash]);
  assert.equal(full.difference.fromVersion, 1);
  assert.equal(full.difference.fromRecordId, v1.recordId);
  assert.deepEqual(full.difference.inputs, [{ id: "A-03", name: "Revenue growth", earlier: "4% a month", later: "5% a month" }]);
  assert.deepEqual(full.difference.results[2], { name: "Cash, end of Dec 2028", earlier: "−$324,280", later: "$378,073" });
  assert.equal(full.difference.closingCashChange, v2.summary.closingCash - v1.summary.closingCash);

  // A monthly table that does not give the stored result is left out, with the reason; so is one that is missing or short.
  for (const monthly of [monthsOf(v1.inputs), undefined, monthsOf(v2.inputs).slice(0, 23)]) {
    const report = buildPersonalReport({ record: v2, earlier: v1, contents: ["monthly"], monthly, preparedAt: PREPARED }).report;
    assert.equal(report.monthly, undefined);
    assert.deepEqual(report.contents, ["answer", "limits"]);
    assert.equal(report.omitted.length, 1);
    assert.equal(report.omitted[0].id, "monthly");
  }
  // The change needs the version before, as the service returned it.
  for (const earlier of [undefined, v2, { ...v1, displayId: "RUN-0002" }, { ...v1, note: "typed" }]) {
    const report = buildPersonalReport({ record: v2, earlier, contents: ["difference"], preparedAt: PREPARED }).report;
    assert.equal(report.difference, undefined);
    assert.match(report.omitted[0].reason, /RUN-0001 v1 was not read from the service/);
  }
  // An earlier version that does not reproduce gives no figures to the report.
  const unsound = buildPersonalReport({ record: v2, earlier: { ...v1, reproduced: false }, contents: ["difference"], preparedAt: PREPARED }).report;
  assert.equal(unsound.difference, undefined);
  assert.deepEqual(unsound.contents, ["answer", "limits"]);
  assert.match(unsound.omitted[0].reason, /RUN-0001 v1 did not reproduce/);
  // Month labels are the contract's, not whatever the caller wrote.
  const relabelled = monthsOf(v2.inputs).map((row, i) => (i === 3 ? { ...row, label: "Apr 2031" } : row));
  assert.equal(buildPersonalReport({ record: v2, contents: ["monthly"], monthly: relabelled, preparedAt: PREPARED }).report.monthly, undefined);
  const first = buildPersonalReport({ record: v1, contents: ["difference"], preparedAt: PREPARED }).report;
  assert.match(first.omitted[0].reason, /is the first version/);
  // A record that does not reconcile says so in the limits.
  const loose = buildPersonalReport({ record: { ...v1, summary: { ...v1.summary, reconciles: false } }, contents: [], preparedAt: PREPARED }).report;
  assert.match(loose.methodAndLimits.at(-1), /^Warning: in this record closing cash does not equal/);
});

test("nothing in the report or its wording reads as checked by somebody else, shared or stored", async () => {
  const { v1, v2 } = await savedRun();
  const preview = { key: "", report: buildPersonalReport({ record: v2, earlier: v1, contents: ["inputs", "monthly", "difference"], monthly: monthsOf(v2.inputs), preparedAt: PREPARED }).report };
  const selection = { runId: "RUN-0001", version: 2, contents: ["inputs", "monthly", "difference"] };
  preview.key = selectionKey(selection);
  const file = exportFile(preview, selection, ALL_CHECKS);
  assert.equal(file.ok, true);
  const source = readFileSync(new URL("./personal-report.ts", import.meta.url), "utf8");
  const page = readFileSync(new URL("../../components/m8/personal/personal-report.tsx", import.meta.url), "utf8");
  for (const [name, text] of [["file", file.text], ["module", source], ["page", page]]) {
    assert.doesNotMatch(text, /approved|reviewed by|verified by|signed off|certified/i, name);
    assert.doesNotMatch(text, /Saved to My workspace|savedLabel/, name);
    assert.doesNotMatch(text, /(?<!\bno )report (was|is|has been) (saved|stored|shared|sent)\b/i, name);
  }
  assert.match(NOT_STORED_TEXT, /^This report is not stored on the server\. It is rebuilt in this browser from the saved run each time/);
  assert.ok(page.includes("NOT_STORED_TEXT"));
  assert.equal(PROJECT_AUDIENCE_REASON, "Sharing with a project needs a stored report and an independent reviewer. That is not available yet.");
  // The page offers no text field for an identifier: its only inputs are radios and tick boxes.
  assert.deepEqual([...new Set([...page.matchAll(/<input type="([a-z]+)"/g)].map((match) => match[1]))].sort(), ["checkbox", "radio"]);
  assert.equal((page.match(/<input\b/g) ?? []).length, (page.match(/<input type="(radio|checkbox)"/g) ?? []).length);
  assert.doesNotMatch(page, /<textarea|<select|contentEditable/);
  // The module makes no request of its own and keeps nothing in the browser.
  for (const text of [source, page]) assert.doesNotMatch(text, /\bfetch\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|indexedDB|document\.cookie/);
});

test("focus moves to the review step in the same step that shows it", () => {
  const page = readFileSync(new URL("../../components/m8/personal/personal-report.tsx", import.meta.url), "utf8");
  // An animation frame can come before the heading is on the page, and focus then stays on the preview button.
  assert.match(page, /useLayoutEffect\(\(\) => reviewHeading\.current\?\.focus\(\), \[preview\]\);/);
  assert.doesNotMatch(page, /requestAnimationFrame/);
});

test("the export gate: no preview, a stale preview and unticked checks all block the file", async () => {
  const { v1, v2 } = await savedRun();
  const chosen = { runId: "RUN-0001", version: 1, contents: [...DEFAULT_CONTENTS] };
  assert.equal(selectionKey(chosen), "RUN-0001/v1/answer+inputs+limits");
  assert.deepEqual(exportState(null, chosen, ALL_CHECKS), { allowed: false, code: "no_preview", reason: "Preview the report first. Nothing can be downloaded or printed before the review step." });
  assert.equal(exportFile(null, chosen, ALL_CHECKS).ok, false);

  const preview = { key: selectionKey(chosen), report: buildPersonalReport({ record: v1, contents: chosen.contents, preparedAt: PREPARED }).report };
  // Not every check ticked.
  for (const ticked of [[], ["source"], ALL_CHECKS.slice(1), ["source", "figures", "synthetic", "something else"]]) {
    const state = exportState(preview, chosen, ticked);
    assert.equal(state.allowed, false);
    assert.equal(state.code, "checks");
    assert.deepEqual(exportFile(preview, chosen, ticked), { ok: false, reason: state.reason });
  }
  assert.match(exportState(preview, chosen, ["source"]).reason, /3 of 4 are not ticked/);
  assert.match(exportState(preview, chosen, ALL_CHECKS.slice(1)).reason, /1 of 4 is not ticked/);

  // A version, run or part chosen after the preview makes it stale, even with every check ticked.
  const later = [
    { ...chosen, version: 2 }, { ...chosen, runId: "RUN-0002" }, { ...chosen, contents: ["inputs", "monthly"] }, { ...chosen, contents: [] }, null,
  ];
  for (const selection of later) {
    assert.deepEqual(exportState(preview, selection, ALL_CHECKS), { allowed: false, code: "stale", reason: STALE_REASON });
    assert.deepEqual(exportFile(preview, selection, ALL_CHECKS), { ok: false, reason: STALE_REASON });
  }
  // A preview whose key was made for one version cannot carry another version's report.
  const swapped = { key: selectionKey(chosen), report: buildPersonalReport({ record: v2, contents: chosen.contents, preparedAt: PREPARED }).report };
  assert.equal(exportState(swapped, chosen, ALL_CHECKS).code, "stale");

  // Once any choice was changed the preview stays stale, even when the first choice is made again.
  const retired = superseded(preview);
  assert.deepEqual(retired.report, preview.report);
  assert.deepEqual(exportState(retired, chosen, ALL_CHECKS), { allowed: false, code: "stale", reason: STALE_REASON });
  assert.deepEqual(exportFile(retired, chosen, ALL_CHECKS), { ok: false, reason: STALE_REASON });
  assert.equal(superseded(null), null);

  // The same choice in another order is the same choice.
  assert.deepEqual(exportState(preview, { ...chosen, contents: ["limits", "inputs", "answer"] }, ALL_CHECKS), { allowed: true });
  const file = exportFile(preview, chosen, ALL_CHECKS);
  assert.equal(file.ok, true);
  assert.equal(file.name, "gefi-private-report-RUN-0001-v1.json");
  const parsed = JSON.parse(file.text);
  assert.deepEqual(parsed.selfChecks, SELF_CHECKS.map((check) => ({ ...check, ticked: true })));
  assert.deepEqual({ ...parsed, selfChecks: null }, { ...JSON.parse(JSON.stringify(preview.report)), selfChecks: null });
  assert.deepEqual([parsed.source.displayId, parsed.source.version, parsed.source.recordId, parsed.source.inputDigest, parsed.source.resultDigest],
    ["RUN-0001", 1, v1.recordId, v1.inputDigest, v1.resultDigest]);
  assert.equal(parsed.figures[2].exact, v1.summary.closingCash);
  // The preview is not changed by the export.
  assert.deepEqual(preview.report.selfChecks.map((check) => check.ticked), [false, false, false, false]);
});

test("the address only preselects, and only what the service's list holds", async () => {
  const { listed, requests } = await savedRun();
  assert.equal(reportHref(), "/workspace/personal?view=report");
  assert.equal(reportHref("RUN-0001"), "/workspace/personal?view=report&run=RUN-0001");
  assert.equal(reportHref("RUN-0001", 2), "/workspace/personal?view=report&run=RUN-0001&v=2");
  assert.deepEqual(preselected({ runId: "RUN-0001", version: 1 }, listed), { runId: "RUN-0001", version: 1 });
  assert.equal(preselected({ runId: "RUN-0777", version: 1 }, listed), null);
  assert.equal(preselected({ runId: "RUN-0001", version: 1 }, []), null);
  assert.equal(preselected(null, listed), null);
  // Building reports made no request: the only requests are the ones this test's own client calls made.
  const before = requests.length;
  buildPersonalReport({ record: listed[0], contents: DEFAULT_CONTENTS, preparedAt: PREPARED });
  assert.equal(requests.length, before);
});
