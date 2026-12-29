"use client";

import { useState } from "react";
import { DUTY, DUTY_KIND, type AwardObligation, type Content, type Funding } from "@/lib/m8/funding-records";
import { Choice, DocumentDigest, Entries, field, submit, Text } from "./funding-parts";

type Row = { id: string; clause: string; kind: string; milestone: string; dueOn: string; ownerId: string; reviewerId: string; evidence: string };
type Record_ = (part: string, body: unknown, done: string) => Promise<void>;

/** #1573: what an award requires afterwards, who answers for it, and the evidence. It records no payment. */
export function FundingDuties({ funding, content, work, busy, onRecord }: { funding: Funding; content: Content; work: boolean; busy: boolean; onRecord: Record_ }) {
  const { obligations, obligationEvents, acceptedTermsDigest } = content, me = funding.readerId, sequence = funding.history.at(-1)!.sequence, canSet = work && acceptedTermsDigest !== null && (!funding.obligationsCurrent || !obligationEvents.length);
  return <section className="card col" aria-labelledby="duties" style={{ minWidth: 0 }}><h2 className="b" id="duties">What the award requires</h2>
    <p className="xs mu" style={{ overflowWrap: "anywhere" }}>Your identifier, for others to name you: <code>{me}</code></p>
    {!funding.obligationsCurrent && <p className="sm">The funder&apos;s terms changed after these duties were set. Set them again from the new terms.</p>}
    {!obligations.length && <p className="sm">{acceptedTermsDigest === null ? "The accepted terms are not on record yet." : "No duties are set yet."}</p>}
    <ul className="col sm" aria-label="Duties" style={{ gap: 12 }}>{funding.obligations.map(state => { const duty = obligations.find(row => row.id === state.obligationId)!; return <li key={state.obligationId} className="col" aria-label={state.obligationId}>
      <p><b>{duty.clause}</b>: {DUTY[state.state]}, due {state.dueOn} ({duty.timeZone})</p>
      <p style={{ overflowWrap: "anywhere" }}>Responsible: {duty.ownerId === me ? "you" : <code className="xs">{duty.ownerId}</code>}. Reviewer: {duty.reviewerId === me ? "you" : <code className="xs">{duty.reviewerId}</code>}.{state.missing.length > 0 && ` Missing: ${state.missing.join(", ")}.`}</p>
      {funding.obligationsCurrent && state.state !== "waived" && work && duty.ownerId === me && <DutyForm key={sequence} duty={duty} busy={busy} onSave={body => onRecord("obligation-events", { id: `duty-${sequence + 1}`, obligationId: duty.id, ...body }, "Recorded.")} />}
      {funding.obligationsCurrent && state.state === "in_review" && duty.reviewerId === me && <form className="col" aria-label={`Decide on ${duty.id}`} onSubmit={submit(form => onRecord("obligation-events", { id: `duty-${sequence + 1}`, obligationId: duty.id, kind: "review", decision: field(form, "decision"), reason: field(form, "reason") }, "Your decision is recorded."))}>
        <ul className="xs">{obligationEvents.flatMap(event => event.kind === "evidence" && event.obligationId === duty.id ? [<li key={event.id} style={{ overflowWrap: "anywhere" }}>{event.evidenceId}, from {event.occurredOn}: SHA-256 <code>{event.sha256}</code></li>] : [])}</ul>
        <Choice label="Your decision" name="decision" options={{ accept: "Accept", return: "Send back" }} empty="Choose" /><label className="col">Reason<input className="btn" name="reason" required maxLength={2000} /></label><button className="btn p wrap" disabled={busy}>Record decision</button></form>}
    </li>; })}</ul>
    {canSet && <details><summary className="sm b">{obligations.length ? "Set the duties again" : "Set the duties"}</summary><SetForm key={acceptedTermsDigest} content={content} funding={funding} me={me} busy={busy} onSave={rows => onRecord("obligations", { obligations: rows }, "The duties are set.")} /></details>}
  </section>;
}

function DutyForm({ duty, busy, onSave }: { duty: AwardObligation; busy: boolean; onSave: (body: object) => Promise<void> }) {
  const [kind, setKind] = useState("evidence");
  return <details><summary>Update this duty</summary><form className="col" onSubmit={submit(form => onSave(kind === "evidence" ? { kind, evidenceId: field(form, "document"), sha256: field(form, "sha256"), occurredOn: field(form, "day") }
    : kind === "evidence_withdrawn" ? { kind, evidenceId: field(form, "document"), reason: field(form, "reason") } : kind === "extension" ? { kind, dueOn: field(form, "day"), funderEvidenceDigest: field(form, "sha256") } : { kind, funderEvidenceDigest: field(form, "sha256") }))}>
    <Choice label="What to record" options={{ evidence: "A document that shows it is done", evidence_withdrawn: "Take a document back", extension: "The funder gave more time", waiver: "The funder waived it" }} value={kind} onChange={setKind} />
    {kind.startsWith("evidence") && <Choice label="Which document" name="document" options={Object.fromEntries(duty.requiredEvidence.map(id => [id, id]))} />}
    {kind !== "evidence_withdrawn" && <DocumentDigest key={kind} label={kind === "evidence" ? "The document" : "The funder's letter"} name="sha256" />}
    {(kind === "evidence" || kind === "extension") && <label className="col">{kind === "evidence" ? "Day it was done" : "New due day"}<input className="btn" type="date" name="day" required /></label>}
    {kind === "evidence_withdrawn" && <label className="col">Reason<input className="btn" name="reason" required maxLength={2000} /></label>}
    <button className="btn wrap" disabled={busy}>Record it</button></form></details>;
}

/** One duty for each promised milestone to begin with. More can be added. The service compares them with the award and the application. */
function SetForm({ content, funding, me, busy, onSave }: { content: Content; funding: Funding; me: string; busy: boolean; onSave: (rows: AwardObligation[]) => Promise<void> }) {
  const blank = (): Row => ({ id: "", clause: "", kind: "report", milestone: "", dueOn: "", ownerId: me, reviewerId: "", evidence: "" }), promised = content.preview.milestones;
  const [rows, setRows] = useState<Row[]>(promised.map(row => ({ ...blank(), id: row.id, kind: "milestone", milestone: row.id, dueOn: row.dueOn }))), [zone, setZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone), [problem, setProblem] = useState("");
  const person = { pattern: "[0-9a-f\\-]{36}", placeholder: "Identifier of a member", maxLength: 36 };
  return <form className="col" onSubmit={submit(() => {
    if (rows.some(row => row.ownerId === row.reviewerId)) return setProblem("The person responsible cannot review their own evidence.");
    setProblem("");
    return onSave(rows.map(row => ({ id: row.id, submissionId: funding.submission!.submissionId, termsDigest: content.acceptedTermsDigest!, clause: row.clause, kind: row.kind as AwardObligation["kind"], milestoneId: row.kind === "milestone" ? row.milestone : null, dueOn: row.dueOn, timeZone: zone, ownerId: row.ownerId, reviewerId: row.reviewerId, requiredEvidence: [...new Set(row.evidence.split(/[\s,]+/).filter(Boolean))] })));
  })}>
    <Text label="Time zone in which the due days end" value={zone} onChange={setZone} />
    <Entries title="Duties" one="Duty" least={1} rows={rows} onChange={setRows} blank={blank}>{(row, set) => <>
      <Text label="Name" value={row.id} maxLength={128} pattern="[A-Za-z0-9_\-]+" onChange={id => set({ id })} /><Text label="What the terms say" value={row.clause} maxLength={2000} onChange={clause => set({ clause })} /><Choice label="Kind" options={DUTY_KIND} value={row.kind} onChange={kind => set({ kind })} />
      {row.kind === "milestone" && <Choice label="Milestone" options={Object.fromEntries(promised.map(m => [m.id, `${m.id}, promised for ${m.dueOn}`]))} empty="Choose" value={row.milestone} onChange={milestone => set({ milestone })} />}
      <Text label="Due" type="date" value={row.dueOn} onChange={dueOn => set({ dueOn })} /><Text label="Person responsible" value={row.ownerId} onChange={ownerId => set({ ownerId })} {...person} /><Text label="Reviewer" value={row.reviewerId} onChange={reviewerId => set({ reviewerId })} {...person} />
      <Text label="Documents needed, separated by commas" value={row.evidence} pattern="[A-Za-z0-9_\-, ]+" onChange={evidence => set({ evidence })} /></>}</Entries>
    {problem && <p className="sm" role="alert">{problem}</p>}<button className="btn p wrap" disabled={busy}>Set these duties</button></form>;
}
