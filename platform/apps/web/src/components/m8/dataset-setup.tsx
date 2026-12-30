"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { cashCall } from "@/lib/m8/authorized-cash";
import { endOfDay, endsReading, explain, KIND_LABEL, lastDay, outputWords, PURPOSE, setupResponse, stops, TERMS_STATE, usesResponse, wordsForUse, type DatasetView, type Setup, type TermsView, type Uses } from "@/lib/m8/dataset-setup";
import { listProjects, type ProjectRow } from "@/lib/m8/projects";
import { StatePanel } from "./state-panel";
import { usePost } from "./use-report-post";

type Change = (path: string, body: unknown, done: string) => Promise<boolean>;
type Entered = { permittedUses: string[]; permittedOutputs: string[]; expiresAt: string; whenItEnds: string };
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

export function DatasetSetup() {
  const [projects, setProjects] = useState<ProjectRow[] | null>(null), [projectId, setProjectId] = useState(""), [view, setView] = useState<Setup | null>(null);
  const [error, setError] = useState(""), [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  const post = usePost(), selection = useRef(0), base = `/v1/projects/${encodeURIComponent(projectId)}/dataset-setup`;

  useEffect(() => { void listProjects().then(result => { setProjects(result.ok ? result.projects : []); if (!result.ok) setError(result.error); }); }, []);
  const refuse = (code: string, status: number, reading: boolean) => { setError(code); setMessage(""); if (endsReading(status, code, reading)) setView(null); };
  async function choose(id: string) {
    const epoch = ++selection.current;
    setProjectId(id); setView(null); setError(""); setMessage("");
    if (!id) return;
    const result = await cashCall(`/v1/projects/${encodeURIComponent(id)}/dataset-setup`, setupResponse);
    if (selection.current !== epoch) return;
    if (result.ok) setView(result.data); else refuse(result.error, result.status, true);
  }
  const change: Change = async (path, body, done) => {
    const epoch = selection.current;
    setBusy(true); setError(""); setMessage("");
    const result = await post(`${base}${path}`, setupResponse, body);
    setBusy(false);
    if (selection.current !== epoch) return false;
    if (!result.ok) { refuse(result.error, result.status, false); return false; }
    setView(result.data); setMessage(done);
    return true;
  };

  return <div className="col" style={{ gap: 16, minWidth: 0 }}>
    <section className="card col" aria-label="Project">
      <label className="col sm">Project
        <select className="btn" value={projectId} disabled={!projects} onChange={event => void choose(event.target.value)}>
          <option value="">{projects === null ? "Loading…" : projects.length ? "Choose a project" : "No project available to you"}</option>
          {projects?.map(p => <option key={p.id} value={p.id}>{p.name ?? p.id}</option>)}
        </select></label>
    </section>
    <div role="alert">{error && <StatePanel title="Not done" tone="error">{explain(error)}</StatePanel>}</div>
    <p role="status" className="sm">{message}</p>
    {view && <>
      <Senders view={view} busy={busy} change={change} />
      <section className="card col" aria-labelledby="datasets"><h2 className="b" id="datasets">Datasets</h2>
        {view.datasets.length ? view.datasets.map(row => <OneDataset key={`${row.id}:${row.terms?.version}`} view={view} dataset={row} busy={busy} change={change} />) : <p className="sm mu">No datasets yet.</p>}
        {view.datasets.some(row => row.own && row.terms?.status === "in_force") && <p className="sm"><Link href="/data/uploads" prefetch={false}>Send a file for a dataset</Link></p>}</section>
      {view.may.create ? <Create key={view.projectId} view={view} busy={busy} change={change} />
        : <section className="card col" aria-labelledby="create"><h2 className="b" id="create">Create a dataset</h2><p className="sm mu">{explain(view.allowed ? "dataset_setup_sender_required" : "dataset_setup_source_withdrawn")}</p></section>}
    </>}
  </div>;
}

function Senders({ view, busy, change }: { view: Setup; busy: boolean; change: Change }) {
  const [problem, setProblem] = useState(""), name = (id: string) => view.people?.find(row => row.userId === id)?.name;
  return <section className="card col" aria-labelledby="senders"><h2 className="b" id="senders">Who may send files</h2>
    {view.senders.length ? <ul className="sm col" data-testid="senders">{view.senders.map(row => <li key={row.userId} style={{ overflowWrap: "anywhere" }}>
      {row.userId === view.readerId ? "You" : name(row.userId) ?? <code>{row.userId}</code>}{row.until && `, until the end of ${lastDay(row.until)} UTC`}{!row.effective && ", but not now: they may no longer write data in this project"}{" "}
      {view.may.manage && <button type="button" className="btn s wrap" disabled={busy} aria-label={`Stop ${row.userId === view.readerId ? "yourself" : name(row.userId) ?? row.userId} from sending files`} onClick={() => void change("/senders", { userId: row.userId, may: false }, "They can no longer send files.")}>Stop</button>}</li>)}</ul>
      : <p className="sm mu">Nobody yet. Someone has to be named here first.</p>}
    {view.may.manage && view.people ? <form className="col" onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const form = new FormData(event.currentTarget), last = text(form, "until"), until = last ? endOfDay(last) : null;
      setProblem(last && !until ? "Choose a real date, or leave it empty." : ""); if (!last || until) void change("/senders", { userId: text(form, "person"), may: true, until }, "They can send files now."); }}>
      <label className="col sm">Person<select className="btn" name="person" required defaultValue=""><option value="" disabled>Choose someone who may write data here</option>{view.people.map(row => <option key={row.userId} value={row.userId}>{row.name}{row.userId === view.readerId ? " (you)" : ""}</option>)}</select></label>
      <label className="col sm">Last day, in UTC (optional)<input className="btn" type="date" name="until" /></label>
      {problem && <p className="sm" role="alert">{problem}</p>}
      <button className="btn wrap" disabled={busy}>Let them send files</button></form>
      : <p className="sm mu">An owner or admin who manages this project decides this.</p>}</section>;
}

/** What a dataset may be used for. The form offers only what the source register allows. */
function TermsForm({ view, current, busy, label, before, onSave }: { view: Setup; current: TermsView | null; busy: boolean; label: string; before?: (form: FormData) => object; onSave: (terms: Entered, more: object) => Promise<boolean> }) {
  const [problem, setProblem] = useState(""), allowed = view.allowed ?? { permittedUses: [], permittedOutputs: [] };
  const list = (name: "permittedUses" | "permittedOutputs", legend: string, words: (value: string) => string) => <fieldset className="col sm"><legend className="b">{legend}</legend>{allowed[name].map(value => <label key={value} className="row">
    <input type="checkbox" name={name} value={value} defaultChecked={current ? current[name].includes(value) : value === "derived_artifact"} /> {words(value)}</label>)}</fieldset>;
  return <form className="col" onSubmit={event => { event.preventDefault(); const element = event.currentTarget, form = new FormData(element), permittedUses = form.getAll("permittedUses").map(String), permittedOutputs = form.getAll("permittedOutputs").map(String), expiresAt = endOfDay(text(form, "last"));
    setProblem(!permittedUses.length || !permittedOutputs.length ? "Choose at least one use and one kind of result." : !expiresAt ? "Choose the last day." : "");
    if (permittedUses.length && permittedOutputs.length && expiresAt) void onSave({ permittedUses, permittedOutputs, expiresAt, whenItEnds: text(form, "end") }, before?.(form) ?? {}).then(done => { if (done) element.reset(); }); }}>
    {before && <><label className="col sm">Name<input className="btn" name="name" required maxLength={120} /></label>
      <label className="col sm">What the files hold<select className="btn" name="kind">{Object.entries(KIND_LABEL).map(([value, words]) => <option key={value} value={value}>{words}</option>)}</select></label></>}
    {list("permittedUses", "It may be used to", wordsForUse)}{list("permittedOutputs", "What may come out of it", outputWords)}
    <p className="sm mu">Results made from it can be used inside the project. They cannot be passed on to anyone else.</p>
    <label className="col sm">Last day it may be used, in UTC<input className="btn" type="date" name="last" required defaultValue={current && current.status === "in_force" ? lastDay(current.expiresAt) : ""} /></label>
    <label className="col sm">After that, results are withheld and<select className="btn" name="end" defaultValue={current?.whenItEnds ?? "quarantine"}><option value="quarantine">set aside</option><option value="require_review">listed for someone to review</option></select></label>
    {problem && <p className="sm" role="alert">{problem}</p>}
    <button className="btn p wrap" disabled={busy}>{label}</button></form>;
}

function Create({ view, busy, change }: { view: Setup; busy: boolean; change: Change }) {
  return <section className="card col" aria-labelledby="create"><h2 className="b" id="create">Create a dataset</h2>
    <p className="sm mu">Use synthetic data only.</p>
    <TermsForm view={view} current={null} busy={busy} label="Create dataset" before={form => ({ name: text(form, "name"), kind: text(form, "kind") })} onSave={(terms, more) => change("/datasets", { ...more, terms }, "The dataset is ready for its first file.")} /></section>;
}

/** What may be done with one accepted file now. The service answers with the decisions that a calculation, a report copy and a funder's file ask for. */
function FileUses({ projectId, dataset }: { projectId: string; dataset: DatasetView }) {
  const [answer, setAnswer] = useState<Uses | null>(null), [error, setError] = useState(""), [file, setFile] = useState(""), [busy, setBusy] = useState(false);
  async function ask() {
    setBusy(true); setError("");
    const result = await cashCall(`/v1/projects/${encodeURIComponent(projectId)}/dataset-setup/datasets/${encodeURIComponent(dataset.id)}/uses`, usesResponse);
    setAnswer(result.ok ? result.data : null); if (!result.ok) setError(result.error);
    setBusy(false);
  }
  const shown = answer?.files.find(row => row.snapshotId === file) ?? answer?.files[0];
  return <details onToggle={event => { if (event.currentTarget.open) void ask(); }}><summary className="sm b">What may be done with a file of {dataset.name}</summary>
    <div role="alert">{error && <p className="sm b">{explain(error)}</p>}</div>
    {answer && shown && <div className="col" style={{ minWidth: 0 }}>
      {answer.files.length > 1 && <label className="col sm">File<select className="btn" value={shown.snapshotId} onChange={event => setFile(event.target.value)}>{answer.files.map(row => <option key={row.snapshotId} value={row.snapshotId}>Accepted {row.acceptedAt.slice(0, 16).replace("T", " ")} UTC, {row.snapshotSha256.slice(0, 8)}</option>)}</select></label>}
      {answer.more && <p className="sm">Only the newest 50 files are listed.</p>}
      <dl className="kvs sm" aria-label={`What may be done with a file of ${dataset.name}`}>{shown.uses.map(use => <div key={use.purpose} style={{ display: "contents" }}><dt>{PURPOSE[use.purpose]}</dt>
        <dd>{use.allowed ? <><b>Allowed</b> until the end of {lastDay(answer.terms!.expiresAt)} UTC</> : <><b>Not allowed.</b> {stops(use.reasons)}</>}</dd></div>)}</dl>
      <p className="sm mu">Decided {answer.decidedAt.slice(0, 16).replace("T", " ")} UTC{answer.terms && <> under version {answer.terms.version} of the terms</>}. {answer.askedOf === "sender" ? "Someone who may send files can change the terms." : "An operator sets the terms."} This is about the data only: a model, a review or your role can still stop you. It is not legal advice.</p>
      <button type="button" className="btn s wrap" disabled={busy} onClick={() => void ask()}>Check {dataset.name} again</button></div>}
  </details>;
}

function OneDataset({ view, dataset, busy, change }: { view: Setup; dataset: DatasetView; busy: boolean; change: Change }) {
  const { terms } = dataset, path = `/datasets/${dataset.id}/terms`, mayEnd = dataset.own && terms?.status !== "ended" && (dataset.mayChange || view.may.manage);
  return <article className="col" aria-label={dataset.name} data-testid="dataset" style={{ borderTop: "1px solid var(--ln)", paddingTop: 12 }}>
    <p className="sm" style={{ overflowWrap: "anywhere" }}><b>{dataset.name}</b>{dataset.kind && `. ${KIND_LABEL[dataset.kind]}`}. {dataset.files === 1 ? "1 accepted file." : `${dataset.files} accepted files.`}</p>
    {terms ? <dl className="kvs sm"><dt>Permission</dt><dd>{TERMS_STATE[terms.status]}, version {terms.version}, until the end of {lastDay(terms.expiresAt)} UTC</dd>
      <dt>It may be used to</dt><dd>{terms.permittedUses.map(wordsForUse).join(", ")}</dd><dt>What may come out</dt><dd>{terms.permittedOutputs.map(outputWords).join(", ")}</dd></dl> : <p className="sm mu">It has no terms, so nothing can use it.</p>}
    {!dataset.own && <p className="sm mu">{explain("dataset_setup_other_provider")}</p>}
    {dataset.files > 0 && <FileUses projectId={view.projectId} dataset={dataset} />}
    {dataset.mayChange && terms && <details><summary className="sm b">Change the terms of {dataset.name}</summary>
      <p className="sm">Every result made under the current terms is withheld, and so are the reports made from it. Calculate again under the new terms.</p>
      <TermsForm view={view} current={terms} busy={busy} label="Record new terms" onSave={next => change(path, { afterVersion: terms.version, terms: next }, "The new terms are in force.")} /></details>}
    {mayEnd && terms && <details><summary className="sm b">End the permission for {dataset.name}</summary>
      <p className="sm">This takes effect at once. Nobody can send or use its files, and the results made from them are withheld. New terms do not bring those results back.</p>
      <button type="button" className="btn wrap" disabled={busy} onClick={() => void change(path, { afterVersion: terms.version, terms: null }, "The permission has ended.")}>End it for {dataset.name}</button></details>}
  </article>;
}
