"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ASM_0007_V4, usd } from "@/lib/m8/fixtures";
import { METRIC_HELP } from "@/lib/m8/learning-context";
import { formatAssumptionValue, MODELS, resultSentence, summarizeRun, type RunSnapshot } from "@/lib/m8/model-workspace";
import { comparisonReport } from "@/lib/m8/report-comparison";
import { comparisonResultKind, runResultKind } from "@/lib/m8/result-kind";
import { MODEL_SCOPE_LIMITATION } from "@/lib/m8/review-packet";
import { hasEnteredFigures, isEntered, runName } from "@/lib/m8/run-name";
import { calculationWarnings } from "@/lib/m8/run-warnings";
import { ComparisonReportPreview } from "./comparison-report-preview";
import stack from "./comparison-report.module.css";
import styles from "./local-report.module.css";
import { MonthEndCashChart } from "./month-end-cash-chart";
import { ResultKindLabel } from "./result-kind-label";
import { RunId, RunLabel } from "./run-label";
import { StatePanel } from "./state-panel";

/** Kept while the page stays open, so choosing another run does not clear it. Never stored or sent. */
let lastPreparedFor = "";

/** This device's date, as the rest of the product writes dates: 25 Dec 2026. */
const today = () => new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * G02-S13: print only this report. The class scopes the print rules in m8.css and stops the report builder's
 * preview rule from taking over the printed page. The title is the name a browser offers for the PDF.
 */
function preparePrint(title: string) {
  const root = document.documentElement;
  if (!root.classList.contains("print-local-report")) {
    const pageTitle = document.title;
    root.classList.add("print-local-report");
    window.addEventListener("afterprint", () => {
      root.classList.remove("print-local-report");
      document.title = pageTitle;
    }, { once: true });
  }
  document.title = title;
}

/**
 * G02-S13: the report of one run, on the page and on paper: who it is for, the question, the result, the chart, the six
 * inputs with their sources, the comparison, every month, and the method with its limits.
 */
export function LocalReport({ run, compare, tiles, drafted, withheld, download }: {
  run: RunSnapshot;
  compare?: RunSnapshot;
  tiles: ReactNode;
  /** An unsubmitted review draft for this run exists in the tab. */
  drafted: boolean;
  /** C-01 does not reconcile, so the report states no result, chart or difference. The months stay for inspection. */
  withheld: boolean;
  download: ReactNode;
}) {
  const [preparedFor, setPreparedFor] = useState(lastPreparedFor);
  const [date, setDate] = useState("");
  useEffect(() => setDate(today()), []);
  const name = runName(run);
  const summary = summarizeRun(run);
  const last = run.periods.at(-1)!;
  const other = compare && compare.id !== run.id ? compare : undefined;
  const comparison = other ? comparisonReport(run, other) : undefined;
  const warnings = calculationWarnings(run);
  const kind = runResultKind(run);
  const entered = hasEnteredFigures(run, other);
  const prepare = () => {
    flushSync(() => setDate(today()));
    preparePrint(`Cash runway report · ${name} · ${today()}`);
  };
  // The browser's own print command gives the same paper, unless the report builder is in use: its preview prints
  // itself, and a report it could not make leaves the page, with the reason, to be printed as it is.
  useEffect(() => {
    const beforePrint = () => { if (!document.querySelector("[data-testid=rb-preview], [data-testid=rb-issues]")) prepare(); };
    window.addEventListener("beforeprint", beforePrint);
    return () => window.removeEventListener("beforeprint", beforePrint);
  });
  return (
    <section className={`card col ${styles.report}`} aria-labelledby="local-report-h" data-testid="local-report" data-figures={entered ? "entered" : "sample"}>
      <div className="row">
        <span className="sm mu">Local evidence report · <RunLabel run={run} /></span>
        <ResultKindLabel kind={other ? comparisonResultKind(kind, runResultKind(other)) : kind} />
        {entered ? <span className="chip wa">Entered figures · not verified</span> : <span className="chip sim">Synthetic demo data</span>}
      </div>
      <h2 className={`b ${styles.title}`} id="local-report-h" tabIndex={-1}>How many months will our cash last?</h2>
      <p className={styles.result} data-testid="report-pinned">
        <b>{withheld
          ? "The result is withheld because C-01 does not reconcile."
          : `${resultSentence(run)} Closing cash in ${last.label} is ${usd(summary.closing)} USD.`}</b>{" "}
        This report reads <RunLabel run={run} /> (base){other && <> and <RunLabel run={other} /> (comparison)</>} and nothing else.
      </p>
      <dl className={`kvs ${styles.facts}`}>
        <dt><label htmlFor="report-prepared-for">Prepared for <span className="no-print">(optional)</span></label></dt>
        <dd>
          <input id="report-prepared-for" className={styles.prepared} value={preparedFor} maxLength={120} autoComplete="off"
            placeholder="Name of the client or institution" aria-describedby="report-prepared-for-help"
            onChange={(event) => { lastPreparedFor = event.target.value; setPreparedFor(event.target.value); }} />
          <p className="sm mu no-print" id="report-prepared-for-help">Printed on this report only. Not saved or sent.</p>
        </dd>
        <dt>Report date</dt><dd data-testid="report-date">{date}</dd>
        <dt>Run</dt>
        <dd className="row" style={{ gap: "0 8px" }}>
          {run.origin === "local_session" ? <b>{name}</b> : <span>{run.scenario}</span>}<RunId run={run} />
        </dd>
        <dt>Model</dt>
        <dd>{MODELS.find((model) => model.id === run.modelId)!.name} · {run.modelId} v{run.modelVersion} · {run.assumptionVersion}</dd>
        <dt>Period</dt><dd>{run.periods[0].label}–{last.label}, month by month, in USD</dd>
      </dl>
      <div className="col no-print">
        <div className="row">
          <button type="button" className="btn p" style={{ minHeight: 44 }} aria-describedby="report-print-help" onClick={() => { prepare(); window.print(); }}>Print</button>
          {download}
        </div>
        <p className="sm mu" id="report-print-help">
          Print also saves a PDF: choose “Save as PDF” in the print window. The JSON export is a machine-readable copy.
          The report is made in this tab; nothing is shared, scheduled or saved to a server.
        </p>
      </div>
      {tiles}
      {!withheld && <MonthEndCashChart
        title="Month-end cash"
        valuesBelow
        series={[{ run, role: "This run" }, ...(other ? [{ run: other, role: "Comparison" }] : [])]}
      />}
      <section className={`col ${styles.whole}`} aria-labelledby="report-inputs-h">
        <h3 className="b" id="report-inputs-h">The six inputs</h3>
        <div className="tw" role="region" tabIndex={0} aria-labelledby="report-inputs-h">
          <table className={`tbl fit ${stack.stack}`} data-testid="report-inputs">
            <thead><tr><th scope="col">Input</th><th scope="col">Value</th><th scope="col">Demo source · owner</th></tr></thead>
            <tbody>
              {run.assumptions.map((a) => {
                const sample = ASM_0007_V4.find((item) => item.id === a.id)!;
                return (
                  <tr key={a.id}>
                    <th scope="row" style={{ whiteSpace: "normal" }}>{a.id} · {a.name}</th>
                    <td data-label="Value">{formatAssumptionValue(a)}</td>
                    <td data-label="Demo source · owner">{isEntered(a)
                      ? `Not the sample value: entered or loaded in this browser, not verified. The sample value is ${formatAssumptionValue(sample)}.`
                      : `${a.source} · ${a.owner}`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      {compare && !withheld && <ComparisonReportPreview base={run} comparison={compare} />}
      <section className="col" aria-labelledby="report-months-h">
        <h3 className="b" id="report-months-h">Month by month · USD</h3>
        <div className={`tw ${styles.monthly}`} role="region" tabIndex={0} aria-labelledby="report-months-h">
          <table className="tbl" data-testid="report-months">
            <thead>
              <tr>
                {["Month", "Revenue", "Gross profit", "Operating expenses", "Net cash flow", "Month-end cash"].map((label, i) =>
                  <th key={label} scope="col" className={i ? "r" : undefined}>{label}</th>)}
                {other && <th scope="col" className="r">Month-end cash, <RunLabel run={other} /></th>}
              </tr>
            </thead>
            <tbody>
              {run.periods.map((period, index) => (
                <tr key={period.month}>
                  <th scope="row">{period.label}</th>
                  {[period.revenue, period.grossProfit, period.opex, period.netCashFlow, period.cash,
                    ...(other ? [other.periods[index]?.cash] : [])].map((value, column) =>
                    <td key={column} className="num r">{value === undefined ? "—" : usd(value)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="col" aria-labelledby="report-sections-cap">
        <h3 className="b" id="report-sections-cap">Method, limits and checks</h3>
        <div className="tw" role="region" tabIndex={0} aria-labelledby="report-sections-cap" data-testid="report-sections">
          <table className={`tbl fit ${stack.stack}`}>
            <thead><tr><th scope="col">Section</th><th scope="col">Content</th></tr></thead>
            <tbody>
              <tr>
                <th scope="row">Changed inputs</th>
                <td>
                  {comparison?.state === "comparable"
                    ? comparison.changedInputs.map((c) => `${c.id} ${c.name}: Base ${c.base} · Comparison ${c.comparison}`).join("; ") || `None against ${runName(other!)}`
                    : "— (no comparison run is included)"}
                </td>
              </tr>
              <tr><th scope="row">Method</th><td>{METRIC_HELP.closing.answer} {METRIC_HELP.runway.answer}</td></tr>
              <tr><th scope="row">Limitations</th><td>{MODEL_SCOPE_LIMITATION} Seasonality is not modelled.</td></tr>
              <tr><th scope="row">Warnings</th><td>{warnings.map((warning) => warning.message).join(" ") || "None returned"}</td></tr>
              <tr>
                <th scope="row">Checks</th>
                <td>
                  C-01 (opening cash plus net cash flows equals closing cash within 0.50 USD):{" "}
                  {summary.reconciled ? "passes" : "fails"}. Assumption realism: not checked (a human judgement). Numerical
                  reconciliation is separate from source diligence, uncertainty, data rights and financial suitability.
                </td>
              </tr>
              <tr>
                <th scope="row">Review status</th>
                <td>
                  {drafted ? "Unsubmitted draft in this session · not recorded" : "Not recorded"}. No authenticated reviewer
                  identity, external policy approval, proof or deployment eligibility is established.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <p className="sm mu">
        {entered
          ? "This report holds figures that are not the sample values. They were entered or loaded in this browser and are not verified. It is calculated in this browser tab."
          : "Synthetic demo data, calculated in this browser tab."} No reviewer, approval or verification is recorded.
        This model checks the math. It does not predict future performance.
      </p>
      {/* Service status and developer links are not report content, so they are left out of a printed page. */}
      <div className="no-print" data-testid="report-authorized-unavailable">
        <StatePanel title="Authorized report version: unavailable here" headingLevel={3}
          action={{ href: "/models?source=persisted", label: "About saved runs" }}>
          A saved, shareable report version needs the connected report service. Here you get a local preview or a JSON
          download only. A hand-over to named recipients is a preview of source versions; nothing is delivered.
        </StatePanel>
      </div>
      <details className="sm no-print">
        <summary style={{ lineHeight: "44px" }}>For developers</summary>
        <Link href="/workspace">Open a calculation stored by the local API</Link>
      </details>
    </section>
  );
}
