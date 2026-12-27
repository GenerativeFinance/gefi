import { ASM_0007_V4 } from "../m8/fixtures.ts";
import { RUNS, money, pct } from "./runway-example.ts";

/**
 * #1290: figures a claims-register row may cite, recomputed from the evidence the row links to.
 * A register row carries evidence only when its printed figure is in its source's set, so a link
 * cannot sit beside a number the source does not produce. Chart axes, CSS widths and worked
 * examples without a recorded result keep evidence "none".
 */
export const CREDIT_RESULT = "evaluation/results/gfm06-credit-calibration/final-attempt-1.json";
export const PORTFOLIO_RESULT = "evaluation/results/gfm02-min-variance/final-attempt-1.json";
export const RUNWAY_SOURCE = "apps/web/src/lib/site/runway-example.ts";

const percent = (rate: number, digits: number) => `${(rate * 100).toFixed(digits)}%`;

type Band = { count: number; meanPredicted: number; observedRate: number };
export type CreditResult = { populations: Record<string, { tenPercentBand: Band }> };
/** Page row label → population key in the recorded result. */
export const CREDIT_ROWS: ReadonlyArray<readonly [string, string]> = [
  ["Training lenders, training period", "train (in-sample)"],
  ["Training lenders, later originations", "laterOrigination"],
  ["Held-out lenders, training period", "heldOutLenders"],
  ["Held-out lenders, later originations", "heldOutLendersLater"],
];
export function creditRow(result: CreditResult, population: string) {
  const band = result.populations[population].tenPercentBand;
  return { loans: band.count.toLocaleString("en-US"), predicted: percent(band.meanPredicted, 1), observed: percent(band.observedRate, 1) };
}

export type PortfolioResult = {
  metrics: { "variance-reduction": { value: number; interval: { lower: number; upper: number } } };
  holdout: { meanRealisedAnnualisedVol: { model: number; equal: number }; meanMaxWeight: number; meanOneWayTurnover: number };
};
export function portfolioFigures(result: PortfolioResult) {
  const v = result.metrics["variance-reduction"];
  const h = result.holdout;
  return {
    reduction: percent(v.value, 2), lower: percent(v.interval.lower, 2), upper: percent(v.interval.upper, 2),
    volatility: percent(h.meanRealisedAnnualisedVol.model, 2), equalWeight: percent(h.meanRealisedAnnualisedVol.equal, 2),
    maxWeight: percent(h.meanMaxWeight, 2), turnover: percent(h.meanOneWayTurnover, 2),
  };
}

/** Every input, closing, first-negative and difference figure of the three Atlas sample runs. */
export function runwayFigures(): Set<string> {
  const out = new Set<string>();
  const rate = (r: number) => { out.add(pct(r)); out.add(percent(r, 1)); };
  for (const a of ASM_0007_V4) {
    if (a.unit.startsWith("%")) rate(a.value);
    else out.add(money(a.value));
  }
  for (const run of RUNS) {
    rate(run.growth);
    out.add(money(run.closing.cash));
    if (run.firstNegative) {
      out.add(money(run.firstNegative.cash));
      out.add(money(run.periods[run.firstNegative.month - 2].cash));
    }
  }
  // The published Dec 2028 difference (−$2,643,026) subtracts the two rounded closings; unrounded values give
  // −$2,643,025. The model owner has not chosen a method (#99, #108), so neither value counts as evidence here.
  const baseline = RUNS[0];
  out.add(money(baseline.periods[0].cash));
  out.add(money(baseline.periods[0].netCashFlow));
  return out;
}

export function figuresFor(evidence: string, load: (path: string) => unknown): Set<string> | null {
  if (evidence === RUNWAY_SOURCE) return runwayFigures();
  if (evidence === PORTFOLIO_RESULT) return new Set(Object.values(portfolioFigures(load(evidence) as PortfolioResult)));
  if (evidence === CREDIT_RESULT) {
    const result = load(evidence) as CreditResult;
    return new Set(CREDIT_ROWS.flatMap(([, key]) => { const r = creditRow(result, key); return [r.predicted, r.observed]; }));
  }
  return null;
}
