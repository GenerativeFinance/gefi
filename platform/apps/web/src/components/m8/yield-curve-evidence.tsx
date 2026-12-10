import evidence from "@/lib/m8/yield-curve-evidence.json";
import styles from "./yield-curve-evidence.module.css";

export function YieldCurveEvidence() {
  return <section className={`card col ${styles.reader}`} id="yield-curve-explanation" aria-labelledby="yield-curve-heading" data-testid="yield-curve-evidence" style={{ minWidth: 0 }}>
    <h3 id="yield-curve-heading">Yield curves: units, horizon and what the evidence establishes</h3>
    <p className="sm"><b>Recorded synthetic evidence · {evidence.experimentId} · {evidence.recordFile}</b>. This describes its own invented inputs, not your selected project run.</p>

    <h4 className="sm b">Read the term structure</h4>
    <dl className="kvs sm" data-testid="yield-units">
      <dt>Tenor</dt><dd>Time from the curve date to maturity. The scored tenors are {evidence.scoredTenorsMonths.join(", ")} months (1, 5 and 10 years).</dd>
      <dt>Forecast horizon</dt><dd>{evidence.horizonMonths} month after each forecast origin. A 10-year tenor forecast one month ahead is a future 10-year zero yield, not a 10-year forecast horizon.</dd>
      <dt>Yield unit</dt><dd>An annualized zero-coupon rate. 100 basis points (bp) = 1 percentage point; 25 bp = 0.25 percentage points. The synthetic study uses {evidence.compounding} compounding. Negative yields are permitted.</dd>
      <dt>Discount factor</dt><dd>A dimensionless present-value multiplier. For a zero-coupon payment, price = face amount × discount factor in the same currency. A negative yield can give a discount factor above 1.</dd>
      <dt>Extra curve anchor</dt><dd>{evidence.curveAnchorMonths.join(", ")} months (20 years). It is not a fourth scored tenor: its forward comparison would need unavailable longer-tenor data.</dd>
    </dl>

    <h4 className="sm b">Repricing conformance and forecast quality answer different questions</h4>
    <p className="sm" data-testid="yield-repricing">
      #829 checks source timing and fixed-quote zero-coupon price ↔ discount ↔ yield consistency under declared conventions.
      Reproducing the same quote does not compare a forecast with a later realized yield. It establishes neither predictive skill nor calibrated uncertainty.
      Source-availability cutoffs are not scored forecast origins.
    </p>
    <p className="sm">
      #729 compares forecasts with later <b>synthetic</b> targets at {evidence.forecastOrigins} final one-month origins.
      Its calm/stressed regime label is supplied in advance. The unchanged baseline keeps the origin curve;
      the forward-implied comparison is derived from the origin discount curve and is not asserted to be an unbiased expectation of future yields.
    </p>
    <div className="tw" tabIndex={0} role="region" aria-label="Recorded synthetic yield-curve forecast scores" style={{ maxWidth: "100%", minWidth: 0 }}>
      <table className="tbl sm">
        <caption className="xs">Recorded scores · {evidence.horizonMonths}-month horizon · {evidence.forecastOrigins} synthetic origins · lower is better</caption>
        <thead><tr><th scope="col">Method</th><th scope="col">Joint energy score (bp)</th>
          {evidence.scoredTenorsMonths.map(tenor => <th scope="col" key={tenor}>{tenor}-month tenor point RMSE (bp)</th>)}
        </tr></thead>
        <tbody>{evidence.methods.map(method => <tr key={method.id} data-method={method.id}>
          <th scope="row">{method.label}</th><td className="num">{method.energyBp.toFixed(2)}</td>
          {method.pointRmseBp.map(cell => <td className="num" key={cell.tenorMonths}>{cell.value.toFixed(2)}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <p className="sm" data-testid="yield-quality-scope">
      The retained study <b>{evidence.status}</b> its registered joint-distribution criterion. Energy score assesses the joint scenario distribution;
      point RMSE (root mean squared error) assesses point-forecast errors at each tenor. Here the joint scenarios have lower energy score but higher point RMSE than the unchanged curve at all three scored tenors.
      This pass is limited to the declared synthetic population; it does not establish market forecasting quality.
    </p>
    <p className="sm mu" data-testid="yield-unavailable">
      <b>Empirical forecast quality and authorized project execution: unavailable.</b> Permitted point-in-time snapshots, an approved evaluation design,
      durable run/artifact binding and model activation remain required. Predictive interval validation and source qualification remain separate work;
      this explanation generates no interval, forecast or new study result.
    </p>
    <details>
      <summary className="sm b">Underlying inputs, experiment record and repricing evidence</summary>
      <ul className="col xs" style={{ paddingLeft: 18, overflowWrap: "anywhere" }}>
        {evidence.sources.map(source => <li key={source.id}>
          <a href={source.url}>{source.label}</a><br />SHA-256 <code>{source.sha256}</code>
        </li>)}
      </ul>
      <p className="xs mu">Commit-pinned public records. Forecast measurement source: <code>{evidence.measurementSource}</code>. The linked timing and repricing fixtures are invented conformance cases. The separate public-source availability audit is not an empirical forecast evaluation.</p>
    </details>
  </section>;
}
