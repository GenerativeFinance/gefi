import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// #328 / #163–#180: public catalogue summaries for market models are research specifications.
// Their retained studies (platform/evaluation/results/gfm51…gfm68) use synthetic or seeded data,
// and no federated network or market-data feed exists, so a summary must not claim live data,
// federated inputs or historical-tick evidence as a present capability.
const leads = JSON.parse(readFileSync(new URL("./model-leads.json", import.meta.url), "utf8"));

const LIVE_OR_FEDERATED = [
  /\blive (?:equity curve|spread|z-score|prices?|data|feed|signal)/i,
  /\blive-adjustable\b/i,
  /\bbenchmarked against federated\b/i,
  /\b(?:a|and a|with a) federated (?:crowding|consensus|score)\b/i,
  /\bover historical tick data\b/i,
];
const claims = (text) => LIVE_OR_FEDERATED.filter((pattern) => pattern.test(text)).map(String);

const MARKET = [
  "trend-following-engine", "cross-sectional-mean-reversion", "breakout-signal-engine", "reversal-detector",
  "global-macro-signal-engine", "carry-trade-optimizer", "statistical-arbitrage-engine", "pairs-trading-engine",
  "convertible-arbitrage-modeler", "fixed-income-arbitrage-engine", "merger-arbitrage-tracker",
  "fx-triangular-arbitrage-scanner", "calendar-spread-optimizer", "options-vol-arb-engine", "market-making-engine",
  "hft-signal-research-engine", "multifactor-ranking-engine", "momentum-factor-screener", "rl-execution-agent",
];

test("market model summaries claim no live data, federated input or historical-tick evidence", () => {
  for (const slug of MARKET) {
    assert.ok(typeof leads[slug] === "string", `${slug} has a summary`);
    assert.deepEqual(claims(leads[slug]), [], slug);
  }
});

test("unavailable federated comparisons and synthetic evidence are stated plainly", () => {
  assert.match(leads["global-macro-signal-engine"], /unavailable: no federated network exists/);
  assert.match(leads["statistical-arbitrage-engine"], /unavailable because no federated positioning data exists/);
  assert.match(leads["hft-signal-research-engine"], /public synthetic seeded order-book data/);
  assert.match(leads["trend-following-engine"], /synthetic markets, not live or historical prices/);
});

test("controls: the checker rejects the retired claims and accepts bounded wording", () => {
  for (const retired of [
    "signals with a live equity curve and per-instrument signal strength",
    "benchmarked against federated consensus positioning",
    "and a federated crowding score",
    "with a live spread z-score against entry/exit bands",
    "intensity signals over historical tick data",
    "contribution bars and live-adjustable weights",
  ]) assert.notDeepEqual(claims(retired), [], retired);
  for (const permitted of [
    "A comparison with federated consensus positioning is proposed but unavailable: no federated network exists.",
    "Signals only — GeFi does not place or route orders.",
    "not live microsecond execution, which GeFi's infrastructure does not provide.",
  ]) assert.deepEqual(claims(permitted), [], permitted);
});
