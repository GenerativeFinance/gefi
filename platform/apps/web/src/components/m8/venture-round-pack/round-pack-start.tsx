"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { newRequestKey } from "@/lib/m8/venture-round-pack";
import { createProject, listProjects, projectNameProblem, type Created, type ProjectRow } from "@/lib/m8/projects";
import { peopleHref, setupHref } from "./pack-setup";
import { ClosedState } from "../run-record/run-record-view";

const open = (id: string) => `/venture-round-pack?${new URLSearchParams({ project: id })}`;
type Listing = { kind: "loading" } | { kind: "ready"; projects: ProjectRow[] } | { kind: "closed"; status: number; code: string };
const TROUBLE: Readonly<Record<Exclude<Created["kind"], "created">, string>> = {
  refused: "You cannot create a project here. An owner or administrator of your organisation can.",
  conflict: "This request was already used for another name. Press Create project again to start a new one.",
  unknown: "No answer came back, so the project may already exist. Press Create project again: the same request is repeated and makes no second project.",
  signed_out: "Your session has ended. Sign in again. No project was created.",
  failed: "The service did not accept this name. No project was created.",
};

/** The pack without a project: open one, or create one. Nothing is chosen for the reader. */
export function RoundPackStart() {
  const [listing, setListing] = useState<Listing>({ kind: "loading" }), [count, setCount] = useState(0);
  // On arrival the start page keeps focus where it is, so the skip link stays the first stop. After "Try again" the answer takes it.
  const [asked, setAsked] = useState(false);
  const [name, setName] = useState(""), [problem, setProblem] = useState<string | null>(null), [busy, setBusy] = useState(false), [made, setMade] = useState<ProjectRow | null>(null);
  const pending = useRef<{ key: string; name: string } | null>(null), field = useRef<HTMLInputElement>(null), done = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const request = new AbortController();
    listProjects(request.signal).then((answer) => { if (!request.signal.aborted) setListing(answer.ok ? { kind: "ready", projects: answer.projects } : { kind: "closed", status: answer.status, code: answer.error }); });
    return () => request.abort();
  }, [count]);
  useEffect(() => { if (made) done.current?.focus(); }, [made]);

  async function submit() {
    // While a request has no answer, its name is locked, so a repeat is the same request.
    const wanted = pending.current?.name ?? name, wrong = projectNameProblem(wanted);
    if (busy) return;
    if (wrong) { setProblem(wrong); field.current?.focus(); return; }
    pending.current ??= { key: newRequestKey(), name: wanted };
    setBusy(true); setProblem(null);
    const answer = await createProject(pending.current.name, pending.current.key);
    setBusy(false);
    if (answer.kind !== "unknown") pending.current = null;
    if (answer.kind === "created") { setMade(answer.project); setName(""); setCount((value) => value + 1); } else setProblem(TROUBLE[answer.kind]);
  }

  if (listing.kind === "closed" && listing.status !== 403) return <ClosedState state={{ kind: "unavailable", status: listing.status, code: listing.code }} quiet={!asked} retry={() => { setAsked(true); setListing({ kind: "loading" }); setCount((value) => value + 1); }} />;
  const locked = pending.current !== null;
  return <div className="col" style={{ gap: 20, maxWidth: 760, minWidth: 0 }}>
    {made && <section className="call ok col" aria-labelledby="made" data-state="pack-start.created"><h2 className="b" id="made" tabIndex={-1} ref={done}>Project created: {made.name}</h2>
      <p className="sm">It is empty. Before it can calculate, it needs a saved model and approved model versions.</p>
      <Link className="btn wrap" style={{ alignSelf: "flex-start", minHeight: 44 }} href={setupHref(made.id)}>Set up {made.name}</Link>
      <p className="sm">Only you can open it now. <Link href={peopleHref(made.id)}>Give other people access</Link>.</p></section>}
    <section className="card col" aria-labelledby="open-project"><h2 className="b" id="open-project">Open a project</h2>
      {listing.kind === "loading" ? <p role="status" data-state="pack-start.loading">Reading your projects…</p>
        : listing.kind === "closed" ? <p data-state="pack-start.nolist">Your role cannot list projects. Open the pack from the link you were sent.</p>
        : listing.projects.length === 0 ? <p data-state="pack-start.empty">You have no project yet.</p>
        : <ul style={{ paddingLeft: 20, display: "grid", gap: 10 }}>{listing.projects.map((project) => <li key={project.id} className="any"><Link href={open(project.id)}>{project.name ?? project.id}</Link>{project.name && <span className="xs mu"> · {project.id}</span>}</li>)}</ul>}
    </section>
    <section className="card col" aria-labelledby="new-project"><h2 className="b" id="new-project">Create a project</h2>
      <form className="col" noValidate onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <label className="col sm"><span className="b">Project name</span>
          <input ref={field} className="btn" style={{ textAlign: "left", minWidth: 0, width: "100%", boxSizing: "border-box" }} autoComplete="off" value={name} readOnly={locked || busy} aria-invalid={problem ? true : undefined} aria-describedby="project-name-help" onChange={(event) => { setName(event.target.value); setProblem(null); }} /></label>
        <p className="xs mu" id="project-name-help">Use an invented name. Do not enter a real company&rsquo;s name.</p>
        {problem && <p className="call er sm" role="alert">{problem}</p>}
        <button type="submit" className="btn p wrap" style={{ alignSelf: "flex-start", minHeight: 44 }} aria-disabled={busy || undefined}>{busy ? "Creating…" : "Create project"}</button>
      </form>
    </section>
  </div>;
}
