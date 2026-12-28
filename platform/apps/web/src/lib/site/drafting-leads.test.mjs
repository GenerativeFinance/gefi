import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

// #328 (CMT-08), #1288, #1290: catalogue summaries must not describe a language model, data connection or filing
// action that does not exist. Evidence on the platform side:
// - drafting: no `planner` is configured, so apps/api/src/generative/service.ts records `model_provider_unavailable`;
// - data and filing: the `limitations` of each model's declaration in services/quant-engine/declarations.
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const leads = JSON.parse(read("./model-leads.json"));
const platform = "../../../../../";

const DRAFTING = {
  "gefi-copilot": /no language model is connected, so no answers are generated/,
  "ic-credit-memo-generator": /no language model is connected, so no memo text is drafted/,
  "board-lp-report-generator": /no language model is connected, so no report text is drafted/,
  "scenario-narrative-engine": /no language model is connected, so no prose is written/,
  "disclosure-drafter": /no language model is connected, and nothing is drafted or filed/,
};
/** Summary bound, and the declared limitation it rests on. */
const UNCONNECTED = {
  "commodities-flow-nowcast": [/no satellite, AIS or customs feed is connected/, "commodity-flow-interface-1.0.0", /Does not retrieve AIS\/customs\/satellite observations/],
  "kyb-graph": [/No registry is queried and no sanctions or PEP screening is performed/, "kyb-graph-1.0.0", /no registry lookup, identity authentication or screening is performed/],
  "tax-residency-classifier": [/no real treaty rules are included and CRS\/FATCA reportability is not assessed/, "tax-residency-1.0.0", /reportability, which is not assessed[^]*ships no jurisdiction or treaty rule pack/],
  "trade-finance-doc-ai": [/sanctions screening and goods classification are not performed/, "trade-document-review-1.0.0", /not legal findings, sanctions screening or goods classification/],
  "transaction-monitoring-explainer": [/no SAR is drafted or filed and no model is retrained/, "tm-explainer-claim-review-1.0.0", /not a language model, classifier, AML conclusion, regulatory filing/],
  "vendor-risk-aiops": [/no vendor is monitored and no incident feed is connected/, "vendor-risk-1.0.0", /incident feeds and vendor identities are caller-supplied/],
};
const OTHER = {
  "regulatory-change-summariser": /no regulator source is monitored/,
  "transformer-sentiment-alpha": /no transformer is run, no news feed is connected/,
};

/** Present-tense wording that names a missing language model, feed, registry check or filing action as working. */
const RETIRED = [
  /^Drafts\b/, /^Turns an? stress-test run into prose/, /^Chat surface\b/, /\bdrafted from\b/, /\bdraft MD&A and risk-factor language out\b/,
  /^Watches\b/, /\bfrom satellite, AIS\b/, /\bcross-checked against registries\b/, /\bone-click SAR\b/, /\bback into retraining\b/,
  /\bcontinuous monitoring\b/, /\bshowing the tie-breaker trace and CRS\/FATCA reportability\b/, /^News wires\b/, /^Reads bills of lading\b/,
];
const retired = (text) => RETIRED.filter((pattern) => pattern.test(text)).map(String);

test("no summary uses the retired wording", () => {
  for (const [slug, lead] of Object.entries(leads)) assert.deepEqual(retired(lead), [], slug);
});

test("the five drafting summaries say what exists and that no language model is connected", () => {
  for (const [slug, bound] of Object.entries(DRAFTING)) {
    assert.match(leads[slug], /^Research specification for /, slug);
    assert.match(leads[slug], bound, slug);
  }
});

test("the drafting bound still holds: the API service is built without a planner", () => {
  assert.match(read(`${platform}apps/api/src/generative/service.ts`), /!options\.planner\?'model_provider_unavailable'/);
  const dir = new URL(`${platform}apps/api/src/`, import.meta.url);
  // Only the service that accepts the option, and tests, may name one. A configured planner makes these summaries stale.
  const named = readdirSync(dir, { recursive: true }).map((f) => String(f).replaceAll("\\", "/"))
    .filter((f) => f.endsWith(".ts") && !/\.test\.ts$|fixture\.ts$|test-support\.ts$/.test(f))
    .filter((f) => /\bplanner\b/.test(readFileSync(new URL(f, dir), "utf8")));
  assert.deepEqual(named, ["generative/service.ts"]);
});

test("each unconnected-source summary rests on a declared limitation", () => {
  for (const [slug, [bound, version, limitation]] of Object.entries(UNCONNECTED)) {
    assert.match(leads[slug], bound, slug);
    const path = `${platform}services/quant-engine/declarations/${version}.json`;
    assert.ok(existsSync(new URL(path, import.meta.url)), version);
    assert.match(JSON.parse(read(path)).limitations.join("\n"), limitation, version);
  }
  for (const [slug, bound] of Object.entries(OTHER)) assert.match(leads[slug], bound, slug);
});

const RETIRED_SUMMARIES = [
  "Chat surface over your portfolio and subscribed models, where every numeric claim carries a run id that resolves to its audit-log proof.",
  "Drafts investment-committee and credit memos from a deal file, with every figure linked back to the model run that produced it.",
  "Quarterly LP letters and board decks drafted from Fund Performance Engine records, with GIPS-aware language and auto-inserted past-performance disclaimers.",
  "Turns a stress-test run into prose in three registers — board summary, regulator submission, internal deep-dive — with every sentence linked to the figures it describes.",
  "Financials in, draft MD&A and risk-factor language out — redlined against the prior filing, watermarked for counsel, and never filed by the model.",
  "Nowcasts physical commodity flows across energy, metals, and agriculture from satellite, AIS, and customs-manifest data, with a price-impact estimate per corridor.",
  "Traces ultimate beneficial ownership through corporate structures, cross-checked against registries in four jurisdictions with sanctions and PEP screening.",
  "Watches SEC, FCA, ESMA, MAS, and ADGM sources and delivers plain-language change digests tagged by impact to your own policies.",
  "Determines tax residency from days present, ties, and applicable treaty, showing the tie-breaker trace and CRS/FATCA reportability.",
  "Reads bills of lading, letters of credit, and inspection certificates. Flags discrepancies, sanctions risk, and dual-use goods.",
  "Turns AML alerts into plain-language rationales with a typology tag and a one-click SAR draft, and feeds analyst dispositions back into retraining.",
  "News wires, earnings calls and analyst commentary into a tradeable position signal — with per-source attribution for every day's signal. Signals only.",
  "Composite vendor risk across financial, cyber, and concentration dimensions, with continuous monitoring and contract-clause flags.",
];

test("control: every retired summary is rejected", () => {
  for (const text of RETIRED_SUMMARIES) assert.notDeepEqual(retired(text), [], text);
});
