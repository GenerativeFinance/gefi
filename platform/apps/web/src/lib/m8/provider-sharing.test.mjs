// G03-S07 / S08 / S09 sharing methods (#100, #85, #101): method cards, requirement rows and the aggregate preview.
import assert from "node:assert/strict";
import test from "node:test";
import {
  BILLING_FIELDS, CAPABILITY, FACT_LABELS, MIN_GROUP, S07_STATES, S07_STATE_KEYS, S08_STATES, S09_STATES, SHARING_METHODS,
  BILLING_MONTHS, WITHHELD_EXAMPLE, aggregatePreview, allowedCount, availableNowCount, directReadFieldCount, establishRows,
  methodCards, offlineState, parseS07State, parseS08State, parseS09State, requirementRows, withheldFields,
} from "./provider-sharing.ts";
import { ASM_0007_V4, usd } from "./fixtures.ts";

test("five methods in a fixed order, each stating the eight facts", () => {
  assert.deepEqual(SHARING_METHODS.map((m) => m.key), ["direct-read", "aggregate", "export", "query-only", "proof"]);
  for (const m of SHARING_METHODS) {
    assert.deepEqual(m.facts.map(([label]) => label), [...FACT_LABELS], m.key);
    for (const [label, value] of m.facts) assert.ok(value.trim().length > 0, `${m.key}: ${label}`);
  }
});

test("FZKML is one optional method and never a prerequisite of another", () => {
  const named = SHARING_METHODS.filter((m) => JSON.stringify(m).includes("FZKML"));
  assert.deepEqual(named.map((m) => m.key), ["proof"]);
  assert.equal(SHARING_METHODS.find((m) => m.key === "proof").path, "optional");
  for (const m of SHARING_METHODS.filter((x) => x.key !== "proof")) {
    assert.doesNotMatch(`${m.serviceNeeds} ${m.unblock} ${m.requires.label}`, /proof|FZKML|verifier/i, m.key);
    assert.ok(!m.services.includes("proofIntegration"), m.key);
  }
  const eligible = methodCards(S07_STATES.eligible.ctx);
  assert.equal(eligible.find((c) => c.key === "proof").tag, "Optional · not integrated");
});

test("field arithmetic: 2 marked + 6 readable = 8 typed fields", () => {
  assert.equal(BILLING_FIELDS.length, 8);
  assert.deepEqual(withheldFields(), ["customer_id", "billing_email"]);
  assert.equal(directReadFieldCount(), 6);
  assert.equal(SHARING_METHODS[0].facts[2][1], "6 fields; customer_id and billing_email withheld");
});

test("SNP-0031 under POL-0131 v1: 2 of 5 allowed, 0 of 5 available now", () => {
  const { ctx, tiles } = S07_STATES.eligible;
  assert.equal(allowedCount(ctx), 2);
  assert.equal(availableNowCount(ctx), 0);
  assert.deepEqual(Object.values(CAPABILITY), [false, false, false, false]);
  assert.equal(availableNowCount(ctx, { grantService: true, aggregateService: true, queryService: true, proofIntegration: true }), 2);
  assert.deepEqual(tiles.map(([, v]) => v), ["2 of 5", "0 of 5 · the grant service is not connected", "customer_id, billing_email"]);
  const cards = methodCards(ctx);
  assert.deepEqual(cards.map((c) => c.tag), ["Eligible · demo", "Eligible · demo", "Not permitted by the terms", "Service not configured", "Optional · not integrated"]);
  assert.deepEqual(cards.filter((c) => c.choose).map((c) => c.choose.label), ["Choose direct read", "Preview the aggregate output"]);
  for (const c of cards.filter((x) => !x.choose)) assert.ok(c.reason && c.reason.length > 20, c.key);
  assert.match(cards[0].choose.href, /^\/data\/sharing\/grant\?dataset=DS-0131%401&method=direct-read/);
  assert.match(cards[1].choose.href, /^\/data\/sharing\/aggregate-preview\?dataset=DS-0131%401/);
});

test("every other state has no choosable card and a reason on each", () => {
  for (const key of S07_STATE_KEYS.filter((k) => k !== "eligible")) {
    const cards = methodCards(S07_STATES[key].ctx);
    assert.equal(cards.length, 5, key);
    assert.equal(cards.filter((c) => c.choose).length, 0, key);
    for (const c of cards) {
      assert.ok(c.reason && c.reason.trim().length > 0, `${key}/${c.key}: reason`);
      for (const label of FACT_LABELS) assert.ok(c.facts.some(([l, v]) => l === label && v), `${key}/${c.key}: ${label}`);
    }
  }
  assert.ok(methodCards(S07_STATES.norights.ctx).every((c) => c.tag === "No terms recorded"));
  assert.ok(methodCards(S07_STATES.offline.ctx).every((c) => c.tag.endsWith("· not rechecked")));
  assert.equal(methodCards(S07_STATES.offline.ctx)[0].tag, "Eligible · demo · not rechecked");
  assert.equal(S07_STATES.offline.tiles[0][1], "2 of 5 · last read, not rechecked");
  assert.equal(S07_STATES.draftonly.tiles[0][1], "2 of 5");
});

test("dataset and state parameters", () => {
  assert.equal(parseS07State("DS-0131@1", undefined), "eligible");
  assert.equal(parseS07State(undefined, "revoked"), "revoked");
  assert.equal(parseS07State("DS-0129@1", undefined), "norights");
  assert.equal(parseS07State("DS-0129@1", "eligible"), "norights");
  assert.equal(parseS07State("LOCAL-DATA-0b1c", undefined), "draftonly");
  assert.equal(parseS07State("DS-9999@1", undefined), null);
  assert.equal(parseS08State("nope"), "matrix");
  assert.equal(parseS09State("withheld"), "withheld");
});

test("requirement rows: matrix and unknown capability", () => {
  assert.deepEqual(requirementRows().map((r) => r.cells[3]), [
    "Eligible · service missing", "Eligible · service missing", "Not permitted by the terms", "Service not configured", "Optional · not integrated",
  ]);
  assert.deepEqual(requirementRows("unknown").map((r) => r.cells[3]), ["Unknown", "Unknown", "Not permitted by the terms", "Unknown", "Unknown"]);
  assert.deepEqual(requirementRows().map((r) => r.action.label), [
    "Draft a direct-read grant", "Preview the aggregate output", "Why export is not permitted", "Why query-only is unavailable", "About proof-based sharing",
  ]);
  assert.equal(S08_STATES.unknown.capability, "unknown");
  assert.equal(establishRows().length, 5);
});

test("aggregate preview: totals computed from the released months", () => {
  const p = aggregatePreview(BILLING_MONTHS);
  assert.equal(p.empty, false);
  assert.equal(`${usd(p.revenue)} USD`, "990,900 USD");
  assert.equal(usd(p.invoices), "1,284");
  assert.equal(`${p.shown} of ${p.rows.length}`, "6 of 6");
  assert.equal(p.withheld, 0);
  assert.equal(p.period, "Jun to Nov 2026");
});

test("a month under the minimum group is withheld, never 0, and left out of the total", () => {
  const p = aggregatePreview(WITHHELD_EXAMPLE);
  assert.equal(usd(p.revenue), "839,700");
  assert.equal(usd(p.invoices), "1,086");
  assert.equal(`${p.shown} of ${p.rows.length}`, "5 of 6");
  assert.deepEqual(p.withheldMonths, ["Dec 2026"]);
  const dec = p.rows.at(-1);
  assert.equal(dec.released, false);
  assert.equal(dec.revenue, null);
  assert.equal(dec.invoices, null);
  assert.equal(dec.label, `Withheld · fewer than ${MIN_GROUP} invoices`);
  assert.match(S09_STATES.withheld.text, /5 of 6 months/);
  assert.match(S09_STATES.withheld.text, new RegExp(`holds ${WITHHELD_EXAMPLE.at(-1).invoices} invoices`));
});

test("empty and unavailable states carry no totals", () => {
  assert.deepEqual(aggregatePreview([]), { empty: true });
  assert.equal(S09_STATES.unavailable.months, null);
  assert.equal(S09_STATES.stale.months, null);
  assert.equal(ASM_0007_V4.find((a) => a.id === "A-02").value, 180_000);
});

test("product copy carries no design commentary", () => {
  const copy = JSON.stringify([S07_STATES, S08_STATES, S09_STATES, SHARING_METHODS, requirementRows(), Object.keys(S07_STATES).map((k) => methodCards(S07_STATES[k].ctx))]);
  assert.doesNotMatch(copy, /proposed|OBSERVED|open draft|#\d{2,4}\b|\bPR\b/i);
});

// ---------- G03-S14 / S15 / S16: readback, grants and usage ----------
import {
  ACKNOWLEDGED, MISMATCH_RETURNED, READBACK, READBACK_STATES, GRANT_STATES, GRANT_STATE_COPY, USAGE, USAGE_STATES, BILLING_POLICY,
  compareReadback, selectReadbackState, selectGrantState, selectUsageState, grantRows, grantTally, grantTiles, revocationEffects,
  usageRows, zeroUsageRows, usageTotals, usageCellText, chartSeries, periodDays, parseUtcDate, checkPeriod, resultFigures, termsPermit,
} from "./provider-sharing.ts";
import { BASELINE, DOWNSIDE, runCashFlow, runwayMonths } from "./fixtures.ts";

test("readback: 4 of 4 identities match is a persisted version", () => {
  const r = compareReadback(ACKNOWLEDGED, ACKNOWLEDGED);
  assert.deepEqual([r.matches, r.total, r.persisted], [4, 4, true]);
  assert.ok(r.rows.every((row) => row.match === "Yes"));
});

test("readback: a differing schema digest gives 3 of 4, not persisted, with the No row first", () => {
  const r = compareReadback(ACKNOWLEDGED, MISMATCH_RETURNED);
  assert.deepEqual([r.matches, r.persisted], [3, false]);
  assert.deepEqual(r.rows[0], { identity: "Schema SHA-256", acknowledged: "b82d…31f4", returned: "b82d…77c0", match: "No" });
  assert.equal(r.rows.filter((row) => row.match === "No").length, 1);
  // Strict character equality: a value that only looks similar does not match.
  assert.equal(compareReadback(ACKNOWLEDGED, { ...ACKNOWLEDGED, "Snapshot ID": "SNP-0031 " }).matches, 3);
});

test("readback: a pending read confirms nothing and never reads No", () => {
  const r = compareReadback(ACKNOWLEDGED, null);
  assert.deepEqual([r.matches, r.persisted, r.pending], [0, false, true]);
  assert.ok(r.rows.every((row) => row.match === "Not yet" && row.returned === "Waiting"));
  assert.equal(READBACK.pending.cta.href.endsWith("readback=match"), true);
});

test("readback: only match states offer the grant review; notfound and noaccess show no comparison", () => {
  for (const k of READBACK_STATES) {
    const s = READBACK[k];
    if (k === "match" || k === "grantcommit") assert.equal(s.cta, null, k);
    else assert.ok(s.cta, k);
    if (k === "notfound" || k === "noaccess") assert.deepEqual([s.returned, s.cards.length], [undefined, 0], k);
  }
  assert.equal(READBACK.offline.kv.find(([l]) => l === "Readback")[1], "4 of 4 at 2 Dec 2026 09:11 UTC · not rechecked");
});

test("example-state parameters: absent selects the default, unknown values are refused", () => {
  assert.deepEqual(selectReadbackState(undefined), { kind: "none" });
  assert.deepEqual(selectReadbackState("mismatch"), { kind: "state", key: "mismatch" });
  assert.deepEqual(selectReadbackState("approved"), { kind: "unknown", requested: "approved" });
  assert.deepEqual(selectGrantState(["revoked", "active"]), { kind: "unknown", requested: "revoked,active" });
  assert.deepEqual(selectUsageState("paid"), { kind: "unknown", requested: "paid" });
});

test("grants: tiles always add up to the rows, and a refusal is never a grant", () => {
  const expected = { active: [3, 2, 0, 0], revoked: [2, 2, 1, 0], expired: [2, 2, 0, 1], pending: [3, 2, 0, 0] };
  for (const k of GRANT_STATES) {
    const rows = grantRows(GRANT_STATE_COPY[k].view);
    const t = grantTally(rows);
    assert.equal(t.active + t.revoked + t.expired, 3, k);
    assert.equal(t.refused, 2, k);
    assert.equal(rows.length, t.grants + t.requests, k);
    assert.ok(rows.filter((r) => r.state === "refused").every((r) => r.kind === "request" && r.id.startsWith("REQ-")), k);
    if (expected[k]) assert.deepEqual([t.active, t.refused, t.revoked, t.expired], expected[k], k);
  }
  assert.equal(grantTiles("pending")[0].value, "3 · 1 revocation requested");
  assert.equal(grantTiles("revoked")[4].value, "2 · need review");
});

test("grants: refusals follow the recorded terms", () => {
  const methods = Object.fromEntries(SHARING_METHODS.map((m) => [m.key, m]));
  assert.equal(termsPermit(methods.export, BILLING_POLICY), false);
  assert.ok(!BILLING_POLICY.permittedUses.includes("training"));
});

test("grants: unused means 0 recorded events, not unavailable", () => {
  const g46 = grantRows().find((r) => r.id === "GRT-0046");
  assert.equal(g46.events, 0);
  assert.match(g46.stateText, /unused$/);
  assert.doesNotMatch(g46.stateText, /Unavailable/);
  assert.equal(usageCellText(usageRows().find((r) => r.id === "GRT-0046").cell), "0");
});

test("revoking GRT-0044 affects exactly RUN-2291 and RUN-2292; the local run is excluded", () => {
  const rows = revocationEffects();
  assert.deepEqual(rows.filter((r) => r.needs !== "Nothing").map((r) => r.result.split(" ")[0]), ["RUN-2291", "RUN-2292"]);
  assert.equal(rows.at(-1).used, "Nothing from this dataset");
  const { bound, local } = resultFigures();
  assert.equal(runwayMonths(BASELINE), null);
  assert.deepEqual(bound.map((f) => [f.closing, f.runway]), [["+1,196,313", "24+"], ["−1,446,713", `${runwayMonths(DOWNSIDE)} months`]]);
  assert.equal(Math.round(DOWNSIDE.at(-1).cash), -1446713);
  const localRun = runCashFlow(ASM_0007_V4, { "A-03": 0.03 });
  assert.deepEqual([local.closing, local.runway], ["−927,715", `${runwayMonths(localRun)} months`]);
  assert.equal(runwayMonths(localRun), 20);
});

test("usage: 14 + 6 + 0 = 20 permitted, 20 + 2 = 22 recorded, grants used 2 of 3", () => {
  const t = usageTotals(usageRows());
  assert.deepEqual(t, { permitted: 20, refused: 2, recorded: 22, grantsUsed: 2, grants: 3 });
  assert.deepEqual(usageTotals(zeroUsageRows()), { permitted: 0, refused: 0, recorded: 0, grantsUsed: 0, grants: 3 });
});

test("usage: the chart series equals the table counts and leaves out methods with no grant", () => {
  const rows = usageRows();
  const s = chartSeries(rows);
  assert.deepEqual(s.labels, ["GRT-0044 direct read", "GRT-0045 aggregate", "GRT-0046 aggregate", "REQ-0051 export", "REQ-0052 direct read"]);
  assert.deepEqual(s.permitted, [14, 6, 0, 0, 0]);
  assert.deepEqual(s.refused, [0, 0, 0, 1, 1]);
  const t = usageTotals(rows);
  assert.equal(s.permitted.reduce((a, b) => a + b, 0), t.permitted);
  assert.equal(s.refused.reduce((a, b) => a + b, 0), t.refused);
});

test("usage: Unavailable and Not permitted cells are never a numeric 0", () => {
  const rows = usageRows();
  const odd = rows.filter((r) => r.cell.kind !== "count");
  assert.equal(odd.length, 4);
  for (const r of odd) assert.doesNotMatch(usageCellText(r.cell), /^0$/);
  assert.deepEqual(rows.filter((r) => r.cell.kind === "unavailable").map((r) => usageCellText(r.cell)), ["Unavailable · no service", "Unavailable · not integrated"]);
  assert.ok(USAGE.unavailable.tiles.slice(0, 3).every((t) => t.value === "Unavailable"));
  assert.equal(USAGE.unavailable.rows, null);
  for (const k of USAGE_STATES) assert.doesNotMatch(JSON.stringify(USAGE[k]), /0\.00(?!:)|\$\d/, k);
  assert.deepEqual(USAGE.statement.tiles.slice(1, 4).map((t) => t.value), ["Unavailable", "Unavailable", "Unavailable"]);
});

test("usage period: 2 Dec to 10 Dec 2026 is 9 days; non-real and too-early dates are refused", () => {
  assert.equal(periodDays("2026-12-02", "2026-12-10"), 9);
  assert.deepEqual(checkPeriod("2026-12-02", "2026-12-10"), { kind: "covered", days: 9 });
  assert.equal(parseUtcDate("2027-02-30").ok, false);
  assert.equal(parseUtcDate("2026-12-2").ok, false);
  assert.equal(parseUtcDate("2028-02-29").ok, true);
  assert.deepEqual(checkPeriod("2026-12-01", "2026-12-10"), { kind: "error", field: "from", message: "The dataset became available on 2 Dec 2026, so the period cannot start earlier." });
  assert.equal(checkPeriod("2026-12-05", "2026-12-04").kind, "error");
  assert.equal(checkPeriod("2026-12-03", "2026-12-10").kind, "uncovered");
});

test("readback, grant and usage copy carries no design commentary", () => {
  const copy = JSON.stringify([READBACK, GRANT_STATE_COPY, USAGE, grantRows(), usageRows(), revocationEffects()]);
  assert.doesNotMatch(copy, /proposed|OBSERVED|open draft|#\d{2,4}\b|\bPR\b|fixture/i);
});

test("rights unknown: no card carries the Billing export's terms, fields or connection", () => {
  const cards = methodCards(S07_STATES.norights.ctx);
  const text = JSON.stringify(cards);
  for (const banned of ["customer_id", "billing_email", "CN-12", "MDL-0007", "30 Jun 2027", "SNP-0031", "POL-0131"]) {
    assert.ok(!text.includes(banned), banned);
  }
  for (const c of cards) {
    const facts = Object.fromEntries(c.facts);
    assert.equal(facts.Purpose, "Not set: no terms recorded", c.key);
    assert.equal(facts.Location, "Not set: no connection recorded", c.key);
    assert.ok(facts["Needs first"] && facts["Then needs"], c.key);
  }
});

test("offline is an overlay on the version on screen", () => {
  assert.equal(parseS07State("DS-0129@1", "offline"), "norights");
  assert.equal(parseS07State("LOCAL-DATA", "offline"), "draftonly");
  assert.equal(parseS07State("DS-0131@1", "offline"), "offline");
  for (const base of ["norights", "draftonly"]) {
    const s = offlineState(base);
    const text = JSON.stringify([s.context, s.tiles, methodCards(s.ctx)]);
    assert.ok(!text.includes("SNP-0031"), base);
    assert.ok(!text.includes("Eligible"), base);
    assert.equal(availableNowCount(s.ctx), 0, base);
    assert.ok(methodCards(s.ctx).every((c) => c.tag.endsWith("· not rechecked") && !c.choose), base);
  }
  assert.ok(methodCards(offlineState("norights").ctx).every((c) => c.tag === "No terms recorded · not rechecked"));
  assert.ok(methodCards(offlineState("revoked").ctx).every((c) => c.tag === "Terms revoked · not rechecked"));
  assert.equal(offlineState("eligible"), S07_STATES.offline);
});

test("GRT-0044: both parties read 6 of 8 fields, exactly customer_id and billing_email withheld", async () => {
  const { directReadPartyFields } = await import("./provider-sharing.ts");
  const { OFFERED_FIELDS, BILLING_FIELD_COUNT } = await import("./sharing-grant.ts");
  const f = directReadPartyFields();
  assert.deepEqual([f.readable.length, f.total], [6, 8]);
  assert.deepEqual(f.withheld, ["customer_id", "billing_email"]);
  assert.deepEqual(f.readable, [...OFFERED_FIELDS]);
  assert.equal(f.total, BILLING_FIELD_COUNT);
});

test("grants: the pending revocation never links a check to the revoked acknowledgement", () => {
  const cta = GRANT_STATE_COPY.pending.cta;
  assert.notEqual(cta.label, "Check again");
  assert.match(cta.label, /example/);
});
