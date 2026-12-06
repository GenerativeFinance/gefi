"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ACCESS_FAILURES, caseSummary, caseTransition, initialCase, type AccessFailure, type CaseAction, type CaseActor } from "@/lib/m8/governance-case";

export function GovernanceCaseWorkspace() {
  const [state, setState] = useState(initialCase);
  const [actor, setActor] = useState<CaseActor>("reviewer");
  const [changed, setChanged] = useState(false);
  const status = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (changed) status.current?.focus(); }, [state, changed]);
  const act = (action: CaseAction) => { setChanged(true); setState(previous => caseTransition(previous, action, actor)); };
  const accessFailure = ACCESS_FAILURES[state.accessReason ?? "no_permission"];
  if (!state.access) return <section className="card col" aria-label="Case access lost">
    <h2 tabIndex={-1} ref={status}>{accessFailure.title}</h2>
    <p>{accessFailure.detail}</p>
    <p>The previous case, evidence and decision history have been removed from this view. An authorized reviewer can still inspect retained service history. A browser cannot erase facts already seen or downloaded.</p>
    <p>Simulated recovery state; no real profile, organization permission or service was changed. The live reader may receive a generic denied response without enough information to diagnose its cause.</p>
    <button className="btn" onClick={() => act("restore")}>Restore sample access and reopen the starting case</button>
    <Link href="/reviews/record">Check a submitted record with current service authorization</Link>
  </section>;
  const summary = caseSummary(state);
  return <section className="card col" aria-label="Governance case workspace" style={{ overflowWrap: "anywhere" }}>
    <p className="chip">Simulated governance case · page-local example · no API writes</p>
    <h2 ref={status} tabIndex={-1}>{summary.title}</h2>
    <dl className="kvs">
      <dt>Which use?</dt><dd>Research training for SME default analysis. Paper scoring and live credit decisions are outside this decision.</dd>
      <dt>Which result?</dt><dd>SME default classifier v0.5 · RUN-118 · artifact ART-118-05. GOV-0019 concerns this sample result only.</dd>
      <dt>What is missing?</dt><dd>{summary.missing}</dd>
      <dt>Who acts next?</dt><dd>{summary.next}</dd>
      <dt>Request reason</dt><dd>Resolve the dataset-purpose gap before releasing the research result. An existing dataset agreement does not by itself authorize model training.</dd>
    </dl>
    <section className="card col" aria-labelledby="finding-title"><h3 id="finding-title">Finding G-1 · dataset permission</h3>
      <p>Owner: Noor · data custodian. Due: 10 Dec 2026 (sample date). Independent finding owner: Mara.</p>
      <p>Closure criteria: purpose-specific permission for DS-0115 v1, evidence bound to the research artifact, independent reassessment under POL-DATA-04 v{state.policy}. {state.phase === "blocked" ? "Not met." : state.phase === "evidence_ready" ? "Evidence submitted; verification pending." : state.phase === "stale" ? "Reopened by policy change." : "Resolved for the recorded scope only."}</p>
      <p>Evidence: agreement AGR-MER-02 v2 and notice v4 are historical context. {state.phase !== "blocked" && "EVD-0091 supplies the new purpose evidence; its presence is not an independent approval."}</p>
    </section>
    <section className="card col" aria-labelledby="case-action-title"><h3 id="case-action-title">Act in the sample case</h3>
      <label className="col">Sample actor<select className="btn" value={actor} onChange={e => setActor(e.target.value as CaseActor)}>
        <option value="author">Noor · author / custodian</option><option value="reviewer">Mara · independent assigned reviewer</option><option value="authority">Ivo · independent release authority</option>
      </select></label>
      <p>Switching the sample actor demonstrates separation of duties. It does not sign in as another person.</p>
      {state.phase === "blocked" && <><button className="btn p" disabled={actor !== "author"} onClick={() => act("supply")}>Supply new permission evidence · simulated</button><p>Only the author / custodian supplies remediation; they cannot approve it.</p></>}
      {state.phase === "evidence_ready" && <><button className="btn p" disabled={actor !== "reviewer"} onClick={() => act("approve")}>Resolve finding and approve research scope · simulated</button><p>Only the independent assigned reviewer can record this decision.</p></>}
      {state.phase === "approved" && <button className="btn p" disabled={actor !== "authority"} onClick={() => act("authorize")}>Authorize research release · simulated</button>}
      {(state.phase === "approved" || state.phase === "authorized") && <button className="btn" onClick={() => act("change_policy")}>Simulate later policy change</button>}
      {state.phase === "stale" && <button className="btn p" disabled={actor !== "author"} onClick={() => act("reassess")}>Supply renewed evidence and request reassessment · simulated</button>}
      <button className="btn" onClick={() => act("lose_access")}>Simulate viewer access loss</button>
    </section>
    <section className="card col" aria-labelledby="case-history-title"><h3 id="case-history-title">Case timeline · earlier decisions retained</h3><ol className="col">{state.history.map((event, index) => <li key={index}><b>{event.kind}</b> · {event.actor}<p>{event.detail}</p><p>Policy v{event.policy} · sample event {index + 1}.</p></li>)}</ol></section>
    <details className="card col"><summary>Inspect exact sample identities and policy applicability</summary>
      <dl className="kvs"><dt>Organization / project</dt><dd>Northwind Analytics (demo), Meridian Lending dataset provider / PRJ-011</dd><dt>Model / result</dt><dd>MDL-0012 v0.5 / RUN-118 / ART-118-05</dd><dt>Dataset</dt><dd>DS-0115 v1</dd><dt>Current policy</dt><dd>POL-DATA-04 v{state.policy}, internal sample policy, applies to research training on this dataset.</dd><dt>Jurisdiction</dt><dd>EU borrower-data example; legal applicability requires qualified review.</dd><dt>Digests</dt><dd>Not computed for this sample. No verified bytes or proof are claimed.</dd></dl>
      <p>Internal policy is distinct from external law, a voluntary standard or certification. The original reference catalogue below is draft material, not legal advice or evidence of compliance.</p>
    </details>
    <details className="card col"><summary>Profile, organization and service recovery examples</summary><p>These independent sample states show distinct recovery owners. A generic live denial does not establish which cause applies.</p><div className="row">{(Object.keys(ACCESS_FAILURES) as AccessFailure[]).map(failure => <button key={failure} className="btn" onClick={() => act(failure)}>Simulate {failure.replaceAll("_", " ")}</button>)}</div></details>
    <Link className="btn" href="/reviews/record">Read a service-backed submitted review</Link>
    <p className="xs mu">This case resets on reload. No legal sign-off, actual permission grant, external correspondence or deployment occurs. The service-backed reader uses current authorization and retains its own immutable history.</p>
  </section>;
}
