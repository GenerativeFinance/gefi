"use client";
import { useId, useRef, useState } from "react";
import { usd } from "@/lib/m8/fixtures";
import { comparisonReport, comparisonReportExport } from "@/lib/m8/report-comparison";
import {
  comparisonSummary,
  signedUsd,
  summarizeRun,
  type DecisionDraft,
  type RunSnapshot,
} from "@/lib/m8/model-workspace";

export function ReportDownload({
  run,
  compare,
  decision,
}: {
  run: RunSnapshot;
  compare?: RunSnapshot;
  decision?: DecisionDraft;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState(false);
  const [prepared, setPrepared] = useState<string | null>(null);
  // Inclusion of unsubmitted review text is an explicit choice, off each time the preview opens.
  const [includeDraft, setIncludeDraft] = useState(false);
  const draftOption = useId();
  const filename = run.id + "-demo-report.json";
  const summary = summarizeRun(run);
  const draftIncluded = Boolean(decision) && includeDraft;
  const comparison = compare ? comparisonReport(run, compare) : null;

  function download() {
    let url: string | undefined;
    try {
      const report = comparisonReportExport(run, decision, includeDraft, compare);
      const blob = new Blob([JSON.stringify(report, null, 2)], {
        type: "application/json",
      });
      url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      setPrepared(
        `Prepared ${filename} for ${run.id} — ${
          draftIncluded
            ? "includes your unsubmitted review draft."
            : "no review draft text included."
        }`,
      );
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
          setPrepared(null);
          setError(false);
          setIncludeDraft(false);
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
          Run <b data-testid="export-run">{run.id}</b> · {run.modelId} v
          {run.modelVersion} · {run.scenario}
        </p>
        <dl className="sm" aria-label="File contents">
          <dt>Assumptions</dt>
          <dd>
            {run.assumptionVersion} · {run.assumptions.length} values with
            source and owner
          </dd>
          <dt>Periods</dt>
          <dd>{run.periods.length} monthly periods · Jan 2027–Dec 2028 · USD</dd>
          <dt>Closing cash · Dec 2028</dt>
          <dd data-testid="export-closing">USD {usd(summary.closing)}</dd>
          <dt>Comparison</dt>
          <dd data-testid="export-comparison">
            {!compare || !comparison
              ? "No comparison run is included."
              : comparison.state === "comparable"
                ? `${run.id} minus ${compare.id} closing cash = USD ${signedUsd(comparisonSummary(run, compare).closingDifference)}`
                : comparison.message}
          </dd>
          {comparison && comparison.state !== "same_run" && (
            <>
              <dt>Compared runs</dt>
              <dd data-testid="export-compared-runs">
                {comparison.runs.map((r) => `${r.role} ${r.runId} (${r.scenario}, ${r.assumptionVersion})`).join(" · ")}
              </dd>
              {comparison.state === "comparable" && (
                <>
                  <dt>Direction</dt>
                  <dd data-testid="export-direction">{comparison.headline}</dd>
                  <dt>Inputs that differ</dt>
                  <dd data-testid="export-changed-inputs">
                    {comparison.changedInputs.length
                      ? comparison.changedInputs.map((c) => `${c.id} ${c.name}: ${c.base} → ${c.comparison}`).join("; ")
                      : "None"}
                  </dd>
                </>
              )}
              <dt>Compatibility</dt>
              <dd data-testid="export-compatibility">
                {comparison.checks
                  .map((c) => `${c.label}: ${c.same ? "matches" : c.required ? "differs, blocks comparison" : "differs, recorded"}`)
                  .join("; ")}
              </dd>
            </>
          )}
          <dt>Runway</dt>
          <dd>{summary.runway} full non-negative months</dd>
          <dt>Review</dt>
          <dd>
            Not recorded. Verification and approval are unrecorded; this is a
            local demo file.
          </dd>
          <dt>Unsubmitted review draft</dt>
          <dd data-testid="export-draft-state">
            {!decision
              ? "None in this session; nothing to include."
              : draftIncluded
                ? "Included (you chose to include it)."
                : "Not included."}
          </dd>
        </dl>
        {decision && (
          <fieldset className="col sm">
            <legend>Review draft</legend>
            <label htmlFor={draftOption} className="row">
              <input
                id={draftOption}
                type="checkbox"
                checked={includeDraft}
                onChange={(event) => setIncludeDraft(event.target.checked)}
              />
              Include my unsubmitted review draft for {run.id}
            </label>
            <p className="xs mu">
              Off by default. If included, the file carries this text, labelled
              unsubmitted and not a review decision:{" "}
              <q>
                {decision.choice.replaceAll("_", " ")} · {decision.reason}
              </q>
            </p>
          </fieldset>
        )}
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
      {prepared && <p role="status">{prepared}</p>}
    </>
  );
}
