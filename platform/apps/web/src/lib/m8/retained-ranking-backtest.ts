import protocol from "../../../../../evaluation/protocols/gfm67-ranking-walk-forward-v1.json";
import report from "../../../../../evaluation/results/gfm67-ranking-walk-forward/final-attempt-1.json";

const githubSource = "https://github.com/GenerativeFinance/gefi/blob";
const reportCommit = "d10b11f2f33c22eaadb12027b562d8e110932397";
const advantage = report.contract.metrics.find((metric) => metric.id === "net-spread-advantage");
const scoring = report.contract.metrics.find((metric) => metric.id === "scored-window-share");

if (advantage?.interval?.length !== 2 || scoring === undefined) {
  throw new Error("The retained GF-M67 final report must include paired uncertainty and final window coverage.");
}

const development = protocol.partitions.development.windows;
const methodLabels: Record<keyof typeof report.methods, string> = {
  globalRaw: "Global unclipped multifactor",
  globalWinsor: "Global winsorized multifactor",
  momentumOnly: "Momentum-only",
  sectorWinsor: "Sector-winsorized multifactor",
};
const primary = protocol.comparison.primary as keyof typeof report.methods;
const comparator = protocol.comparison.baseline as keyof typeof report.methods;

// One row per final window, read from the committed report. The model and the comparator must describe the same windows,
// and each pair must equal the report's own paired difference, or the page is not built.
const pairs = report.methods[primary].periods.map((model, index) => {
  const other = report.methods[comparator].periods[index];
  const difference = report.pairedNetSpreadDifference[index];
  if (other?.periodId !== model.periodId || difference === undefined
    || Math.abs(model.topMinusBottomNet - other.topMinusBottomNet - difference) > 1e-12) {
    throw new Error("The retained GF-M67 final report must pair the model and the comparator window by window.");
  }
  const coverage = JSON.stringify(model.coverage) === JSON.stringify(other.coverage) && model.partialCoverageCount === other.partialCoverageCount;
  if (!coverage) throw new Error("The retained GF-M67 final report must score the same names for the model and the comparator.");
  return { model, other, difference };
});
if (pairs.length !== report.pairedNetSpreadDifference.length || pairs.length !== report.methods[comparator].periods.length) {
  throw new Error("The retained GF-M67 final report must hold one paired difference for each window.");
}
// The same names are scored in every window, so the page states these once.
const [first] = pairs;
const sameNames = pairs.every(({ model }) => model.coverage.ranked === first.model.coverage.ranked
  && model.coverage.universe === first.model.coverage.universe && model.partialCoverageCount === first.model.partialCoverageCount);
if (!sameNames) throw new Error("The retained GF-M67 final report must score the same number of names in every window.");
const cost = Number(protocol.metrics.costPerReplacedLeg);
const leg = (period: (typeof pairs)[number]["model"]) => ({
  netSpread: period.topMinusBottomNet,
  grossSpread: period.topMinusBottom,
  rankCorrelation: period.rankInformationCoefficient,
  topTurnover: period.topTurnover,
  bottomTurnover: period.bottomTurnover,
  cost: cost * (period.topTurnover + period.bottomTurnover),
  rankAndSourceSha256: period.rankAndSourceSha256,
});
const aheadCount = pairs.filter(({ difference }) => difference > 0).length;
const sensitivity = (Object.keys(report.methods) as (keyof typeof report.methods)[])
  .filter((method) => method !== primary && method !== comparator)
  .map((method) => ({ name: methodLabels[method], netSpread: report.methods[method].summary.meanTopMinusBottomNet }));

// The development report is not copied into the web image (infra/docker/Dockerfile.web), so its few figures are kept
// here with the file's SHA-256. retained-ranking-backtest.test.mjs reads the committed file and checks every one.
const developmentCommit = "712533194584db07ba0fbb3796cc1360077ed9d1";
const developmentAttempt = {
  attempt: "development-attempt-1",
  status: "inconclusive",
  windows: 6,
  advantage: { value: 0.016016666666666665, low: -0.004970833333333336, high: 0.032690277777777776 },
  url: githubSource + "/" + developmentCommit + "/platform/evaluation/results/gfm67-ranking-walk-forward/development-attempt-1.json",
  sha256: "c99bfb1a6b9a235656e8a5b6570f465f96d1298a7a700bd7620db79d9b6d4c21",
};

export const rankingBacktest = {
  model: protocol.catalogueExperimentId,
  modelVersion: protocol.producer.ranking,
  experiment: report.experimentId,
  attempt: "final-attempt-1",
  protocol: protocol.id + "-" + protocol.version,
  status: report.status,
  scope: report.scope,
  firms: report.dataset.firms,
  scoredWindows: report.methods[primary].summary.periodsWithIc,
  declaredWindows: scoring.denominator,
  development: {
    windows: development.length,
    start: development[0].outcomeStart,
    end: development[development.length - 1].outcomeEnd,
  },
  windows: pairs.map(({ model, other, difference }) => ({
    id: model.periodId,
    cutoff: model.publishedCutoff,
    start: model.outcomeStartDate,
    end: model.outcomeEndDate,
    model: leg(model),
    comparator: leg(other),
    difference,
    ahead: difference > 0 ? "model" as const : difference < 0 ? "comparator" as const : "neither" as const,
    tooNewExcluded: model.coverage.lookAheadObservationsExcluded,
    tooOldExcluded: model.coverage.staleObservationsExcluded,
  })),
  windowSummary: {
    modelAhead: aheadCount,
    modelBehind: pairs.filter(({ difference }) => difference < 0).length,
    modelNetLoss: pairs.filter(({ model }) => model.topMinusBottomNet < 0).map(({ model }) => model.periodId),
  },
  names: {
    scored: first.model.coverage.ranked,
    eligible: first.model.coverage.universe,
    partialFactorData: first.model.partialCoverageCount,
  },
  attempts: {
    development: developmentAttempt,
    final: { attempt: "final-attempt-1", status: report.status, windows: scoring.denominator },
  },
  sensitivity,
  limitations: report.limitations,
  primary: {
    name: methodLabels[primary],
    netSpread: report.methods[primary].summary.meanTopMinusBottomNet,
  },
  comparator: {
    name: methodLabels[comparator],
    rule: protocol.comparison.rule,
    netSpread: report.methods[comparator].summary.meanTopMinusBottomNet,
  },
  advantage: {
    value: advantage.value,
    low: advantage.interval[0],
    high: advantage.interval[1],
    confidence: protocol.bootstrap.level,
  },
  costPerLegReplacement: Number(protocol.metrics.costPerReplacedLeg),
  maxFilingAgeDays: protocol.cutoffPolicy.maxAgeDays,
  reportUrl: githubSource + "/" + reportCommit + "/platform/evaluation/results/gfm67-ranking-walk-forward/final-attempt-1.json",
  reportSha256: "68b17292d67744e253ac95bdf869a3ee26c4c27625c062a9c42dfa018a55a0a5",
  protocolUrl: githubSource + "/" + report.protocolCommit + "/platform/evaluation/protocols/gfm67-ranking-walk-forward-v1.json",
  protocolSha256: report.protocolSha256,
};
