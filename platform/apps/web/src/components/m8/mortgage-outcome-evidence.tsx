import { readMortgageOutcomeEvidence } from "@/lib/m8/mortgage-outcome-evidence";
import fixtures from "@/lib/m8/mortgage-outcome-fixtures.json";

const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 6 });
const showPercent = (value: number | null) => value === null ? "Unavailable" : percent.format(value);
const showCount = (value: number | null) => value ?? "Unavailable";

function OutcomeTable({
  caption, horizons, evidence,
}: { caption: string; horizons: readonly number[]; evidence: unknown }) {
  const rows = readMortgageOutcomeEvidence(horizons, evidence);
  return (
    <div className="tw" role="region" aria-label={caption} tabIndex={0} style={{ maxWidth: "100%", minWidth: 0 }}>
      <table className="tbl sm">
        <caption>{caption}</caption>
        <thead><tr>
          <th scope="col">Months from origin</th>
          <th scope="col">Defaults by horizon</th>
          <th scope="col">Prepayments by horizon</th>
          <th scope="col">Censored before horizon</th>
          <th scope="col">At risk in month</th>
          <th scope="col">Cumulative default</th>
          <th scope="col">Cumulative prepayment</th>
          <th scope="col">Event-free survival</th>
          <th scope="col">Observation probability</th>
        </tr></thead>
        <tbody>{rows.map((row) => (
          <tr key={row.horizonMonths}>
            <th scope="row">{row.horizonMonths}</th>
            <td>{showCount(row.defaultedLoans)}</td>
            <td>{showCount(row.prepaidLoans)}</td>
            <td>{showCount(row.censoredLoans)}</td>
            <td>{showCount(row.atRiskLoans)}</td>
            <td>{showPercent(row.cumulativeDefault)}</td>
            <td>{showPercent(row.cumulativePrepayment)}</td>
            <td>{showPercent(row.eventFreeSurvival)}</td>
            <td>{showPercent(row.censoringSurvival)}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export function MortgageOutcomeEvidence() {
  return (
    <section className="card col" aria-labelledby="mortgage-outcome-heading" style={{ minWidth: 0 }}>
      <h2 id="mortgage-outcome-heading">GF-M08 mortgage outcomes · synthetic reader examples</h2>
      <p className="sm">The examples use hand-worked synthetic records. Authorized project results are unavailable here.</p>
      <p className="sm">Censoring ends observation. Event-free survival measures freedom from default or prepayment, while observation probability describes censoring.</p>
      <OutcomeTable caption="Eight loans with competing outcomes and a missing third month" {...fixtures.mixed} />
      <OutcomeTable caption="One terminal default carried through month two" {...fixtures.terminalDefault} />
      <p className="xs"><a href="https://github.com/GenerativeFinance/gefi/blob/main/platform/evaluation/GFM08-MORTGAGE-COMPETING-RISK.md">Read the separate registered study and its failed final attempt</a></p>
    </section>
  );
}
