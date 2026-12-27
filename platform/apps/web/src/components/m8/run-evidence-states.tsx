"use client";
// #101: capability states for the run the reader selects. Synthetic fixtures only; see run-evidence-states.ts.
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  CAPABILITY_LABEL,
  CAPABILITY_MEANING,
  CAPABILITY_STATES,
  SYNTHETIC_RUNS,
  stateCounts,
  type CapabilityState,
  type EvidenceMode,
} from "@/lib/m8/run-evidence-states";

const CHIP: Record<CapabilityState, string> = {
  supported: "ok",
  unsupported: "bad",
  planned: "inf",
  not_integrated: "wa",
  unknown: "",
};

const MODE: Record<EvidenceMode, { title: string; tone: "info" | "warning"; body: string }> = {
  recorded: { title: "Recorded owner fields · synthetic fixture", tone: "info",
    body: "States come from the run's recorded receipt and assurance fields, the same ones the cash review page reads. This fixture was not read from a live service." },
  simulated: { title: "Simulated run", tone: "warning",
    body: "The run asked for a simulation. It establishes no formal privacy or proof assurance, whatever its other fields say." },
  absent: { title: "Assurance absent from the record", tone: "warning",
    body: "The owner record has no assurance states or manifest body. Mechanisms it does not describe stay unknown; nothing is inferred." },
  fixture_metadata: { title: "Fixture metadata only", tone: "info",
    body: "FR-118 is a demo classifier run described by fixture metadata. No authenticated execution receipt is supplied." },
};

export function RunEvidenceStates() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  // The selection lives in ?run= so it survives reload and can be linked; an unknown id reads as no selection.
  const fromUrl = params.get("run") ?? "";
  // The choice updates at once; the URL follows. Without this a controlled select snaps back to the old value until the
  // router catches up, so a second arrow key pressed in that window is lost.
  const [requested, setRequested] = useState(fromUrl);
  const written = useRef<string[]>([]);
  useEffect(() => {
    const own = written.current.indexOf(fromUrl);
    if (own >= 0) {
      written.current = written.current.slice(own + 1);
      return;
    }
    written.current = [];
    setRequested(fromUrl);
  }, [fromUrl]);
  const run = SYNTHETIC_RUNS.find((item) => item.id === requested);
  const selected = run ? run.id : "";
  const setSelected = (id: string) => {
    setRequested(id);
    written.current.push(id);
    const next = new URLSearchParams(params.toString());
    if (id) next.set("run", id);
    else next.delete("run");
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };
  const counts = run ? stateCounts(run.evidence.rows) : null;
  return (
    <section className="col" aria-labelledby="run-evidence-title" data-testid="run-evidence-states">
      <h3 className="b" id="run-evidence-title">Capability states for a selected run</h3>
      <label className="col sm">
        Run to inspect
        <select className="btn" value={selected} onChange={(event) => setSelected(event.target.value)}>
          <option value="">No run selected</option>
          {SYNTHETIC_RUNS.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
      </label>
      <p role="status" className="sm" data-testid="run-evidence-status">
        {run && counts
          ? `${run.id}: ${CAPABILITY_STATES.filter((s) => counts[s] > 0).map((s) => `${counts[s]} ${CAPABILITY_LABEL[s].toLowerCase()}`).join(", ")}.`
          : requested
            ? `No run named ${requested} is available here. Choose a run to see its capability states.`
            : "No run selected. Choose a run to see its capability states; nothing is shown for an unselected run."}
      </p>
      {run && (
        <>
          <section className={`st${MODE[run.evidence.mode].tone === "warning" ? " warn" : ""}`} data-testid="run-evidence-mode">
            <h4 className="sm b">{MODE[run.evidence.mode].title}</h4>
            <div className="sm mu">{MODE[run.evidence.mode].body}</div>
          </section>
          <div className="tw" role="region" tabIndex={0} aria-labelledby="run-evidence-caption">
            <table className="tbl">
              <caption id="run-evidence-caption">Capability states for {run.label}</caption>
              <thead>
                <tr>
                  <th scope="col">Mechanism</th>
                  <th scope="col">State</th>
                  <th scope="col">What this run records</th>
                </tr>
              </thead>
              <tbody>
                {run.evidence.rows.map((row) => (
                  <tr key={row.mechanism}>
                    <th scope="row">{row.mechanism}</th>
                    <td><span className={`chip ${CHIP[row.state]}`} style={{ whiteSpace: "nowrap" }}>{CAPABILITY_LABEL[row.state]}</span></td>
                    <td className="sm">{row.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <details>
        <summary className="sm">What each state means</summary>
        <dl className="kvs sm">
          {CAPABILITY_STATES.map((s) => (
            <div key={s} style={{ display: "contents" }}>
              <dt>{CAPABILITY_LABEL[s]}</dt>
              <dd>{CAPABILITY_MEANING[s]}</dd>
            </div>
          ))}
        </dl>
      </details>
      <p className="sm mu">
        No state here is a proof or privacy verification. A recorded &ldquo;passed&rdquo; is not accepted without a
        verifier or formal privacy receipt, which this page never reads. A &ldquo;Failed&rdquo; verification state
        appears only in the closed &ldquo;Original static M8 reference example&rdquo; below, which is no live observation.
      </p>
    </section>
  );
}
