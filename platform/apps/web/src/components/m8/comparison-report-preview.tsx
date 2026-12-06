import { usd } from "@/lib/m8/fixtures";
import type { RunSnapshot } from "@/lib/m8/model-workspace";
import { comparisonReport, type FieldCheck } from "@/lib/m8/report-comparison";
import { StatePanel } from "./state-panel";
import styles from "./comparison-report.module.css";

function result(check: FieldCheck) {
  if (check.same) return "Matches";
  return check.required ? "Differs · blocks comparison" : "Differs · recorded";
}

/** #108: what a comparison report will say before anything is exported, and whether the two runs can be compared at all. */
export function ComparisonReportPreview({ base, comparison }: { base: RunSnapshot; comparison: RunSnapshot }) {
  const report = comparisonReport(base, comparison);
  if (report.state === "same_run")
    return (
      <StatePanel title="Same run selected twice" tone="warning">
        {report.message}
      </StatePanel>
    );
  return (
    <section className="col" aria-labelledby="h-comparison-report" data-testid="comparison-report">
      <h3 id="h-comparison-report">Comparison report preview · {report.runs[0].runId} against {report.runs[1].runId}</h3>
      {report.state === "incompatible" ? (
        <StatePanel title="These runs cannot be compared" tone="error">
          <span data-testid="comparison-report-blocked">{report.message}</span>
        </StatePanel>
      ) : (
        <p className="sm" data-testid="comparison-report-headline">
          <b>{report.headline}</b> Convention: {report.convention}.
        </p>
      )}
      <div className="tw" role="region" tabIndex={0} aria-labelledby="cap-report-runs">
        <table className={`tbl ${styles.stack}`}>
          <caption id="cap-report-runs">Runs in this report</caption>
          <thead>
            <tr>
              <th scope="col">Role</th>
              <th scope="col">Run · scenario</th>
              <th scope="col">Assumption snapshot</th>
              <th scope="col">Closing cash (USD)</th>
              <th scope="col">Runway (months)</th>
              <th scope="col">First month below zero</th>
            </tr>
          </thead>
          <tbody>
            {report.runs.map((r) => (
              <tr key={r.role} data-testid={`report-run-${r.role.toLowerCase()}`}>
                <th scope="row">{r.role}</th>
                <td data-label="Run · scenario">
                  <code>{r.runId}</code> · {r.scenario}
                </td>
                <td data-label="Assumption snapshot">{r.assumptionVersion}</td>
                <td data-label="Closing cash (USD)">{usd(r.closing)}</td>
                <td data-label="Runway (months)">{r.runway}</td>
                <td data-label="First month below zero">{r.firstNegative ?? "None in horizon"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="tw" role="region" tabIndex={0} aria-labelledby="cap-report-checks">
        <table className={`tbl ${styles.stack}`}>
          <caption id="cap-report-checks">Checked before any difference is calculated</caption>
          <thead>
            <tr>
              <th scope="col">Field</th>
              <th scope="col">{report.runs[0].runId}</th>
              <th scope="col">{report.runs[1].runId}</th>
              <th scope="col">Result</th>
            </tr>
          </thead>
          <tbody>
            {report.checks.map((c) => (
              <tr key={c.field} data-testid={`report-check-${c.field}`}>
                <th scope="row">{c.label}</th>
                <td data-label={report.runs[0].runId}>{c.base}</td>
                <td data-label={report.runs[1].runId}>{c.comparison}</td>
                <td data-label="Result">{result(c)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {report.state === "comparable" &&
        (report.changedInputs.length ? (
          <div className="tw" role="region" tabIndex={0} aria-labelledby="cap-report-inputs">
            <table className={`tbl ${styles.stack}`}>
              <caption id="cap-report-inputs">Inputs that differ between the runs</caption>
              <thead>
                <tr>
                  <th scope="col">Input</th>
                  <th scope="col">{report.runs[0].runId}</th>
                  <th scope="col">{report.runs[1].runId}</th>
                </tr>
              </thead>
              <tbody>
                {report.changedInputs.map((c) => (
                  <tr key={c.id} data-testid={`report-input-${c.id}`}>
                    <th scope="row">
                      {c.id} {c.name}
                    </th>
                    <td data-label={report.runs[0].runId}>{c.base}</td>
                    <td data-label={report.runs[1].runId}>{c.comparison}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="sm">No input differs between the two runs.</p>
        ))}
      <p className="xs mu">
        Local preview only. The JSON export below carries these same fields. No report is shared, scheduled or
        stored on a server, and nothing here has been reviewed.
      </p>
    </section>
  );
}
