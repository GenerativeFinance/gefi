"use client";
// Who can open one project (#1276, #1294). Every name and permission comes from the owner API; the page decides nothing itself.
import Link from "next/link";
import { useCallback, useEffect, useId, useState } from "react";
import { canGive, endOfDay, giveAccess, LEVELS, levelOf, peopleProblem, permissionsFor, readPeople, removeAccess, SAME, type LevelId, type People, type Person } from "@/lib/m8/project-people";
import { ClosedState } from "./run-record/run-record-view";
import { Press, setupHref, useStep } from "./venture-round-pack/pack-setup";

const tall = { minHeight: 44 }, control = { ...tall, alignSelf: "flex-start" as const };
const day = (iso: string) => `${new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}, ${iso.slice(11, 16)} UTC`;
const CHOICES = [...LEVELS, SAME];

/** What the person can do now, in words. The exact permissions stay one step away. */
function Now({ person, mine }: { person: Person; mine: readonly string[] }) {
  const { grant, standing } = person;
  if (!grant || standing === "none") return <p className="sm b">No access</p>;
  if (standing === "removed") return <p className="sm b">Access removed on {day(grant.revokedAt!)}</p>;
  const level = levelOf(grant, mine), label = CHOICES.find((choice) => choice.id === level)?.label ?? "Other";
  return <><p className="sm"><span className="b">{standing === "ended" ? `Access ended on ${day(grant.expiresAt!)}` : person.you && level === "same" ? "Everything you hold here" : label}</span>{standing === "current" && (grant.expiresAt ? ` · until ${day(grant.expiresAt)}` : " · no end date")}</p>
    <details className="sm"><summary style={{ padding: "12px 0" }}>Exact permissions</summary><p className="mono any">{[...grant.permissions].sort().join(", ")}</p></details></>;
}

function PersonCard({ project, person, mine, after }: { project: string; person: Person; mine: readonly string[]; after: () => void }) {
  const step = useStep(after, peopleProblem), id = useId();
  const [open, setOpen] = useState<"change" | "remove" | null>(null), [level, setLevel] = useState<LevelId | null>(null), [until, setUntil] = useState("");
  const current = person.standing === "current", name = person.displayName;
  async function save() {
    if (!level) return step.say("Choose what this person can do. Nothing was sent.");
    const end = endOfDay(until, new Date());
    if (end === undefined) return step.say("Choose a last day that is still to come, or leave it empty. Nothing was sent.");
    const answer = await step.run(() => giveAccess(project, person, permissionsFor(level, mine), end), current ? `${name}'s access was changed.` : `${name} can now open this project.`);
    if (answer?.ok) setOpen(null);
  }
  async function remove() {
    const answer = await step.run(() => removeAccess(project, person), `${name} can no longer open this project.`);
    if (answer?.ok) setOpen(null);
  }
  const start = () => { setLevel(current && person.grant ? levelOf(person.grant, mine) : null); setUntil(current && person.grant?.expiresAt ? person.grant.expiresAt.slice(0, 10) : ""); setOpen("change"); };
  return <li className="card col" aria-labelledby={id} data-person={person.userId} data-standing={person.standing}>
    <h3 className="b any" id={id}>{name}{person.you && " (you)"}</h3>
    <p className="sm any"><span className="mu">{person.email}</span> · {person.role} in your organisation{person.disabled && " · account disabled"}</p>
    <Now person={person} mine={mine} />
    {current && ["owner", "admin"].includes(person.role) && <p className="xs mu">{person.you ? "You can also change who opens this project, because of your role." : "Can also change who opens this project, because of their role."}</p>}
    {open === null && <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
      {!person.disabled && <button type="button" className="btn wrap" style={control} onClick={start}>{current ? "Change access" : "Give access"}<span className="sr-only"> for {name}</span></button>}
      {current && <button type="button" className="btn wrap" style={control} onClick={() => setOpen("remove")}>Remove access<span className="sr-only"> for {name}</span></button>}</div>}
    {open === "change" && <form className="col" noValidate onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <fieldset className="col" style={{ border: 0, padding: 0, margin: 0, gap: 4, minWidth: 0 }}><legend className="b sm">What {name} can do</legend>
        {CHOICES.map((choice, index) => { const allowed = canGive(choice.id, mine); return <label key={choice.id} className="row sm" style={{ ...tall, flexWrap: "nowrap", gap: 10, alignItems: "flex-start", paddingTop: 8 }}>
          <input type="radio" name={`${id}-level`} value={choice.id} autoFocus={index === 0} disabled={!allowed} checked={level === choice.id} onChange={() => setLevel(choice.id)} style={{ width: 20, height: 20, flex: "none" }} />
          <span><span className="b">{choice.label}</span><br />{choice.does}{!allowed && " You do not hold all of this yourself."}</span></label>; })}</fieldset>
      <label className="col sm"><span className="b">Last day (optional)</span>
        <input type="date" className="btn" style={control} value={until} aria-describedby={`${id}-day`} onChange={(event) => setUntil(event.target.value)} /></label>
      <p className="xs mu" id={`${id}-day`}>Access ends at 23:59 UTC on that day. Leave it empty for no end date.</p>
      {current && <p className="sm">Saving replaces the access {name} has now.</p>}
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}><Press step={step} act={() => void save()}>{step.busy ? "Saving…" : "Save access"}</Press><button type="button" className="btn wrap" style={control} onClick={() => setOpen(null)}>Cancel</button></div></form>}
    {open === "remove" && <div className="col"><p className="sm">{person.you ? "You will no longer be able to open this project or give yourself access again." : `${name} will no longer be able to open this project. Their stored results and decisions stay.`}</p>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}><Press step={step} act={() => void remove()}>{step.busy ? "Removing…" : `Remove ${person.you ? "my" : `${name}'s`} access`}</Press><button type="button" autoFocus className="btn wrap" style={control} onClick={() => setOpen(null)}>Keep access</button></div></div>}
    {step.note}
  </li>;
}

export function ProjectPeople({ project }: { project: string | null }) {
  const [people, setPeople] = useState<People | { kind: "loading" }>(project ? { kind: "loading" } : { kind: "invalid_link" }), [count, setCount] = useState(0), [reloads, setReloads] = useState(0);
  const again = useCallback(() => setCount((value) => value + 1), []);
  useEffect(() => {
    if (!project) return;
    const request = new AbortController();
    readPeople(project, request.signal).then((answer) => { if (!request.signal.aborted) setPeople(answer); });
    return () => request.abort();
  }, [project, count]);
  if (people.kind === "loading") return <p role="status" data-state="project-people.loading">Reading who can open this project…</p>;
  if (people.kind === "refused") return <section className="card col" data-state="project-people.refused"><h2 className="b">You cannot see who has access</h2><p>Owners and administrators of your organisation manage access. Your own access is unchanged.</p></section>;
  if (people.kind !== "ready") return <ClosedState state={people} retry={() => { setPeople({ kind: "loading" }); again(); }} />;
  return <div className="col" style={{ gap: 16, maxWidth: 760, minWidth: 0 }} data-state="project-people.ready">
    <dl className="kvs sm"><dt>Project</dt><dd className="any">{people.name && <><span className="b">{people.name}</span><br /></>}<span className={people.name ? "xs mu" : undefined}>{project}</span></dd></dl>
    <p className="sm">Everyone in your organisation is listed. Only people with access can open this project. Each change is recorded with your name and the time.</p>
    <div className="row" style={{ gap: 8, flexWrap: "wrap" }}><button type="button" className="btn wrap" style={control} onClick={() => { setReloads((value) => value + 1); again(); }}>Reload</button><Link className="btn wrap" style={control} href={setupHref(project!)}>Set up this project</Link><Link className="btn wrap" style={control} href="/workspace/access/people">Invite people to your organisation</Link></div>
    {/* Reload also closes open forms and old messages, which describe what was there before. */}
    <ul className="col" aria-label="People" style={{ listStyle: "none", padding: 0, margin: 0, gap: 12 }}>{people.people.map((person) => <PersonCard key={`${person.userId}-${reloads}`} project={project!} person={person} mine={people.mine} after={again} />)}</ul>
  </div>;
}
