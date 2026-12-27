"use client";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { addVersion, applyModel, approveVersion, decideModel, LIMITATION, PERMITTED_USE, proposeModel, readModelChange, readSetup, setupProblem, type Done, type ModelChange, type Setup, type VersionRow } from "@/lib/m8/pack-setup";
import { newRequestKey } from "@/lib/m8/venture-round-pack";
import { ClosedState } from "../run-record/run-record-view";
import { tall } from "./fields";

export const peopleHref = (project: string) => `/workspace/access/project?${new URLSearchParams({ project })}`;
export const setupHref = (project: string, change?: string) => `/venture-round-pack?${new URLSearchParams({ project, setup: "1", ...(change ? { change } : {}) })}`;
const button = { ...tall, alignSelf: "flex-start" };
const box = { textAlign: "left" as const, minWidth: 0, width: "100%", boxSizing: "border-box" as const };
const STEP: Readonly<Record<VersionRow["step"], string>> = { not_released: "Not in this release", needs_evidence: "Not added", needs_approval: "Added, waiting for approval", ready: "Ready" };

/** One step at a time: a second press while a request is open does nothing. The result takes the focus. */
export function useStep(after: () => void, problem = setupProblem) {
  const [busy, setBusy] = useState(false), [said, setSaid] = useState<{ bad: boolean; text: string } | null>(null), open = useRef(false), message = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (said) message.current?.focus(); }, [said]);
  const run = async <T,>(work: () => Promise<Done<T>>, good: string | ((value: T) => string)) => {
    if (open.current) return;
    open.current = true; setBusy(true); setSaid(null);
    const answer = await work();
    open.current = false; setBusy(false);
    setSaid(answer.ok ? { bad: false, text: typeof good === "string" ? good : good(answer.value) } : { bad: true, text: problem(answer) });
    if (answer.ok) after();
    return answer;
  };
  return { busy, run, say: (text: string) => setSaid({ bad: true, text }), note: said && <p ref={message} tabIndex={-1} className={`call sm ${said.bad ? "er" : "ok"}`} role={said.bad ? "alert" : "status"}>{said.text}</p> };
}
export type Step = ReturnType<typeof useStep>;

function Text({ label, value, set, hint, locked = false }: { label: string; value: string; set: (value: string) => void; hint?: string; locked?: boolean }) {
  const id = useId();
  return <div className="col sm" style={{ gap: 4 }}><label className="b" htmlFor={id}>{label}</label>
    <input id={id} className="btn" style={box} autoComplete="off" value={value} readOnly={locked} aria-describedby={hint ? `${id}-hint` : undefined} onChange={(event) => set(event.target.value)} />
    {hint && <p className="xs mu" id={`${id}-hint`}>{hint}</p>}</div>;
}
export const Press = ({ step, act, children, plain = false }: { step: Step; act: () => void; children: ReactNode; plain?: boolean }) =>
  <button type="button" className={`btn wrap${plain ? "" : " p"}`} style={button} aria-disabled={step.busy || undefined} onClick={act}>{children}</button>;

function Version({ project, row, after }: { project: string; row: VersionRow; after: () => void }) {
  const step = useStep(after), [file, setFile] = useState<File | null>(null), [reason, setReason] = useState(""), key = useRef<{ key: string; reason: string } | null>(null);
  const id = `version-${row.id}`;
  async function approve() {
    const wanted = key.current?.reason ?? reason;
    if (!wanted.trim()) return step.say("Enter a reason first. Nothing was sent.");
    const request = key.current ??= { key: newRequestKey(), reason: wanted };
    const answer = await step.run(() => approveVersion(project, row.id, request.reason, request.key), `${row.name} is approved for use in this project.`);
    if (answer && (answer.ok || !answer.unknown)) key.current = null;
  }
  return <li className="card col" aria-labelledby={id} data-version={row.id} data-step={row.step}>
    <h3 className="b" id={id}>{row.name}</h3>
    <p className="sm">{row.needed}. {row.version && <span className="mono">{row.version}</span>}</p>
    <p className="sm b">{STEP[row.step]}</p>
    {row.step === "needs_evidence" && <>
      <label className="col sm"><span className="b">Evidence file for {row.experiment}</span>
        <input type="file" accept="application/json,.json" className="btn" style={{ ...box, ...tall }} onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label>
      <p className="xs mu">The release&rsquo;s own check of this model, named <span className="mono">gfm-admission-{row.experiment}.json</span>. The service checks it again before it adds the version.</p>
      <Press step={step} act={() => file ? void step.run(async () => addVersion(project, row.id, new Uint8Array(await file.arrayBuffer())), `${row.name} was added. It still needs approval.`) : step.say("Choose the evidence file first. Nothing was sent.")}>{step.busy ? "Adding…" : `Add ${row.name}`}</Press></>}
    {row.step === "needs_approval" && <>
      <dl className="kvs sm"><dt>Allowed use</dt><dd>{PERMITTED_USE}</dd><dt>Limit</dt><dd>{LIMITATION}</dd></dl>
      <Text label="Reason for approving" value={reason} set={setReason} locked={step.busy || key.current !== null} hint="Stored with your name and the time." />
      <Press step={step} act={() => void approve()}>{step.busy ? "Approving…" : `Approve ${row.name}`}</Press></>}
    {step.note}
  </li>;
}

function SavedModel({ project, changeId, after }: { project: string; changeId: string | null; after: () => void }) {
  const [change, setChange] = useState<ModelChange | null>(null), [mine, setMine] = useState(false), [name, setName] = useState(""), [reason, setReason] = useState(""), [count, setCount] = useState(0);
  const [trouble, setTrouble] = useState<string | null>(null), pending = useRef<{ key: string; name: string } | null>(null);
  const step = useStep(() => { setCount((value) => value + 1); after(); });
  const id = change?.id ?? changeId;
  useEffect(() => {
    if (!id) return;
    const request = new AbortController();
    readModelChange(project, id, request.signal).then((answer) => { if (request.signal.aborted) return; if (answer.ok) { setChange(answer.value); setTrouble(null); } else setTrouble(setupProblem({ ...answer, unknown: false })); });
    return () => request.abort();
  }, [project, id, count]);

  async function propose() {
    const wanted = pending.current?.name ?? name;
    if (!wanted.trim() || wanted.trim().length > 200) return step.say("Enter a name of 1 to 200 characters. Nothing was sent.");
    const request = pending.current ??= { key: newRequestKey(), name: wanted };
    let made: ModelChange | null = null;
    const answer = await step.run(async () => { const sent = await proposeModel(project, request.name, request.key); if (sent.ok) made = sent.value; return sent; }, "The model is proposed. Another owner or administrator must approve it.");
    if (answer && (answer.ok || !answer.unknown)) pending.current = null;
    if (made) { setChange(made); setMine(true); window.history.replaceState(null, "", setupHref(project, (made as ModelChange).id)); }
  }
  const decide = (decision: "approve" | "reject") => reason.trim()
    ? void step.run(() => decideModel(id!, decision, reason), decision === "approve" ? "The model was approved and saved." : "The proposal was rejected. No model was saved.") : step.say("Enter a reason first. Nothing was sent.");

  if (trouble) return <><p className="call er sm" role="alert">{trouble}</p>{step.note}</>;
  if (id && !change) return <p role="status">Reading the proposal…</p>;
  return <>
    {(!change || change.state === "cancelled") && <>
      {change && <p className="sm">The proposal for {change.args.name} was rejected.</p>}
      <Text label="Model name" value={name} set={setName} locked={step.busy || pending.current !== null} hint="Use an invented name. Runs in this project are stored on this model." />
      <Press step={step} act={() => void propose()}>{step.busy ? "Proposing…" : "Propose the model"}</Press></>}
    {change?.state === "proposed" && <>
      <p><span className="b">{change.args.name}</span> is proposed and waiting for approval.</p>
      {mine ? <p className="sm">Send this page&rsquo;s address to another owner or administrator. They need <Link href={peopleHref(project)}>access to this project</Link> that lets them change models. You cannot approve your own proposal.</p>
        : <><Text label="Reason for your decision" value={reason} set={setReason} locked={step.busy} hint="Stored with your name and the time." />
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}><Press step={step} act={() => decide("approve")}>Approve and save the model</Press><Press step={step} plain act={() => decide("reject")}>Reject</Press></div></>}</>}
    {change?.state === "approved" && <><p>{change.args.name} is approved but not saved yet.</p><Press step={step} act={() => void step.run(() => applyModel(change.id), "The model was saved.")}>Save the model</Press></>}
    {change?.state === "applied" && <p>{change.args.name} is saved.</p>}
    {step.note}
  </>;
}

/** Everything a new project needs before the pack can calculate. Each step stays open until the owner API reports it done. */
export function PackSetup({ project, change }: { project: string; change: string | null }) {
  const [setup, setSetup] = useState<Setup | { kind: "loading" }>({ kind: "loading" }), [count, setCount] = useState(0);
  const again = useCallback(() => setCount((value) => value + 1), []);
  useEffect(() => {
    const request = new AbortController();
    readSetup(project, request.signal).then((answer) => { if (!request.signal.aborted) setSetup(answer); });
    return () => request.abort();
  }, [project, count]);
  if (setup.kind === "loading") return <p role="status" data-state="pack-setup.loading">Reading what this project has…</p>;
  if (setup.kind === "refused") return <section className="card col" data-state="pack-setup.refused"><h2 className="b">You cannot set up this project</h2><p>An owner or administrator of your organisation can. You can still open the pack.</p>
    <Link className="btn wrap" style={button} href={`/venture-round-pack?${new URLSearchParams({ project })}`}>Open the pack</Link></section>;
  if (setup.kind !== "ready") return <ClosedState state={setup} retry={() => { setSetup({ kind: "loading" }); again(); }} />;
  const needed = setup.versions.filter((row) => row.step !== "ready" && row.id !== "startup-1_0_0").length, ready = setup.models.length > 0 && needed === 0;
  return <div className="col" style={{ gap: 20, maxWidth: 760, minWidth: 0 }} data-testid="pack-setup">
    <section className="card col" aria-labelledby="setup-h"><h2 className="b" id="setup-h">Set up this project</h2>
      <dl className="kvs sm"><dt>Project</dt><dd className="any">{project}</dd></dl>
      <p role="status" data-state={ready ? "pack-setup.ready" : "pack-setup.open"}>{ready ? "This project can value a round and compare cash." : "Not ready to calculate yet. Complete the steps below."}</p>
      <p className="sm"><Link href={peopleHref(project)}>Choose who can open this project</Link></p>
      {ready && <Link className="btn p wrap" style={button} href={`/venture-round-pack?${new URLSearchParams({ project })}`}>Open the pack</Link>}</section>
    <section className="card col" aria-labelledby="model-h"><h2 className="b" id="model-h">1. Saved model</h2>
      {setup.models.length > 0 && !change && <p>This project has {setup.models.map((model) => model.name).join(", ")}.</p>}
      {(setup.models.length === 0 || change) && <SavedModel project={project} changeId={change} after={again} />}</section>
    <section className="col" aria-labelledby="versions-h"><h2 className="b" id="versions-h">2. Model versions</h2>
      <p className="sm">Adding a version does not approve it. Each one needs both steps.</p>
      <ul className="col" style={{ listStyle: "none", padding: 0, margin: 0, gap: 12 }}>{setup.versions.map((row) => <Version key={row.id} project={project} row={row} after={again} />)}</ul></section>
  </div>;
}
