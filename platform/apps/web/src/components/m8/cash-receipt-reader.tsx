"use client";

import { useRef, useState, type FormEvent } from "react";
import { checkCashReceipt } from "@/lib/m8/cash-receipt";
import { formatMinor } from "@/lib/m8/authorized-cash";
import { CashReportBuilder } from "./cash-report-builder";

type Check = Awaited<ReturnType<typeof checkCashReceipt>>;

export function CashReceiptReader() {
  const [run, setRun] = useState<File | null>(null);
  const [artifact, setArtifact] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Check | null>(null);
  const [downloadError, setDownloadError] = useState(false);
  const [display, setDisplay] = useState<"minor" | "currency">("minor");
  const generation = useRef(0);

  function clear() {
    generation.current++;
    setPending(false);
    setResult(null);
    setDownloadError(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!run) return;
    clear();
    const ticket = generation.current;
    setPending(true);
    try {
      const outcome = await checkCashReceipt(run, artifact);
      if (ticket === generation.current) setResult(outcome);
    } catch {
      if (ticket === generation.current)
        setResult({
          kind: "error",
          message:
            "Could not read or hash the selected files. Check the files and retry in a secure browser context.",
        });
    } finally {
      if (ticket === generation.current) setPending(false);
    }
  }

  function download() {
    if (result?.kind !== "match") return;
    setDownloadError(false);
    let url: string | undefined;
    try {
      url = URL.createObjectURL(
        new Blob([result.bytes], { type: "application/json" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = result.run.runId + "-cash-artifact.json";
      link.click();
    } catch {
      setDownloadError(true);
    } finally {
      if (url) {
        const previous = url;
        window.setTimeout(() => URL.revokeObjectURL(previous), 1000);
      }
    }
  }

  function amount(value: string) {
    if (display === "minor" || result?.kind !== "match") return value;
    const { minorDigits, currency } = result.artifact.result;
    return formatMinor(value, minorDigits, currency);
  }

  return (
    <section className="card col" aria-label="Local cash receipt inspection">
      <form className="col" onSubmit={submit} aria-busy={pending}>
        <label className="col">
          Cash run record
          <input
            className="btn"
            type="file"
            accept=".json,application/json"
            required
            onChange={(event) => {
              clear();
              setRun(event.currentTarget.files?.[0] ?? null);
            }}
          />
        </label>
        <label className="col">
          Cash output artifact
          <input
            className="btn"
            type="file"
            accept=".json,application/json"
            onChange={(event) => {
              clear();
              setArtifact(event.currentTarget.files?.[0] ?? null);
            }}
          />
        </label>
        <p className="sm mu">
          For a failed or blocked run, inspect the run record on its own. File
          limit is 4 MiB each.
        </p>
        <div className="row">
          <button className="btn p" disabled={pending}>
            Inspect selected files
          </button>
          {pending && (
            <button className="btn" type="button" onClick={clear}>
              Cancel inspection
            </button>
          )}
        </div>
      </form>
      {pending && <p role="status">Checking receipt and artifact bytes…</p>}
      {result?.kind === "error" && (
        <p className="call wa" role="alert">
          {result.message}
        </p>
      )}
      {result?.kind === "unavailable" && (
        <p className="call wa" role="status">
          Run {result.status} · {result.reason}
        </p>
      )}
      {result?.kind === "match" && (
        <>
          <h2>Files match the supplied receipt</h2>
          <dl className="kvs">
            <dt>Tenant and project</dt>
            <dd>
              {result.artifact.scope.tenantId} /{" "}
              {result.artifact.scope.projectId}
            </dd>
            <dt>Model and version</dt>
            <dd>
              {result.run.manifest.body.modelDefinitionId} /{" "}
              {result.run.manifest.body.modelVersionId}
            </dd>
            <dt>Scenario</dt>
            <dd>{result.run.input.scenarioId}</dd>
            <dt>Run</dt>
            <dd>{result.run.runId}</dd>
            <dt>Receipt</dt>
            <dd>{result.run.receipt?.id}</dd>
            <dt>Artifact digest</dt>
            <dd>
              <code>{result.run.artifact?.sha256}</code>
            </dd>
            <dt>Engine and source</dt>
            <dd>
              {result.artifact.result.numericsVersion} /{" "}
              <code>{result.artifact.sourceRevision}</code>
            </dd>
            {result.artifact.result.staticRunway && (
              <>
                <dt>Static runway · flat net burn</dt>
                <dd>
                  {result.artifact.result.staticRunway.status === "unbounded"
                    ? "Unbounded under flat net burn"
                    : `${result.artifact.result.staticRunway.numerator} / ${result.artifact.result.staticRunway.denominator} months (exact)`}
                </dd>
              </>
            )}
            <dt>Projected threshold breach</dt>
            <dd>
              {result.artifact.result.thresholdCrossing.date ??
                "Not reached in horizon"}
            </dd>
            <dt>Zero-cash crossing</dt>
            <dd>
              {result.artifact.result.zeroCashCrossing.date ??
                "Not reached in horizon"}
            </dd>
          </dl>
          <label>
            Amount display{" "}
            <select
              value={display}
              onChange={(event) => setDisplay(event.currentTarget.value === "currency" ? "currency" : "minor")}
            >
              <option value="minor">Recorded minor units</option>
              <option value="currency">Recorded currency</option>
            </select>
          </label>
          <div
            className="tw"
            tabIndex={0}
            role="region"
            aria-label="Exact cash periods"
          >
            <table className="tbl">
              <caption>
                {result.artifact.result.currency} {display === "minor" ? "minor units" : "amounts"} ·{" "}
                {result.artifact.result.minorDigits} decimal places · dates in
                UTC
              </caption>
              <thead>
                <tr>
                  <th scope="col">Start date</th>
                  <th scope="col">End date (exclusive)</th>
                  <th scope="col">Opening</th>
                  <th scope="col">Inflows</th>
                  <th scope="col">Outflows</th>
                  <th scope="col">Closing</th>
                </tr>
              </thead>
              <tbody>
                {result.artifact.result.periods.map((period) => (
                  <tr key={period.startDate}>
                    <th scope="row">{period.startDate}</th>
                    <td>{period.endExclusive}</td>
                    <td>{amount(period.openingMinor)}</td>
                    <td>{amount(period.inflowsMinor)}</td>
                    <td>{amount(period.outflowsMinor)}</td>
                    <td>{amount(period.closingMinor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Reviewer identity, submitted review, durable decision and current
            access policy are unavailable in local inspection.
          </p>
          <div>
            <button className="btn" type="button" onClick={download}>
              Download matched artifact bytes
            </button>
          </div>
          {downloadError && (
            <p role="alert">
              The browser could not prepare the download. Retry to download the
              same bytes.
            </p>
          )}
          {run && <CashReportBuilder record={run} receipt={result} />}
        </>
      )}
    </section>
  );
}
