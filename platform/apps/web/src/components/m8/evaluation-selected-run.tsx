"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { checksForSelectedRun } from "@/lib/m8/evaluation-evidence";
import { summarizeRun, type RunSnapshot } from "@/lib/m8/model-workspace";
import { moneyText } from "@/lib/m8/metric-display";
import { runName, withRunNames } from "@/lib/m8/run-name";
import { RunId } from "./run-label";
import { useWorkspace } from "./workspace-provider";
import { StatePanel } from "./state-panel";

const STATE: Record<string, { label: string; tone: string }> = {
  passed: { label: "Passed on this run", tone: "ok" },
  failed: { label: "Failed on this run", tone: "bad" },
  not_run: { label: "Not run on this run", tone: "wa" },
  not_applicable: { label: "Does not apply to this run", tone: "inf" },
};

/**
 * Chooses another run in the URL only. A router navigation would re-request and re-render the whole evidence page, and on
 * its large streamed payload such same-route transitions can stall without committing; local runs live only in memory,
 * so a full page load would lose them.
 */
function chooseRun(id: string) {
  window.history.replaceState(null, "", `/evaluation/evidence?run=${encodeURIComponent(id)}`);
}

/** The analyst's selected project and run (the URL's `run`): its outcome, its limitation, and what has been checked on it. */
export function EvaluationSelectedRun() {
  const { runs } = useWorkspace();
  const runId = useSearchParams().get("run") ?? undefined;
  const run = runs.find((candidate) => candidate.id === (runId ?? "RUN-2291"));
  if (!run)
    return (
      <section className="card col" aria-labelledby="selected-heading">
        <h2 id="selected-heading">Your selected run</h2>
        <StatePanel title="This run is not in this browser session" tone="warning">
          Run {runId} was calculated in another tab or before a reload; local runs are kept in memory only. Choose a run below or
          calculate it again in the model builder.
        </StatePanel>
        <RunChooser runs={runs} value="" onChoose={chooseRun} />
      </section>
    );
  const summary = summarizeRun(run);
  const checks = checksForSelectedRun(run, summary.reconciled);
  return (
    <section className="card col" aria-labelledby="selected-heading" data-testid="selected-run">
      <h2 id="selected-heading">Your selected run · Atlas Runway Plan · {runName(run)}</h2>
      <p className="sm mu">
        {run.modelId} v{run.modelVersion} · {run.scenario} · {run.assumptionVersion} ·{" "}
        {run.origin === "local_session" ? <>calculated in this browser session. Run ID: <RunId run={run} /></> : "demo fixture run"}
      </p>
      <div className="g4" data-testid="selected-outcome">
        <div className="kpi"><div className="kl">Closing cash · Dec 2028</div><div className="kv">{moneyText(summary.closing)}</div></div>
        <div className="kpi">
          <div className="kl">First month below zero</div>
          <div className="kv">{summary.firstNegative ? summary.firstNegative.label : "None in horizon"}</div>
          <div className="ks">runway {summary.runway} months</div>
        </div>
      </div>
      <p className="sm" data-testid="selected-limitation">
        <b>Limitation:</b> this is the M8 local demo calculator on fixture assumptions. It is not the GF-M38 producer, it has no
        review or proof, and nothing about it is stored.
      </p>
      <h3 className="b">Which checks have run on this result?</h3>
      <p className="sm" role="status" aria-live="polite" data-testid="checks-summary">{withRunNames(checks.summary, [run])}</p>
      <ul className="col" aria-label={`Checks on ${runName(run)}`} style={{ listStyle: "none", padding: 0, margin: 0, gap: 8 }}>
        {checks.rows.map((row) => (
          <li key={row.id} className="sm" data-testid={`check-${row.id}`} style={{ minWidth: 0 }}>
            <span className={`chip ${STATE[row.state].tone}`}>{STATE[row.state].label}</span> <b>{row.label}</b>
            <br />
            <span className="mu">{withRunNames(row.where, [run])}</span>
          </li>
        ))}
      </ul>
      <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
        <RunChooser runs={runs} value={run.id}
          onChoose={chooseRun} />
        <Link className="btn" href={`/models/builder?model=MDL-0007&source=demo&run=${encodeURIComponent(run.id)}`}>
          Change assumptions in the builder
        </Link>
      </div>
    </section>
  );
}

function RunChooser({ runs, value, onChoose }: { runs: readonly RunSnapshot[]; value: string; onChoose: (id: string) => void }) {
  return (
    <label className="col sm" style={{ minWidth: 0, maxWidth: "100%" }}>
      Run in this session
      <select className="btn" value={value} onChange={(event) => onChoose(event.target.value)} style={{ maxWidth: "100%" }}>
        {!value && <option value="">Choose a run</option>}
        {runs.map((run) => <option key={run.id} value={run.id}>{runName(run)}{run.origin === "local_session" ? ` · ${run.assumptionVersion}` : ""}</option>)}
      </select>
    </label>
  );
}
