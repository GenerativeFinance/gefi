"use client";

// #102: operator view of why fixture run FR-118 cannot start. It leads with the blockers and who can clear them,
// lists each participant's exact dataset version and recovery, and offers a two-step dropout → restore preview.
// Fixture only: no participant, grant, aggregation, proof or start service is contacted.
import Link from "next/link";
import { useState } from "react";
import { POLICY, federationState, type Condition } from "@/lib/m8/federation-readiness";
import styles from "./federation-example.module.css";

const CONDITION_LABEL: Record<Condition, string> = {
  ready: "Metadata passes (fixture)",
  superseded: "Superseded version",
  authorization: "Awaiting authorization (fixture)",
  incompatible: "Incompatible data",
  connectivity: "Not connected",
  metadata_unavailable: "Bound metadata unavailable",
};
const CONDITION_CHIP: Record<Condition, string> = { ready: "ok", superseded: "wa", authorization: "bad", incompatible: "wa", connectivity: "wa", metadata_unavailable: "wa" };

type Step = "baseline" | "dropped" | "restored";

export function FederationReadiness({ selected }: { selected?: string }) {
  const [step, setStep] = useState<Step>("baseline");
  const [proofRequired, setProofRequired] = useState(false);
  const state = federationState({ dropped: step === "dropped" ? ["DS-0102"] : [], proofRequired });

  const participant = state.participants.find((item) => item.key === selected);

  const consequence =
    step === "dropped"
      ? `Harbor dropped out: ${state.eligible} of ${state.participants.length} participants eligible. FR-118 has no started attempt, so nothing is lost or resumed.`
      : step === "restored"
        ? `Harbor restored in the fixture: ${state.eligible} of ${state.participants.length} eligible, quorum still not met. Live connectivity is not claimed.`
        : `${state.eligible} of ${state.participants.length} participants eligible on fixture metadata. Quorum is ${POLICY.quorum}.`;

  return (
    <section className="card col" aria-labelledby="fed-blocked-heading" data-testid="federation-readiness">
      <div className="ch">
        <h2 id="fed-blocked-heading" className="b">Why {POLICY.run} cannot start</h2>
        <span className="chip sim">Fixture readiness · nothing contacted</span>
      </div>
      <div className="col" data-testid="federation-selected-participant">
        <h3 id="fed-selected-participant" tabIndex={-1} className="sm b">Selected participant</h3>
        {participant ? (
          <>
            <p className="sm">{participant.owner} · {participant.key.replace("@", " v")} · {CONDITION_LABEL[participant.condition]}</p>
            {participant.failing.length > 0 && <ul className="sm">{participant.failing.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
            <p className="xs mu">{participant.nextOwner !== "None" && `Next: ${participant.nextOwner}. `}{participant.recovery}</p>
          </>
        ) : (
          <p className="sm">{selected ? "This dataset version is outside the fixture roster." : "Choose a participant below to inspect the exact dataset version and its readiness."}</p>
        )}
      </div>

      <div className="col">
        <div><button type="button" className="btn" aria-disabled="true" aria-describedby="fed-start-reason">Start run</button></div>
        <p id="fed-start-reason" className="sm" role="status">
          Start unavailable. {state.eligible} of {state.participants.length} participants eligible in the fixture, {POLICY.quorum} required.
          {proofRequired && " Required classifier verification is unsupported."} No live start service is connected.
        </p>
      </div>

      <ol className="col" aria-label="Blocking reasons, most actionable first" data-testid="federation-blockers">
        {state.blockers.map((blocker) => (
          <li key={blocker.kind} className="st warn" data-kind={blocker.kind}>
            <h3 className="sm b">{blocker.title}</h3>
            <p className="sm">{blocker.detail}</p>
            <p className="xs mu">Next: {blocker.nextOwner}</p>
          </li>
        ))}
      </ol>

      <fieldset className="col" style={{ border: "1px solid var(--ln)", borderRadius: "var(--r)", padding: "10px 12px" }}>
        <legend className="sm b">Dropout and recovery preview (fixture only)</legend>
        <div className="row">
          <button type="button" className="btn" disabled={step === "dropped"} onClick={() => setStep("dropped")}>
            1 · Preview Harbor dropout
          </button>
          <button type="button" className="btn" disabled={step !== "dropped"} onClick={() => setStep("restored")}>
            2 · Restore Harbor (fixture)
          </button>
        </div>
        <label className="row sm">
          <input type="checkbox" checked={proofRequired} onChange={(event) => setProofRequired(event.target.checked)} />
          Require proof for classifier training
        </label>
        <p role="status" className="sm" data-testid="federation-consequence">{consequence}</p>
        <p className="xs mu">
          If a connected service later accepts a start after a dropout, this view must show whether the retry continues
          {" "}{POLICY.run} or creates a new attempt, and bind any evidence to that attempt&apos;s identity. No attempt exists here.
        </p>
      </fieldset>

      <p id="fed-participants-scroll-hint" className="xs mu">
        On narrow screens this table scrolls sideways: focus it and use the arrow keys, or swipe. The Participant column
        stays in view and never covers the other columns.
      </p>
      <div className={`tw ${styles.roster}`} role="region" tabIndex={0} aria-labelledby="fed-participants-caption" aria-describedby="fed-participants-scroll-hint" data-testid="federation-roster">
        <table className={`tbl ${styles.table}`}>
          <caption id="fed-participants-caption" className="sm mu">
            Participants for {POLICY.model} / {POLICY.configuration} under {POLICY.id} (fixture policy dated {POLICY.date})
          </caption>
          <thead>
            <tr>
              <th scope="col">Participant</th>
              <th scope="col">Exact dataset version</th>
              <th scope="col">Condition</th>
              <th scope="col">Failing checks</th>
              <th scope="col">Recovery · next owner</th>
            </tr>
          </thead>
          <tbody>
            {state.participants.map((p) => (
              <tr key={p.key} data-testid={`participant-${p.key.split("@")[0]}`}>
                <th scope="row">
                  <Link href={`/federations?dataset=${encodeURIComponent(p.key)}#fed-selected-participant`} aria-current={participant?.key === p.key ? "true" : undefined}>
                    {p.owner}
                  </Link>
                </th>
                <td className="mono">
                  {p.dataset
                    ? <Link href={`/data?dataset=${encodeURIComponent(p.key)}`}>{p.key.replace("@", " v")}</Link>
                    : p.key.replace("@", " v")}
                </td>
                <td><span className={`chip ${CONDITION_CHIP[p.condition]}`}>{CONDITION_LABEL[p.condition]}</span></td>
                <td className="sm">{p.failing.length ? <ul>{p.failing.map((reason) => <li key={reason}>{reason}</li>)}</ul> : "None in fixture metadata"}</td>
                <td className="sm">{p.recovery}<div className="xs mu">Next: {p.nextOwner}</div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <details data-testid="federation-policy">
        <summary className="sm b">What {POLICY.id} lets participants share</summary>
        <div className="g3 sm" style={{ marginTop: "8px" }}>
          <div><h3 className="sm b">Stays with each participant</h3><ul>{POLICY.participantLocal.map((item) => <li key={item}>{item}</li>)}</ul></div>
          <div><h3 className="sm b">Sent to the coordinator</h3><ul>{POLICY.shared.map((item) => <li key={item}>{item}</li>)}</ul></div>
          <div><h3 className="sm b">Never received by the coordinator</h3><ul>{POLICY.coordinatorNeverReceives.map((item) => <li key={item}>{item}</li>)}</ul></div>
        </div>
        <p className="xs mu">Design intent of the fixture policy. No transport, secure aggregation, differential privacy or proof enforces it in this UI example.</p>
      </details>

      <nav className="row" aria-label="Return to the originating work">
        <Link className="btn s" href="/models?source=demo&q=MDL-0012">Back to {POLICY.model} in the model registry</Link>
        {participant && <Link className="btn s" href={`/data?dataset=${encodeURIComponent(participant.key)}`}>Back to dataset {participant.key.replace("@", " v")}</Link>}
      </nav>
    </section>
  );
}
