"use client";

import { useRef, useState, type FormEvent } from "react";
import { checkCashReceipt } from "@/lib/m8/cash-receipt";
import { formatMinor } from "@/lib/m8/authorized-cash";
import { cashReferenceHref, cashReferenceLabel } from "@/lib/m8/cash-reference";
import { CashReportBuilder } from "./cash-report-builder";
import { CashReportReopen } from "./cash-report-reopen";

type Check = Awaited<ReturnType<typeof checkCashReceipt>>;

export function CashReceiptReader() {
  const [run, setRun] = useState<File | null>(null);
  const [artifact, setArtifact] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Check | null>(null);
  const [downloadError, setDownloadError] = useState(false);
  const [display, setDisplay] = useState<"minor" | "currency">("minor");
  const [cleared, setCleared] = useState("");
  const generation = useRef(0);
  const runInput = useRef<HTMLInputElement>(null);
  const artifactInput = useRef<HTMLInputElement>(null);

  function clear() {
    generation.current++;
    setPending(false);
    setResult(null);
    setDownloadError(false);
  }

  // Forget a selected file and everything derived from it. Resetting the input's value lets the
  // reader choose the same file again; nothing was uploaded, and earlier downloads are unaffected.
  function remove(which: "run" | "artifact" | "both") {
    clear();
    if (which !== "artifact") {
      setRun(null);
      if (runInput.current) runInput.current.value = "";
    }
    if (which !== "run") {
      setArtifact(null);
      if (artifactInput.current) artifactInput.current.value = "";
    }
    setCleared(
      which === "both"
        ? "Cleared both selected files and the inspection results."
        : `Cleared the selected ${which === "run" ? "cash run record" : "cash output artifact"} and the inspection results.`,
    );
    (which === "artifact" ? artifactInput : runInput).current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!run) return;
    clear();
    setCleared("");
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
            ref={runInput}
            onChange={(event) => {
              clear();
              setCleared("");
              setRun(event.currentTarget.files?.[0] ?? null);
            }}
          />
        </label>
        {run && (
          <div className="row sm">
            <span className="mu" style={{ overflowWrap: "anywhere" }}>Selected: {run.name}</span>
            <button className="btn" type="button" onClick={() => remove("run")} aria-label={`Remove ${run.name} (selected run record)`}>
              Remove
            </button>
          </div>
        )}
        <label className="col">
          Cash output artifact
          <input
            className="btn"
            type="file"
            accept=".json,application/json"
            ref={artifactInput}
            onChange={(event) => {
              clear();
              setCleared("");
              setArtifact(event.currentTarget.files?.[0] ?? null);
            }}
          />
        </label>
        {artifact && (
          <div className="row sm">
            <span className="mu" style={{ overflowWrap: "anywhere" }}>Selected: {artifact.name}</span>
            <button className="btn" type="button" onClick={() => remove("artifact")} aria-label={`Remove ${artifact.name} (selected output artifact)`}>
              Remove
            </button>
          </div>
        )}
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
          {(run || artifact || result) && (
            <button className="btn" type="button" onClick={() => remove("both")}>
              Clear selected files and results
            </button>
          )}
        </div>
        <p className="xs mu">
          Files are read only in this browser and are never uploaded. Clearing forgets the selection and
          its results here; a file you already downloaded is not affected.
        </p>
      </form>
      <p role="status" className="sm" data-testid="receipt-cleared">{cleared}</p>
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
            {cashReferenceHref(result.artifact.result.numericsVersion) && (
              <>
                <dt>Reference</dt>
                <dd>
                  <a
                    href={cashReferenceHref(result.artifact.result.numericsVersion)!}
                    target="_blank"
                    rel="noreferrer"
                    style={{ display: "inline-flex", alignItems: "center", minHeight: 44 }}
                  >
                    {cashReferenceLabel(result.artifact.result.numericsVersion)}
                  </a>
                </dd>
              </>
            )}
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
            <dt>First zero cash or below</dt>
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
          {run && <CashReportReopen record={run} receipt={result} />}
        </>
      )}
    </section>
  );
}
