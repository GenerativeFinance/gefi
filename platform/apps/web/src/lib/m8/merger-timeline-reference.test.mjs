// GF-M61 (#173) retained merger-term readback.
//
// Independently recomputes, in exact BigInt rationals, every retained signal value in the committed #921 web
// extract from the first-published terms, the retained market mark, the declared scenario assumptions and the
// byte-pinned #823 protocol's failure value. It imports neither the producer nor the reader's arithmetic; only the
// pinned source identity (SOURCES) is taken from the extract builder. Nothing is rescored or rewritten.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { SOURCES } from "../../../scripts/build-merger-timeline.mjs";

const extract = JSON.parse(readFileSync(new URL("./merger-timeline-evidence.json", import.meta.url)));
const archive = extract.payload;
const protocolBytes = readFileSync(new URL(`../../../../../../${SOURCES.protocol.path}`, import.meta.url));

// --- exact rationals -------------------------------------------------------------------------------------------
const gcd = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
const q = (n, d = 1n) => {
  if (d === 0n) throw new Error("zero_denominator");
  if (d < 0n) [n, d] = [-n, -d];
  const g = gcd(n, d) || 1n;
  return { n: n / g, d: d / g };
};
const dec = (s) => {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) throw new Error(`not_a_decimal:${s}`);
  const frac = m[3] ?? "";
  const n = BigInt(m[2] + frac) * (m[1] ? -1n : 1n);
  return q(n, 10n ** BigInt(frac.length));
};
const add = (a, b) => q(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a, b) => q(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a, b) => q(a.n * b.n, a.d * b.d);
const retainedQ = (r) => {
  assert.match(r.numerator, /^-?\d+$/);
  assert.match(r.denominator, /^\d+$/);
  return q(BigInt(r.numerator), BigInt(r.denominator));
};
const same = (a, b) => a.n === b.n && a.d === b.d;

// --- independent readback ------------------------------------------------------------------------------------
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function loadFailureValues(bytes) {
  if (sha256(bytes) !== SOURCES.protocol.sha256) throw new Error("merger_readback_protocol_mismatch");
  const protocol = JSON.parse(bytes);
  if (protocol.studyId !== archive.studyId || protocol.attemptId !== archive.attemptId) throw new Error("merger_readback_study_mismatch");
  return new Map(protocol.deals.map((d) => [d.id, d.failureValue]));
}

// First publication inclusive: the latest term published on or before the cutoff. Effective date never selects.
function activeTermsAt(terms, cutoff) {
  const visible = terms.filter((t) => t.publishedDate <= cutoff);
  if (visible.length === 0) return null;
  return visible.reduce((best, t) => (t.publishedDate >= best.publishedDate ? t : best));
}

function recompute(deal, failureValue, assumptions, select = activeTermsAt) {
  const terms = select(deal.terms, deal.cutoff);
  if (!terms) return null;
  const target = dec(deal.market.targetPrice);
  const consideration = add(dec(terms.cashPerShare), mul(dec(terms.exchangeRatio), dec(deal.market.acquirerPrice)));
  const discount = dec(assumptions.discountFactor);
  const cost = dec(assumptions.fixedCostPerShare);
  return {
    activeTermsId: terms.id,
    consideration,
    spread: sub(consideration, target),
    closeNet: sub(sub(mul(discount, consideration), target), cost),
    failureNet: sub(sub(mul(discount, dec(failureValue)), target), cost),
  };
}

function readback(arch, bytes, select) {
  const failure = loadFailureValues(bytes);
  const mismatches = [];
  for (const deal of arch.deals) {
    if (!deal.retained) continue;
    assert.ok(failure.has(deal.id), `protocol failure value for ${deal.id}`);
    // Retained signal must use the market mark available at its own cutoff.
    if (deal.market.publishedDate > deal.cutoff || deal.retained.cutoff !== deal.cutoff) mismatches.push(`${deal.id}:cutoff`);
    const got = recompute(deal, failure.get(deal.id), arch.scenarioAssumptions, select);
    if (!got) { mismatches.push(`${deal.id}:no_terms`); continue; }
    if (got.activeTermsId !== deal.retained.activeTermsId) mismatches.push(`${deal.id}:activeTermsId`);
    for (const k of ["consideration", "spread", "closeNet", "failureNet"])
      if (!same(got[k], retainedQ(deal.retained[k]))) mismatches.push(`${deal.id}:${k}`);
  }
  return mismatches;
}

// --- checks --------------------------------------------------------------------------------------------------
test("protocol bytes match the extract's pinned #823 source identity", () => {
  assert.equal(sha256(protocolBytes), SOURCES.protocol.sha256);
  assert.equal(archive.sources.protocol.sha256, SOURCES.protocol.sha256);
  assert.equal(archive.producer.version, "merger-arbitrage-spread-1.0.0");
});

test("every retained signal value is reproduced exactly from first-published terms, mark and scenario", () => {
  assert.deepEqual(readback(archive, protocolBytes), []);
  const failure = loadFailureValues(protocolBytes);
  const rows = Object.fromEntries(archive.deals.filter((d) => d.retained).map((d) => {
    const r = recompute(d, failure.get(d.id), archive.scenarioAssumptions);
    const f = (x) => (x.d === 1n ? `${x.n}` : `${x.n}/${x.d}`);
    return [d.id, [r.activeTermsId, f(r.consideration), f(r.spread), f(r.closeNet), f(r.failureNet)]];
  }));
  // Hand-checked table (USD per target share): consideration = cash + ratio x acquirer; spread = consideration - target;
  // closeNet = 0.99 x consideration - target - 0.20; failureNet = 0.99 x failureValue - target - 0.20.
  assert.deepEqual(rows, {
    completed: ["v1", "50", "2", "13/10", "-529/50"],
    withdrawn: ["v1", "258/5", "23/5", "971/250", "-251/20"],
    "delayed-completed": ["v1", "48", "3", "58/25", "-239/25"],
    "repriced-completed": ["v2", "46", "2", "67/50", "-527/50"],
    "repriced-withdrawn": ["v1", "50", "4", "33/10", "-1353/100"],
    "delayed-unresolved": ["v1", "47", "4", "333/100", "-1053/100"],
  });
});

test("first-publication boundary is inclusive and never selected by effective date", () => {
  const byId = Object.fromEntries(archive.deals.map((d) => [d.id, d]));
  // v2 effective 2027-05-02, published on the cutoff day 2027-05-10: included.
  assert.equal(activeTermsAt(byId["repriced-completed"].terms, "2027-05-10").id, "v2");
  assert.equal(activeTermsAt(byId["repriced-completed"].terms, "2027-05-09").id, "v1");
  // v2 effective 2027-06-01 but published 2027-06-10, after the 2027-06-05 cutoff: excluded.
  assert.equal(activeTermsAt(byId["repriced-withdrawn"].terms, "2027-06-05").id, "v1");
  // Terms effective 2027-05-01 but published 2027-05-05: nothing is visible at the 2027-05-02 cutoff.
  assert.equal(activeTermsAt(byId["pre-public-announcement"].terms, "2027-05-02"), null);
});

test("withdrawn, repriced-withdrawn and delayed-unresolved rows stay retained with terminal/unscored reasons", () => {
  const byId = Object.fromEntries(archive.deals.map((d) => [d.id, d]));
  const failure = loadFailureValues(protocolBytes);
  const protocol = JSON.parse(protocolBytes);
  assert.deepEqual([...new Set(protocol.deals.map((d) => d.cohort))].sort(), ["completed", "delayed", "repriced", "withdrawn"]);
  assert.equal(failure.size, 7);

  for (const id of ["withdrawn", "repriced-withdrawn"]) {
    const d = byId[id];
    assert.ok(d.retained, `${id} keeps its retained signal`);
    assert.equal(d.terminal.status, "withdrawn");
    assert.ok(d.terminal.publishedDate > d.cutoff, `${id} withdrawal is not visible at its signal cutoff`);
    assert.ok(archive.brier.cases.some((c) => c.dealId === id && c.target === 0), `${id} scored as a failed deal`);
  }
  const unresolved = byId["delayed-unresolved"];
  assert.ok(unresolved.retained);
  assert.equal(unresolved.unscoredReason, "terminal_label_after_evaluation_cutoff");
  assert.ok(unresolved.terminal.publishedDate > archive.labelCutoff, "settlement is not public at the label cutoff");
  assert.ok(!archive.brier.cases.some((c) => c.dealId === "delayed-unresolved"));
  // Conditional consideration is a scenario quantity; the settled value is not a retained signal field.
  assert.ok(!Object.keys(unresolved.retained).some((k) => /settle|realiz|realis/i.test(k)));

  const early = byId["pre-public-announcement"];
  assert.equal(early.retained, null);
  assert.equal(early.signalUnavailable, "no_public_announcement");
  assert.equal(early.unscoredReason, "no_signal_at_cutoff");
});

test("population, signal, scored and unscored counts and unavailable metrics stay explicit", () => {
  const counts = [
    archive.deals.length,
    archive.deals.filter((d) => d.retained).length,
    archive.brier.cases.length,
    archive.deals.filter((d) => d.unscoredReason).length,
  ];
  assert.deepEqual(counts, [7, 6, 5, 2]);
  assert.deepEqual(
    [archive.measured.population, archive.measured.signalCount, archive.measured.scoredLabels, archive.measured.retainedUnscored],
    [7, 6, 5, 2],
  );
  assert.equal(archive.measured.spreadAndScenarioMismatches, 0);
  assert.equal(archive.empiricalStatus, "not_run");
  assert.equal(archive.dataClass, "public_synthetic_hand_constructed");
  assert.ok(archive.unmeasured.includes("empirical completion calibration and forecasting skill"));
  assert.ok(archive.unmeasured.includes("investable or hedged returns"));
  // No collar regime exists in this population: terms rows carry only cash and a fixed exchange ratio.
  for (const d of archive.deals) for (const t of d.terms)
    assert.deepEqual(Object.keys(t).sort(), ["cashPerShare", "effectiveDate", "exchangeRatio", "id", "publishedDate", "sourcePointer"]);
});

test("corruptions are detected: mutated failureNet, effective-date selection, protocol bytes", () => {
  const mutated = structuredClone(archive);
  mutated.deals.find((d) => d.id === "withdrawn").retained.failureNet.numerator = "-250";
  assert.deepEqual(readback(mutated, protocolBytes), ["withdrawn:failureNet"]);

  // Selecting the latest term by effective date leaks the unpublished repricing into the 2027-06-05 signal.
  const byEffective = (terms, cutoff) => {
    const eff = terms.filter((t) => t.effectiveDate <= cutoff);
    return eff.length ? eff.reduce((b, t) => (t.effectiveDate >= b.effectiveDate ? t : b)) : null;
  };
  assert.deepEqual(readback(archive, protocolBytes, byEffective), [
    "repriced-withdrawn:activeTermsId",
    "repriced-withdrawn:consideration",
    "repriced-withdrawn:spread",
    "repriced-withdrawn:closeNet",
  ]);

  const tampered = Buffer.from(protocolBytes.toString("utf8").replace('"failureValue": "35"', '"failureValue": "36"'));
  assert.notDeepEqual(tampered, protocolBytes);
  assert.throws(() => readback(archive, tampered), /merger_readback_protocol_mismatch/);
});
