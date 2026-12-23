"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { calculateSessionRun, draftText, journeyQuery, percentText } from "@/lib/m8/model-workspace";
import { reopenReport, runwayText, usdText, type ReopenResult } from "@/lib/m8/report-reopen";
import { requestRunFocus } from "./financial-journey";
import { useWorkspace } from "./workspace-provider";

const PUBLIC_CALCULATOR = "/explore/models/cash-flow-runway#try";

/**
 * #108: reopen a downloaded local report and check it against its own inputs. Reading a file
 * stores nothing and sends nothing; the result lives in this component until another file is chosen.
 */
export function ReportReopen() {
  const [result, setResult] = useState<ReopenResult | null>(null);
  const { runs, addRun, setDraft } = useWorkspace();
  const [recalcError, setRecalcError] = useState("");
  const router = useRouter();
  const [name, setName] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const outcome = useRef<HTMLHeadingElement>(null);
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
    setRecalcError("");
    setFocusTick((n) => n + 1);
  }

  const error = result && !result.ok ? result.error : null;
  const r = result?.ok ? result.report : null;
  const outcomeTitle = !r
    ? ""
    : !r.rechecked
      ? `This file was made with a model version this page cannot recalculate: ${name} names MDL-0007 v${r.modelVersion}`
      : r.reproduced
        ? `Reproduced: ${name} matches its own inputs`
        : `Not reproduced: ${name} does not match its own inputs`;

  // G02-S15.reproduced: the builder's own calculation makes a local run from the file's inputs (or reopens the
  // run in this session with identical inputs), then the selected-result page opens with focus on its h1.
  function recalculate() {
    if (!r || !r.rechecked) return;
    const raw = Object.fromEntries(r.assumptions.map((a) => [a.id, draftText(a)]));
    const local = runs.filter((item) => item.origin === "local_session").length;
    const result = calculateSessionRun(raw, local + 1);
    if (!result.ok) {
      setRecalcError(
        `The file's inputs could not be calculated: ${Object.values(result.errors).join(" ")} No run was made.`,
      );
      return;
    }
    const previous = runs.find((item) => item.signature === result.run.signature);
    if (!previous && local >= 100) {
      setRecalcError("This demo session has reached its 100 local-run limit. Export needed runs before reloading. No run was made.");
      return;
    }
    const chosen = previous ?? result.run;
    if (!previous) addRun(chosen);
    setDraft(raw);
    requestRunFocus();
    router.push(`/models/builder?${journeyQuery(chosen.id, chosen.id !== "RUN-2291" ? "RUN-2291" : undefined)}`);
  }

  return (
    <section className="card col" aria-labelledby="reopen-h" data-testid="report-reopen" style={{ gap: 10 }}>
      <div className="ch">
        <h2 id="reopen-h" tabIndex={-1} className="b" style={{ fontSize: 16 }}>Reopen a downloaded report</h2>
        <span className="chip sim">Checked in this browser</span>
      </div>
      <p className="sm mu">
        Choose a <span className="mono">.json</span> report downloaded from this page. Its 24 months are recomputed from the six
        inputs inside the file and compared with what the file records. Nothing is uploaded or kept.
      </p>
      {!result && (
        <p className="sm" data-testid="reopen-none">
          <b>Choose a downloaded report.</b> Nothing has been read. The file stays on your device; it is not uploaded.
        </p>
      )}
      <div className="col" style={{ gap: 4 }}>
        <label htmlFor={ids.field} className="sm b">Downloaded report</label>
        <input
          ref={input}
          id={ids.field}
          className="btn narrow-full"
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
        <div
          className={`call ${r.reproduced ? "inf" : "wa"} col`}
          data-testid="reopen-result"
          data-reproduced={r.reproduced}
          data-rechecked={r.rechecked}
          style={{ gap: 8 }}
        >
          {/* The heading stays a heading and takes focus; the wrapper carries the status or alert announcement. */}
          <div role={r.reproduced ? "status" : "alert"}>
            <h3 ref={outcome} tabIndex={-1} className="b sm" data-testid="reopen-outcome-h" style={{ overflowWrap: "anywhere" }}>
              {outcomeTitle}
            </h3>
          </div>
          {r.reproduced && (
            <p className="sm">
              The result is shown read-only with its original run ID. It is a reopened file, not a run in this session: to
              compare or review it again, recalculate from its inputs. That makes a new local run, or opens the run in this
              session that has the same inputs.
            </p>
          )}
          {r.rechecked && !r.reproduced && (
            <p className="sm">
              No result headline is shown. Each value that was checked is listed below with both numbers.
            </p>
          )}
          {!r.rechecked && (
            <p className="sm">
              This page recalculates MDL-0007 v1.3 only. The file&apos;s values are shown as recorded, not rechecked. They are
              never recalculated under a different version and presented as the same result.
            </p>
          )}
          <dl className="kvs sm">
            <dt>Run</dt><dd className="mono" style={{ wordBreak: "break-all" }} data-field="run">{r.runId}</dd>
            <dt>Model</dt><dd>{r.modelId} v{r.modelVersion} · {r.assumptionVersion}</dd>
            {Number.isFinite(r.growth) && (
              <><dt>Revenue growth</dt><dd>{percentText(r.growth)}% per month (stored {String(r.growth)})</dd></>
            )}
            {r.reproduced && r.closing !== null && (
              <>
                <dt>Closing cash, Dec 2028 · recomputed</dt><dd className="mono" data-field="closing">{usdText(r.closing)}</dd>
                <dt>Runway · recomputed</dt><dd data-field="runway">{runwayText(r.runway)}</dd>
              </>
            )}
            <dt>Review text</dt><dd>{r.draftInclusion}</dd>
            {r.reproduced && r.comparison && (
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
          <div className="tw" role="region" tabIndex={0} aria-labelledby="reopen-rows-cap" data-testid="reopen-rows" style={{ maxWidth: "100%", alignSelf: "stretch" }}>
            <table className="tbl">
              <caption id="reopen-rows-cap" className="sm">Recorded in the file and recomputed in this browser</caption>
              <thead>
                <tr>
                  <th scope="col">Value</th>
                  <th scope="col">Recorded</th>
                  <th scope="col">Recomputed</th>
                  <th scope="col">Match</th>
                </tr>
              </thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.name}>
                    <th scope="row">{row.name}</th>
                    <td className="mono">{r.rechecked ? row.recorded : `${row.recorded} · recorded, not rechecked`}</td>
                    <td className="mono">{row.recomputed ?? "Not recalculated"}</td>
                    <td>{row.match}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {r.findings.length > 0 && (
            <ul className="sm" data-testid="reopen-findings" style={{ margin: 0, paddingLeft: 18 }}>
              {r.findings.map((f) => <li key={f}>{f}</li>)}
            </ul>
          )}
          <p className="xs mu">
            {r.reproduced
              ? "Values are recomputed by the bounded local calculator."
              : r.rechecked
                ? "The file was changed after download, or was not written by this page. Use a fresh download."
                : "To see a current result, recalculate with this page's model version."}{" "}
            Reopening proves the file is self-consistent; it is not a review, verification or authorization.
          </p>
          {recalcError && (
            <p role="alert" className="sm bad-t" data-testid="reopen-recalc-error">{recalcError}</p>
          )}
          <div className="row">
            {r.reproduced ? (
              <button type="button" className="btn p narrow-full" onClick={recalculate}>
                Recalculate from these inputs
              </button>
            ) : (
              <Link className="btn p narrow-full" href={PUBLIC_CALCULATOR}>Recalculate</Link>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
