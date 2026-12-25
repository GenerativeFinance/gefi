"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  cashReportSettings,
  prepareCashReport,
  type CashReport,
  type MatchedCashReceipt,
} from "@/lib/m8/cash-report";
import {
  REPORT_CONTENTS,
  formatAmount,
  formatMinor,
  growthText,
  monthLabel,
  periodLabel,
  reportConclusion,
  runwayText,
} from "@/lib/m8/report-format";
import { cashReferenceHref, cashReferenceLabel } from "@/lib/m8/cash-reference";
import styles from "./cash-report.module.css";

export function CashReportBuilder({
  record,
  receipt,
}: {
  record: File;
  receipt: MatchedCashReceipt;
}) {
  const [report, setReport] = useState<CashReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const errorMessage = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (report) previewHeading.current?.focus(); }, [report]);
  useEffect(() => { if (error) errorMessage.current?.focus(); }, [error]);

  function clear() {
    generation.current++;
    setBusy(false);
    setReport(null);
    setError("");
  }

  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const settings = cashReportSettings.safeParse(
      Object.fromEntries(new FormData(event.currentTarget)),
    );
    clear();
    if (!settings.success) {
      setError("Choose a report purpose, audience, and source classification.");
      return;
    }
    const current = generation.current;
    setBusy(true);
    try {
      const next = await prepareCashReport(record, receipt, settings.data);
      if (generation.current === current) setReport(next);
    } catch {
      if (generation.current === current) {
        setError(
          "The manifest or its assumptions could not be verified. Recheck the source files and retry.",
        );
      }
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }

  function download() {
    if (!report) return;
    setError("");
    let url: string | undefined;
    try {
      url = URL.createObjectURL(
        new Blob([JSON.stringify(report, null, 2) + "\n"], {
          type: "application/json",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = report.source.runId + "-private-cash-report.json";
      link.click();
    } catch {
      setError(
        "The browser could not prepare the report download. Retry with the same preview.",
      );
    } finally {
      if (url) {
        const previous = url;
        window.setTimeout(() => URL.revokeObjectURL(previous), 1000);
      }
    }
  }

  const money = (minor: string) =>
    report ? formatMinor(minor, report.result.minorDigits, report.result.currency) : "";
  const amount = (minor: string) =>
    report ? formatAmount(minor, report.result.minorDigits) : "";
  const closing = report?.result.periods[report.result.periods.length - 1].closingMinor ?? "";
  const threshold =
    report && typeof report.assumptions.thresholdMinor === "string"
      ? report.assumptions.thresholdMinor
      : undefined;

  return (
    <section className="col" aria-label="Private cash report">
      <h2>Prepare a private report</h2>
      <p>
        Choose the purpose and audience for this on-device draft. Sharing and
        review require the connected service.
      </p>
      <form
        className="col"
        aria-busy={busy}
        onChange={clear}
        onSubmit={prepare}
      >
        <div className="row">
          <label className="col">
            Report purpose
            <select name="purpose" className="btn" defaultValue="" required>
              <option value="" disabled>
                Choose a purpose
              </option>
              <option>Cash planning</option>
              <option>Threshold review</option>
            </select>
          </label>
          <label className="col">
            Intended audience
            <select name="audience" className="btn" defaultValue="" required>
              <option value="" disabled>
                Choose an audience
              </option>
              <option>Finance team</option>
              <option>Board review</option>
            </select>
          </label>
          <label className="col">
            Source classification
            <select
              name="classification"
              className="btn"
              defaultValue="unconfirmed"
            >
              <option value="unconfirmed">Unconfirmed</option>
              <option value="synthetic">Synthetic example</option>
            </select>
          </label>
        </div>
        <div>
          <button className="btn p" disabled={busy}>
            Prepare report preview
          </button>
        </div>
      </form>
      {busy && (
        <p role="status">
          Checking source assumptions and preparing the preview…
        </p>
      )}
      {error && (
        <p role="alert" className="call wa" ref={errorMessage} tabIndex={-1}>
          {error}
        </p>
      )}
      {report && (
        <>
          <article
            className={"col " + styles.report}
            aria-label="Cash report preview"
          >
            {/* #108: purpose, audience and the financial conclusion come first; technical
                identity closes the document. Amounts are formatted from the declared minor
                digits with BigInt, so nothing is rounded; the JSON keeps the exact strings. */}
            <header className="col">
              <h3 ref={previewHeading} tabIndex={-1}>Cash report · {report.purpose}</h3>
              <dl className="kvs">
                <dt>Intended audience</dt>
                <dd>{report.audience}</dd>
                <dt>Review and sharing</dt>
                <dd>
                  Private local draft · Unreviewed · Sharing authorization
                  unavailable
                </dd>
                <dt>Source classification</dt>
                <dd>
                  {report.classification === "synthetic"
                    ? "Synthetic example"
                    : "Unconfirmed"}
                </dd>
              </dl>
            </header>
            <section className="col" aria-labelledby="cr-result">
              <h4 id="cr-result">Result</h4>
              <p className={styles.conclusion} data-testid="report-conclusion">
                {reportConclusion(report.result, threshold)}
              </p>
              <dl className="kvs">
                <dt>Reporting period</dt>
                <dd>
                  {periodLabel(report.result.startDate, report.result.endExclusive)}{" "}
                  <span className="xs mu">
                    (UTC, {report.result.startDate} to {report.result.endExclusive} exclusive)
                  </span>
                </dd>
                <dt>Closing cash</dt>
                <dd>
                  {money(closing)}{" "}
                  <span className="xs mu">exact: <code>{closing}</code> minor units</span>
                </dd>
                <dt>Static runway</dt>
                <dd>
                  {runwayText(report.result.staticRunway)}{" "}
                  <span className="xs mu">opening cash ÷ current net burn</span>
                </dd>
                <dt>Threshold crossing</dt>
                <dd>
                  {report.result.thresholdCrossing.date ??
                    "Not reached in horizon"}
                </dd>
                <dt>First zero cash or below</dt>
                <dd>
                  {report.result.zeroCashCrossing.date ??
                    "Not reached in horizon"}
                </dd>
              </dl>
            </section>
            <section className="col" aria-labelledby="cr-assumptions">
              <h4 id="cr-assumptions">Assumptions from the matched source</h4>
              <dl className="kvs" data-testid="report-assumptions">
                <dt>Opening cash</dt>
                <dd>{money(String(report.assumptions.openingCashMinor))}</dd>
                <dt>Monthly receipts</dt>
                <dd>{money(String(report.assumptions.monthlyReceiptsMinor))}</dd>
                <dt>Monthly payments</dt>
                <dd>{money(String(report.assumptions.monthlyPaymentsMinor))}</dd>
                <dt>Receipts growth</dt>
                <dd>{growthText(Number(report.assumptions.growthPpm))}</dd>
                <dt>Collection delay</dt>
                <dd>{String(report.assumptions.collectionDelayDays)} days</dd>
                <dt>Cash threshold</dt>
                <dd>{threshold === undefined ? "None" : money(threshold)}</dd>
                <dt>One-off events</dt>
                <dd>
                  {Array.isArray(report.assumptions.events)
                    ? report.assumptions.events.length
                    : 0}
                </dd>
              </dl>
              <details className={styles.exact}>
                <summary>Exact source values (minor units, as supplied)</summary>
                <pre className="wrap-json">
                  {JSON.stringify(report.assumptions, null, 2)}
                </pre>
              </details>
            </section>
            <div
              className={"tw " + styles.table}
              tabIndex={0}
              role="region"
              aria-label="Cash report periods"
            >
              <table className="tbl">
                <caption>
                  Cash by period, {report.result.currency} with{" "}
                  {report.result.minorDigits} decimal places. Exact minor-unit
                  values are in the downloaded JSON.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Month (UTC)</th>
                    <th scope="col" className="r">Opening</th>
                    <th scope="col" className="r">Inflows</th>
                    <th scope="col" className="r">Outflows</th>
                    <th scope="col" className="r">Closing</th>
                  </tr>
                </thead>
                <tbody>
                  {report.result.periods.map((period) => (
                    <tr key={period.startDate}>
                      <th scope="row">{monthLabel(period.startDate)}</th>
                      <td className="r">{amount(period.openingMinor)}</td>
                      <td className="r">{amount(period.inflowsMinor)}</td>
                      <td className="r">{amount(period.outflowsMinor)}</td>
                      <td className="r">{amount(period.closingMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <section className="col" aria-labelledby="cr-method">
              <h4 id="cr-method">Method and limitations</h4>
              <ul>
                <li>
                  {report.methodology.calculation}: deterministic calendar cash.
                  Exact values from the supplied cash artifact; amounts in{" "}
                  {report.result.currency} with {report.result.minorDigits}{" "}
                  decimal places.
                </li>
                <li>Periods are UTC calendar months; each end date is exclusive.</li>
                <li>
                  Reconciliation residual:{" "}
                  {money(String(report.result.reconciliationResidualMinor))}.
                </li>
                <li>
                  Not reviewed. A calculation can be consistent and still rest
                  on assumptions that are wrong.
                </li>
              </ul>
            </section>
            <section className="col" aria-labelledby="cr-provenance">
              <h4 id="cr-provenance">Provenance</h4>
              <dl className="kvs">
                <dt>Run and receipt</dt>
                <dd>
                  <code>{report.source.runId}</code>
                  <br />
                  <code>{report.source.receiptId}</code>
                </dd>
                <dt>Model and scenario</dt>
                <dd>
                  <code>{report.source.modelVersionId}</code>
                  <br />
                  <code>{report.source.scenarioId}</code>
                </dd>
                <dt>Manifest digest</dt>
                <dd>
                  <code>{report.source.manifestId}</code>
                </dd>
                <dt>Artifact digest</dt>
                <dd>
                  <code>{report.source.artifact.sha256}</code>
                </dd>
                <dt>Source revision</dt>
                <dd>
                  <code>{report.source.sourceRevision}</code>
                </dd>
              </dl>
            </section>
            <section className="col" aria-labelledby="cr-contents">
              <h4 id="cr-contents">What this report contains</h4>
              <p className="sm">
                No report has been shared. Both audience labels use the same
                local content; no recipient list or permission filter is applied.
                The print preview shows readable summaries. The JSON retains the
                exact underlying values and complete source assumptions.
              </p>
              <ol className={"sm " + styles.contents} data-testid="report-contents">
                {REPORT_CONTENTS.map((item) => <li key={item}>{item}</li>)}
              </ol>
            </section>
          </article>
          {cashReferenceHref(report.methodology.calculation) && (
            <p className="sm">
              <a
                href={cashReferenceHref(report.methodology.calculation)!}
                target="_blank"
                rel="noreferrer"
                style={{ display: "inline-flex", alignItems: "center", minHeight: 44 }}
              >
                {cashReferenceLabel(report.methodology.calculation)}
              </a>
            </p>
          )}
          <div className="row">
            <button className="btn" type="button" onClick={download}>
              Download private report JSON
            </button>
            <button
              className="btn"
              type="button"
              onClick={() => window.print()}
            >
              Print report preview
            </button>
          </div>
        </>
      )}
    </section>
  );
}
