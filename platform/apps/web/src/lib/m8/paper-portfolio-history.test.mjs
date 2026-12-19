import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PF_01 } from "./fixtures.ts";
import {
  PF01_JOURNAL, PF01_JOURNAL_MISSING_INCOME, MONTH_END_CLOSES, benchmarkReturns, cashEffect, dayMonthYear, journalTableRows, matchesJournal,
  maxDrawdown, monthEndValues, novemberAttribution, performance, performanceTableRows, reconcileJournal, riskSummary, sampleStdev, signedMoney,
} from "./paper-portfolio-history.ts";

const board = JSON.parse(readFileSync(new URL("./paper-portfolio-board.json", import.meta.url), "utf8"));
const strings = rows => rows.map(r => r.filter(c => typeof c === "string"));
const pct = (f, d = 2) => (f * 100).toFixed(d);

test("journal: nine entries, running cash from 0.00 ends at PF-01 cash 12,750.00", () => {
  const rec = reconcileJournal();
  assert.equal(PF01_JOURNAL.length, 9);
  assert.deepEqual(rec.rows.map(r => r.runningCash), [60000, 35691, 23787, 7687, 49687, 34847, 23608.5, 12736.5, 12750]);
  assert.equal(rec.funding, PF_01.netDeposits);
  assert.equal(rec.buys, 89263.5);
  assert.equal(rec.income, PF_01.income);
  assert.equal(rec.fees, 0);
  assert.equal(rec.closingCash, PF_01.cash);
  assert.equal(rec.difference, 0);
  assert.equal(rec.reconciles, true);
  assert.equal(rec.holdingsAtCost, 89263.5);
  assert.equal(rec.realised, "None");
  assert.ok(rec.positions.every(p => p.matches), "journal positions equal PF-01 shares");
});

test("journal: cash effect signs and a missing fee blocks reconciliation", () => {
  assert.equal(cashEffect({ type: "Buy", quantity: 90, unitPrice: 270.1, fee: 1.5, amount: null }), -(90 * 270.1) - 1.5);
  assert.equal(cashEffect({ type: "Sell", quantity: 10, unitPrice: 100, fee: 2, amount: null }), 998);
  assert.equal(cashEffect({ type: "Income", amount: 13.5, fee: 0 }), 13.5);
  const missingFee = PF01_JOURNAL.map(e => e.id === "TXN-0002" ? { ...e, fee: null } : e);
  const rec = reconcileJournal(missingFee);
  assert.equal(rec.feesRecorded, false);
  assert.equal(rec.reconciles, false);
});

test("journal: missing 15 Oct income leaves an unexplained difference of −13.50 and lists it", () => {
  const rec = reconcileJournal(PF01_JOURNAL_MISSING_INCOME);
  assert.equal(rec.closingCash, 12736.5);
  assert.equal(rec.difference, -13.5);
  assert.equal(rec.reconciles, false);
  const rows = journalTableRows(rec);
  assert.deepEqual(rows.at(-1), ["—", "30 Nov 2026", "Unexplained difference", "—", "—", "—", "—", "−13.50", "Portfolio 12,750.00"]);
});

test("journal display rows equal the design fixture, including the mismatch state", () => {
  assert.deepEqual(strings(journalTableRows()), strings(board.screens.journal.rows));
  const mismatch = board.screens.journal.states.find(s => s.key === "mismatch");
  assert.deepEqual(strings(journalTableRows(reconcileJournal(PF01_JOURNAL_MISSING_INCOME))), strings(mismatch.rows));
});

test("journal search matches ID, symbol, type and alias words", () => {
  const count = q => PF01_JOURNAL.filter(e => matchesJournal(e, q)).length;
  assert.equal(count(""), 9);
  assert.equal(count("BND"), 2);
  assert.equal(count("txn-0007"), 1);
  assert.equal(count("buy"), 6);
  assert.equal(count("deposit"), 2);
  assert.equal(count("TSLA"), 0);
});

test("month-end values rebuild 30 Sep 101,844.50 and 30 Nov 108,204.00; a missing close is never zero", () => {
  const v = monthEndValues();
  assert.deepEqual(v.map(x => x.value), [60665, 61286, 101844.5, 105902.5, 108204]);
  assert.equal(v[2].holdings, 89108);
  const gap = monthEndValues({ ...MONTH_END_CLOSES, NVDA: [null, null, 120.6, null, 141.2] });
  assert.equal(gap[3].value, null);
  assert.deepEqual(gap[3].missing, ["NVDA"]);
});

test("time-weighted return removes funding: Sep −1.40%, linked +7.01% against BM-01 +6.34%", () => {
  const p = performance();
  assert.deepEqual(p.months.map(m => pct(m.ret)), ["1.11", "1.02", "-1.40", "3.98", "2.17"]);
  assert.deepEqual(p.months.map(m => pct(m.bench)), ["1.25", "1.46", "-2.51", "4.08", "2.02"]);
  assert.equal(pct(p.months[2].ret, 4), "-1.3956");
  assert.equal(pct(p.months[2].bench, 4), "-2.5122");
  assert.equal(pct(p.linked), "7.01");
  assert.equal(pct(p.benchLinked), "6.34");
  assert.equal(pct(p.difference), "0.67");
  assert.equal(p.gain, 6204);
  assert.equal(pct(p.mwr), "7.31");
  assert.equal(p.observations, 5);
});

test("performance: a missing 31 Oct close withholds Oct and Nov and the linked return", () => {
  const p = performance({ closes: { ...MONTH_END_CLOSES, NVDA: [null, null, 120.6, null, 141.2] } });
  assert.equal(p.months[3].ret, null);
  assert.equal(p.months[4].ret, null);
  assert.equal(p.linked, null);
  assert.notEqual(p.months[2].ret, null, "July to September stay visible");
  const nb = performance({ benchmark: false });
  assert.equal(nb.benchLinked, null);
  assert.equal(pct(nb.linked), "7.01");
});

test("performance display rows equal the design fixture", () => {
  assert.deepEqual(performanceTableRows(), board.screens.performance.rows);
});

test("benchmark BM-01 is 80% VTI / 20% BND price return", () => {
  const b = benchmarkReturns();
  assert.equal(pct(b[4]), "2.02");
  assert.equal(b.length, 5);
});

test("November attribution: contributions sum to +2.17%, active contributions to +0.15 pp", () => {
  const a = novemberAttribution();
  const row = s => a.rows.find(r => r.symbol === s);
  assert.equal(a.gain, 2301.5);
  assert.equal(pct(a.ret), "2.17");
  assert.equal(pct(row("NVDA").contribution), "0.69");
  assert.equal(row("BND").gain, -32);
  assert.equal(pct(row("VTI").weight), "24.25");
  assert.equal(pct(row("VTI").activeContribution), "-1.45");
  assert.equal(pct(a.cashWeight), "12.04");
  assert.equal(pct(a.activeTotal), "0.15");
});

test("risk: monthly volatility 1.96% over 5 observations, drawdown −1.40%, top three 55.22%, VTI 36.83% of variance", () => {
  const r = riskSummary();
  assert.equal(pct(r.monthlyVol), "1.96");
  assert.equal(r.observations, 5);
  assert.equal(r.annualised, null, "annualised volatility is withheld below 12 observations");
  assert.equal(pct(r.drawdown.drawdown), "-1.40");
  assert.equal(r.drawdown.from, "2026-08-31");
  assert.equal(r.drawdown.to, "2026-09-30");
  assert.equal(pct(r.topThreeWeight), "55.22");
  assert.deepEqual(r.shares.map(s => pct(s.share)), ["36.83", "21.89", "20.03", "18.93", "-0.24", "2.55"]);
  assert.deepEqual(r.shares.map(s => pct(s.vol)), ["4.23", "3.85", "3.80", "4.39", "0.08", "1.93"]);
  assert.equal(pct(r.portfolioVol), "2.79");
});

test("helpers: dates, signed money, stdev and drawdown edge cases", () => {
  assert.equal(dayMonthYear("2026-10-15"), "15 Oct 2026");
  assert.equal(signedMoney(-13.5), "−13.50");
  assert.equal(signedMoney(0), "0.00");
  assert.equal(signedMoney(42000), "+42,000.00");
  assert.equal(sampleStdev([1]), null);
  assert.equal(maxDrawdown([101, 102], ["a", "b"]).drawdown, 0);
});
