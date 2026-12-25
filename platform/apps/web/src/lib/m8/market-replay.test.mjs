import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import raw from "./market-replay-observed.json" with { type: "json" };
import { PORTFOLIO_KEYS, REPLAY_CASES, WITHHELD, decodeMarketReplay, readMarketReplay, scheduleDigest } from "./market-replay.ts";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const PLATFORM = new URL("../../../../../", import.meta.url);
/** Everything a reader sees for a case, without the source digests. */
const shown = (view) => JSON.stringify([view.heading, view.reason, view.note, view.facts, view.table]);
const fact = (view, name) => view.facts.find((item) => item.name === name)?.value;
/** Changes one recorded case and gives it a matching digest, so only the agreement checks can refuse it. */
function resealed(id, part, change) {
  const copy = structuredClone(raw);
  const record = copy.cases.find((item) => item.id === id)[part];
  const value = JSON.parse(record.json);
  change(value);
  record.json = JSON.stringify(value);
  record.sha256 = sha(record.json);
  return copy;
}

test("the four pinned sources and the plan are the committed files", () => {
  assert.deepEqual(raw.producers.map((item) => item.path), [
    "evaluation/market_replay_funding.py", "evaluation/fx_depth_admission_reference.py",
    "services/quant-engine/gefi_quant/fx_depth_ladder.py", "services/quant-engine/gefi_quant/fx_triangular.py",
  ]);
  for (const { path, sha256 } of [...raw.producers, raw.plan]) assert.equal(sha(readFileSync(new URL(path, PLATFORM))), sha256, path);
});

test("every recorded case reads, and the lock is the digest of the locked plan", () => {
  assert.equal(REPLAY_CASES.length, 14);
  assert.deepEqual(Object.groupBy(REPLAY_CASES, (item) => item.kind).windows.length, 6);
  for (const { id } of REPLAY_CASES) assert.equal(decodeMarketReplay(raw, id).id, id);
  const plan = JSON.parse(readFileSync(new URL(raw.plan.path, PLATFORM))).windows.plan;
  for (const record of raw.cases.filter((item) => item.kind === "windows")) {
    assert.equal(JSON.parse(record.input.json).lockedScheduleSha256, scheduleDigest(plan), record.id);
  }
});

test("the repeated window is counted once and the linked return is the hand value", () => {
  const view = decodeMarketReplay(raw);
  assert.equal(view.id, "windows-repeat");
  assert.equal(view.heading, "Linked return across 2 windows: −1.00%");
  assert.deepEqual(view.facts.map((item) => item.value), ["2", "3", "2", "1", "−1.00%"]);
  assert.deepEqual(view.table.rows.map((row) => [row[0], row[3], row[6]]), [["up", "Scored", "10.00%"], ["down", "Scored", "−10.00%"]]);
});

test("no linked return is shown for missing, exhausted, unexplained or refused windows", () => {
  const expected = {
    "windows-missing": ["withheld", /window up has no recorded result/, ["Missing", "Scored"]],
    "windows-exhausted": ["withheld", /money ran out in window up/, ["Money ran out", "Left out: the money ran out in window up"]],
    "windows-carried-gap": ["withheld", /window down did not open at the last close/, ["Scored", "Scored, but it opened 55.00 below the last close"]],
  };
  for (const [id, [state, heading, results]] of Object.entries(expected)) {
    const view = decodeMarketReplay(raw, id);
    assert.equal(view.state, state);
    assert.match(view.heading, heading);
    assert.equal(fact(view, "Linked return"), WITHHELD);
    assert.deepEqual(view.table.rows.map((row) => row[3]), results);
    assert.doesNotMatch(view.heading + view.reason, /%/);
  }
  assert.deepEqual(decodeMarketReplay(raw, "windows-missing").table.rows[0].slice(4), ["No row received", "No row received", "Not scored"]);
  assert.equal(decodeMarketReplay(raw, "windows-exhausted").table.rows[1][6], "Not scored");
  for (const [id, code] of [["windows-conflict", "REPLAY_OBSERVATION_CONFLICT"], ["windows-plan-changed", "REPLAY_SCHEDULE_CHANGED"]]) {
    const view = decodeMarketReplay(raw, id);
    assert.deepEqual([view.state, view.code, view.facts.length, view.table], ["refused", code, 0, undefined]);
    assert.doesNotMatch(shown(view), /%/);
  }
});

test("funded shares never exceed cash, lots or the shares on offer", () => {
  const fee = decodeMarketReplay(raw, "funding-fee");
  assert.equal(fee.heading, "999 of 1,000 shares funded; 1 not funded");
  assert.deepEqual([fact(fee, "Cash available"), fact(fee, "Cost with fee"), fact(fee, "Fee paid"), fact(fee, "Cash left")], ["100,000.00", "99,999.90", "99.90", "0.10"]);
  assert.match(decodeMarketReplay(raw, "funding-lots").heading, /^950 of 1,000 shares funded; 50 not funded/);
  assert.match(decodeMarketReplay(raw, "funding-no-depth").heading, /^0 of 1,000 shares funded; 1,000 not funded/);
  assert.equal(decodeMarketReplay(raw, "funding-no-depth").reason, "The rest is not bought on credit: no shares are on offer.");
  // The 2,000 in the quote cases is the cash on hand, not an amount that was exchanged.
  assert.equal(fact(decodeMarketReplay(raw, "quote-fresh"), "Cash available to start"), "USD 2,000.00");
});

test("a quote at the limit qualifies and the 501 ms quote shows no nested figure", () => {
  const fresh = decodeMarketReplay(raw, "quote-fresh");
  assert.equal(fresh.heading, "Quote qualifies on paper: USD 1,000.00 comes back as USD 1,016.32");
  assert.match(fresh.note, /USD 16\.32 difference is a hand-made control/);
  const stale = decodeMarketReplay(raw, "quote-stale");
  assert.deepEqual([stale.state, stale.code, fact(stale, "Size on offer checked")], ["refused", "PARENT_STALE_QUOTE", "No"]);
  assert.match(stale.heading, /quote gb-us is 501 ms old and the limit is 500 ms/);
  assert.deepEqual(stale.table.rows[2], ["gb-us", "GBP and USD", "999", "501", "No"]);
  assert.doesNotMatch(shown(stale), /1,016|16\.32|635/);
  for (const name of ["Amount returned if every exchange fills", "Cash in USD", "Profit or loss"]) assert.match(fact(stale, name), /^Not shown/);
  const gap = decodeMarketReplay(raw, "quote-clock-gap");
  assert.deepEqual([gap.code, fact(gap, "Gap between quote clocks")], ["BOOK_CLOCK_SKEW", "80 ms; the limit is 75 ms"]);
  const large = decodeMarketReplay(raw, "quote-too-large");
  assert.deepEqual([large.code, fact(large, "Size on offer checked")], ["SIZE_EXCEEDS_DISPLAYED_DEPTH", "Yes"]);
  for (const view of [gap, large]) assert.doesNotMatch(shown(view), /1,016|16\.32|635/);
});

test("currency with no price is kept apart from cash and profit is withheld, not zero", () => {
  const view = decodeMarketReplay(raw, "quote-no-exit");
  assert.equal(view.state, "withheld");
  assert.equal(view.heading, "Profit withheld: GBP 635.20 is held and has no price");
  assert.deepEqual([fact(view, "Cash in USD"), fact(view, "Held in another currency, with no price"), fact(view, "Profit or loss")], ["USD 0.00", "GBP 635.20", WITHHELD]);
  assert.equal(view.note, undefined);
});

test("unknown and repeated selections are refused", () => {
  for (const selection of ["", "missing", "__proto__", ["windows-repeat"], ["windows-repeat", "funding-fee"]]) {
    assert.equal(readMarketReplay(selection).kind, "unavailable", JSON.stringify(selection));
  }
  assert.equal(readMarketReplay().kind, "ready");
  assert.deepEqual([...PORTFOLIO_KEYS], ["step", "drift", "override", "receipt", "state"]);
});

test("changed bytes and resealed records that disagree with their input are refused", () => {
  const bytes = structuredClone(raw);
  bytes.cases[0].outcome.json = bytes.cases[0].outcome.json.replace('"-1"', '"1"');
  assert.throws(() => decodeMarketReplay(bytes), /digest/);
  const tampered = [
    ["windows-repeat", "outcome", (value) => { value.result.linkedWindowReturnFraction.numerator = "21"; }],
    ["windows-repeat", "outcome", (value) => { value.result.duplicateRows = 0; }],
    ["windows-repeat", "outcome", (value) => { value.result.windows[0].returnFraction.numerator = "2"; }],
    ["windows-repeat", "outcome", (value) => { value.result.version = "market-replay-funding-reference-9.9.9"; }],
    ["windows-repeat", "input", (value) => { value.plan.replay[0].endMs = 19; }],
    ["windows-repeat", "input", (value) => { value.observations[0].closingEquityMinor = "12000"; value.observations[2].closingEquityMinor = "12000"; }],
    ["windows-missing", "outcome", (value) => { value.result.linkedWindowReturnFraction = { numerator: "-1", denominator: "10" }; }],
    ["windows-exhausted", "outcome", (value) => { value.result.firstExhaustedWindow = null; }],
    ["windows-plan-changed", "input", (value) => { value.plan.calibration[0].endMs = 10; }],
    ["windows-conflict", "input", (value) => { value.observations[2].closingEquityMinor = "11000"; }],
    ["funding-fee", "outcome", (value) => { value.result.fundedShares = 1000; value.result.residualShares = 0; }],
    ["funding-fee", "outcome", (value) => { value.result.cashAfterMinor.numerator = "11"; }],
    ["funding-lots", "input", (value) => { value.displayedAskShares = 900; }],
    // Fewer shares than the cash, lots and size on offer allow, with every amount made consistent, is still not the recorded answer.
    ["funding-fee", "outcome", (value) => {
      Object.assign(value.result, { fundedShares: 998, residualShares: 2, debitMinor: { numerator: "9989980", denominator: "1" },
        feeMinor: { numerator: "9980", denominator: "1" }, cashAfterMinor: { numerator: "10020", denominator: "1" } });
    }],
    ["windows-carried-gap", "outcome", (value) => { value.result.windows[1].carriedEquityGapMinor = "-1"; }],
    ["windows-carried-gap", "outcome", (value) => { delete value.result.windows[1].carriedEquityGapMinor; value.result.status = "incomplete"; }],
    ["windows-repeat", "outcome", (value) => { value.result.status = "incomplete"; value.result.linkedWindowReturnFraction = null; }],
    ["windows-exhausted", "outcome", (value) => { value.result.windows[1] = { ...value.result.windows[1], status: "missing", observed: false }; }],
    ["windows-missing", "outcome", (value) => { value.result.windows[1].recordingReceiptId = "other"; }],
    ["quote-fresh", "outcome", (value) => { value.result.cycles[0].partial.portfolioPnlStartCurrency.numerator = "409"; }],
    ["quote-fresh", "input", (value) => { value.config.depthInput.books[2].timestampMs = 999; }],
    ["quote-stale", "outcome", (value) => { value.result.cycles[0].staleQuoteIds = []; }],
    ["quote-clock-gap", "outcome", (value) => { value.result.cycles[0].bookSkewMs = 70; }],
    ["quote-no-exit", "outcome", (value) => { value.result.cycles[0].partial.portfolioPnlStartCurrency = { numerator: "0", denominator: "1" }; }],
  ];
  for (const [id, part, change] of tampered) assert.throws(() => decodeMarketReplay(resealed(id, part, change), id), /does not agree/, `${id} ${part} ${change}`);
  // A refused quote cannot carry an amount at all: the record shape has no place for one.
  const leaked = resealed("quote-stale", "outcome", (value) => { value.result.cycles[0].fullFillStartAmount = { numerator: "25408", denominator: "25" }; });
  assert.throws(() => decodeMarketReplay(leaked, "quote-stale"));
  assert.equal(readMarketReplay("quote-stale").kind, "ready");
});
