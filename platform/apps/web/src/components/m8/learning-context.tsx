"use client";
import Link from "next/link";
import {
  describeOrigin,
  exampleHref,
  JOURNEY_VIEWS,
  METRIC_HELP,
  originStatus,
  returnHref,
  runwayMethodHref,
  WORKED_EXAMPLE,
  type LearningOrigin,
} from "@/lib/m8/learning-context";
import type { RunSnapshot } from "@/lib/m8/model-workspace";
import { withRunNames } from "@/lib/m8/run-name";
import { RunId } from "./run-label";

/** Help opened from a run: the short answer beside the metric, the method, and the state of the reader's run. */
export function OriginHelp({ origin, runs }: { origin: LearningOrigin; runs: readonly RunSnapshot[] }) {
  const metric = origin.metric ? METRIC_HELP[origin.metric] : undefined;
  const status = originStatus(origin, runs.map((run) => run.id));
  const run = runs.find(({ id }) => id === origin.run);
  const method = run && runwayMethodHref(run, origin.metric);
  return (
    <section className="card col any" aria-labelledby="origin-help" data-testid="origin-help">
      <h2 className="b" id="origin-help">
        Help for {metric ? metric.label : "this result"} · opened from {withRunNames(describeOrigin(origin), runs)}
      </h2>
      {method ? (
        <>
          {metric && (
            <p className="sm">
              {metric.answer} <span className="xs mu">Graph node: {metric.node}.</span>
            </p>
          )}
          <p className="sm mu">
            Input convention for MDL-0007 v1.3: {WORKED_EXAMPLE.inputConvention}
          </p>
          <Link className="sm" href={method}>Read the full runway method</Link>
        </>
      ) : run ? (
        <p className="call wa sm" data-testid="method-version-gap">
          No published method for {run.modelId} v{run.modelVersion} is linked to this run.
        </p>
      ) : null}
      {status === "run_lost" && (
        <section
          className="st err"
          role="alert"
          aria-labelledby="origin-lost"
          data-testid="origin-lost"
        >
          <h3 className="sm b" id="origin-lost">
            Your session-only run {origin.run} is no longer available
          </h3>
          <div className="sm mu">
            <p>
              It existed only in this browser&apos;s memory and was cleared when the page was
              reloaded or opened in a new tab. What was lost:
            </p>
            <ul>
              <li>run {origin.run} and its 24 calculated periods;</li>
              <li>the assumption inputs you entered for it;</li>
              {origin.compare && (
                <li>
                  its comparison with {origin.compare} on the {JOURNEY_VIEWS[origin.view].label} page;
                </li>
              )}
              <li>any unsent review text or decision draft attached to it.</li>
            </ul>
            <p>
              None of it can be restored, and no other run was put in its place. Nothing was
              saved to a server.
            </p>
          </div>
          <Link className="btn s wrap" href="/models/builder?model=MDL-0007&source=demo&run=RUN-2291">
            Recalculate a new run in the builder (starts from the baseline inputs)
          </Link>
        </section>
      )}
      {status === "comparison_lost" && (
        <p className="call wa sm" data-testid="origin-comparison-lost">
          Comparison run {origin.compare} is no longer in this session. Returning opens{" "}
          {withRunNames(origin.run, runs)} without it; no other comparison was substituted.
        </p>
      )}
    </section>
  );
}

/** The runway guide's explicit choice between the reader's own analysis and the worked example. */
export function RunwayChoice({
  origin,
  runs,
  guideVersion,
}: {
  origin?: LearningOrigin;
  runs: readonly RunSnapshot[];
  guideVersion: { modelId: string; modelVersion: string };
}) {
  const status = origin ? originStatus(origin, runs.map((run) => run.id)) : undefined;
  const own = origin
    ? runs.find((run) => run.id === origin.run)
    : runs.filter((run) => run.origin === "local_session").at(-1);
  const ownOrigin: LearningOrigin | undefined = origin
    ? status === "comparison_lost"
      ? { ...origin, compare: undefined }
      : origin
    : own
      ? { run: own.id, view: "builder" }
      : undefined;
  const ownIsExample = own?.id === WORKED_EXAMPLE.runId;
  const mismatch =
    own && (own.modelId !== guideVersion.modelId || own.modelVersion !== guideVersion.modelVersion);
  return (
    <section className="col any" aria-labelledby="runway-choice" data-testid="runway-choice">
      <h3 className="b sm" id="runway-choice">
        Choose what to work with
      </h3>
      {own && ownOrigin && !ownIsExample && status !== "run_lost" ? (
        <>
          <Link className="btn p wrap" href={returnHref(ownOrigin)}>
            Return to your analysis: {withRunNames(describeOrigin(ownOrigin), runs)}
          </Link>
          <p className="xs mu">
            Your run · {own.modelId} v{own.modelVersion} · {own.assumptionVersion}. Reading this
            guide or the example does not change it.
          </p>
          {own.origin === "local_session" && <p className="sm mu">Run ID: <RunId run={own} /></p>}
          {mismatch && (
            <p className="call wa sm" data-testid="version-mismatch">
              This guide covers {guideVersion.modelId} v{guideVersion.modelVersion}. The method for
              your run, {own.modelId} v{own.modelVersion}, is unavailable here.
            </p>
          )}
        </>
      ) : status === "run_lost" ? (
        <p className="xs mu">
          Your analysis {origin!.run} is no longer available; see the recovery note above.
        </p>
      ) : (
        <p className="xs mu" data-testid="no-own-run">
          You have no calculated run of your own in this session. Calculate one in the builder and
          the guide will offer it here.
        </p>
      )}
      <Link className={`btn wrap${own && !ownIsExample && status !== "run_lost" ? "" : " p"}`} href={exampleHref(ownOrigin)}>
        Open the worked example: RUN-2291 baseline
      </Link>
      <p className="xs mu">
        {WORKED_EXAMPLE.label}. A labelled demo fixture on {WORKED_EXAMPLE.modelId} v
        {WORKED_EXAMPLE.modelVersion}, not your analysis. {WORKED_EXAMPLE.inputConvention}
        {ownOrigin && !ownIsExample && status !== "run_lost"
          ? " The example page keeps a link back to your analysis."
          : ""}
      </p>
    </section>
  );
}
