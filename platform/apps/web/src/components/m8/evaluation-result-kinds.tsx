import Link from "next/link";
import evidence from "@/lib/m8/evaluation-evidence.json";

const number = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(value);

/** Read the existing drift-checked evidence extract; these cards never execute or rescore a study. */
export function EvaluationResultKinds() {
  const forecast = evidence.supplemental.find((item) => item.experimentId === "GF-M49-FA");
  const gap = forecast?.criteria.find((item) => item.id === "cash-gap-accuracy");
  const generator = evidence.generator;
  return (
    <section className="col" aria-labelledby="recorded-protocols-heading">
      <h2 id="recorded-protocols-heading">Results by evaluation method</h2>
      <p className="sm">These recorded studies use their own synthetic populations. They are separate from the numerical reference cases below and from any selected project result. No experiment runs when you open this page.</p>
      <div className="g2">
        <section className="card col" aria-labelledby="predictive-result-heading" data-testid="predictive-result">
          <h3 id="predictive-result-heading">Predictive evaluation · cash-gap forecast</h3>
          {forecast && gap?.value !== null && gap?.value !== undefined ? <>
            <p><span className={`chip ${forecast.status === "passed" ? "ok" : "bad"}`}>{forecast.status}</span> {forecast.experimentId} · {forecast.producer.version} · {forecast.stage} attempt {forecast.attempt}</p>
            <p className="sm">Cash-gap absolute-error difference: {number(gap.value)} {gap.unit}, across {gap.denominator ?? "an unavailable number of"} scored entity-origin forecasts. This count measures forecasts, not independent people or training cases. Positive means more error than the declared baseline.</p>
            <p className="sm">{gap.interval ? `${gap.interval.level * 100}% interval: ${number(gap.interval.lower)} to ${number(gap.interval.upper)} ${gap.unit}.` : "Uncertainty interval unavailable."} This registered criterion {gap.status}; other passing criteria do not erase it.</p>
            <p className="xs mu">{forecast.scope}</p>
            <p className="xs mu">Forecast-interval coverage is unavailable: the producer supplies point dates only. This confidence interval measures uncertainty in the error comparison, not a forecast range.</p>
            <Link className="btn" href="/evaluation/evidence#gf-m49-fa-heading">Inspect protocol, baseline, criteria and retained attempts</Link>
          </> : <p>Unavailable · no cash-gap observation is connected. A reference-match count cannot replace a predictive result.</p>}
        </section>
        <section className="card col" aria-labelledby="distribution-result-heading" data-testid="distribution-result">
          <h3 id="distribution-result-heading">Scenario distribution · cash-flow generator</h3>
          <p><span className={`chip ${generator.status === "passed" ? "ok" : "bad"}`}>{generator.status}</span> {generator.experimentId} · {generator.generator} · {generator.stage} attempt {generator.attempt}</p>
          <p className="sm">Scaled CRPS difference: {number(generator.primary.value)} {generator.primary.unit}. Negative favours the generator over the declared baseline.</p>
          <p className="sm">{generator.primary.denominator} scored entity-origin units from {generator.population.entities} entities at {generator.population.origins.length} origins; these are not independent people or training examples. {generator.primary.interval.level * 100}% entity-cluster interval: {number(generator.primary.interval.lower)} to {number(generator.primary.interval.upper)} {generator.primary.unit}.</p>
          <p className="xs mu">{generator.claimsScope} {generator.population.holdout}</p>
          <Link className="btn" href="/evaluation/evidence#eng28-heading">Inspect cutoffs, exclusions, intervals and earlier failures</Link>
        </section>
        <section className="card col" aria-labelledby="backtest-result-heading" data-testid="backtest-result">
          <h3 id="backtest-result-heading">Historical strategy backtest</h3>
          <p><span className="chip wa">Unavailable on this page</span></p>
          <p className="sm">No recorded strategy backtest is connected here with an immutable attempt, price data and windows, benchmark, capital, fees, slippage and execution constraints. Return, drawdown, turnover and Sharpe remain unavailable.</p>
          <p className="xs mu">Cash reconciliation and synthetic forecast/distribution studies do not establish investment performance. Sample backtest layouts in the demo workspace are labelled examples.</p>
        </section>
      </div>
    </section>
  );
}
