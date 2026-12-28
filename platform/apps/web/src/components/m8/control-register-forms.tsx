"use client";

import { useState, type ReactNode } from "react";
import { APPLIES, CASE_STATE, nextStep, STEP, type Control, type Register, type RegisterCase } from "@/lib/m8/control-records";
import type { Save } from "./control-register";
import { Choice, DocumentDigest, field, submit } from "./funding-parts";

type Props = { register: Register; busy: boolean; onSave: Save };
const names = { required: true, maxLength: 128, pattern: "[A-Za-z0-9_\\-]+", placeholder: "Letters, digits and dashes", className: "btn" };
const text = { required: true, maxLength: 500, className: "btn" };
const list = (value: string) => [...new Set(value.split(/[\s,]+/).filter(Boolean))];
const Box = ({ name, value, defaultChecked }: { name: string; value: string; defaultChecked?: boolean }) => <label className="row sm"><input type="checkbox" name={name} value={value} defaultChecked={defaultChecked} /> {value}</label>;

/** People of this project by name. Someone who may no longer do it is not offered. */
export function PersonChoice({ label, name, register, write, value }: { label: string; name: string; register: Register; write?: boolean; value?: string }) {
  const people = (register.people ?? []).filter(row => !write || row.mayWrite);
  return <Choice label={label} name={name} options={Object.fromEntries(people.map(row => [row.userId, row.name]))} empty="Choose a person" value={people.some(row => row.userId === value) ? value : undefined} />;
}

/** A writer can list an obligation without deciding. Saying that it applies, or does not, is a reviewer's decision under their name. */
export function ObligationForm({ register, busy, onSave }: Props) {
  const [id, setId] = useState("new"), [applies, setApplies] = useState(""), before = register.obligations.find(row => row.id === id), decided = applies !== "" && applies !== "unknown";
  return <div className="col"><Choice label="Which obligation" options={{ new: "A new one", ...Object.fromEntries(register.obligations.map(row => [row.id, row.id])) }} value={id} onChange={next => { setId(next); setApplies(""); }} />
    <form key={id} className="col" aria-label="Obligation" onSubmit={submit(form => onSave("/obligations", { id: before?.id ?? field(form, "id"), entityId: before?.entityId ?? field(form, "entity"), activity: field(form, "activity"), region: field(form, "region"), framework: field(form, "framework"), version: field(form, "version"), effectiveFrom: field(form, "from"), reference: field(form, "reference"),
      applicability: applies, rationale: decided ? field(form, "rationale") : null, nextReviewOn: decided ? field(form, "review") : null }, "The obligation is recorded."))}>
      <p className="sm">Only made-up obligations can be recorded for now. The framework starts with “synthetic-” or “fictional-”, and the reference is on a test address such as policy.example.</p>
      {!before && <><label className="col sm">Name<input name="id" {...names} /></label><label className="col sm">Company or unit<input name="entity" {...names} /></label></>}
      <label className="col sm">Activity<input name="activity" {...names} defaultValue={before?.activity} /></label><label className="col sm">Region<input name="region" {...names} defaultValue={before?.region} /></label>
      <label className="col sm">Framework<input name="framework" {...names} pattern="(synthetic|fictional)-[A-Za-z0-9_\-]+" defaultValue={before?.framework} /></label><label className="col sm">Version<input name="version" {...names} defaultValue={before?.version} /></label>
      <label className="col sm">In force from<input className="btn" type="date" name="from" required defaultValue={before?.effectiveFrom} /></label><label className="col sm">Reference (address)<input className="btn" type="url" name="reference" required defaultValue={before?.reference} /></label>
      <Choice label="Does it apply?" options={register.may.review ? register.may.write ? APPLIES : { in_scope: APPLIES.in_scope, excluded: APPLIES.excluded } : { unknown: APPLIES.unknown }} empty="Choose" value={applies} onChange={setApplies} />
      {decided && <><label className="col sm">Why<input name="rationale" {...text} defaultValue={before?.rationale ?? undefined} /></label><label className="col sm">Look at this again on<input className="btn" type="date" name="review" required defaultValue={before?.nextReviewOn ?? undefined} /></label></>}
      <button className="btn p wrap" disabled={busy}>Record the obligation</button></form></div>;
}

export function DefineControl({ register, busy, onSave, before }: Props & { before?: Control }) {
  const [problem, setProblem] = useState("");
  return <form className="col" aria-label={before ? "Change the control" : "New control"} onSubmit={submit(form => {
    const obligationIds = form.getAll("answers").map(String);
    if (!obligationIds.length) return setProblem("Choose at least one obligation.");
    setProblem("");
    return onSave("/controls", { id: before?.id ?? field(form, "id"), obligationIds, ownerId: field(form, "owner"), procedure: field(form, "procedure"), population: field(form, "population"), dueOn: field(form, "due"), requiredEvidence: list(field(form, "evidence")) }, "The control is recorded.");
  })}>
    {before && <p className="sm">A change ends the current test and exception, and opens the last case again.</p>}
    {!before && <label className="col sm">Name<input name="id" {...names} /></label>}
    <fieldset className="col sm"><legend>Answers</legend>{register.obligations.map(row => <Box key={row.id} name="answers" value={row.id} defaultChecked={before?.obligationIds.includes(row.id)} />)}</fieldset>
    <label className="col sm">What is done<input name="procedure" {...text} defaultValue={before?.procedure} /></label><label className="col sm">For what (all models, all suppliers…)<input name="population" {...text} defaultValue={before?.population} /></label>
    <label className="col sm">Evidence needed, separated by commas<input className="btn" name="evidence" required pattern="[A-Za-z0-9_\-, ]+" defaultValue={before?.requiredEvidence.join(", ")} /></label>
    <label className="col sm">Test due<input className="btn" type="date" name="due" required defaultValue={before?.dueOn} /></label><PersonChoice label="Owner" name="owner" register={register} write value={before?.ownerId ?? register.readerId} />
    {problem && <p className="sm" role="alert">{problem}</p>}<button className="btn p wrap" disabled={busy}>{before ? "Record the change" : "Record the control"}</button></form>;
}

export function ControlForms({ control, register, busy, onSave }: Props & { control: Control }) {
  const path = `/controls/${encodeURIComponent(control.id)}`, { may, readerId } = register, independent = may.review && control.ownerId !== readerId, open = register.cases.some(item => item.controlId === control.id && item.state !== "closed");
  const [result, setResult] = useState("");
  return <>
    {may.write && <details><summary className="sm b">Add evidence</summary><form className="col" aria-label="Add evidence" onSubmit={submit(form => onSave(`${path}/evidence`, { id: field(form, "id"), version: field(form, "version"), sha256: field(form, "sha256"), collectedOn: field(form, "collected"), validUntil: field(form, "until") }, "The evidence is on file."))}>
      <Choice label="Which evidence" name="id" options={Object.fromEntries(control.requiredEvidence.map(id => [id, id]))} empty="Choose" /><label className="col sm">Version<input name="version" {...names} /></label><DocumentDigest label="The document" name="sha256" />
      <label className="col sm">Collected on<input className="btn" type="date" name="collected" required /></label><label className="col sm">No longer valid from<input className="btn" type="date" name="until" required /></label><button className="btn wrap" disabled={busy}>Put it on file</button></form></details>}
    {may.write && control.evidence.length > 0 && <details><summary className="sm b">Take evidence back</summary><form className="col" aria-label="Take evidence back" onSubmit={submit(form => { const row = control.evidence[Number(field(form, "which"))]!; return onSave(`${path}/evidence-withdrawals`, { id: row.id, version: row.version, reason: field(form, "reason") }, "Taken back. A test that relied on it no longer counts."); })}>
      <Choice label="Which one" name="which" options={Object.fromEntries(control.evidence.map((row, i) => [i, `${row.id}, version ${row.version}`]))} empty="Choose" /><label className="col sm">Reason<input name="reason" {...text} /></label><button className="btn wrap" disabled={busy}>Take it back</button></form></details>}
    {may.write && <details><summary className="sm b">Change this control</summary><DefineControl key={JSON.stringify([control.dueOn, control.ownerId, control.procedure])} before={control} register={register} busy={busy} onSave={onSave} /></details>}
    {independent && !open && <details><summary className="sm b">Record a test</summary><form className="col" aria-label="Record a test" onSubmit={submit(form => onSave(`${path}/tests`, { result, sampled: Number(field(form, "sampled")), exceptions: result === "failed" ? Number(field(form, "exceptions")) : 0, case: result === "failed" ? { materiality: field(form, "materiality"), dueOn: field(form, "due") } : null }, result === "failed" ? "The test is recorded and a case is open." : "The test is recorded."))}>
      <Choice label="Result" options={{ passed: "Passed", failed: "Failed" }} empty="Choose" value={result} onChange={setResult} /><label className="col sm">How many were looked at<input className="btn" type="number" min={1} step={1} name="sampled" required /></label>
      {result === "failed" && <><label className="col sm">How many did not hold<input className="btn" type="number" min={1} step={1} name="exceptions" required /></label><Choice label="How serious is it?" name="materiality" options={{ high: "High", medium: "Medium", low: "Low" }} empty="Choose" /><label className="col sm">Has to be fixed by<input className="btn" type="date" name="due" required /></label></>}
      <button className="btn p wrap" disabled={busy}>Record the test</button></form></details>}
    {independent && <details><summary className="sm b">Approve an exception for a limited time</summary><form className="col" aria-label="Approve an exception" onSubmit={submit(form => onSave(`${path}/exceptions`, { reason: field(form, "reason"), expiresOn: field(form, "until") }, "The exception is recorded. The gap stays visible."))}>
      <label className="col sm">Reason<input name="reason" {...text} /></label><label className="col sm">Ends on<input className="btn" type="date" name="until" required /></label><button className="btn wrap" disabled={busy}>Approve the exception</button></form></details>}
  </>;
}

export function CaseCard({ item, register, now, busy, person, onSave }: Props & { item: RegisterCase; now: boolean; person: (id: string) => ReactNode }) {
  const step = now ? nextStep(item, register) : null, save = (body: object) => onSave(`/controls/${encodeURIComponent(item.controlId)}/case-steps`, { kind: step, ...body }, "The step is recorded.");
  return <article className="col sm" aria-label={item.id}><p><b>{item.controlId}: {CASE_STATE[item.state]}</b>{item.overdue && ". Overdue"}. {{ high: "High", medium: "Medium", low: "Low" }[item.materiality]} materiality, to be fixed by {item.dueOn}. Owner {person(item.ownerId)}.</p>
    {item.events.length > 0 && <ol>{item.events.map((event, i) => <li key={i} style={{ overflowWrap: "anywhere" }}>{event.on}: {STEP[event.kind] ?? event.kind}{event.result && ` and ${event.result}`}{(event.interimLimit ?? event.rationale) && `, ${event.interimLimit ?? event.rationale}`}{event.evidenceSha256 && <>, SHA-256 <code className="xs">{event.evidenceSha256.slice(0, 8)}</code></>}. By {person(event.actorId)}</li>)}</ol>}
    {step && <form className="col" aria-label={`Next step for ${item.id}`} onSubmit={submit(form => save(step === "contain" ? { interimLimit: field(form, "text") } : step === "remediate" ? { evidenceSha256: field(form, "sha256") } : step === "retest" ? { result: field(form, "result") } : { rationale: field(form, "text") }))}>
      {step === "contain" && <label className="col">What is limited until it is fixed<input name="text" {...text} /></label>}{step === "remediate" && <DocumentDigest label="What shows that it is fixed" name="sha256" />}
      {step === "retest" && <Choice label="Result of the new test" name="result" options={{ passed: "Passed", failed: "Failed" }} empty="Choose" />}{step === "close" && <label className="col">Why it can be closed<input name="text" {...text} /></label>}
      <button className="btn p wrap" disabled={busy}>{{ contain: "Record the limit", remediate: "Record the fix", retest: "Record the new test", close: "Close the case" }[step]}</button></form>}
  </article>;
}

export function ReaderForm({ register, busy, onSave }: Props) {
  const [problem, setProblem] = useState("");
  return <form className="col" aria-label="Limited reader" onSubmit={submit(form => {
    const entityIds = form.getAll("entity").map(String);
    if (!entityIds.length) return setProblem("Choose what they may see.");
    setProblem("");
    return onSave(`/readers/${field(form, "person")}`, { entityIds }, "They can read exactly this part now.");
  })}><PersonChoice label="Person" name="person" register={register} />
    <fieldset className="col sm"><legend>May see</legend>{[...new Set(register.obligations.map(row => row.entityId))].map(id => <Box key={id} name="entity" value={id} />)}</fieldset>
    {problem && <p className="sm" role="alert">{problem}</p>}<button className="btn wrap" disabled={busy}>Give this view</button></form>;
}
