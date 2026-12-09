// Extract the viewer data from the exact study candidates. Fetch refs/pull/790/head
// and refs/pull/899/head from GenerativeFinance/gefi before regenerating.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../..", import.meta.url));
const repository = "https://github.com/GenerativeFinance/gefi/blob/";
const specs = {
  calibration: {
    revision: "7157b6512cd4d92386e05b7f19c70afb8957f13d",
    slug: "gfm64-svi-synthetic-holdout",
    experimentId: "GF-M64",
    title: "Surface calibration",
    resultSha256: "e12250ba7a9137a2225f8ba806c25b642f82e18cce2faf637186bff08073119f",
    inputPath: "results/gfm64-svi-synthetic-holdout/inputs.json",
  },
  "paper-hedge": {
    revision: "d48f714ca1071078390d6e0353816966259b62e3",
    slug: "gfm64-dated-paper-hedge",
    experimentId: "GF-M64-HEDGE",
    title: "Paper-hedge P&L",
    resultSha256: "d850aad15bb8f242d9e19aff823aa0505c01bcfc6fd9bc3450ad18a3f5fba026",
    inputPath: "fixtures/gfm64-dated-paper-hedge-v1.csv",
  },
};

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const line = (label, value) => ({ label, value: String(value) });

function calibration(protocol, result, input) {
  const { engine, generator, paperCosts, partitions, measurements } = protocol;
  const metrics = Object.fromEntries(result.contract.metrics.map(metric => [metric.id, metric]));
  const holdouts = result.profiles.reduce((sum, profile) => sum + profile.holdouts.length, 0);
  const excluded = result.profiles.reduce((sum, profile) => sum + profile.excluded.length, 0);
  const quoteCount = input.profiles.reduce((sum, profile) => sum + profile.rows.length, 0);
  return {
    status: result.contract.states.computation,
    description: `${quoteCount} synthetic quotes: ${quoteCount - holdouts - excluded} calibration, ${holdouts} held out, ${excluded} excluded.`,
    limit: "The same synthetic expiries supply both fits and held-out strikes. The fixed shock diagnostic and assumed convergence costs provide no dated hedge P&L.",
    observations: [
      line("Noisy holdout price RMSE", `${metrics["noisy-price-rmse"].value} USD per underlying unit`),
      line("Noisy holdout volatility RMSE", `${metrics["noisy-vol-rmse"].value} volatility points`),
    ],
    settings: [
      line("Surface fitter", engine.svi), line("Fitting objective", engine.objective), line("Baseline", engine.baseline),
      line("Calibration strikes", partitions.calibrationStrikes.join(", ")), line("Held-out strikes", partitions.holdoutStrikes.join(", ")),
      line("Tenors", partitions.tenorDays.join(", ") + " calendar days"), line("Information cutoff", partitions.informationCutoff),
      line("Maximum quote age", partitions.maxQuoteAgeSeconds + " seconds"),
      line("Quote assumptions", `${generator.currency}, forward ${generator.forward}, discount rate ${generator.discountRate}, ${generator.dayCount}, multiplier ${generator.contractMultiplier}`),
      line("Synthetic noise", generator.noise), line("Fixed shock diagnostic", measurements.hedgeScenarios),
      line("Assumed convergence costs", paperCosts.netEdge),
    ],
  };
}

function paperHedge(protocol, result) {
  const { book, costs, population, producer } = protocol;
  assert.deepEqual(result.book, book);
  assert.deepEqual(result.costs, costs);
  return {
    status: result.status,
    description: "Three engineered paths with a delta hedge and an unhedged control on each path.",
    limit: "The paths use invented marks, spreads and financing. This exercise provides neither a surface fit nor evidence of realized returns.",
    observations: population.paths.flatMap(path => [
      line(`${path} · hedged`, result.paths[path].hedged.totals.netPnlUsd + " USD"),
      line(`${path} · unhedged`, result.paths[path].unhedged.totals.netPnlUsd + " USD"),
    ]),
    settings: [
      line("Mark and Greeks", producer.version), line("Close dates", population.dates.join(", ")),
      line("Information cutoff and hedge timing", population.informationCutoff),
      line("Position", `${book.quantityContracts} contract, ${book.instrument}, strike ${book.strike} ${book.currency}, expiry ${book.expiryDate}, multiplier ${book.underlyingUnitsPerContract}`),
      line("Initial cash", book.initialCash + " USD"), line("Pricing rate", book.pricingRateContinuousAnnual + " continuously compounded per year"),
      line("Option mark", book.optionMark), line("Hedge rule", book.hedgeRule), line("Comparator", book.baseline),
      line("Fill costs", `${costs.optionFeeUsdPerContractPerFill} USD per option contract and ${costs.spotFeeUsdPerUnitPerFill} USD per underlying unit per fill. ${costs.spreadRule}`),
      line("Financing", `Credit ${costs.creditAnnualRate}, debit ${costs.debitAnnualRate} per year. ${costs.financingRule}`),
    ],
  };
}

export function buildStudy(kind, read = (revision, path) => execFileSync("git", ["show", `${revision}:${path}`], { cwd: root })) {
  const { revision, slug, experimentId, title, resultSha256, inputPath } = specs[kind];
  function source(label, file) {
    const path = "platform/evaluation/" + file;
    const bytes = read(revision, path);
    return { bytes, link: { label, href: repository + revision + "/" + path, sha256: sha(bytes) } };
  }
  const protocolSource = source("Registered protocol", `protocols/${slug}-v1.json`);
  const inputSource = source("Recorded inputs", inputPath);
  const resultSource = source("Final attempt 1 artifact", `results/${slug}/final-attempt-1.json`);
  assert.equal(resultSource.link.sha256, resultSha256, "unexpected attempt bytes");
  const protocol = JSON.parse(protocolSource.bytes);
  const result = JSON.parse(resultSource.bytes);
  assert.equal(protocol.experimentId, experimentId);
  assert.equal(result.experimentId, experimentId);
  assert.equal(result.version, protocol.version);
  assert.equal(result.protocolSha256, protocolSource.link.sha256);
  assert.equal(kind === "calibration" ? result.artifacts.inputsSha256 : result.population.sha256, inputSource.link.sha256);
  assert.equal(kind === "calibration" ? `${result.stage}-attempt-${result.attempt}` : result.attemptId, "final-attempt-1");
  const projection = kind === "calibration" ? calibration(protocol, result, JSON.parse(inputSource.bytes)) : paperHedge(protocol, result);
  return {
    title, experimentId, version: protocol.version, attempt: "1", sourceRevision: result.sourceRevision,
    ...projection,
    artifacts: [protocolSource.link, inputSource.link, resultSource.link],
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const studies = { calibration: buildStudy("calibration"), "paper-hedge": buildStudy("paper-hedge") };
  writeFileSync(new URL("../src/lib/m8/gfm64-research.json", import.meta.url), JSON.stringify(studies, null, 2) + "\n");
}
