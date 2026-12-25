"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ASM_0007_V4, usd } from "@/lib/m8/fixtures";
import {
  baselineDraft,
  calculateSessionRun,
  changedInputs,
  comparisonSummary,
  decimalCommaFix,
  draftText,
  formatAssumptionValue,
  inputSignature,
  isPercent,
  journeyQuery,
  MODELS,
  parseInputs,
  readingText,
  readRunwayInput,
  percentText,
  resultSentence,
  roundedFigureDifference,
  signedUsd,
  sourceBoundExplanation,
  summarizeRun,
  type FieldErrors,
  type RunSnapshot,
} from "@/lib/m8/model-workspace";
import { ReportDownload } from "./report-download";
import { RemediationDraft } from "./remediation-draft";
import {
  checkDecision,
  earlierDecisions,
  MODEL_SCOPE_LIMITATION,
  REASON_TOO_SHORT,
  reviewFindings,
  type Finding,
} from "@/lib/m8/review-packet";
import { latestLocalRun } from "@/lib/m8/report-continuity";
import { StatePanel } from "./state-panel";
import { PACKET_STATUS_LABEL, packetContents, packetCounts } from "@/lib/m8/packet-contents";
import { ComparisonOutcome } from "./comparison-outcome";
import { ComparisonReportPreview } from "./comparison-report-preview";
import { checkStatus, comparisonReport, compatibilityChecks, compatibilitySentence } from "@/lib/m8/report-comparison";
import { calculationWarnings, comparedRunWarnings } from "@/lib/m8/run-warnings";
import { c01Withheld, reconciliation } from "@/lib/m8/run-checks";
import { comparisonResultKind, RESULT_KINDS, runResultKind } from "@/lib/m8/result-kind";
import { ResultKindLabel } from "./result-kind-label";
import { FocusHeading } from "./focus-heading";
import { MonthEndCashChart } from "./month-end-cash-chart";
import { RunChecksTable } from "./run-checks-table";
import {
  describeOrigin,
  helpHref,
  originParams,
  originStatus,
  parseLearningOrigin,
  returnHref,
  WORKED_EXAMPLE,
  type Metric,
} from "@/lib/m8/learning-context";
import { useWorkspace } from "./workspace-provider";

type View =
  "builder" | "scenarios" | "evaluation" | "reviews" | "reports" | "governance";
type JourneyProps = {
  view: View;
  runId?: string;
  compareId?: string;
  modelId?: string;
  source?: string;
};
// Where focus goes after a run or comparison change: the journey remounts on navigation, so the request is kept
// for the next mount only.
const FOCUS_KEY = "gefi.m8.focus-after-change";
type FocusTarget = "outcome" | "compare" | "h1" | "report" | "run";
/** G02-S13: the continuity notice opens the pinned report with focus on the page h1. */
export function requestReportFocus() {
  requestFocus("report");
}
/** G02-S15: a run made from a reopened file opens its selected-result page with focus on the h1. */
export function requestRunFocus() {
  requestFocus("run");
}
function requestFocus(target: FocusTarget) {
  try {
    window.sessionStorage.setItem(FOCUS_KEY, target);
  } catch {
    // Storage blocked: navigation still works; focus stays where the browser puts it.
  }
}
const VIEW_PATH: Record<View, string> = {
  builder: "/models/builder",
  scenarios: "/scenarios",
  evaluation: "/evaluation",
  reviews: "/reviews",
  reports: "/reports",
  governance: "/governance",
};
export function FinancialJourney(props: JourneyProps) {
  return <SelectedRunJourney key={JSON.stringify([props.view, props.modelId, props.source, props.runId, props.compareId])} {...props} />;
}
function SelectedRunJourney({ view, runId = "RUN-2291", compareId, modelId = "MDL-0007", source = "demo" }: JourneyProps) {
  const {
    runs,
    addRun,
    draft,
    setDraft,
    decisions,
    setDecision,
    reviewDrafts,
    setReviewDraft,
  } = useWorkspace();
  const router = useRouter();
  // Set when this page was opened from the runway guide as the worked example (#111).
  const origin = parseLearningOrigin(useSearchParams());
  const form = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [feedback, setFeedback] = useState("");
  const comparison =
    compareId ?? (runId === "RUN-2292" ? "RUN-2291" : "RUN-2292");
  const reviewDraft = reviewDrafts[runId] ?? {
    choice: "changes_requested",
    reason: "",
  };
  const decision = reviewDraft.choice;
  const reason = reviewDraft.reason;
  const [reasonError, setReasonError] = useState<{
    message: string;
    findingIds: string[];
  } | null>(null);
  const reasonInput = useRef<HTMLTextAreaElement>(null);
  const reasonSummary = useRef<HTMLDivElement>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsButton = useRef<HTMLButtonElement>(null);
  const live = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    let target: string | null = null;
    try {
      target = window.sessionStorage.getItem(FOCUS_KEY);
      window.sessionStorage.removeItem(FOCUS_KEY);
    } catch {
      return;
    }
    if (!target) return;
    let message = `Showing ${runId}.`;
    if (target === "compare") {
      const base = runs.find((item) => item.id === runId);
      const other = runs.find((item) => item.id === comparison);
      const report = base && other ? comparisonReport(base, other) : undefined;
      message = `Comparison is now ${comparison}.`;
      if (report?.state === "comparable")
        message +=
          report.direction === "equal"
            ? ` Your run closes ${base!.periods.at(-1)!.label} with the same cash.`
            : ` Your run is ${Math.abs(Math.round(report.closingDifference)).toLocaleString("en-US")} USD ${report.direction === "base_higher" ? "higher" : "lower"} at ${base!.periods.at(-1)!.label}.`;
      document.getElementById("compare-with")?.focus();
    } else if (target === "h1" || target === "report" || target === "run") {
      const h1 = document.querySelector<HTMLElement>("main h1, h1");
      if (h1) {
        if (!h1.hasAttribute("tabindex")) h1.setAttribute("tabindex", "-1");
        h1.focus();
      }
      message =
        target === "report"
          ? `Showing the report for ${runId}.`
          : target === "run"
            ? `Showing ${runId}.`
            : `Comparison is now ${comparison}.`;
    } else {
      document.getElementById("outcome-h")?.focus();
    }
    if (live.current) live.current.textContent = message;
  }, [runId, comparison, runs]);
  const model = MODELS.find((model) => model.id === modelId);
  const run = runs.find((run) => run.id === runId);
  if (source !== "demo")
    return (
      <StatePanel
        title="Persisted workspace unavailable"
        tone="warning"
        action={{
          href: "/models?source=persisted",
          label: "Inspect persisted-mode integration gap",
        }}
      >
        No fixture fallback was applied. Authenticated durable models,
        assumptions and run artifacts are not connected.
      </StatePanel>
    );
  if (!model)
    return (
      <StatePanel
        title="The model in the address is not in the demo registry"
        tone="error"
        action={{ href: "/models", label: "Return to registry" }}
      >
        This page opens demo models only, and the model ID in the address is
        not one of them. It does not mean you were refused access.
      </StatePanel>
    );
  if (model.capability !== "local_fixture")
    return (
      <StatePanel
        title={`${model.name} is unavailable`}
        tone="warning"
        action={{ href: "/models", label: "Choose another model" }}
      >
        {model.id} v{model.version}: {model.reason}. This selection has not
        opened the cash-flow model instead.
      </StatePanel>
    );
  if (!run)
    return (
      <AvailableRunChooser
        title={`Run ${runId} is not available in this session`}
        explanation={
          view === "evaluation"
            ? "Checks belong to a run. With no run there is no check list, not a list of zeros or not-run rows. Local runs that were not kept or downloaded disappear on refresh, and the requested run was not replaced with another result. Choose a run that is still available to continue on this page."
            : view === "reviews"
              ? "The page was reloaded, so the local run and the draft that belonged to it are gone. No other run is put under review in its place, and no empty packet is shown as if it were this run. Choose a run that is still available to continue on this page."
              : view === "reports"
                ? "Browser-local runs that were not kept are cleared on reload. No report is produced from a missing source, and the requested run was not replaced with another result. Choose a run that is still available to continue on this page."
                : "Local runs that were not kept or downloaded disappear on refresh. The requested run was not replaced with another result. Choose a run that is still available to continue on this page."
        }
        actions={[
          ...(view === "evaluation"
            ? [{ href: `${VIEW_PATH.builder}?${journeyQuery(runId, compareId)}`, label: "Back to the selected result" }]
            : []),
          // On /reports the reopen section is on this page: a same-page anchor keeps the pinned address.
          { href: view === "reports" ? "#reopen-h" : "/reports#reopen-h", label: "Reopen a downloaded report" },
        ]}
        options={runs}
        hrefFor={(id) =>
          `${VIEW_PATH[view]}?${journeyQuery(id, id !== comparison && runs.some((item) => item.id === comparison) ? comparison : undefined)}#financial-run`
        }
      />
    );
  const summary = summarizeRun(run);
  const explanation = sourceBoundExplanation(run);
  const parsed = parseInputs(draft);
  const stale =
    !parsed.ok || inputSignature(parsed.assumptions) !== run.signature;
  const compare = runs.find((candidate) => candidate.id === comparison);
  const delta = compare ? comparisonSummary(run, compare) : undefined;
  const sameRun = compare?.id === run.id;
  const report = compare && !sameRun ? comparisonReport(run, compare) : undefined;
  const kind = runResultKind(run);
  const warnings = calculationWarnings(run);
  // G02-S09.warning travels into comparison: on /scenarios the comparison run's warning is shown too.
  const shownWarnings = view === "scenarios" ? comparedRunWarnings(run, compare) : comparedRunWarnings(run);
  // C-01 failing withholds the headline on every page; the figures stay in the period table for inspection.
  const rec = reconciliation(run);
  const c01 = rec.reconciled ? undefined : rec;
  const comparisonWithheld = c01Withheld(run, "Comparison");
  const baselineRun = runs.find((item) => item.id === "RUN-2291");
  const changes = baselineRun ? changedInputs(run, baselineRun) : [];
  const alternative = run.id === "RUN-2291" ? "RUN-2292" : "RUN-2291";
  const findings = view === "reviews" ? reviewFindings(run) : [];
  const critical = findings.filter((f) => f.severity === "critical").length;
  const major = findings.filter((f) => f.severity === "major").length;
  const previousDecisions =
    view === "reviews" ? earlierDecisions(run.id, decisions, runs) : [];
  const carriedCompare = compare?.id;
  // A requested comparator can outlive its browser-memory result. Keep its
  // identity across navigation so each view can explain the unavailable result.
  const requestedCompare = carriedCompare ?? compareId;
  // While the reader is inside the worked example, every journey link keeps the way back to their own analysis.
  const exampleOrigin = origin && origin.run !== run.id ? origin : undefined;
  const carry = exampleOrigin ? `&${originParams(exampleOrigin)}` : "";
  const href = (target: View) =>
    `${VIEW_PATH[target]}?${journeyQuery(run.id, requestedCompare)}${carry}`;
  const go = (nextRun: string, nextCompare?: string) =>
    router.push(`${VIEW_PATH[view]}?${journeyQuery(nextRun, nextCompare)}${carry}`);
  const help = (metric?: Metric) =>
    exampleOrigin
      ? helpHref({ ...exampleOrigin, ...(metric ? { metric } : {}) })
      : helpHref({ run: run.id, compare: requestedCompare, view, ...(metric ? { metric } : {}) });
  const exampleStatus = exampleOrigin ? originStatus(exampleOrigin, runs.map((item) => item.id)) : undefined;
  const otherThan = (id: string) =>
    runs.find((item) => item.id !== id)?.id;
  // G02-S14.stale: export is blocked only when this is the latest run calculated in this tab and its inputs were
  // edited afterwards. Viewing an older run or a fixture while the draft holds other inputs does not block export.
  const outOfDate =
    stale && parsed.ok && latestLocalRun(runs)?.id === run.id
      ? {
          inputs: parsed.assumptions.flatMap((a) => {
            const before = run.assumptions.find((b) => b.id === a.id);
            return before && before.value !== a.value
              ? [`${a.id} ${a.name}: ${formatAssumptionValue(before)} → ${formatAssumptionValue(a)}`]
              : [];
          }),
          backHref: href("builder"),
        }
      : undefined;
  function changeInput(id: string, text: string) {
    setDraft({ ...draft, [id]: text });
    if (errors[id]) setErrors(Object.fromEntries(Object.entries(errors).filter(([key]) => key !== id)));
  }
  function calculate(event: FormEvent) {
    event.preventDefault();
    setFeedback("");
    const result = calculateSessionRun(
      draft,
      runs.filter((run) => run.origin === "local_session").length + 1,
    );
    if (!result.ok) {
      setErrors(result.errors);
      const first = ASM_0007_V4.find(({ id }) => result.errors[id]);
      if (first) {
        // Commit the error description before moving focus so assistive technology can read it.
        requestAnimationFrame(() => (form.current?.elements.namedItem(first.id) as HTMLInputElement | null)?.focus());
      }
      return;
    }
    setErrors({});
    const previous = runs.find((run) => run.signature === result.run.signature);
    if (!previous && runs.filter(item => item.origin === "local_session").length >= 100) {
      setErrors({
        _form:
          "This demo session has reached its 100 local-run limit. Export needed runs before reloading.",
      });
      return;
    }
    const chosen = previous ?? result.run;
    if (!previous) addRun(chosen);
    setFeedback(
      previous
        ? `Opened existing ${chosen.id}; identical inputs do not create another run.`
        : `Calculated ${chosen.id} locally. No server save occurred.`,
    );
    router.push(
      `/models/builder?${journeyQuery(chosen.id, carriedCompare && carriedCompare !== chosen.id ? carriedCompare : run?.id !== chosen.id ? run?.id : undefined)}`,
    );
  }
  function previewDecision(event: FormEvent) {
    event.preventDefault();
    const check = checkDecision(decision, reason, findings);
    if (!check.ok) {
      setReasonError({ message: check.message, findingIds: check.findingIds });
      setFeedback("");
      // G02-S12.reason: focus moves to the error summary; its link moves focus to the Reason field.
      window.setTimeout(() => reasonSummary.current?.focus(), 0);
      return;
    }
    setReasonError(null);
    if (!run) return;
    setDecision(run.id, { choice: decision, reason: reason.trim() });
    setReviewDraft(run.id, { choice: decision, reason: "" });
    setFeedback(
      `Draft saved in this session for ${run.id}. Not submitted. No one was notified.`,
    );
  }
  const compareHref = (id: string) => `${VIEW_PATH[view]}?${journeyQuery(run.id, id)}${carry}`;
  const chartRuns = [run, ...(compare && !sameRun ? [compare] : [])];
  for (const id of ["RUN-2291", "RUN-2292"]) {
    const fixture = runs.find((item) => item.id === id);
    if (fixture && !chartRuns.some((item) => item.id === id)) chartRuns.push(fixture);
  }
  const tiles = (
      <div className="g3">
        <div className="kpi">
          <div className="kl">Closing cash · Dec 2028 · USD</div>
          <div className="kv" data-testid="selected-closing">
            {c01 ? "—" : usd(summary.closing)}
          </div>
          <div className="ks">
            {c01 ? "Withheld: C-01 does not reconcile" : `${run.id}/D-05/24 · local calculation`}
          </div>
          <Link className="xs" href={help("closing")} aria-label={`How closing cash is calculated for ${run.id}`}>
            How is this calculated?
          </Link>
        </div>
        <div className="kpi">
          <div className="kl">Runway · full non-negative months</div>
          <div className="kv">{c01 ? "—" : summary.runway}</div>
          <div className="ks">
            {c01
              ? "Withheld: C-01 does not reconcile"
              : "24+ means no shortfall within this horizon, not unlimited funding."}
          </div>
          <Link className="xs" href={help("runway")} aria-label={`How runway is calculated for ${run.id}`}>
            How is this calculated?
          </Link>
        </div>
        <div className="kpi" id="c01-reconciliation" tabIndex={-1}>
          <div className="kl">C-01 reconciliation</div>
          <div className="kv">{summary.reconciled ? "Pass" : "Fail"}</div>
          <div className="ks">
            Opening cash + sum of net cash flows = closing cash; tolerance USD
            0.50. No forecast-quality or proof claim.
          </div>
          <Link className="xs" href={help("reconciliation")} aria-label={`How the C-01 reconciliation is checked for ${run.id}`}>
            How is this checked?
          </Link>
        </div>
      </div>
  );
  return (
    <section className="col" id="financial-run" tabIndex={-1} aria-label="Connected financial demo">
      {view === "reviews" && (
        <section
          className="card col"
          aria-labelledby="review-summary-title"
          data-testid="review-summary"
        >
          <div className="row">
            <h2 className="b" id="review-summary-title">
              Review summary · <span className="mono" style={{ overflowWrap: "anywhere" }}>{run.id}</span>
            </h2>
            <ResultKindLabel kind={kind} />
          </div>
          <p className="xs mu">
            Local demo run · browser memory only · no reviewer identity or
            recorded approval
          </p>
          <dl className="kvs">
            <dt>Outcome</dt>
            <dd>
              Closes Dec 2028 at USD {usd(summary.closing)} · runway{" "}
              {summary.runway} months
            </dd>
            <dt>First shortfall</dt>
            <dd>
              {summary.firstNegative
                ? `${summary.firstNegative.label} (USD ${usd(summary.firstNegative.cash)})`
                : "None through Dec 2028"}
            </dd>
            {compare && !sameRun && delta && (
              <>
                <dt>Against {compare.id}</dt>
                <dd data-testid="review-summary-against">
                  {c01 ? "— (withheld: C-01 does not reconcile)" : `${signedUsd(delta.closingDifference)} USD closing cash, ${run.id} minus ${compare.id}`}
                </dd>
              </>
            )}
            <dt>Decision</dt>
            <dd data-testid="review-summary-decision">
              {decisions[run.id]
                ? `Draft kept in this session: ${decisions[run.id].choice.replaceAll("_", " ")} · not recorded`
                : "Unresolved · no decision draft and no recorded decision"}
            </dd>
            <dt>Findings</dt>
            <dd>
              <FocusLink target="findings">
                {critical} critical · {major} major ·{" "}
                {findings.length - critical - major} note
              </FocusLink>
            </dd>
          </dl>
        </section>
      )}
      <div className="call sim">
        <span>
          <b>Local financial demo</b> · {run.modelId} v{run.modelVersion} ·{" "}
          {run.assumptionVersion} · {run.id} · {RESULT_KINDS[kind].label}.{" "}
          {view === "scenarios" && (
            <>
              Base: <b>{run.id}</b> · Comparison:{" "}
              <b>{compare ? compare.id : `none (${comparison} is not available)`}</b>.{" "}
            </>
          )}
          Browser memory only; refresh
          resets local runs. Verification not integrated; no recorded human
          approval.
        </span>
      </div>
      {exampleOrigin ? (
        <div className="call inf any" role="note" data-testid="worked-example-banner">
          <span>
            <b>Worked example</b> · You opened {run.id} from the runway guide.
            {run.id === WORKED_EXAMPLE.runId ? " It is a labelled demo fixture, not your analysis." : " It is not the analysis you came from."}{" "}
            {exampleStatus === "run_lost" ? (
              <>
                Your analysis {exampleOrigin.run} is no longer in this browser session.{" "}
                <Link href={help()}>See what was lost and how to recover</Link>.
              </>
            ) : (
              <Link
                href={returnHref(
                  exampleStatus === "comparison_lost" ? { ...exampleOrigin, compare: undefined } : exampleOrigin,
                )}
              >
                Return to your analysis: {describeOrigin(exampleOrigin)}
              </Link>
            )}{" "}
            · <Link href={help()}>Return to the runway guide</Link>
          </span>
        </div>
      ) : (
        <Link className="sm" href={help()}>Return to the runway guide</Link>
      )}
      <nav className="row" aria-label="Financial journey">
        {(
          [
            "builder",
            "scenarios",
            "evaluation",
            "reviews",
            "governance",
            "reports",
          ] as const
        ).map((target) => (
          <Link
            className={`btn s${target === view ? " p" : ""}`}
            href={href(target)}
            key={target}
            aria-current={target === view ? "page" : undefined}
          >
            {target === "builder"
              ? "Assumptions & graph"
              : target === "reviews"
                ? "Review packet"
                : target[0].toUpperCase() + target.slice(1)}
          </Link>
        ))}
      </nav>
      <label className="col sm">
        Selected immutable demo run
        <select
          className="btn"
          value={run.id}
          onChange={(event) => {
            const next = event.target.value;
            requestFocus("outcome");
            go(next, carriedCompare && carriedCompare !== next ? carriedCompare : otherThan(next));
          }}
        >
          {runs.map((run) => (
            <option key={run.id} value={run.id}>
              {run.id} · {run.scenario} · {run.assumptionVersion}
            </option>
          ))}
        </select>
      </label>
      <p className="xs mu" aria-live="polite" aria-atomic="true" ref={live} data-testid="selection-announcement" />
      {view === "builder" && (
        <>
        {reviewDrafts[run.id]?.reason.trim() && (
          <p className="call inf" data-testid="return-to-review">
            <span>
              You have an unsent review rationale for {run.id}.{" "}
              <Link href={`${href("reviews")}#decision-reason`}>
                Return to the review packet
              </Link>{" "}
              to continue it. The text is kept in this session only.
            </span>
          </p>
        )}
        <form noValidate ref={form} onSubmit={calculate} className="card col">
          <h2 className="b">Edit sourced assumptions</h2>
          <p className="sm mu">
            Use a period for decimals, whatever your browser language. For USD, type 5400000 or 5,400,000.
            For rates, type 2.5 for 2.5%. Commas are only for grouping USD. Fixed 24-month
            horizon, Jan 2027–Dec 2028. End-of-month cash = prior cash + revenue
            × gross margin − operating expenses. No financing or working-capital
            lag is modeled.
          </p>
          {Object.keys(errors).length > 0 && (
            <div role="alert" className="call bad">
              Correct the marked inputs. {errors._form}
            </div>
          )}
          <div className="g2">
            {ASM_0007_V4.map((assumption) => {
              const reading = readRunwayInput(assumption, draft[assumption.id]);
              // Said in place while typing, without an alert. After Calculate the field error says the same thing.
              const notRead = !reading.ok && Boolean(draft[assumption.id]?.trim()) && !errors[assumption.id];
              const fix = decimalCommaFix(assumption, draft[assumption.id]);
              return (
                <div className="col" key={assumption.id}>
                  <label id={`label-${assumption.id}`} htmlFor={`draft-${assumption.id}`} className="sm b">
                    {assumption.name} · {assumption.id} (
                    {isPercent(assumption.unit)
                      ? assumption.unit === "%/month"
                        ? "% per month"
                        : "% of revenue"
                      : assumption.unit}
                    )
                  </label>
                  <div className="row" style={{ alignItems: "center", gap: "0.375rem" }}>
                    <input
                      id={`draft-${assumption.id}`}
                      className="btn"
                      style={{ flex: 1, minWidth: 0 }}
                      name={assumption.id}
                      inputMode="decimal"
                      value={draft[assumption.id]}
                      onChange={(event) => changeInput(assumption.id, event.target.value)}
                      aria-invalid={!!errors[assumption.id]}
                      aria-describedby={`help-${assumption.id}${
                        reading.ok
                          ? ` read-${assumption.id}`
                          : notRead
                            ? ` unread-${assumption.id}`
                            : ""
                      }`}
                    />
                    {isPercent(assumption.unit) && (
                      <span aria-hidden="true" className="sm">%</span>
                    )}
                  </div>
                  {reading.ok && (
                    <p id={`read-${assumption.id}`} className="xs" data-testid={`reading-${assumption.id}`}>
                      {readingText({ unit: assumption.unit, value: reading.value })}
                      {isPercent(assumption.unit) && ` · calculated as ${reading.value}`}
                    </p>
                  )}
                  {notRead && !reading.ok && (
                    <p id={`unread-${assumption.id}`} className="xs bad-t" data-testid={`unread-${assumption.id}`}>
                      Not read. {reading.message}
                    </p>
                  )}
                  {fix && (
                    <button
                      type="button"
                      className="btn"
                      style={{ alignSelf: "flex-start", minHeight: 44 }}
                      aria-describedby={`label-${assumption.id}`}
                      onClick={() => {
                        changeInput(assumption.id, fix);
                        // Commit the new reading before moving focus so assistive technology can read it.
                        requestAnimationFrame(() => (form.current?.elements.namedItem(assumption.id) as HTMLInputElement | null)?.focus());
                      }}
                    >
                      Use {fix}%
                    </button>
                  )}
                  <p
                    id={`help-${assumption.id}`}
                    className={`xs ${errors[assumption.id] ? "bad-t" : "mu"}`}
                  >
                    {errors[assumption.id] ??
                      `Fixture source: ${assumption.source} · owner ${assumption.owner}. Edited values are user-defined demo overrides.`}
                  </p>
                </div>
              );
            })}
          </div>
          <div className="row">
            <button className="btn p" type="submit">
              Calculate local snapshot
            </button>
            <button
              className="btn"
              type="button"
              onClick={() => {
                setDraft(baselineDraft());
                setErrors({});
              }}
            >
              Restore baseline inputs
            </button>
            <button className="btn" type="button" disabled>
              Save to server · unavailable
            </button>
          </div>
          <p className="sm mu">
            Formula editing is unavailable. Input edits create local assumption
            revisions, not new model-code versions. Drafts survive navigation
            inside this workspace; they are not saved across refresh.
          </p>
        </form>
        </>
      )}
      {feedback && (
        <p role="status" className="call inf">
          {feedback}
        </p>
      )}
      {/* Always mounted so an edit that makes the draft stale is announced, not only shown (WCAG 4.1.3). No role,
          so pages keep a single status region. Shown next to the outcome it refers to. */}
      <div aria-live="polite" aria-atomic="true" data-testid="draft-state">
        {stale && (
          <StatePanel title="Draft differs from this run" tone="warning">
            {view === "scenarios" ? (
              <>
                An edited input is waiting in the builder. The comparison still
                uses the two recorded runs and says so; closing cash for{" "}
                {compare && !sameRun
                  ? `${compare.id} is still ${signedUsd(summarizeRun(compare).closing)} USD and for ${run.id} ${signedUsd(summary.closing)} USD`
                  : `${run.id} is still ${signedUsd(summary.closing)} USD`}{" "}
                after you leave this page and come back.{" "}
                <Link href={href("builder")}>Back to the selected result</Link>
              </>
            ) : (
              <>
                The selected result and its explanation/review packet retain their
                original inputs. Calculate the draft to create a new snapshot; old
                evidence is not rewritten. {run.id} still reads{" "}
                {c01 ? "a withheld result" : `${signedUsd(summary.closing)} USD`}.{" "}
                {(view === "reviews" || view === "reports") && (
                  <>
                    {view === "reviews" && "Your draft stays with this run; a new calculation gets a new run ID and an empty draft. "}
                    <Link className="btn s" href={href("builder")}>Back to the selected result</Link>
                  </>
                )}
                {view === "builder" && (
                  <button
                    type="button"
                    className="btn s"
                    onClick={() => {
                      setDraft(Object.fromEntries(run.assumptions.map((a) => [a.id, draftText(a)])));
                      setErrors({});
                      document.getElementById("outcome-h")?.focus();
                    }}
                  >
                    Back to the selected result
                  </button>
                )}
              </>
            )}
          </StatePanel>
        )}
      </div>
      {c01 && (
        <section className="st err" role="alert" aria-labelledby="c01-failed" data-testid="c01-failed">
          <FocusHeading className="sm b" id="c01-failed">C-01 does not reconcile</FocusHeading>
          <div className="sm mu">
            Opening cash plus net cash flows is {signedUsd(c01.expected)} USD,
            but closing cash reads {signedUsd(c01.closing)} USD; they differ by
            more than 0.50 USD. The result headline is withheld, and review and
            export are blocked for {run.id} until it is recalculated.
          </div>
          <Link className="btn s" href={href("builder")}>Back to the selected result</Link>
        </section>
      )}
      {shownWarnings.length > 0 && (
        <div role="status" data-testid="calculation-warning">
          <StatePanel title="Result returned with a calculation warning" tone="warning">
            {shownWarnings.some((warning) => warning.role === "Comparison")
              ? shownWarnings.map((warning) => `${warning.role} ${warning.runId}: ${warning.message}`).join(" ")
              : shownWarnings.map((warning) => warning.message).join(" ")}{" "}
            Calculated in this browser from the month-end cash of{" "}
            {[...new Set(shownWarnings.map((warning) => warning.runId))].join(" and ")}. It does not block
            comparison, review or export.
          </StatePanel>
        </div>
      )}
      {view === "builder" ? (
        <section className="card col" aria-labelledby="outcome-h" data-testid="selected-outcome">
          <div className="row">
            <h2 className="b" id="outcome-h" tabIndex={-1}>
              Outcome · <span className="mono" style={{ overflowWrap: "anywhere" }}>{run.id}</span>
            </h2>
            <ResultKindLabel kind={kind} />
          </div>
          <p data-testid="result-sentence">
            {c01
              ? "— Withheld: C-01 does not reconcile, so no result sentence is shown."
              : resultSentence(run)}
          </p>
          {tiles}
          <p className="sm" data-testid="against-baseline">
            {run.id === "RUN-2291" || !baselineRun
              ? "This is the baseline run, RUN-2291; no input is changed."
              : c01
                ? `Against baseline RUN-2291: — withheld because C-01 does not reconcile. ${changes.length} of ${run.assumptions.length} inputs changed.`
                : `Against baseline RUN-2291: ${signedUsd(summary.closing - summarizeRun(baselineRun).closing)} USD at ${run.periods.at(-1)!.label}. ${changes.length} of ${run.assumptions.length} inputs changed${changes.length ? `: ${changes.map((c) => c.id).join(", ")}` : ""}.`}
          </p>
          <div
            className="col"
            onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
              if (event.key === "Escape" && detailsOpen) {
                setDetailsOpen(false);
                detailsButton.current?.focus();
              }
            }}
          >
            <button
              ref={detailsButton}
              type="button"
              className="btn s"
              style={{ alignSelf: "flex-start" }}
              aria-expanded={detailsOpen}
              aria-controls="run-details"
              onClick={() => setDetailsOpen((open) => !open)}
            >
              Show run details
            </button>
            <div id="run-details" hidden={!detailsOpen}>
              <dl className="kvs">
                <dt>Run ID</dt>
                <dd>
                  <code className="mono" style={{ overflowWrap: "anywhere", whiteSpace: "normal" }}>{run.id}</code>
                </dd>
                <dt>Result kind</dt>
                <dd>{RESULT_KINDS[kind].label}</dd>
                <dt>Model version</dt>
                <dd>
                  {run.modelId} v{run.modelVersion}
                </dd>
                <dt>Assumptions version</dt>
                <dd>{run.assumptionVersion}</dd>
                <dt>Period and units</dt>
                <dd>
                  {run.periods.length} month-ends, {run.periods[0].label} – {run.periods.at(-1)!.label}; amounts in USD
                  shown as whole dollars; rates in % per month
                </dd>
                <dt>Privacy scope</dt>
                <dd>
                  {kind === "browser_local"
                    ? "This browser tab only, not sent, lost on refresh unless exported"
                    : RESULT_KINDS.demo_fixture.privacyScope}
                </dd>
                <dt>Check C-01</dt>
                <dd>
                  {rec.reconciled ? "Passes" : "Fails"}: A-01 {usd(rec.opening)} + ({signedUsd(rec.netFlows)}) ={" "}
                  {signedUsd(rec.expected)}; closing cash {signedUsd(rec.closing)}; tolerance 0.50 USD
                </dd>
                <dt>Warnings</dt>
                <dd>
                  {warnings.length
                    ? `${warnings.map((warning) => warning.message).join(" ")} (calculated in this browser)`
                    : "None returned"}
                </dd>
                <dt>Review</dt>
                <dd>Not recorded</dd>
              </dl>
            </div>
          </div>
          <div className="tw" role="region" tabIndex={0} aria-labelledby="assumptions-cap">
            <table className="tbl">
              <caption id="assumptions-cap">
                Inputs of {run.id} against baseline RUN-2291 · {changes.length} of {run.assumptions.length} changed
              </caption>
              <thead>
                <tr>
                  <th scope="col">Input</th>
                  <th scope="col">Baseline · RUN-2291</th>
                  <th scope="col">This run</th>
                  <th scope="col">Changed</th>
                  <th scope="col">Source · owner</th>
                </tr>
              </thead>
              <tbody>
                {run.assumptions.map((a) => {
                  const before = baselineRun?.assumptions.find((b) => b.id === a.id);
                  const change = changes.find((c) => c.id === a.id);
                  return (
                    <tr key={a.id} data-testid={`input-${a.id}`}>
                      <th scope="row">
                        {a.id} · {a.name}
                      </th>
                      <td>{before ? formatAssumptionValue(before) : "— baseline not available"}</td>
                      <td>{formatAssumptionValue(a)}</td>
                      <td>{change ? `${change.baseline} → ${change.value}` : "No"}</td>
                      <td>
                        {a.source.startsWith("User-defined demo override")
                          ? "Typed in this session"
                          : `${a.source} · ${a.owner}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <MonthEndCashChart
            title="Month-end cash · this run and the baseline"
            series={[
              { run, role: "This run" },
              ...(baselineRun && baselineRun.id !== run.id ? [{ run: baselineRun, role: "Baseline" }] : []),
            ]}
          />
          <div className="row" role="group" aria-label="Next actions">
            <Link
              className="btn p"
              href={run.id === "RUN-2291" ? href("scenarios") : `${VIEW_PATH.scenarios}?${journeyQuery(run.id, "RUN-2291")}${carry}`}
            >
              Compare with baseline
            </Link>
            <Link className="btn" href={href("evaluation")}>Open the checks</Link>
            {c01 ? (
              <button type="button" className="btn" disabled>
                Open the review packet · blocked until C-01 reconciles
              </button>
            ) : (
              <Link className="btn" href={href("reviews")}>Open the review packet</Link>
            )}
          </div>
        </section>
      ) : (
        tiles
      )}
      {view === "evaluation" && (
        <RunChecksTable run={run} reviewHref={href("reviews")} builderHref={href("builder")} blocked={!!c01} />
      )}
      {(view === "scenarios" ||
        view === "evaluation" ||
        view === "builder") && (
        <section className="card col">
          <h2 className="b">Calculated scenarios · same model v1.3</h2>
          {view === "scenarios" && report?.state === "comparable" && !c01 && (
            <p className="b" data-testid="comparison-headline">{report.headline}</p>
          )}
          <div className="row">
            <label className="col sm">
              Compare with
              <select
                id="compare-with"
                className="btn"
                value={compare?.id ?? ""}
                onChange={(event) => {
                  requestFocus("compare");
                  go(run.id, event.target.value);
                }}
              >
                {!compare && (
                  <option value="" disabled>
                    {comparison} · no longer available
                  </option>
                )}
                {runs.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.id} · {item.scenario}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn"
              disabled={!compare || compare.id === run.id}
              onClick={() => compare && go(compare.id, run.id)}
            >
              Swap base and comparison
            </button>
          </div>
          {!compare ? (
            <MissingComparison
              id={comparison}
              base={run.id}
              alert={view === "scenarios"}
              action={{ href: compareHref(alternative), label: `Compare with ${alternative}` }}
            />
          ) : sameRun ? (
            <ComparisonOutcome
              base={run}
              comparison={compare}
              sameRunAction={{ href: compareHref(alternative), label: `Compare with ${alternative}` }}
            />
          ) : report?.state === "incompatible" ? (
            <section className="st err" role="alert" aria-labelledby="comparison-blocked-h" data-testid="comparison-blocked">
              <FocusHeading className="sm b" id="comparison-blocked-h" level={3}>These runs cannot be compared</FocusHeading>
              <div className="sm mu">{report.message}</div>
              <ul className="sm">
                {report.checks.map((check) => (
                  <li key={check.field}>
                    {check.label}: {checkStatus(check)} ({check.base} · {check.comparison})
                  </li>
                ))}
              </ul>
              <Link className="btn s" href={compareHref(alternative)}>Compare with {alternative}</Link>
            </section>
          ) : (
            <>
              {view === "scenarios" && report?.state === "comparable" && (
                <CompatibilityPanel base={run} comparison={compare} />
              )}
              {view === "scenarios" && run.origin === "demo_fixture" && compare.origin === "demo_fixture" && (
                <StatePanel
                  title="Comparing two demo fixtures"
                  headingLevel={3}
                  action={{ href: "/explore/models/cash-flow-runway#try", label: "Calculate your own run" }}
                >
                  {run.id} against {compare.id}: both sides are demo fixtures;
                  nothing of yours is involved.
                </StatePanel>
              )}
              {comparisonWithheld ? (
                <p className="sm" data-testid="comparison-withheld">{comparisonWithheld}</p>
              ) : (
                <>
                  <ComparisonOutcome base={run} comparison={compare} />
                  <ComparisonLine delta={delta!} base={run} comparison={compare} />
                </>
              )}
              {view === "scenarios" &&
                !comparisonWithheld &&
                roundedFigureDifference(run, compare) !== Math.round(delta!.closingDifference) && (
                  <p className="xs mu" data-testid="rounding-footnote">
                    The difference above is computed from unrounded values and then
                    rounded. Subtracting the two rounded closing figures gives{" "}
                    {signedUsd(roundedFigureDifference(run, compare))} USD instead.
                  </p>
                )}
              <ul className="sm" aria-label="Assumptions that differ between the compared runs">
                {run.assumptions
                  .filter((a) => compare.assumptions.find((b) => b.id === a.id)?.value !== a.value)
                  .map((a) => (
                    <li key={a.id} data-testid={`differs-${a.id}`}>
                      {a.id} {a.name}: {formatAssumptionValue(a)} ({run.id}) vs{" "}
                      {formatAssumptionValue(compare.assumptions.find((b) => b.id === a.id)!)} ({compare.id})
                    </li>
                  ))}
                {run.assumptions.every((a) => compare.assumptions.find((b) => b.id === a.id)?.value === a.value) && (
                  <li>No assumption differs; both runs use identical inputs.</li>
                )}
              </ul>
            </>
          )}
          {view === "scenarios" && (
            <>
              <div className="tw" role="region" tabIndex={0} aria-labelledby="runs-cap" data-testid="session-runs">
                <table className="tbl">
                  <caption id="runs-cap">Runs in this session · closing cash and runway</caption>
                  <thead>
                    <tr>
                      <th scope="col">Run</th>
                      <th scope="col">Scenario</th>
                      <th scope="col">Kind</th>
                      <th scope="col" className="r">Closing cash, Dec 2028 (USD)</th>
                      <th scope="col" className="r">Runway (months)</th>
                      <th scope="col">Role here</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runs.map((item) => {
                      const itemSummary = summarizeRun(item);
                      const role = item.id === run.id ? "Base" : item.id === compare?.id ? "Comparison" : "Not compared";
                      return (
                        <tr key={item.id}>
                          <th scope="row">
                            <span className="mono" style={{ overflowWrap: "anywhere", whiteSpace: "normal" }}>{item.id}</span>
                          </th>
                          <td>{item.scenario}</td>
                          <td>{RESULT_KINDS[runResultKind(item)].label}</td>
                          <td className="num r">{usd(itemSummary.closing)}</td>
                          <td className="num r">{itemSummary.runway}</td>
                          <td>{role}</td>
                          <td>
                            {role === "Not compared" ? (
                              <button
                                type="button"
                                className="btn s"
                                onClick={() => {
                                  requestFocus("h1");
                                  go(run.id, item.id);
                                }}
                              >
                                Use {item.id} as comparison
                              </button>
                            ) : (
                              <span className="xs mu">In use as {role.toLowerCase()}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <MonthEndCashChart
                title={`Month-end cash · ${chartRuns.length} runs`}
                series={chartRuns.map((item) => ({
                  run: item,
                  role: item.id === run.id ? "Base" : item.id === compare?.id ? "Comparison" : "Demo fixture",
                }))}
              />
              {report?.state === "comparable" && (
                <div className="row" role="group" aria-label="Next actions" data-testid="scenarios-next-actions">
                  <Link className="btn p" href={href("evaluation")}>Open the checks</Link>
                </div>
              )}
            </>
          )}
          <div
            className="tw"
            role="region"
            tabIndex={0}
            aria-label="24-month cash-flow comparison"
            id="comparison-table"
          >
            <table className="tbl">
              <caption>
                Jan 2027–Dec 2028 · all amounts USD · end-of-month cash; inflow
                positive, outflow negative
              </caption>
              <thead>
                <tr>
                  <th scope="col">Period</th>
                  <th scope="col">Revenue · {run.id}</th>
                  <th scope="col">Gross profit</th>
                  <th scope="col">Opex</th>
                  <th scope="col">Net cash flow</th>
                  <th scope="col">Cash · {run.id}</th>
                  {compare && !sameRun && <th scope="col">Cash · {compare.id}</th>}
                </tr>
              </thead>
              <tbody>
                {run.periods.map((period, index) => (
                  <tr key={period.month} id={`period-${period.month}`}>
                    <th scope="row">{period.label}</th>
                    {[
                      period.revenue,
                      period.grossProfit,
                      period.opex,
                      period.netCashFlow,
                      period.cash,
                      ...(compare && !sameRun ? [compare.periods[index].cash] : []),
                    ].map((value, col) => (
                      <td key={col} className="num r">
                        {usd(value)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <section className="card col" aria-labelledby={`explanation-${view}`}>
        <h2 className="b" id={`explanation-${view}`}>
          Source-bound explanation · deterministic template
        </h2>
        <p className="sm">
          For {explanation.runId}, A-03 is{" "}
          {percentText(explanation.growth)}% per month.{" "}
          {c01 ? (
            <span data-testid="explanation-withheld">
              {c01Withheld(run, "Result")} Closing cash, runway and the first negative month are not stated; the
              month-end figures stay in the period table for inspection.
            </span>
          ) : (
            <>
              Closing cash in Dec 2028 is USD {usd(explanation.closing)} [{explanation.citations[0]}].
              Runway is {explanation.runway} months [{explanation.citations[2]}].{" "}
              {explanation.firstNegative
                ? `First negative month: ${explanation.firstNegative.label}, USD ${usd(explanation.firstNegative.cash)} [${run.id}/D-05/${explanation.firstNegative.month}].`
                : "No negative closing month occurs in the 24-month horizon."}
            </>
          )}
        </p>
        <div className="row">
          <Link className="sm" href={`${href("builder")}#period-24`}>
            Inspect closing cash source
          </Link>
          <Link className="sm" href={`${href("reviews")}#snapshot-inputs`}>
            Inspect the frozen inputs
          </Link>
        </div>
        <p className="xs mu">
          Inputs: {run.assumptionVersion}. This text formats the selected run
          values; no LLM provider was invoked. A failed calculation cannot
          produce a new explanation. A fixture result is not evidence of future
          financial outcomes.
        </p>
      </section>
      {(view === "reviews" || view === "reports" || view === "governance") && (
        <section className="card col" aria-labelledby="carried-comparison">
          <h2 className="b" id="carried-comparison">
            Comparison carried with this run
          </h2>
          {compare && sameRun ? (
            <StatePanel title="Same run selected twice" tone="warning" headingLevel={3}>
              Base and comparison are both {run.id}. A comparison needs two
              different runs, so no difference is calculated and no zero is
              shown as a result.
            </StatePanel>
          ) : compare ? (
            <>
              {comparisonWithheld ? (
                <p className="sm" data-testid="comparison-withheld">{comparisonWithheld}</p>
              ) : (
                <ComparisonLine delta={delta!} base={run} comparison={compare} />
              )}
              <div className="row">
                <Link className="sm" href={`${href("scenarios")}#comparison-table`}>
                  Open the period-by-period comparison
                </Link>
                {compare.id !== run.id && (
                  <Link
                    className="sm"
                    href={`${VIEW_PATH[view]}?${journeyQuery(compare.id, run.id)}`}
                  >
                    Swap base and comparison
                  </Link>
                )}
              </div>
            </>
          ) : (
            <MissingComparison
              id={comparison}
              base={run.id}
              action={view === "reports" ? { href: "#reopen-h", label: "Reopen a downloaded report" } : undefined}
            />
          )}
        </section>
      )}
      {(view === "reviews" || view === "reports" || view === "governance") && (
        <section className="card col">
          <h2 className="b" id="snapshot-inputs" tabIndex={-1}>
            Exact input and review packet
          </h2>
          <div className="tw" role="region" tabIndex={0} aria-labelledby="snapshot-inputs">
            <table className="tbl">
              <caption>
                {run.id} · {run.assumptionVersion} · {run.modelId} v
                {run.modelVersion}
              </caption>
              <thead>
                <tr>
                  <th>Assumption</th>
                  <th>Value / unit</th>
                  <th>Fixture source / owner</th>
                </tr>
              </thead>
              <tbody>
                {run.assumptions.map((a) => (
                  <tr key={a.id} id={`snapshot-${a.id}`} tabIndex={-1}>
                    <th scope="row">
                      <Link
                        href={`${href("builder")}#draft-${a.id}`}
                        aria-label={`${a.id} ${a.name}: open this assumption's source in the builder`}
                      >
                        {a.id}
                      </Link>{" "}
                      · {a.name}
                    </th>
                    <td>{formatAssumptionValue(a)}</td>
                    <td>
                      {a.source} · {a.owner}; local edits are illustrative
                      overrides
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="sm mu" id="packet-scope" tabIndex={-1}>
            Review scope: local model v1.3 and this run snapshot only. Numerical
            reconciliation is separate from source diligence, uncertainty, data
            rights and financial suitability. No authenticated reviewer
            identity, external policy approval, proof or deployment eligibility
            is established.
          </p>
          {view === "reviews" && (
            <PacketContents run={run} reconciled={summary.reconciled} guide={help} />
          )}
          {view === "reviews" && (
            <ReviewFindings
              findings={findings}
              run={run}
              citationHref={(f) => `${href(f.citation.view)}#${f.citation.anchor}`}
            />
          )}
          {view === "reviews" && previousDecisions.length > 0 && (
            <div className="call inf" data-testid="earlier-decisions">
              <span>
                {previousDecisions.map((item) => (
                  <span key={item.runId}>
                    The decision draft on{" "}
                    <Link href={`${VIEW_PATH.reviews}?${journeyQuery(item.runId, run.id)}`}>
                      {item.runId}
                    </Link>{" "}
                    ({item.choice.replaceAll("_", " ")}) stays with that run.{" "}
                  </span>
                ))}
                {run.id} has different inputs and needs its own review.
              </span>
            </div>
          )}
          {/* G02-S11.failed: with C-01 failing there is nothing to review; the failure panel above says why. */}
          {view === "reviews" && !c01 && !decisions[run.id] && (
            <div data-testid="review-empty">
              <StatePanel title="No decision draft yet" headingLevel={3}>
                The packet is complete enough to review. Nothing has been saved yet. An export made now will say there is
                no review draft in this session and nothing to include.
              </StatePanel>
            </div>
          )}
          {view === "reviews" && !c01 && (
            <form noValidate className="col" onSubmit={previewDecision} aria-labelledby="decision-form-h">
              <h3 className="b sm" id="decision-form-h">Prepare a decision draft</h3>
              {reasonError && (
                <div
                  ref={reasonSummary}
                  tabIndex={-1}
                  role="alert"
                  className="st err"
                  aria-labelledby="decision-error-h"
                  data-testid="decision-error-summary"
                >
                  <h4 className="sm b" id="decision-error-h">
                    {reasonError.findingIds.length ? "The draft cannot be saved yet" : "Enter a reason before saving"}
                  </h4>
                  <div className="sm">
                    <FocusLink target="decision-reason">{reasonError.message}</FocusLink>{" "}
                    No draft is saved from an incomplete form.
                  </div>
                </div>
              )}
              <label className="col sm">
                Draft outcome
                <select
                  className="btn"
                  value={decision}
                  onChange={(event) =>
                    setReviewDraft(run.id, { choice: event.target.value, reason })
                  }
                >
                  <option value="changes_requested">Changes requested</option>
                  <option value="approved_with_conditions">
                    Conditional approval draft
                  </option>
                  <option value="rejected">Reject</option>
                </select>
              </label>
              <label htmlFor="decision-reason">
                Reason and remaining conditions
              </label>
              <textarea
                ref={reasonInput}
                aria-invalid={reasonError !== null}
                aria-describedby="decision-help"
                id="decision-reason"
                className="resize-none btn"
                style={{ minHeight: 100, width: "100%" }}
                value={reason}
                onChange={(event) => {
                  setReviewDraft(run.id, { choice: decision, reason: event.target.value });
                  setReasonError(null);
                }}
              />
              <p
                id="decision-help"
                className={reasonError ? "bad-t sm" : "mu sm"}
              >
                {reasonError
                  ? reasonError.message
                  : `${REASON_TOO_SHORT} It is kept in this session only. A conditional approval must name each open critical finding it depends on. Typed text is kept while you follow an assumption link and come back.`}
              </p>
              {reasonError && reasonError.findingIds.length > 0 && (
                <p className="sm" data-testid="blocked-findings">
                  {reasonError.findingIds.map((id) => (
                    <FocusLink key={id} target={`finding-${id}`}>
                      Read {id}
                    </FocusLink>
                  ))}
                </p>
              )}
              <button className="btn" type="submit">
                Keep decision draft in this session
              </button>
              <p className="sm mu">
                No sign-off is recorded. Reviewer authority, conflict checks
                and audit history need the review service, which is not
                connected here.
              </p>
            </form>
          )}
          {decisions[run.id] && (
            <div className="call wa">
              <span>
                Unsubmitted decision draft for {run.id}:{" "}
                {decisions[run.id].choice.replaceAll("_", " ")} ·{" "}
                {decisions[run.id].reason}. Changed runs require a separate
                decision.
              </span>
            </div>
          )}
          {view === "reviews" && decisions[run.id] && (
            <div data-testid="review-draft-saved">
              <StatePanel
                title="Decision draft saved in this session"
                headingLevel={3}
                action={{ href: href("reports"), label: "Build the report" }}
              >
                Bound to {run.id}. It is a local draft: it has no reviewer identity, no service timestamp and no receipt.
                The text is kept in this session only.
              </StatePanel>
            </div>
          )}
          {view === "reviews" && (
            <div data-testid="review-recording-unavailable">
              <StatePanel
                title="Recording a decision: unavailable here"
                headingLevel={3}
                action={{ href: "/reviews/record", label: "Read a submitted review" }}
              >
                A recorded decision needs the review service and a receipt read back from it. This page keeps only an
                unsubmitted draft, so it never shows a decision as recorded or approved. Reviewer permissions are not
                checked here either; any text you enter stays a draft.
              </StatePanel>
            </div>
          )}
        </section>
      )}
      {view === "reports" && (
        <section className="card col" aria-labelledby="local-report-h" data-testid="local-report">
          <div className="row">
            <h2 className="b" id="local-report-h">
              Local evidence report · <span className="mono" style={{ overflowWrap: "anywhere" }}>{run.id}</span>
            </h2>
            <ResultKindLabel kind={compare && !sameRun ? comparisonResultKind(kind, runResultKind(compare)) : kind} />
          </div>
          <p className="sm" data-testid="report-pinned">
            This report reads {run.id} (base){compare && !sameRun ? ` and ${compare.id} (comparison)` : ""} and nothing else.{" "}
            {c01
              ? "Its figures are withheld because C-01 does not reconcile."
              : `${summary.firstNegative ? `Runway ${summary.runway} months; first month below zero ${summary.firstNegative.label} (${signedUsd(summary.firstNegative.cash)} USD)` : `Runway ${summary.runway} months; cash stays above zero through ${run.periods.at(-1)!.label}`}; closing cash ${run.periods.at(-1)!.label} ${signedUsd(summary.closing)} USD.`}{" "}
            Sources are cited in order: base{compare && !sameRun ? ", then comparison" : ""}.
          </p>
          <p className="sm">
            Audience: your local demo session. Includes exact assumptions, 24
            periods, source-bound explanation, limitations and unrecorded-review
            labels. No public sharing, permission grant, email, schedule or
            server artifact is created.
          </p>
          <div className="tw" role="region" tabIndex={0} aria-labelledby="report-sections-cap" data-testid="report-sections">
            <table className="tbl">
              <caption id="report-sections-cap" className="sm">Report sections · {run.id}</caption>
              <thead>
                <tr>
                  <th scope="col">Section</th>
                  <th scope="col">Content</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Result</th>
                  <td>{c01 ? "— (withheld: C-01 does not reconcile)" : resultSentence(run)}</td>
                </tr>
                <tr>
                  <th scope="row">Changed inputs</th>
                  <td>
                    {report?.state === "comparable"
                      ? report.changedInputs.length
                        ? report.changedInputs.map((c) => `${c.id} ${c.name}: ${c.base} → ${c.comparison} (base → comparison)`).join("; ")
                        : `None against ${compare!.id}`
                      : "— (no comparison run is included)"}
                  </td>
                </tr>
                <tr>
                  <th scope="row">Limitations</th>
                  <td>{MODEL_SCOPE_LIMITATION} Seasonality is not modelled.</td>
                </tr>
                <tr>
                  <th scope="row">Checks</th>
                  <td>
                    C-01 (opening cash plus net cash flows equals closing cash within 0.50 USD):{" "}
                    {summary.reconciled ? "passes" : "fails"}. Assumption realism: not checked (a human judgement).
                  </td>
                </tr>
                <tr>
                  <th scope="row">Review status</th>
                  <td>{decisions[run.id] ? "Unsubmitted draft in this session · not recorded" : "Not recorded"}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {compare && <ComparisonReportPreview base={run} comparison={compare} />}
          <div className="row">
            <ReportDownload
              run={run}
              compare={compare}
              decision={decisions[run.id]}
              reviewHref={href("reviews")}
              outOfDate={outOfDate}
              blocked={
                c01
                  ? {
                      title: "Export is unavailable: C-01 does not reconcile",
                      reason: `Review and export are blocked for ${run.id} until it is recalculated. No file is made from a run whose cash does not reconcile.`,
                      backHref: href("builder"),
                    }
                  : undefined
              }
            />
            <button type="button" className="btn" onClick={printLocalReport}>
              Print
            </button>
          </div>
          {/* Service status, not report content: left out of a printed page. */}
          <div className="no-print" data-testid="report-authorized-unavailable">
          <StatePanel
            title="Authorized report version: unavailable here"
            headingLevel={3}
            action={{ href: "/models?source=persisted", label: "About saved runs" }}
          >
            A saved, shareable report version needs the connected report service. Here you get a local preview or a JSON
            download only. A hand-over to named recipients is a preview of source versions; nothing is delivered.
          </StatePanel>
          </div>
          <Link className="sm" href="/workspace">Retrieve a separate local API calculation by UUID</Link>
        </section>
      )}
    </section>
  );
}

function ComparisonLine({
  delta,
  base,
  comparison,
}: {
  delta: ReturnType<typeof comparisonSummary>;
  base: RunSnapshot;
  comparison: RunSnapshot;
}) {
  // #108: state what was checked rather than asserting that the runs match.
  const checks = compatibilityChecks(base, comparison);
  const blocking = checks.filter((c) => c.required && !c.same);
  const snapshot = checks.find((c) => c.field === "assumptionVersion")!;
  const checked = blocking.length
    ? `Not comparable: ${blocking.map((c) => c.label.toLowerCase()).join(", ")} differ.`
    : `Checked: model, model version, currency and horizon match; assumption snapshots ${snapshot.same ? "match" : "differ"}.`;
  if (blocking.length)
    return (
      <StatePanel title="These runs cannot be compared" tone="error">
        <span data-testid="comparison-checked">{checked}</span> No difference is shown.
      </StatePanel>
    );
  return (
    <p className="sm" data-testid="comparison-delta">
      Base <b>{delta.baseRunId}</b> closes Dec 2028 at USD {usd(delta.baseClosing)};
      comparison <b>{delta.comparisonRunId}</b> closes at USD{" "}
      {usd(delta.comparisonClosing)}. Signed difference (base minus comparison):{" "}
      <b data-testid="comparison-signed">USD {signedUsd(delta.closingDifference)}</b>.
      These are changed-assumption calculations, not generated forecasts.{" "}
      <span data-testid="comparison-checked">{checked}</span>
    </p>
  );
}
function MissingComparison({
  id,
  base,
  alert = false,
  action,
}: {
  id: string;
  base: string;
  /** Blocking on the comparison page: announced as an alert and its heading takes focus. */
  alert?: boolean;
  action?: { href: string; label: string };
}) {
  const body = (
    <div className="sm mu">
      No comparison run is included. The address names a comparison run that
      is not in this session; local runs that were not kept or downloaded are
      gone after a refresh. Nothing is substituted for the missing side: {base}{" "}
      is shown on its own. Choose an available comparison run above.
    </div>
  );
  if (!alert)
    return (
      <StatePanel title={`Comparison run ${id} is not available`} tone="warning" headingLevel={3} action={action}>
        {body}
      </StatePanel>
    );
  return (
    <section className="st warn" role="alert" aria-labelledby="comparison-missing-h" data-testid="comparison-missing">
      <FocusHeading className="sm b" id="comparison-missing-h" level={3}>Comparison run {id} is not available</FocusHeading>
      {body}
      {action && <Link className="btn s" href={action.href}>{action.label}</Link>}
    </section>
  );
}

/** G02-S10: every compatibility check, before any difference is calculated. */
function CompatibilityPanel({ base, comparison }: { base: RunSnapshot; comparison: RunSnapshot }) {
  const checks = compatibilityChecks(base, comparison);
  return (
    <section className="col" aria-labelledby="compatibility-h" data-testid="compatibility">
      <h3 className="b sm" id="compatibility-h">These runs can be compared</h3>
      <p className="sm">
        {compatibilitySentence(base, comparison)}{" "}
        {base.id} is the base; {comparison.id} is the comparison. The comparison is labelled{" "}
        {RESULT_KINDS[comparisonResultKind(runResultKind(base), runResultKind(comparison))].label}.
      </p>
      <div className="tw" role="region" tabIndex={0} aria-labelledby="compatibility-cap">
        <table className="tbl">
          <caption id="compatibility-cap">Checked before any difference is calculated</caption>
          <thead>
            <tr>
              <th scope="col">Check</th>
              <th scope="col">Base · {base.id}</th>
              <th scope="col">Comparison · {comparison.id}</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {checks.map((check) => (
              <tr key={check.field} data-testid={`compatibility-${check.field}`}>
                <th scope="row">{check.label}</th>
                <td>{check.base}</td>
                <td>{check.comparison}</td>
                <td>{checkStatus(check)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
function AvailableRunChooser({
  title,
  explanation,
  options,
  hrefFor,
  actions,
}: {
  title: string;
  explanation: string;
  options: { id: string; scenario: string; assumptionVersion: string }[];
  hrefFor: (id: string) => string;
  actions: { href: string; label: string }[];
}) {
  return (
    <section className="card col" role="alert" aria-labelledby="run-unavailable" data-testid="run-unavailable">
      <FocusHeading className="b" id="run-unavailable">{title}</FocusHeading>
      <p className="sm">{explanation}</p>
      <div className="row">
        {actions.map((action, index) => (
          <Link key={action.href} className={`btn s${index === 0 ? " p" : ""}`} href={action.href}>
            {action.label}
          </Link>
        ))}
      </div>
      <h3 className="b sm">Available runs</h3>
      <ul className="col sm">
        {options.map((option) => (
          <li key={option.id}>
            <Link href={hrefFor(option.id)}>
              Open {option.id} · {option.scenario} · {option.assumptionVersion}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

const SEVERITY_LABEL = { critical: "Critical", major: "Major", note: "Note" } as const;
const SEVERITY_CHIP = { critical: "bad", major: "wa", note: "inf" } as const;

function ReviewFindings({
  findings,
  citationHref,
  run,
}: {
  findings: readonly Finding[];
  run: RunSnapshot;
  citationHref: (finding: Finding) => string;
}) {
  return (
    <section className="col" aria-labelledby="findings">
      <h3 className="b sm" id="findings" tabIndex={-1}>
        Findings · {findings.length}
      </h3>
      <StatePanel title="AI review provider not connected" tone="warning" headingLevel={4}>
        No model provider is configured, so there are no AI suggestions in this
        packet and none can approve anything. Each finding below is a
        deterministic template over this run’s frozen values. Suggested roles
        are next-action guidance, not assignments. Keeping a decision draft
        does not resolve a finding or record an approval.
      </StatePanel>
      <ol className="col" data-testid="review-findings" style={{ listStyle: "none", padding: 0, gap: 12 }}>
        {findings.map((finding) => {
          const anchor = finding.citation.anchor;
          const snapshotAnchor = anchor.startsWith("draft-") ? anchor.replace("draft-", "snapshot-") : null;
          const binding = [run.id, run.modelId, run.modelVersion, run.assumptionVersion, finding.id, finding.citation.label,
            finding.citation.view, anchor];

          return (
            <li
              key={finding.id}
              id={`finding-${finding.id}`}
              tabIndex={-1}
              className="card col"
              aria-labelledby={`finding-${finding.id}-title`}
            >
              <h4 className="sm b" id={`finding-${finding.id}-title`}>
                {finding.id} ·{" "}
                <span className={`chip ${SEVERITY_CHIP[finding.severity]}`}>
                  {SEVERITY_LABEL[finding.severity]}
                </span>{" "}
                {finding.category}
              </h4>
              <p className="sm">{finding.statement}</p>
              <dl className="kvs sm">
                <dt>Status</dt>
                <dd>{finding.status === "open"
                  ? "Open · needs human review"
                  : "No arithmetic action required · browser check only"}</dd>
                <dt>Owner</dt>
                <dd>Unassigned · suggested role: {finding.suggestedRole}</dd>
                <dt>Financial implication</dt>
                <dd>{finding.implication}</dd>
                <dt>Cited source</dt>
                <dd>
                  <Link href={citationHref(finding)}>{finding.citation.label}</Link>
                </dd>
                <dt>Statement from</dt>
                <dd>{finding.origin}</dd>
                <dt>Remediation</dt>
                <dd>{finding.remediation}</dd>
                <dt>Remaining uncertainty</dt>
                <dd>{finding.uncertainty}</dd>
              </dl>
              {finding.status === "open" && (
                <RemediationDraft key={JSON.stringify(binding)} binding={binding} proposal={finding.remediation}
                  artifact={`${run.id} · ${run.modelId} v${run.modelVersion} · ${run.assumptionVersion}`}
                  source={snapshotAnchor
                    ? <FocusLink target={snapshotAnchor}>Frozen {finding.citation.label} assumption</FocusLink>
                    : finding.citation.label} />
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// #98 criterion 1: the seven packet items for the selected run, each marked and linked to where it is shown.
function PacketContents({
  run,
  reconciled,
  guide,
}: {
  run: RunSnapshot;
  reconciled: boolean;
  guide: (metric: "closing" | "reconciliation") => string;
}) {
  const items = packetContents(run, reconciled);
  const counts = packetCounts(items);
  return (
    <section className="col" aria-labelledby="packet-contents" data-testid="packet-contents">
      <h3 className="b sm" id="packet-contents">
        Packet contents for {run.id} · {counts.present} present · {counts.missing} missing ·{" "}
        {counts.not_established} not established
      </h3>
      <ul className="col sm" style={{ listStyle: "none", padding: 0, gap: 6 }}>
        {items.map((item) => (
          <li key={item.key} data-testid={`packet-item-${item.key}`}>
            <b>{item.label}</b> ·{" "}
            <span className={`chip ${item.status === "present" ? "ok" : item.status === "missing" ? "bad" : "wa"}`}>
              {PACKET_STATUS_LABEL[item.status]}
            </span>{" "}
            {item.detail}{" "}
            {item.shownAt && "anchor" in item.shownAt && (
              <FocusLink target={item.shownAt.anchor}>
                Show {item.label.toLowerCase()} on this page
              </FocusLink>
            )}
            {item.shownAt && "guide" in item.shownAt && (
              <Link href={guide(item.shownAt.guide)}>Open the {item.label.toLowerCase()} for {run.id}</Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

// In-page link that moves focus to its target without adding a history entry: a bare hash entry is not one the
// router created, so Back from a later page would restore the URL without the page.
/**
 * G02-S13: print only the pinned local report. The class scopes the print rules in m8.css and stops the report
 * builder's preview rule from taking over the printed page; it is removed once printing ends.
 */
function printLocalReport() {
  const root = document.documentElement;
  root.classList.add("print-local-report");
  window.addEventListener("afterprint", () => root.classList.remove("print-local-report"), { once: true });
  window.print();
}

function FocusLink({ target, children }: { target: string; children: ReactNode }) {
  return (
    <a
      href={`#${target}`}
      onClick={(event) => {
        const element = document.getElementById(target);
        if (!element) return;
        event.preventDefault();
        element.scrollIntoView({ block: "start" });
        element.focus({ preventScroll: true });
      }}
    >
      {children}
    </a>
  );
}
