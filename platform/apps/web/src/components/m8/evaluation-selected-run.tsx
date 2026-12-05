"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { checksForSelectedRun } from "@/lib/m8/evaluation-evidence";
import { summarizeRun } from "@/lib/m8/model-workspace";
import { useWorkspace } from "./workspace-provider";
import { StatePanel } from "./state-panel";

const usd = (value: number) =>
  `${value < 0 ? "−" : ""}USD ${Math.abs(Math.round(value)).toLocaleString("en-US")}`;
const STATE: Record<string, { label: string; tone: string }> = {
  passed: { label: "Passed on this run", tone: "ok" },
  failed: { label: "Failed on this run", tone: "bad" },
  not_run: { label: "Not run on this run", tone: "wa" },
  not_applicable: { label: "Does not apply to this run", tone: "inf" },
};

/** The analyst's selected project and run: its outcome, its limitation, and what has been checked on it. */
export function EvaluationSelectedRun({ runId }: { runId?: string }) {
  const { runs } = useWorkspace();
  const router = useRouter();
  const run = runs.find((candidate) => candidate.id === (runId ?? "RUN-2291"));
  if (!run)
    return (
      <section className="card col" aria-labelledby="selected-heading">
        <h2 id="selected-heading">Your selected run</h2>
        <StatePanel title="This run is not in this browser session" tone="warning">
          Run {runId} was calculated in another tab or before a reload; local runs are kept in memory only. Choose a run below or
          calculate it again in the model builder.
        </StatePanel>
        <RunChooser runs={runs.map((item) => item.id)} value="" onChoose={(id) => router.replace(`/evaluation/evidence?run=${encodeURIComponent(id)}`)} />
      </section>
    );
  const summary = summarizeRun(run);
  const checks = checksForSelectedRun(run, summary.reconciled);
  return (
    <section className="card col" aria-labelledby="selected-heading" data-testid="selected-run">
      <h2 id="selected-heading">Your selected run · Atlas Runway Plan · {run.id}</h2>
      <p className="sm mu">
        {run.modelId} v{run.modelVersion} · {run.scenario} · {run.assumptionVersion} ·{" "}
        {run.origin === "local_session" ? "calculated in this browser session" : "demo fixture run"}
      </p>
      <div className="g4" data-testid="selected-outcome">
        <div className="kpi"><div className="kl">Closing cash · Dec 2028</div><div className="kv">{usd(summary.closing)}</div></div>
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
      <p className="sm" role="status" aria-live="polite" data-testid="checks-summary">{checks.summary}</p>
      <ul className="col" aria-label={`Checks on ${run.id}`} style={{ listStyle: "none", padding: 0, margin: 0, gap: 8 }}>
        {checks.rows.map((row) => (
          <li key={row.id} className="sm" data-testid={`check-${row.id}`} style={{ minWidth: 0 }}>
            <span className={`chip ${STATE[row.state].tone}`}>{STATE[row.state].label}</span> <b>{row.label}</b>
            <br />
            <span className="mu">{row.where}</span>
          </li>
        ))}
      </ul>
      <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
        <RunChooser runs={runs.map((item) => item.id)} value={run.id}
          onChoose={(id) => router.replace(`/evaluation/evidence?run=${encodeURIComponent(id)}`)} />
        <Link className="btn" href={`/models/builder?model=MDL-0007&source=demo&run=${encodeURIComponent(run.id)}`}>
          Change assumptions in the builder
        </Link>
      </div>
    </section>
  );
}

function RunChooser({ runs, value, onChoose }: { runs: string[]; value: string; onChoose: (id: string) => void }) {
  return (
    <label className="col sm" style={{ minWidth: 0, maxWidth: "100%" }}>
      Run in this session
      <select className="btn" value={value} onChange={(event) => onChoose(event.target.value)} style={{ maxWidth: "100%" }}>
        {!value && <option value="">Choose a run</option>}
        {runs.map((id) => <option key={id} value={id}>{id}</option>)}
      </select>
    </label>
  );
}
