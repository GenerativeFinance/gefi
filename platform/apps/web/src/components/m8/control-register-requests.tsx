"use client";

import type { ReactNode } from "react";
import { REQUEST_STATE, requestOrder, type EvidenceRequest, type Register } from "@/lib/m8/control-records";
import type { Save } from "./control-register";
import { PersonChoice } from "./control-register-forms";
import { Table } from "./dataset-parts";
import { Choice, field, submit, utc } from "./funding-parts";

type Person = (id: string) => ReactNode;
const text = { required: true, maxLength: 500, className: "btn" };

/** Who is asked for which evidence, by when. Putting that evidence on file answers it. Nobody is notified. */
export function EvidenceRequests({ register, now, busy, person, onSave }: { register: Register; now: boolean; busy: boolean; person: Person; onSave: Save }) {
  const { waiting, past } = requestOrder(register.requests, register.readerId), mayAsk = now && (register.may.write || register.may.review);
  const path = (controlId: string) => `/controls/${encodeURIComponent(controlId)}`;
  const about = (row: EvidenceRequest) => <>{row.evidenceId} for {row.controlId}, from {person(row.assigneeId)}, due {row.dueOn}. {row.note}. Asked by {person(row.askedBy)}, {utc(row.at)}</>;
  return <section className="card col" aria-labelledby="requests"><h2 className="b" id="requests">Evidence that someone has to bring</h2>
    <p className="sm">Putting the evidence on file under its control answers a request. This page notifies nobody.</p>
    {waiting.length ? <ul className="col sm" aria-label="Waiting for evidence">{waiting.map(row => <li key={row.id} className="col" aria-label={row.id} style={{ overflowWrap: "anywhere" }}><p><b>{REQUEST_STATE[row.state]}{row.assigneeId === register.readerId && ", asked of you"}:</b> {about(row)}</p>
      {!row.assigneeMayAnswer && <p className="b">This person can no longer put evidence on file. Withdraw the request and ask someone else.</p>}
      {mayAsk && <details><summary>Withdraw this request</summary><form className="col" aria-label={`Withdraw ${row.id}`} onSubmit={submit(form => onSave(`${path(row.controlId)}/request-withdrawals`, { requestId: row.id, reason: field(form, "reason") }, "The request is withdrawn."))}>
        <label className="col">Reason<input name="reason" {...text} /></label><button className="btn wrap" disabled={busy}>Withdraw it</button></form></details>}</li>)}</ul> : <p className="sm mu">Nobody is waiting for evidence.</p>}
    {past.length > 0 && <details><summary className="sm b">Earlier requests</summary><ul className="col sm" aria-label="Earlier requests">{past.map(row => <li key={row.id} style={{ overflowWrap: "anywhere" }}><b>{REQUEST_STATE[row.state]}:</b> {about(row)}{row.answer && <>. Version {row.answer.version} came on {row.answer.on} from {person(row.answer.by)}</>}{row.endReason && `. Reason: ${row.endReason}`}</li>)}</ul></details>}
    {mayAsk && register.controls.length > 0 && <details key={register.requests.length}><summary className="sm b">Ask for evidence</summary>
      <form className="col" aria-label="Ask for evidence" onSubmit={submit(form => { const [controlId, evidenceId] = JSON.parse(field(form, "what")) as [string, string]; return onSave(`${path(controlId)}/requests`, { evidenceId, assigneeId: field(form, "person"), dueOn: field(form, "due"), note: field(form, "note") }, "The request is recorded."); })}>
        <Choice label="Which evidence" name="what" empty="Choose" options={Object.fromEntries(register.controls.flatMap(control => control.requiredEvidence.map(id => [JSON.stringify([control.id, id]), `${id} for ${control.id}`])))} />
        <PersonChoice label="Who brings it" name="person" register={register} write /><label className="col sm">By<input className="btn" type="date" name="due" min={register.asOf} required /></label><label className="col sm">What exactly is needed<input name="note" {...text} /></label>
        <button className="btn p wrap" disabled={busy}>Ask for it</button></form></details>}
  </section>;
}

export function EvidenceIndex({ register, person }: { register: Register; person: Person }) {
  return <section className="card col" aria-labelledby="index" style={{ minWidth: 0 }}><h2 className="b" id="index">All evidence in order</h2>
    {register.evidence.length ? <Table label="Evidence, oldest first" head={["Collected", "Evidence", "Control", "Valid until", "SHA-256", "Put on file", "State"]} rows={register.evidence.map(row => [row.collectedOn, `${row.id}, ${row.version}`, row.controlId, row.validUntil, <code key="sha">{row.sha256.slice(0, 12)}</code>, <>{utc(row.at)} by {person(row.recordedBy)}</>,
      row.takenBack ? <>Taken back {utc(row.takenBack.at)} by {person(row.takenBack.by)}: {row.takenBack.reason}</> : register.asOf >= row.validUntil ? "Expired" : "On file"])} /> : <p className="sm mu">None.</p>}</section>;
}
