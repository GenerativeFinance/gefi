"use client";
import Link from "next/link";
import { useId, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { usd } from "@/lib/m8/fixtures";
import { comparisonReport, comparisonReportExport } from "@/lib/m8/report-comparison";
import { exportPreviewRows, type ExportScope } from "@/lib/m8/export-preview";
import {
  comparisonSummary,
  signedUsd,
  summarizeRun,
  type DecisionDraft,
  type RunSnapshot,
} from "@/lib/m8/model-workspace";

/** G02-S14.stale: the inputs that changed after this run was calculated, and where to go back to. */
export type OutOfDate = { inputs: readonly string[]; backHref: string };
/** G02-S11.failed: export is blocked for this run (for example C-01 does not reconcile), and why. */
export type ExportBlocked = { title: string; reason: string; backHref: string };

export function ReportDownload({
  run,
  compare,
  decision,
  reviewHref,
  outOfDate,
  blocked,
}: {
  run: RunSnapshot;
  compare?: RunSnapshot;
  decision?: DecisionDraft;
  /** G02-S14.nodraft: the review packet of this run. */
  reviewHref?: string;
  outOfDate?: OutOfDate;
  blocked?: ExportBlocked;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const scopeError = useRef<HTMLDivElement>(null);
  const firstScope = useRef<HTMLInputElement>(null);
  const [error, setError] = useState(false);
  const [prepared, setPrepared] = useState<string | null>(null);
  // Inclusion of unsubmitted review text is an explicit choice, off each time the preview opens.
  const [includeDraft, setIncludeDraft] = useState(false);
  // G02-S14.choose: nothing is preselected; Download without a scope makes no file.
  const [scope, setScope] = useState<ExportScope | null>(null);
  const [scopeMissing, setScopeMissing] = useState(false);
  const [announce, setAnnounce] = useState("");
  // Set when "Reopen and verify" closes the dialog, so focus goes to the reopen section, not back to the trigger.
  const skipReturnFocus = useRef(false);
  const unavailable = Boolean(outOfDate || blocked);
  const draftOption = useId();
  const ids = { scope: useId(), scopeErr: useId(), preview: useId() };
  const filename = run.id + "-demo-report.json";
  const summary = summarizeRun(run);
  const draftIncluded = Boolean(decision) && includeDraft;
  const comparison = compare ? comparisonReport(run, compare) : null;
  const canCompare = Boolean(compare && comparison?.state === "comparable");
  const withComparison = scope === "comparison" && canCompare;
  const shownComparison = withComparison ? comparison : null;
  const file = comparisonReportExport(run, decision, includeDraft, withComparison ? compare : undefined);
  const rows = exportPreviewRows(file);
  const scopeQuestion = canCompare && compare
    ? `Choose one scope: this run only, or this run compared with ${compare.id}.`
    : "Choose one scope: this run only.";

  useLayoutEffect(() => {
    if (scopeMissing && dialog.current?.open) scopeError.current?.focus();
  }, [scopeMissing]);

  function chooseScope(next: ExportScope) {
    setScope(next);
    setScopeMissing(false);
    setAnnounce(next === "comparison" ? "Preview updated: comparison included." : "Preview updated: single run, no comparison included.");
  }

  function download() {
    if (unavailable) return;
    if (!scope || (scope === "comparison" && !canCompare)) {
      setScope(null);
      if (scopeMissing) scopeError.current?.focus();
      else setScopeMissing(true);
      setError(false);
      return;
    }
    let url: string | undefined;
    try {
      const blob = new Blob([JSON.stringify(file, null, 2)], {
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
        } ${withComparison ? `Compared with ${compare!.id}.` : "No comparison run is included."} It is on your device only. Nothing was sent.`,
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

  // G02-S14.prepared / G02-S14.receipt next action: the reopen section on /reports (G02-S15).
  function reopenAndVerify(event: MouseEvent<HTMLAnchorElement>) {
    const target = document.getElementById("reopen-h");
    if (!target) return;
    event.preventDefault();
    if (dialog.current?.open) {
      skipReturnFocus.current = true;
      dialog.current.close();
    }
    target.scrollIntoView({ block: "start" });
    target.focus();
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="btn"
        style={{ minHeight: 44 }}
        onClick={() => {
          setPrepared(null);
          setError(false);
          setIncludeDraft(false);
          setScope(null);
          setScopeMissing(false);
          setAnnounce("");
          dialog.current?.showModal();
          heading.current?.focus();
        }}
      >
        Preview JSON export
      </button>
      <dialog
        ref={dialog}
        className="report-dialog"
        aria-labelledby="export-heading"
        // Escape, Close preview and a finished download all return focus to the button that opened the dialog.
        onClose={() => {
          if (skipReturnFocus.current) skipReturnFocus.current = false;
          else trigger.current?.focus();
        }}
      >
        <h2 id="export-heading" ref={heading} tabIndex={-1}>Export selected snapshot</h2>
        <p>
          Run <b data-testid="export-run">{run.id}</b> · {run.modelId} v
          {run.modelVersion} · {run.scenario}
        </p>
        <p className="sm mu">
          Choose exactly what the file contains before it is made. Your review draft is left out unless you tick the box.
          The table below is the file, field for field.
        </p>
        {outOfDate ? (
          <section className="st warn" role="alert" aria-labelledby="export-stale-h" data-testid="export-stale">
            <h3 className="sm b" id="export-stale-h">Export is unavailable: the result is out of date</h3>
            <div className="sm mu">
              {outOfDate.inputs.length
                ? `${outOfDate.inputs.join("; ")} changed after ${run.id} was calculated.`
                : `An input changed after ${run.id} was calculated.`}{" "}
              Download is available after a current calculation. The old numbers are not offered under the new inputs.
            </div>
            <Link className="btn s" href={outOfDate.backHref}>Back to the selected result</Link>
          </section>
        ) : blocked ? (
          <section className="st err" role="alert" aria-labelledby="export-blocked-h" data-testid="export-blocked">
            <h3 className="sm b" id="export-blocked-h">{blocked.title}</h3>
            <div className="sm mu">{blocked.reason}</div>
            <Link className="btn s" href={blocked.backHref}>Back to the selected result</Link>
          </section>
        ) : (
          <>
            {scopeMissing && (
              <div ref={scopeError} tabIndex={-1} role="alert" className="call wa sm" id={ids.scopeErr} data-testid="export-scope-error">
                <span>
                  {scopeQuestion} No file was made.{" "}
                  <a
                    href={`#${ids.scope}`}
                    onClick={(event) => {
                      event.preventDefault();
                      firstScope.current?.focus();
                    }}
                  >
                    Go to What to export
                  </a>
                </span>
              </div>
            )}
            <fieldset
              className="col sm"
              id={ids.scope}
              aria-invalid={scopeMissing || undefined}
              aria-describedby={scopeMissing ? ids.scopeErr : undefined}
            >
              <legend>What to export (required)</legend>
              <label className="row">
                <input
                  ref={firstScope}
                  type="radio"
                  name="export-scope"
                  checked={scope === "single"}
                  onChange={() => chooseScope("single")}
                />
                This run only
              </label>
              {compare && (
                <label className="row">
                  <input
                    type="radio"
                    name="export-scope"
                    disabled={!canCompare}
                    checked={scope === "comparison"}
                    onChange={() => chooseScope("comparison")}
                  />
                  This run compared with {compare.id}
                </label>
              )}
              {compare && !canCompare && comparison && comparison.state !== "comparable" && (
                <p className="xs mu">{comparison.message}</p>
              )}
            </fieldset>
          </>
        )}
        <dl className="sm" aria-label="File contents">
          <dt>Assumptions</dt>
          <dd>
            {run.assumptionVersion} · {run.assumptions.length} values with
            source and owner
          </dd>
          <dt>Periods</dt>
          <dd>{run.periods.length} monthly periods · Jan 2027–Dec 2028 · USD</dd>
          <dt>Closing cash · Dec 2028</dt>
          <dd data-testid="export-closing">{blocked ? "— (withheld: export is blocked for this run)" : `USD ${usd(summary.closing)}`}</dd>
          <dt>Comparison</dt>
          <dd data-testid="export-comparison">
            {unavailable
              ? outOfDate
                ? "Unavailable: the result is out of date."
                : "Unavailable: export is blocked for this run."
              : !scope
                ? "Not chosen yet. Choose what to export."
                : !shownComparison
                  ? "No comparison run is included."
                  : `${run.id} minus ${compare!.id} closing cash = USD ${signedUsd(comparisonSummary(run, compare!).closingDifference)}`}
          </dd>
          {shownComparison && shownComparison.state === "comparable" && (
            <>
              <dt>Compared runs</dt>
              <dd data-testid="export-compared-runs">
                {shownComparison.runs.map((r) => `${r.role} ${r.runId} (${r.scenario}, ${r.assumptionVersion})`).join(" · ")}
              </dd>
              <dt>Direction</dt>
              <dd data-testid="export-direction">{shownComparison.headline}</dd>
              <dt>Inputs that differ</dt>
              <dd data-testid="export-changed-inputs">
                {shownComparison.changedInputs.length
                  ? shownComparison.changedInputs.map((c) => `${c.id} ${c.name}: ${c.base} → ${c.comparison}`).join("; ")
                  : "None"}
              </dd>
              <dt>Compatibility</dt>
              <dd data-testid="export-compatibility">
                {shownComparison.checks
                  .map((c) => `${c.label}: ${c.same ? "matches" : c.required ? "differs, blocks comparison" : "differs, recorded"}`)
                  .join("; ")}
              </dd>
            </>
          )}
          <dt>Runway</dt>
          <dd>{blocked ? "— (withheld: export is blocked for this run)" : `${summary.runway} full non-negative months`}</dd>
          <dt>Review</dt>
          <dd>
            Not recorded. Verification and approval are unrecorded; this is a
            local demo file.
          </dd>
          <dt>Unsubmitted review draft</dt>
          <dd>
            <span data-testid="export-draft-state">
              {!decision
                ? "None in this session; nothing to include."
                : draftIncluded
                  ? "Included (you chose to include it)."
                  : "Not included."}
            </span>
            {!decision && reviewHref && (
              <>
                {" "}
                <Link href={reviewHref}>Back to the review</Link>
              </>
            )}
          </dd>
        </dl>
        {decision && !unavailable && (
          <fieldset className="col sm">
            <legend>Review draft</legend>
            <label htmlFor={draftOption} className="row">
              <input
                id={draftOption}
                type="checkbox"
                checked={includeDraft}
                onChange={(event) => {
                  setIncludeDraft(event.target.checked);
                  setAnnounce(
                    event.target.checked
                      ? "Your unsubmitted review draft will be included in the file."
                      : "Your unsubmitted review draft will be left out of the file.",
                  );
                }}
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
        {scope && !unavailable && (
          <div className="tw preview-scroll" role="region" tabIndex={0} aria-labelledby={ids.preview} data-testid="export-preview">
            <table className="tbl">
              <caption id={ids.preview} className="sm">The file, field for field · {filename}</caption>
              <thead>
                <tr>
                  <th scope="col">Field</th>
                  <th scope="col">Value</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.field}>
                    <th scope="row" className="mono xs">{row.field}</th>
                    <td className="sm">{row.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p aria-live="polite" className="sr-only" data-testid="export-announce">{announce}</p>
        <p>File · {filename}</p>
        <p className="xs mu" data-testid="export-receipt">
          <b>Authorized export with a receipt: not available here.</b> A local file proves only what it contains. An
          export receipt (who exported which report version, when) needs the connected report service. Until then the
          file&apos;s classification stays &ldquo;local demo; no approval or verification&rdquo;.{" "}
          <a href="#reopen-h" onClick={reopenAndVerify}>Reopen and verify</a> a downloaded file on this page.
        </p>
        {error && (
          <p role="alert">
            Could not prepare the local file. Nothing was saved. Your choices are kept; retry the download or close this
            preview.
          </p>
        )}
        <div className="row dialog-actions">
          <button type="button" className="btn p" onClick={download} disabled={unavailable}>
            Download selected demo report (JSON)
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => dialog.current?.close()}
          >
            Close preview
          </button>
        </div>
      </dialog>
      {/* Always mounted so the message is announced; it takes its own line under the buttons. */}
      <p role="status" className={prepared ? "sm" : "sr-only"} data-testid="export-prepared" style={{ flexBasis: "100%", margin: 0 }}>
        {prepared}
        {prepared && (
          <>
            {" "}
            <a href="#reopen-h" onClick={reopenAndVerify}>Reopen and verify</a>
          </>
        )}
      </p>
    </>
  );
}
