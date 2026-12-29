"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { z } from "zod";
import { cashCall } from "@/lib/m8/authorized-cash";
import { APPLIES, CONTROL_STATE, explainControl, fileResponse, gapText, registerResponse, STATUS, TRAIL, trailResponse, verifyRegisterFile, type Register } from "@/lib/m8/control-records";
import { listProjects, type ProjectRow } from "@/lib/m8/projects";
import { CaseCard, ControlForms, DefineControl, ObligationForm, ReaderForm } from "./control-register-forms";
import { EvidenceIndex, EvidenceRequests } from "./control-register-requests";
import { Table } from "./dataset-parts";
import { useSend, utc } from "./funding-parts";
import { ServiceProblem } from "./service-problem";
import { UnlistedProject, useProjectAddress } from "./use-project-address";

export function ControlRegister() { return <Suspense fallback={<p className="sm">Loading…</p>}><Registers /></Suspense>; }
function Registers() {
  const [projects, setProjects] = useState<ProjectRow[] | null>(null), [projectId, setProjectId] = useState(""), [error, setError] = useState("");
  const [tries, setTries] = useState(0);
  useEffect(() => { void listProjects().then(result => { setProjects(result.ok ? result.projects : []); if (!result.ok) setError(result.error); }); }, [tries]);
  const { remember, unlisted } = useProjectAddress(useMemo(() => projects && projects.map(row => row.id), [projects]), projectId, setProjectId);
  return <div className="col" style={{ gap: 16, minWidth: 0 }}>
    <section className="card col"><label className="col sm">Project<select className="btn" value={projectId} disabled={!projects} onChange={event => { setProjectId(event.target.value); remember(event.target.value); setError(""); }}>
      <option value="">{projects === null ? "Loading…" : projects.length ? "Choose a project" : error ? "Your projects could not be read" : "No project available to you"}</option>{projects?.map(row => <option key={row.id} value={row.id}>{row.name ?? row.id}</option>)}</select></label></section>
    <div role="alert">{error && <ServiceProblem code={error} explain={explainControl} onRetry={() => { setError(""); setProjects(null); setTries(tries + 1); }} />}</div>
    {unlisted && !error && <UnlistedProject />}
    {projectId && <ProjectRegister key={projectId} projectId={projectId} />}
  </div>;
}

export type Save = (path: string, body: unknown, done: string) => Promise<void>;
function ProjectRegister({ projectId }: { projectId: string }) {
  const base = `/v1/projects/${encodeURIComponent(projectId)}/control-register`, today = new Date().toISOString().slice(0, 10), send = useSend(), turn = useRef(0);
  const [day, setDay] = useState(""), [shown, setShown] = useState<Register | null>(null), [trail, setTrail] = useState<z.infer<typeof trailResponse> | null>(null), [openId, setOpenId] = useState(""), [error, setError] = useState(""), [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  /** Only the answer to the latest question is shown. A refusal leaves nothing of the register on the page. */
  const read = useCallback(async (asOf: string) => {
    const mine = ++turn.current, result = await cashCall(asOf ? `${base}?asOf=${asOf}` : base, registerResponse);
    if (mine !== turn.current) return;
    setTrail(null); setShown(result.ok ? result.data : null); if (!result.ok) setError(result.error);
  }, [base]);
  useEffect(() => { void read(""); }, [read]);
  const save: Save = async (path, body, done) => {
    setBusy(true); setError(""); setMessage("");
    const result = await send(`${base}${path}`, registerResponse, body);
    await read(""); setDay("");
    if (result.ok) setMessage(done); else setError(result.error);
    setBusy(false);
  };
  async function readTrail() { const result = await cashCall(`${base}/audit`, trailResponse); if (result.ok) setTrail(result.data); else { setError(result.error); await read(day); } }
  async function saveFile() {
    setBusy(true); setError(""); setMessage("");
    const result = await send(`${base}/files`, fileResponse, { asOf: day || null });
    if (!result.ok) { setError(result.error); await read(day); }
    else if (!await verifyRegisterFile(result.data.bytes, result.data.sha256)) setError("control_register_unavailable");
    else {
      const link = document.createElement("a"), address = URL.createObjectURL(new Blob([result.data.bytes], { type: "application/json" }));
      link.href = address; link.download = `controls-${projectId}-${result.data.asOf}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(address), 1000);
      setMessage("File saved on your computer. It holds what you may see, and making it is on record.");
    }
    setBusy(false);
  }
  const now = shown?.asOf === today, person = (id: string) => id === shown?.readerId ? "you" : shown?.people?.find(row => row.userId === id)?.name ?? <code className="xs" style={{ overflowWrap: "anywhere" }}>{id}</code>;
  const selected = shown?.controls.find(control => control.id === openId), states = new Map(shown?.matrix.flatMap(row => row.controls.map(control => [control.controlId, control] as const)));
  return <>
    <div role="alert">{error && <ServiceProblem code={error} explain={explainControl} onRetry={shown ? undefined : () => { setError(""); void read(day); }} />}</div>
    <p role="status" className="sm">{message}</p>
    {shown && <>
      <section className="card col"><label className="col sm">Show the register at the end of this day<input className="btn" type="date" max={today} value={day || shown.asOf} onChange={event => { if (!event.target.value) return; setDay(event.target.value); setMessage(""); setError(""); void read(event.target.value === today ? "" : event.target.value); }} /></label>
        {!now && <p className="sm b">This is the register as it stood on {shown.asOf}. Nothing can be recorded here.</p>}
        <ul className="xs mu">{shown.limitations.map(text => <li key={text}>{text}</li>)}</ul>
        <button type="button" className="btn s wrap" disabled={busy} onClick={() => void saveFile()}>Save this register as a file</button></section>
      <EvidenceRequests register={shown} now={now} busy={busy} person={person} onSave={save} />
      <section className="card col" aria-labelledby="undecided"><h2 className="b" id="undecided">Waiting for a decision</h2>
        {shown.unknownObligationIds.length ? <ul className="sm">{shown.unknownObligationIds.map(id => <li key={id}>{id}: {shown.obligations.find(row => row.id === id)?.applicability === "unknown" ? "nobody has decided whether it applies" : "the decision is due for another look"}</li>)}</ul> : <p className="sm mu">Nothing.</p>}</section>
      <section className="card col" aria-labelledby="obligations" style={{ minWidth: 0 }}><h2 className="b" id="obligations">Obligations and what answers them</h2>
        {!shown.matrix.length && <p className="sm mu">Nothing is recorded yet.</p>}
        <ul className="col" aria-label="Obligations" style={{ gap: 14 }}>{shown.matrix.map(row => { const o = shown.obligations.find(item => item.id === row.obligationId)!, past = shown.decisions.filter(d => d.obligationId === o.id); return <li key={o.id} className="col sm" aria-label={o.id}>
          <h3 className="b">{o.id}: {STATUS[row.status]}</h3>
          <p style={{ overflowWrap: "anywhere" }}>{o.framework}, version {o.version}, in force from {o.effectiveFrom}. For {o.entityId}, {o.activity}, {o.region}. Reference <code className="xs">{o.reference}</code></p>
          {o.rationale && <p>{APPLIES[o.applicability]}: {o.rationale}. Decided by {person(o.reviewerId!)}, next look {o.nextReviewOn}.</p>}
          {row.controls.length > 0 && <ul className="col" aria-label={`Controls for ${o.id}`}>{row.controls.map(control => <li key={control.controlId}><button type="button" className="btn s wrap" aria-pressed={openId === control.controlId} onClick={() => setOpenId(control.controlId)}>{control.controlId}</button> {CONTROL_STATE[control.state]}{control.gaps.length > 0 && `. ${control.gaps.map(gapText).join(". ")}`}</li>)}</ul>}
          {past.length > 1 && <details><summary>Every decision so far</summary><ol>{past.map((d, i) => <li key={i}>{utc(d.at)}: {APPLIES[d.applicability]}, version {d.version}{d.rationale && `, ${d.rationale}`}. By {person(d.decidedBy)}</li>)}</ol></details>}
        </li>; })}</ul>
        {now && (shown.may.write || shown.may.review) && <details><summary className="sm b">Record or change an obligation</summary><ObligationForm register={shown} busy={busy} onSave={save} /></details>}
        {now && shown.may.write && shown.obligations.length > 0 && <details><summary className="sm b">Add a control</summary><DefineControl key={shown.controls.length} register={shown} busy={busy} onSave={save} /></details>}
      </section>
      {selected && <section className="card col" aria-labelledby="control" style={{ minWidth: 0 }}><h2 className="b" id="control">Control {selected.id}</h2>
        <dl className="kvs sm"><dt>State</dt><dd>{CONTROL_STATE[states.get(selected.id)!.state]}</dd><dt>What is done</dt><dd>{selected.procedure}</dd><dt>For what</dt><dd>{selected.population}</dd><dt>Answers</dt><dd>{selected.obligationIds.join(", ")}</dd><dt>Owner</dt><dd>{person(selected.ownerId)}</dd><dt>Test due</dt><dd>{selected.dueOn}</dd>
          <dt>Last test</dt><dd>{selected.test ? <>{selected.test.result === "passed" ? "Passed" : "Failed"} on {selected.test.on}, {selected.test.exceptions} of {selected.test.sampled} did not hold. By {person(selected.test.testerId)}</> : "None that counts now"}</dd></dl>
        <Table label="Evidence" head={["Needed", "On file"]} rows={selected.requiredEvidence.map(id => [id, selected.evidence.filter(row => row.id === id).map(row => `${row.version}, collected ${row.collectedOn}, valid until ${row.validUntil}, SHA-256 ${row.sha256.slice(0, 8)}`).join("; ") || "Nothing"])} />
        {now && <ControlForms key={selected.id} control={selected} register={shown} busy={busy} onSave={save} />}</section>}
      <section className="card col" aria-labelledby="exceptions"><h2 className="b" id="exceptions">Accepted exceptions</h2>
        {shown.acceptedExceptions.length ? <ul className="sm">{shown.acceptedExceptions.map(row => <li key={row.controlId}>{row.controlId}, until {row.expiresOn}: {row.reason}. Approved by {person(row.approverId)}</li>)}</ul> : <p className="sm mu">None.</p>}</section>
      <section className="card col" aria-labelledby="cases"><h2 className="b" id="cases">Cases from failed tests</h2>
        {shown.cases.length ? shown.cases.map(item => <CaseCard key={`${item.id} ${item.events.length}`} item={item} register={shown} now={now} busy={busy} person={person} onSave={save} />) : <p className="sm mu">None.</p>}</section>
      <EvidenceIndex register={shown} person={person} />
      {shown.readers && <section className="card col" aria-labelledby="readers"><h2 className="b" id="readers">Readers with a limited view</h2>
        {shown.readers.length ? <ul className="sm">{shown.readers.map(row => <li key={row.userId}>{person(row.userId)} sees {row.entityIds.join(", ")}{now && shown.may.review && row.userId !== shown.readerId && <> <button type="button" className="btn s wrap" disabled={busy} onClick={() => void save(`/readers/${row.userId}`, { entityIds: [] }, "Their view ended now.")}>End this view</button></>}</li>)}</ul> : <p className="sm mu">None.</p>}
        {now && shown.may.review && shown.obligations.length > 0 && <details><summary className="sm b">Let someone read part of the register</summary><ReaderForm register={shown} busy={busy} onSave={save} /></details>}
        <button type="button" className="btn s wrap" onClick={() => void readTrail()}>Show who recorded what</button>
        {trail && <Table label="Who recorded what" head={["When", "What", "About", "Outcome", "By"]} rows={trail.map(row => [utc(row.at), TRAIL[row.kind] ?? row.kind, row.subjectId, row.kind === "control" ? "" : row.outcome?.replaceAll("_", " ") ?? "", person(row.actorId)])} />}</section>}
    </>}
  </>;
}
