"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  cashReportSettings,
  prepareCashReport,
  type CashReport,
  type MatchedCashReceipt,
} from "@/lib/m8/cash-report";
import { formatMinor } from "@/lib/m8/authorized-cash";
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

  useEffect(() => {
    if (report) previewHeading.current?.focus();
  }, [report]);
  useEffect(() => {
    if (error) errorMessage.current?.focus();
  }, [error]);

  const money = (value: string) => report
    ? formatMinor(value, report.result.minorDigits, report.result.currency)
    : value;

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
        <p role="alert" className="call wa" tabIndex={-1} ref={errorMessage}>
          {error}
        </p>
      )}
      {report && (
        <>
          <article
            className={"col " + styles.report}
            aria-label="Cash report preview"
          >
            <h3 tabIndex={-1} ref={previewHeading}>Cash report · {report.purpose}</h3>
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
              <dt>Period (UTC, end exclusive)</dt>
              <dd>
                {report.result.startDate} to {report.result.endExclusive}
              </dd>
              <dt>Financial result</dt>
              <dd><code>{report.source.runId}</code></dd>
              <dt>Opening cash</dt>
              <dd>{money(report.result.periods[0].openingMinor)}</dd>
              <dt>Closing cash at the end of the horizon</dt>
              <dd>{money(report.result.periods[report.result.periods.length - 1].closingMinor)}</dd>
              <dt>First date strictly below the configured threshold</dt>
              <dd>
                {report.result.thresholdCrossing.date ??
                  "Not reached in horizon"}
              </dd>
              <dt>First date at or below zero cash</dt>
              <dd>
                {report.result.zeroCashCrossing.date ??
                  "Not reached in horizon"}
              </dd>
              <dt>Reconciliation residual</dt>
              <dd>{money(report.result.reconciliationResidualMinor)}</dd>
            </dl>
            <div
              className={"tw " + styles.table}
              tabIndex={0}
              role="region"
              aria-label="Cash report periods"
            >
              <table className="tbl">
                <caption>
                  Reported cash balances in {report.result.currency} ({report.result.minorDigits} decimal places)
                </caption>
                <thead>
                  <tr>
                    <th scope="col">UTC start</th>
                    <th scope="col">UTC end (exclusive)</th>
                    <th scope="col">Opening</th>
                    <th scope="col">Inflows</th>
                    <th scope="col">Outflows</th>
                    <th scope="col">Closing</th>
                  </tr>
                </thead>
                <tbody>
                  {report.result.periods.map((period) => (
                    <tr key={period.startDate}>
                      <th scope="row">{period.startDate}</th>
                      <td>{period.endExclusive}</td>
                      <td>{money(period.openingMinor)}</td>
                      <td>{money(period.inflowsMinor)}</td>
                      <td>{money(period.outflowsMinor)}</td>
                      <td>{money(period.closingMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              Deterministic projection from the supplied files, not a predictive
              forecast or financial advice. Matching files checks their recorded
              identities; it does not establish current access, approval, proof,
              privacy or sharing rights. Exact minor-unit values remain in the JSON.
            </p>
            <h4>Method and source identities</h4>
            <dl className="kvs">
              <dt>Method</dt>
              <dd>
                {report.methodology.calculation} · {report.result.currency}{" "}
                minor units ({report.result.minorDigits} decimal places)
              </dd>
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
            <h4>Assumptions from the matched source</h4>
            <pre className="wrap-json">
              {JSON.stringify(report.assumptions, null, 2)}
            </pre>
          </article>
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
