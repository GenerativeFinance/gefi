// Cash gaps missed and false alarms in the failed GF-M49-FA study (#1550, #1559), on /evaluation/evidence.
// The counts are derived by scripts/build-evaluation-evidence.mjs from the stored rows of the final attempt.
type Counts = {
  forecasts: number; companies: number; withGap: number; withoutGap: number;
  methods: { method: string; missed: number; falseAlarms: number }[];
};
const METHOD: Record<string, string> = { model: "Model under study", baseline: "Due-date baseline" };
const count = (value: number) => value.toLocaleString("en-US");

export function CashGapCounts({ experimentId, status, counts, testId }: { experimentId: string; status: string; counts: Counts; testId: string }) {
  const title = `${experimentId} cash gaps missed and false alarms`;
  return (
    <div className="col" data-testid={testId} style={{ minWidth: 0, gap: 6 }}>
      <h4 className="sm b">Cash gaps missed and false alarms</h4>
      <p className="sm" style={{ maxWidth: "72ch" }}>
        <b>Counted later from the stored rows. Not a registered criterion, and it does not change the {status} result.</b>{" "}
        Of {count(counts.forecasts)} forecasts, {count(counts.withGap)} had a real cash gap and {count(counts.withoutGap)} had none.
      </p>
      <div className="tw" tabIndex={0} role="region" aria-label={title}>
        <table className="tbl">
          <caption className="xs mu" style={{ textAlign: "left", padding: "8px 12px" }}>Counts of forecasts in the final attempt. No interval is given.</caption>
          <thead>
            <tr>
              <th scope="col">Method</th>
              <th scope="col">Cash gap missed: predicted none when one occurred</th>
              <th scope="col">False alarm: predicted a gap when none occurred</th>
            </tr>
          </thead>
          <tbody>{counts.methods.map((row) => (
            <tr key={row.method}>
              <th scope="row">{METHOD[row.method] ?? row.method}</th>
              <td>{count(row.missed)} of {count(counts.withGap)}</td>
              <td>{count(row.falseAlarms)} of {count(counts.withoutGap)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <ul className="xs mu" style={{ margin: 0, paddingLeft: 18, maxWidth: "80ch" }}>
        <li>
          “Cash gap” is the study’s own measure: how far the running total of opening cash plus collections less payments falls below zero at its lowest point in the
          13 weeks, from open receivables and bills only. It is not a bank balance, a minimum-cash breach or spendable cash. A gap counts as predicted when it is above zero.
        </li>
        <li>The {count(counts.companies)} companies each appear at many forecast dates, so the forecasts are not independent. The population is synthetic.</li>
        <li>Delayed data feeds and separate results for each week ahead were not tested. No new held-out group of companies was studied.</li>
      </ul>
    </div>
  );
}
