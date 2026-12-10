"use client";
import Link from "next/link";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ASM_0007_V4, usd } from "@/lib/m8/fixtures";
import {
  baselineDraft,
  calculateSessionRun,
  comparisonSummary,
  formatAssumptionValue,
  inputSignature,
  isPercent,
  journeyQuery,
  MODELS,
  parseInputs,
  parsePercent,
  percentText,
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
  reviewFindings,
  type Finding,
} from "@/lib/m8/review-packet";
import { StatePanel } from "./state-panel";
import { PACKET_STATUS_LABEL, packetContents, packetCounts } from "@/lib/m8/packet-contents";
import { ComparisonOutcome } from "./comparison-outcome";
import { ComparisonReportPreview } from "./comparison-report-preview";
import { compatibilityChecks } from "@/lib/m8/report-comparison";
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
        title="Demo model not found"
        tone="error"
        action={{ href: "/models", label: "Return to registry" }}
      >
        This ID is not in the demo registry. This is not a production access
        decision.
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
        explanation="Local runs live only in browser memory and disappear on refresh. The requested run was not replaced with another result. Choose a run that is still available to continue on this page."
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
  function calculate(event: FormEvent) {
    event.preventDefault();
    setFeedback("");
    const result = calculateSessionRun(
      draft,
      runs.filter((run) => run.origin === "local_session").length + 1,
    );
    if (!result.ok) {
      setErrors(result.errors);
      const first = Object.keys(result.errors)[0];
      (
        form.current?.elements.namedItem(first) as HTMLInputElement | null
      )?.focus();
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
      reasonInput.current?.focus();
      return;
    }
    setReasonError(null);
    if (!run) return;
    setDecision(run.id, { choice: decision, reason: reason.trim() });
    setReviewDraft(run.id, { choice: decision, reason: "" });
    setFeedback(
      `Decision draft attached to ${run.id} in this session. No approval was recorded.`,
    );
  }
  return (
    <section className="col" id="financial-run" tabIndex={-1} aria-label="Connected financial demo">
      {view === "reviews" && (
        <section
          className="card col"
          aria-labelledby="review-summary-title"
          data-testid="review-summary"
        >
          <h2 className="b" id="review-summary-title">
            Review summary · {run.id}
          </h2>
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
          {run.assumptionVersion} · {run.id}. Browser memory only; refresh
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
      {/* Always mounted so an edit that makes the draft stale is announced, not only shown (WCAG 4.1.3). No role,
          so pages keep a single status region. */}
      <div aria-live="polite" aria-atomic="true" data-testid="draft-state">
        {stale && (
          <StatePanel title="Draft differs from this run" tone="warning">
            The selected result and its explanation/review packet retain their
            original inputs. Calculate the draft to create a new snapshot; old
            evidence is not rewritten.
          </StatePanel>
        )}
      </div>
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
            Enter rates as percentages: 6 means 6% per month and is calculated
            as 0.06. Fixed 24-month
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
            {ASM_0007_V4.map((assumption) => (
              <div className="col" key={assumption.id}>
                <label htmlFor={`draft-${assumption.id}`} className="sm b">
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
                    onChange={(event) =>
                      setDraft({ ...draft, [assumption.id]: event.target.value })
                    }
                    aria-invalid={!!errors[assumption.id]}
                    aria-describedby={`help-${assumption.id}${
                      isPercent(assumption.unit) &&
                      Number.isFinite(parsePercent(draft[assumption.id] ?? ""))
                        ? ` read-${assumption.id}`
                        : ""
                    }`}
                  />
                  {isPercent(assumption.unit) && (
                    <span aria-hidden="true" className="sm">%</span>
                  )}
                </div>
                {isPercent(assumption.unit) &&
                  Number.isFinite(parsePercent(draft[assumption.id] ?? "")) && (
                    <p id={`read-${assumption.id}`} className="xs" data-testid={`reading-${assumption.id}`}>
                      Read as{" "}
                      {formatAssumptionValue({
                        unit: assumption.unit,
                        value: parsePercent(draft[assumption.id]),
                      })}{" "}
                      · calculated as {parsePercent(draft[assumption.id]) || 0}
                    </p>
                  )}
                <p
                  id={`help-${assumption.id}`}
                  className={`xs ${errors[assumption.id] ? "bad-t" : "mu"}`}
                >
                  {errors[assumption.id] ??
                    `Fixture source: ${assumption.source} · owner ${assumption.owner}. Edited values are user-defined demo overrides.`}
                </p>
              </div>
            ))}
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
      <div className="g3">
        <div className="kpi">
          <div className="kl">Closing cash · Dec 2028 · USD</div>
          <div className="kv" data-testid="selected-closing">
            {usd(summary.closing)}
          </div>
          <div className="ks">{run.id}/D-05/24 · local calculation</div>
          <Link className="xs" href={help("closing")} aria-label={`How closing cash is calculated for ${run.id}`}>
            How is this calculated?
          </Link>
        </div>
        <div className="kpi">
          <div className="kl">Runway · full non-negative months</div>
          <div className="kv">{summary.runway}</div>
          <div className="ks">
            24+ means no shortfall within this horizon, not unlimited funding.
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
      {(view === "scenarios" ||
        view === "evaluation" ||
        view === "builder") && (
        <section className="card col">
          <h2 className="b">Calculated scenarios · same model v1.3</h2>
          <div className="row">
            <label className="col sm">
              Compare with
              <select
                className="btn"
                value={compare?.id ?? ""}
                onChange={(event) => go(run.id, event.target.value)}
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
          {compare ? (
            <>
              <ComparisonOutcome base={run} comparison={compare} />
              <ComparisonLine delta={delta!} base={run} comparison={compare} />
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
          ) : (
            <MissingComparison id={comparison} />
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
                  <th scope="col">Cash · {compare?.id ?? "comparison unavailable"}</th>
                </tr>
              </thead>
              <tbody>
                {compare && run.periods.map((period, index) => (
                  <tr key={period.month} id={`period-${period.month}`}>
                    <th scope="row">{period.label}</th>
                    {[
                      period.revenue,
                      period.grossProfit,
                      period.opex,
                      period.netCashFlow,
                      period.cash,
                      compare.periods[index].cash,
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
          {percentText(explanation.growth)}% per month. Closing cash in Dec
          2028 is USD {usd(explanation.closing)} [{explanation.citations[0]}].
          Runway is {explanation.runway} months [{explanation.citations[2]}].{" "}
          {explanation.firstNegative
            ? `First negative month: ${explanation.firstNegative.label}, USD ${usd(explanation.firstNegative.cash)} [${run.id}/D-05/${explanation.firstNegative.month}].`
            : "No negative closing month occurs in the 24-month horizon."}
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
          {compare ? (
            <>
              <ComparisonLine delta={delta!} base={run} comparison={compare} />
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
            <MissingComparison id={comparison} />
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
          {view === "reviews" && (
            <form noValidate className="col" onSubmit={previewDecision}>
              <h3 className="b sm">Prepare a decision draft</h3>
              <label className="col sm">
                Draft outcome
                <select
                  className="btn"
                  value={decision}
                  onChange={(event) =>
                    setReviewDraft(run.id, { choice: event.target.value, reason })
                  }
                >
                  <option value="changes_requested">Request changes</option>
                  <option value="approved_with_conditions">
                    Conditional approval draft
                  </option>
                  <option value="rejected">Reject draft</option>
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
                style={{ height: 100 }}
                value={reason}
                onChange={(event) => {
                  setReviewDraft(run.id, { choice: decision, reason: event.target.value });
                  setReasonError(null);
                }}
              />
              <p
                id="decision-help"
                role={reasonError ? "alert" : undefined}
                className={reasonError ? "bad-t sm" : "mu sm"}
              >
                {reasonError
                  ? reasonError.message
                  : "A reason is required for the local decision draft. A conditional approval must name each open critical finding it depends on. Typed text is kept while you follow an assumption link and come back."}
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
                No sign-off is recorded. Backend #83 must enforce reviewer
                authority, conflict checks, exact-artifact binding and audit
                history.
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
        </section>
      )}
      {view === "reports" && (
        <section className="card col">
          <h2 className="b">Local evidence report</h2>
          <p className="sm">
            Audience: your local demo session. Includes exact assumptions, 24
            periods, source-bound explanation, limitations and unrecorded-review
            labels. No public sharing, permission grant, email, schedule or
            server artifact is created.
          </p>
          {compare && <ComparisonReportPreview base={run} comparison={compare} />}
          <ReportDownload run={run} compare={compare} decision={decisions[run.id]} />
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
      <StatePanel title={`${base.id} and ${comparison.id} cannot be compared`} tone="error">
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
function MissingComparison({ id }: { id: string }) {
  return (
    <StatePanel title={`Comparison run ${id} is not available`} tone="warning">
      Local runs exist only in this browser session and are gone after a
      refresh. No other run was substituted. Choose an available comparison run
      above.
    </StatePanel>
  );
}
function AvailableRunChooser({
  title,
  explanation,
  options,
  hrefFor,
}: {
  title: string;
  explanation: string;
  options: { id: string; scenario: string; assumptionVersion: string }[];
  hrefFor: (id: string) => string;
}) {
  return (
    <section className="card col" role="alert" aria-labelledby="run-unavailable" data-testid="run-unavailable">
      <h2 className="b" id="run-unavailable">{title}</h2>
      <p className="sm">{explanation}</p>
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
