// The retained credit concentration study (GF-M06-CC, #1561) on /evaluation/allowance-bridge. Every figure is read from
// the committed attempt file; nothing is typed by hand and nothing is run again.
import Link from "next/link";
import { readCreditConcentration } from "@/lib/m8/credit-outcome-view";

const HEADING = "credit-concentration-study";
const REPOSITORY = "https://github.com/GenerativeFinance/gefi/blob";
const MEASURE_KEYS = ["expected", "level", "worst"] as const;

export function CreditConcentrationView() {
  const read = readCreditConcentration();
  if (read.kind === "unavailable") {
    return (
      <section className="card col" aria-labelledby={HEADING} data-testid={HEADING} id="credit-concentration" style={{ minWidth: 0 }}>
        <h2 className="b" id={HEADING}>Concentration study unavailable</h2>
        <p className="sm mu">{read.message} No figures are shown.</p>
      </section>
    );
  }
  const view = read.value;
  return (
    <section className="card col" aria-labelledby={HEADING} data-testid={HEADING} id="credit-concentration" style={{ minWidth: 0, gap: 14 }}>
      <div className="col" style={{ gap: 6 }}>
        <h2 className="b" id={HEADING}>Same expected loss, different loss in bad cases</h2>
        <p className="sm" style={{ maxWidth: "72ch" }}>
          A retained study of {view.borrowers} invented borrowers. Each has a {view.defaultChance} chance of default, and a default loses {view.severity} of that borrower&rsquo;s exposure.
          These are assumptions, not estimates. Expected loss is the same in every row. What changes is how much is lost in the worst cases,
          depending on how large the largest borrower is and how closely defaults move together.
        </p>
        <p className="sm" style={{ maxWidth: "72ch" }} data-testid="credit-concentration-verdict">
          <span className={`chip ${view.allPassed ? "ok" : "bad"}`}>{view.allPassed ? "Within limits" : "Not within limits"}</span>{" "}
          {view.allPassed
            ? "In all six cases the simulation matched the exact calculation within limits set in advance. That checks the arithmetic of the study. It does not show that any credit model is valid."
            : "At least one case is missing or outside the limits set in advance. The table shows which."}
        </p>
      </div>
      <div className="tw" tabIndex={0} role="region" aria-label="Expected loss and loss in bad cases, six portfolios" style={{ minWidth: 0 }}>
        <table className="tbl fit">
          <caption className="sm b" style={{ textAlign: "left", padding: "8px 10px" }}>Loss as a share of total exposure: exact calculation, then simulation of {view.paths} paths</caption>
          <thead><tr>
            <th scope="col">Portfolio and how defaults are linked</th>
            <th scope="col" className="r">Expected loss</th>
            <th scope="col" className="r">Loss level exceeded 1 time in 100</th>
            <th scope="col" className="r">Average loss in the worst 1%</th>
            <th scope="col">Simulation against limits</th>
          </tr></thead>
          <tbody>{view.rows.map((row) => (
            <tr key={row.name} data-testid={`credit-concentration-${row.name}`}>
              <th scope="row" style={{ whiteSpace: "normal" }}>{row.title}</th>
              {row.recorded ? (
                <>
                  {[row.expectedLoss, row.lossLevel99, row.worstOnePercent].map((cell, index) => (
                    <td className="r num" key={MEASURE_KEYS[index]}><b>{cell.exact}</b> exact<br />{cell.simulated} simulated</td>
                  ))}
                  <td><span className={`chip ${row.passed ? "ok" : "bad"}`}>{row.passed ? "Within limits" : "Outside a limit"}</span></td>
                </>
              ) : <td colSpan={4}>Not in the retained file. No figure is shown.</td>}
            </tr>
          ))}</tbody>
        </table>
      </div>
      <ul className="sm" style={{ paddingLeft: 18, maxWidth: "72ch" }}>
        <li>Limits set before the run: the simulated expected loss within {view.limitPoints.expectedLoss} percentage points of the exact value, the 1-in-100 loss level within {view.limitPoints.lossLevel99} and the worst-1% average within {view.limitPoints.worstOnePercent}.</li>
        <li>The simulation used one fixed starting seed ({view.seed}) and {view.paths} paths for each case.</li>
        <li data-testid="credit-concentration-cash"><b>Cash needed and its timing were not measured.</b> The study covers one period with no payment dates, so no liquidity figure is shown.</li>
        <li>Losses are shares of an invented portfolio. They say nothing about a real one.</li>
      </ul>
      <p className="sm">
        This study is listed as {view.experimentId} on the{" "}
        <Link href="/models/credit-oracle" style={{ minHeight: 44, display: "inline-flex", alignItems: "center" }}>Credit Oracle register record</Link>.
      </p>
      <details className="sm any">
        <summary style={{ minHeight: 44, paddingBlock: 12 }}>Concentration study source and digests</summary>
        <dl className="kvs">
          <dt>Retained result file</dt><dd><a href={`${REPOSITORY}/main/platform/${view.file.path}`}>{view.file.path}</a> · SHA-256 <code>{view.file.sha256}</code></dd>
          <dt>Study plan</dt><dd><a href={`${REPOSITORY}/main/platform/${view.protocol.path}`}>{view.protocol.path}</a> · <code>{view.protocol.sha256}</code></dd>
          <dt>Study code</dt><dd><a href={`${REPOSITORY}/${view.sourceRevision}/platform/${view.runner.path}`}>{view.runner.path}</a> · <code>{view.runner.sha256}</code></dd>
          <dt>Recorded by the run</dt><dd>Source revision <code>{view.sourceRevision}</code> · plan first registered at <code>{view.registrationRevision}</code> · Python {view.python}</dd>
        </dl>
      </details>
    </section>
  );
}
