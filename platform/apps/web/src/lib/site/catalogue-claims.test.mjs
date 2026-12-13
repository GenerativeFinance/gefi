import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// #328: every public catalogue summary (/explore/models/[slug] lead and meta description) is a
// research specification. No federated network, live data feed, bank connection or real-time
// service exists, so a summary may name one only as proposed, unavailable or absent.
const leads = JSON.parse(readFileSync(new URL("./model-leads.json", import.meta.url), "utf8"));

// Held for another writer: alt-data-alpha-scanner is being rewritten by its owner in #676, and
// startup-runway-tracker sits beside #789's strategy-construction-engine entry, which merges first.
// Each joins this check once that PR lands.
const OWNED_ELSEWHERE = new Set(["alt-data-alpha-scanner", "startup-runway-tracker"]);

const unsupported = (text) => {
  const found = [];
  if (/federat/i.test(text) && !/unavailable|no federated network/i.test(text)) found.push("federated, not marked unavailable");
  if (/(?<!\b(?:not|no) )\blive\b(?![- ]adjustable)/i.test(text)) found.push("live");
  if (/\blive-adjustable\b/i.test(text)) found.push("live-adjustable");
  if (/(?<!\b(?:not|no) )\breal-time\b/i.test(text)) found.push("real-time");
  if (/\bfrom (?:high-frequency )?alternative data\b/i.test(text)) found.push("alternative data as input");
  return found;
};

test("no catalogue summary presents federated, live or real-time capability as present", () => {
  const failures = Object.entries(leads)
    .filter(([slug]) => !OWNED_ELSEWHERE.has(slug))
    .map(([slug, text]) => [slug, unsupported(text)])
    .filter(([, found]) => found.length);
  assert.deepEqual(failures, []);
});

test("summaries state the evidence that bounds them", () => {
  assert.match(leads["claim-fraud-vision"], /no trained vision model/);
  assert.match(leads["mortgage-default-prepay"], /registered synthetic study failed/);
  assert.match(leads["macro-nowcast"], /No registered accuracy study has run/);
});

test("controls: the checker flags the retired wording and accepts bounded wording", () => {
  for (const retired of [
    "Scores claim photos, benchmarked against a federated insurer network.",
    "an out-of-sample chart that separates training fit from live performance.",
    "a repricing-gap table and live behavioural-assumption toggles.",
    "Real-time nowcast of US, UK, and EU GDP from high-frequency alternative data.",
    "Live cash and burn projecting a runway date.",
    "redrawing live against exit value",
  ]) assert.notDeepEqual(unsupported(retired), [], retired);
  for (const bounded of [
    "A federated PME benchmark is proposed but unavailable: no federated network exists.",
    "Its studies so far use synthetic markets, not live or historical prices.",
    "No live trading record exists.",
    "no real-time or alternative-data feed is connected.",
  ]) assert.deepEqual(unsupported(bounded), [], bounded);
});
