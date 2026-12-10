"use client";

import { useEffect, useId, useRef, useState } from "react";
import { percentText } from "@/lib/m8/model-workspace";
import { reopenReport, runwayText, usdText, type ReopenResult } from "@/lib/m8/report-reopen";

/**
 * #108: reopen a downloaded local report and check it against its own inputs. Reading a file
 * stores nothing and sends nothing; the result lives in this component until another file is chosen.
 */
export function ReportReopen() {
  const [result, setResult] = useState<ReopenResult | null>(null);
  const [name, setName] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const outcome = useRef<HTMLDivElement>(null);
  const ids = { field: useId(), hint: useId(), err: useId() };
  // Bumped after each read so focus moves even when the same file is chosen twice.
  const [focusTick, setFocusTick] = useState(0);
  useEffect(() => {
    if (!focusTick || !result) return;
    // Errors keep focus on the chooser (it names the error); a result moves focus to itself.
    (result.ok ? outcome.current : input.current)?.focus();
  }, [focusTick, result]);

  async function read(file: File | undefined) {
    if (!file) return;
    setName(file.name);
    let next: ReopenResult;
    try {
      next = reopenReport(await file.text());
    } catch {
      next = { ok: false, error: "The file could not be read. Choose it again." };
    }
    setResult(next);
    setFocusTick((n) => n + 1);
  }

  const error = result && !result.ok ? result.error : null;
  const r = result?.ok ? result.report : null;

  return (
    <section className="card col" aria-labelledby="reopen-h" data-testid="report-reopen" style={{ gap: 10 }}>
      <div className="ch">
        <h2 id="reopen-h" className="b" style={{ fontSize: 16 }}>Reopen a downloaded report</h2>
        <span className="chip sim">Checked in this browser</span>
      </div>
      <p className="sm mu">
        Choose a <span className="mono">.json</span> report downloaded from this page. Its 24 months are recomputed from the six
        inputs inside the file and compared with what the file records. Nothing is uploaded or kept.
      </p>
      <div className="col" style={{ gap: 4 }}>
        <label htmlFor={ids.field} className="sm b">Downloaded report</label>
        <input
          ref={input}
          id={ids.field}
          className="btn"
          type="file"
          accept=".json,application/json"
          aria-describedby={error ? `${ids.hint} ${ids.err}` : ids.hint}
          aria-invalid={error ? true : undefined}
          onChange={(event) => void read(event.currentTarget.files?.[0])}
        />
        <span id={ids.hint} className="xs mu">Local demo reports only (format gefi.local-demo-report.v1, MDL-0007 v1.3).</span>
      </div>
      {error && (
        <p id={ids.err} role="alert" className="sm bad-t" data-testid="reopen-error">
          {name ? `${name}: ` : ""}{error}
        </p>
      )}
      {r && (
        <div ref={outcome} tabIndex={-1} className={`call ${r.reproduced ? "inf" : "wa"} col`} data-testid="reopen-result" data-reproduced={r.reproduced} style={{ gap: 8 }}>
          <h3 className="b sm" role="status">
            {r.reproduced ? `Reproduced: ${name} matches its own inputs` : `Not reproduced: ${name} does not match its own inputs`}
          </h3>
          <dl className="kvs sm">
            <dt>Run</dt><dd className="mono" style={{ wordBreak: "break-all" }} data-field="run">{r.runId}</dd>
            <dt>Model</dt><dd>{r.modelId} v{r.modelVersion} · {r.assumptionVersion}</dd>
            <dt>Revenue growth</dt><dd>{percentText(r.growth)}% per month (stored {String(r.growth)})</dd>
            <dt>Closing cash, Dec 2028 · recomputed</dt><dd className="mono" data-field="closing">{usdText(r.closing)}</dd>
            <dt>Runway · recomputed</dt><dd data-field="runway">{runwayText(r.runway)}</dd>
            <dt>Review text</dt><dd>{r.draftInclusion}</dd>
            {r.comparison && (
              <>
                <dt>Comparison</dt>
                <dd data-field="comparison">
                  Base <span className="mono">{r.comparison.baseRunId}</span> minus comparison{" "}
                  <span className="mono">{r.comparison.comparisonRunId}</span>: {usdText(r.comparison.recomputedDifference)} (
                  {r.comparison.direction === "base_lower" ? "base lower" : r.comparison.direction === "base_higher" ? "base higher" : "equal"}).{" "}
                  {r.comparison.holds ? "Matches the recorded difference." : `The file records ${usdText(r.comparison.recordedDifference)}.`}
                  <span className="xs mu" style={{ display: "block" }}>{r.comparison.note}</span>
                </dd>
              </>
            )}
          </dl>
          {r.findings.length > 0 && (
            <ul className="sm" data-testid="reopen-findings" style={{ margin: 0, paddingLeft: 18 }}>
              {r.findings.map((f) => <li key={f}>{f}</li>)}
            </ul>
          )}
          <p className="xs mu">
            {r.reproduced
              ? "Values are recomputed by the bounded local calculator. This is a consistency check of the file, not a review or verification."
              : "The file was changed after download, or was not written by this page. Use a fresh download."}
          </p>
        </div>
      )}
    </section>
  );
}
