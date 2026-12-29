import { usd } from "@/lib/m8/fixtures";
import { roundingNote, type RunSnapshot } from "@/lib/m8/model-workspace";
import { comparisonReport, type FieldCheck } from "@/lib/m8/report-comparison";
import { runName, withRunNames } from "@/lib/m8/run-name";
import { RunLabel } from "./run-label";
import { StatePanel } from "./state-panel";
import styles from "./comparison-report.module.css";

function result(check: FieldCheck) {
  if (check.same) return "Matches";
  return check.required ? "Differs · blocks comparison" : "Differs · recorded";
}

/** #108: what a comparison report will say before anything is exported, and whether the two runs can be compared at all. */
export function ComparisonReportPreview({ base, comparison }: { base: RunSnapshot; comparison: RunSnapshot }) {
  const report = comparisonReport(base, comparison);
  const names = [runName(base), runName(comparison)];
  const say = (text: string) => withRunNames(text, [base, comparison]);
  if (report.state === "same_run")
    return (
      <StatePanel title="Same run selected twice" tone="warning" headingLevel={3}>
        {say(report.message)}
      </StatePanel>
    );
  const rounding = report.state === "comparable" ? roundingNote(base, comparison) : null;
  return (
    <section className="col" aria-labelledby="h-comparison-report" data-testid="comparison-report">
      <h3 id="h-comparison-report">Comparison · {names[0]} against {names[1]}</h3>
      {report.state === "incompatible" ? (
        <StatePanel title="These runs cannot be compared" tone="error">
          <span data-testid="comparison-report-blocked">{say(report.message)}</span>
        </StatePanel>
      ) : (
        <p className="sm" data-testid="comparison-report-headline">
          <b>{say(report.headline)}</b> Convention: {report.convention}.
        </p>
      )}
      {rounding && <p className="sm mu">{rounding}</p>}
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
                  <RunLabel run={r.role === "Base" ? base : comparison} /> · {r.scenario}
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
              <th scope="col">{names[0]}</th>
              <th scope="col">{names[1]}</th>
              <th scope="col">Result</th>
            </tr>
          </thead>
          <tbody>
            {report.checks.map((c) => (
              <tr key={c.field} data-testid={`report-check-${c.field}`}>
                <th scope="row">{c.label}</th>
                <td data-label={names[0]}>{c.base}</td>
                <td data-label={names[1]}>{c.comparison}</td>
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
                  <th scope="col">{names[0]}</th>
                  <th scope="col">{names[1]}</th>
                </tr>
              </thead>
              <tbody>
                {report.changedInputs.map((c) => (
                  <tr key={c.id} data-testid={`report-input-${c.id}`}>
                    <th scope="row">
                      {c.id} {c.name}
                    </th>
                    <td data-label={names[0]}>{c.base}</td>
                    <td data-label={names[1]}>{c.comparison}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="sm">No input differs between the two runs.</p>
        ))}
      <p className="sm mu no-print">
        Local preview only. The JSON export carries these same fields. No report is shared, scheduled or
        stored on a server, and nothing here has been reviewed.
      </p>
    </section>
  );
}
