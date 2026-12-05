"use client";
import { useRef, useState } from "react";
import {
  comparisonSummary,
  reportBundle,
  signedUsd,
  type RunSnapshot,
} from "@/lib/m8/model-workspace";
import { usd } from "@/lib/m8/fixtures";

export function ReportDownload({
  run,
  compare,
  decision,
}: {
  run: RunSnapshot;
  compare?: RunSnapshot;
  decision?: { choice: string; reason: string };
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState(false);
  const [prepared, setPrepared] = useState(false);
  const filename = run.id + "-demo-report.json";

  function download() {
    let url: string | undefined;
    try {
      const report = {
        ...reportBundle(run, compare),
        unsubmittedDecisionDraft: decision ?? null,
      };
      const blob = new Blob([JSON.stringify(report, null, 2)], {
        type: "application/json",
      });
      url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      setPrepared(true);
      dialog.current?.close();
    } catch {
      setError(true);
    } finally {
      if (url) {
        const preparedUrl = url;
        window.setTimeout(() => URL.revokeObjectURL(preparedUrl), 1000);
      }
    }
  }

  return (
    <>
      <button
        type="button"
        className="btn p"
        onClick={() => {
          setPrepared(false);
          setError(false);
          dialog.current?.showModal();
        }}
      >
        Preview JSON export
      </button>
      <dialog
        ref={dialog}
        className="report-dialog"
        aria-labelledby="export-heading"
      >
        <h2 id="export-heading">Export selected snapshot</h2>
        <p>
          {run.modelId} v{run.modelVersion} · {run.scenario} · {run.id}
        </p>
        <p>
          {run.assumptionVersion} · {run.periods.length} monthly periods · USD
        </p>
        <p data-testid="export-comparison">
          {compare
            ? `Comparison: ${run.id} minus ${compare.id} closing cash = USD ${signedUsd(comparisonSummary(run, compare).closingDifference)} (base USD ${usd(comparisonSummary(run, compare).baseClosing)}).`
            : "No comparison run is included."}
        </p>
        <p>
          {decision
            ? "Includes the unsubmitted review draft."
            : "No review draft attached."}{" "}
          Verification and approval are unrecorded.
        </p>
        <p>File · {filename}</p>
        {error && (
          <p role="alert">
            Could not prepare the local file. Retry the download or close this
            preview.
          </p>
        )}
        <div className="row">
          <button
            type="button"
            className="btn"
            autoFocus
            onClick={() => dialog.current?.close()}
          >
            Close preview
          </button>
          <button type="button" className="btn p" onClick={download}>
            Download selected demo report (JSON)
          </button>
        </div>
      </dialog>
      {prepared && <p role="status">Prepared {filename} for local download.</p>}
    </>
  );
}
