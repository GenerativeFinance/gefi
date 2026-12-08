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
  windows: report.methods[primary].periods.map((period) => ({
    id: period.periodId,
    cutoff: period.publishedCutoff,
    start: period.outcomeStartDate,
    end: period.outcomeEndDate,
  })),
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
