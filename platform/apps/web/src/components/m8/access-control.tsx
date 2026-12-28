"use client";

import { Suspense, useCallback, useEffect, useState, type FormEvent } from "react";
import { canonical } from "@gefi/schemas/domain/common";
import { cashCall, sha256Hex } from "@/lib/m8/authorized-cash";
import { changeLabel, ELEVATION_STATUS, elevationResponse, elevationsResponse, endings, endsAccessPage, explainAccess, findingLabel, membersResponse, permissionLabel, PERMISSIONS, receiptResponse, receiptsResponse, reviewResponse, roleLabel, ROLES, trialResponse,
  type AccessChange, type AccessReview, type Elevation, type Member, type Plan, type Receipt, type Trial } from "@/lib/m8/access-control";
import { listProjects, type ProjectRow } from "@/lib/m8/projects";
import { ServiceProblem } from "./service-problem";
import { StatePanel } from "./state-panel";
import { usePost } from "./use-report-post";

const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const submit = (work: (form: FormData) => Promise<void> | void) => (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void work(new FormData(event.currentTarget)); };
const at = (value: string) => new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
type Names = { person: (id: string) => string; project: (id: string) => string };
type Loaded = { members: Member[]; projects: ProjectRow[]; receipts: Receipt[]; elevations: Elevation[]; me: string | null };
type Run = (work: () => Promise<{ status: number; error: string } | string>) => Promise<void>;

/** #1517: every change here is decided and recorded by the service. The page shows what it answered. */
export function AccessControl() {
  const [loaded, setLoaded] = useState<Loaded | null>(null), [error, setError] = useState(""), [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  const read = useCallback(async () => {
    const [members, receipts, elevations, listed, own] = await Promise.all([cashCall("/v1/members", membersResponse), cashCall("/v1/access-changes", receiptsResponse), cashCall("/v1/access-elevations", elevationsResponse), listProjects(),
      fetch("/api/workspace/access", { cache: "no-store" }).then(answer => answer.ok ? answer.json() as Promise<{ userId?: unknown }> : null).catch(() => null)]);
    for (const part of [members, receipts, elevations]) if (!part.ok) { setLoaded(null); setError(part.error); return; }
    if (members.ok && receipts.ok && elevations.ok) setLoaded({ members: members.data.items, receipts: receipts.data.items, elevations: elevations.data.items, projects: listed.ok ? listed.projects : [], me: typeof own?.userId === "string" ? own.userId : null });
  }, []);
  useEffect(() => { void read(); }, [read]);
  /** Do one thing, say what came of it, and read the current state again. */
  const run: Run = async work => {
    setBusy(true); setError(""); setMessage("");
    const answer = await work();
    if (typeof answer === "string") { setMessage(answer); if (answer) await read(); }
    else { setError(answer.error); if (endsAccessPage(answer.status, answer.error)) setLoaded(null); }
    setBusy(false);
  };
  const names: Names = { person: id => { const found = loaded?.members.find(row => row.userId === id); return found ? found.displayName || found.email : `former member ${id.slice(0, 8)}`; }, project: id => loaded?.projects.find(row => row.id === id)?.name ?? id };
  return <div className="col" style={{ gap: 16, minWidth: 0 }}>
    <div role="alert">{error && <Suspense fallback={null}><ServiceProblem code={error} explain={explainAccess} onRetry={loaded ? undefined : () => { setError(""); void read(); }} /></Suspense>}</div>
    <p role="status" className="sm">{message || (loaded || error ? "" : "Reading who has access…")}</p>
    {loaded && <>
      <ChangeAccess loaded={loaded} names={names} busy={busy} run={run} />
      <TemporaryAccess loaded={loaded} names={names} busy={busy} run={run} />
      <PeriodicReview names={names} busy={busy} run={run} />
    </>}
  </div>;
}

function PlanView({ plan, names }: { plan: Plan; names: Names }) {
  const ends = endings(plan, names.project);
  return <>
    <dl className="kvs sm"><dt>Role now</dt><dd>{roleLabel(plan.role.before)}</dd><dt>Role after</dt><dd>{roleLabel(plan.role.after)}</dd></dl>
    {plan.projectsWithoutAdministrator.length > 0 && <StatePanel title="Projects left without anyone to manage them" tone="warning" headingLevel={3}>{plan.projectsWithoutAdministrator.map(names.project).join(", ")}</StatePanel>}
    {ends.length === 0 && <p className="sm">Nothing this person can use now ends.</p>}
    {ends.map(group => <div key={group.title}><h3 className="b sm">{group.title}</h3><ul className="sm" aria-label={group.title}>{group.rows.map(row => <li key={row.key} style={{ overflowWrap: "anywhere" }}>{row.text}{row.id && <> <code className="xs">{row.id}</code></>}</li>)}</ul></div>)}
  </>;
}

function ChangeAccess({ loaded, names, busy, run }: { loaded: Loaded; names: Names; busy: boolean; run: Run }) {
  const [kind, setKind] = useState<AccessChange["kind"]>("role"), [trial, setTrial] = useState<Trial | null>(null), post = usePost();
  const look = submit(form => {
    const userId = field(form, "person"), change = kind === "role" ? { kind, userId, role: field(form, "role") } : kind === "removal" ? { kind, userId } : { kind, userId, projectId: field(form, "project") };
    setTrial(null);
    return run(async () => {
      const result = await post("/v1/access-changes/trials", trialResponse, change);
      if (!result.ok) return result;
      setTrial(result.data);
      return "";
    });
  });
  const confirm = (shown: Trial) => run(async () => {
    const result = await post("/v1/access-changes", receiptResponse, { change: shown.plan.change, planSha256: shown.planSha256 });
    // Without an answer the change may have been made. The same press then finds it again.
    if (result.ok || (result.status >= 400 && result.status < 500)) setTrial(null);
    return result.ok ? `Done, and recorded. ${result.data.sessionsEnded ? `${result.data.sessionsEnded} open ${result.data.sessionsEnded === 1 ? "session was" : "sessions were"} ended.` : ""}` : result;
  });
  return <section className="card col" aria-labelledby="change-access" style={{ minWidth: 0 }}>
    <h2 className="b" id="change-access">Change someone&apos;s access</h2>
    <p className="sm">First look at what the change ends. Nothing changes until you confirm exactly that.</p>
    <form className="col" onSubmit={look} onChange={() => setTrial(null)}>
      <label className="col sm">Person<select className="btn" name="person" required defaultValue=""><option value="" disabled>Choose a person</option>{loaded.members.map(row => <option key={row.userId} value={row.userId}>{row.displayName || row.email} · {roleLabel(row.role)}{row.disabled ? " · account off" : ""}</option>)}</select></label>
      <label className="col sm">Change<select className="btn" value={kind} onChange={event => setKind(event.target.value as AccessChange["kind"])}><option value="role">Give another role</option><option value="grant_revocation">End access to one project</option><option value="removal">Remove from the organization</option></select></label>
      {kind === "role" && <label className="col sm">New role<select className="btn" name="role" required defaultValue=""><option value="" disabled>Choose a role</option>{ROLES.map(row => <option key={row} value={row}>{roleLabel(row)}</option>)}</select></label>}
      {kind === "grant_revocation" && <label className="col sm">Project you manage<select className="btn" name="project" required defaultValue=""><option value="" disabled>Choose a project</option>{loaded.projects.map(row => <option key={row.id} value={row.id}>{row.name ?? row.id}</option>)}</select></label>}
      <button className="btn p wrap" disabled={busy}>Show what this ends</button>
    </form>
    {trial && <div className="col" role="group" aria-label="What this change ends" style={{ minWidth: 0 }}>
      <h3 className="b">If you confirm, for {names.person(trial.plan.change.userId)}: {changeLabel(trial.plan, names.project)}</h3>
      <PlanView plan={trial.plan} names={names} />
      {trial.sessionsEnded > 0 && <p className="sm">Open sessions that end: {trial.sessionsEnded}</p>}
      <p className="sm mu">What this person already did stays in the records under their name.</p>
      <button type="button" className="btn p wrap" disabled={busy} onClick={() => void confirm(trial)}>Make this change now</button>
    </div>}
    <h3 className="b sm">Recorded changes</h3>
    {loaded.receipts.length === 0 ? <p className="sm mu">None yet.</p> : <ul className="sm col" aria-label="Recorded changes">{[...loaded.receipts].reverse().map(row => <li key={row.receiptId}><details>
      <summary>{names.person(row.plan.change.userId)}: {changeLabel(row.plan, names.project)} · {at(row.at)}</summary>
      <p className="sm">Made by {names.person(row.by)}. Sessions ended: {row.sessionsEnded}.</p><PlanView plan={row.plan} names={names} />
      <p className="xs mu" style={{ overflowWrap: "anywhere" }}>Receipt <code>{row.receiptId}</code> · SHA-256 <code>{row.planSha256}</code></p></details></li>)}</ul>}
  </section>;
}

function TemporaryAccess({ loaded, names, busy, run }: { loaded: Loaded; names: Names; busy: boolean; run: Run }) {
  const post = usePost(), [problem, setProblem] = useState("");
  const ask = submit(form => {
    const permissions = form.getAll("permission").map(String);
    if (!permissions.length) return setProblem("Choose at least one thing you need to do.");
    setProblem("");
    return run(async () => { const result = await post("/v1/access-elevations", elevationResponse, { projectId: field(form, "project"), permissions, hours: Number(field(form, "hours")), reason: field(form, "reason") }); return result.ok ? "Asked. Another owner or administrator has to decide within 24 hours." : result; });
  });
  const decide = (row: Elevation) => submit(form => run(async () => { const decision = field(form, "decision"), result = await post(`/v1/access-elevations/${row.id}/decisions`, elevationResponse, { decision, note: field(form, "note") }); return result.ok ? result.data.expiresAt ? `Approved until ${at(result.data.expiresAt)}.` : "Declined." : result; }));
  const end = (row: Elevation) => run(async () => { const result = await post(`/v1/access-elevations/${row.id}/end`, elevationResponse); return result.ok ? "Ended. The access is closed now." : result; });
  return <section className="card col" aria-labelledby="temporary-access" style={{ minWidth: 0 }}>
    <h2 className="b" id="temporary-access">Temporary access to a project</h2>
    <p className="sm">For an owner or administrator without access to a project. A second person has to agree, and the access ends by itself within 24 hours.</p>
    {loaded.elevations.length === 0 ? <p className="sm mu">Nobody has asked.</p> : <ul className="sm col" aria-label="Requests for temporary access" style={{ gap: 12 }}>{[...loaded.elevations].reverse().map(row => <li key={row.id} className="col">
      <p><b>{names.project(row.projectId)}</b> for {names.person(row.requestedBy)}: {ELEVATION_STATUS[row.status]}{row.status === "active" && row.expiresAt ? `, until ${at(row.expiresAt)}` : ""}</p>
      <p style={{ overflowWrap: "anywhere" }}>{row.hours} {row.hours === 1 ? "hour" : "hours"} · {row.permissions.map(permissionLabel).join(", ")}<br />Reason: {row.reason}</p>
      {row.decision && <p style={{ overflowWrap: "anywhere" }}>{row.decision.approved ? "Approved" : "Declined"} by {names.person(row.decision.by)}, {at(row.decision.at)}: {row.decision.note}</p>}
      {row.ended && <p>Ended by {names.person(row.ended.by)}, {at(row.ended.at)}</p>}
      {row.status === "waiting" && (row.requestedBy === loaded.me ? <p className="mu">You asked for this, so someone else has to decide.</p> : <form className="col" aria-label={`Decide for ${names.person(row.requestedBy)}`} onSubmit={decide(row)}>
        <label className="col">Decision<select className="btn" name="decision" required defaultValue=""><option value="" disabled>Choose</option><option value="approve">Approve</option><option value="decline">Decline</option></select></label>
        <label className="col">Why (10 characters or more)<input className="btn" name="note" required minLength={10} maxLength={500} /></label><button className="btn p wrap" disabled={busy}>Record decision</button></form>)}
      {row.status === "active" && <button type="button" className="btn wrap" disabled={busy} onClick={() => void end(row)}>End this access now</button>}
    </li>)}</ul>}
    <details><summary className="sm b">Ask for temporary access</summary><form className="col" onSubmit={ask}>
      <label className="col sm">Project identifier<input className="btn" name="project" required maxLength={128} pattern="[A-Za-z0-9_\-]+" /></label>
      <fieldset className="col sm"><legend className="b">What you need to do</legend>{PERMISSIONS.map(row => <label key={row} className="row"><input type="checkbox" name="permission" value={row} defaultChecked={["runs:read", "evidence:read", "models:read"].includes(row)} /> {permissionLabel(row)}</label>)}</fieldset>
      <label className="col sm">Hours<input className="btn" type="number" name="hours" min={1} max={24} defaultValue={2} required /></label>
      <label className="col sm">Reason (10 characters or more)<input className="btn" name="reason" required minLength={10} maxLength={500} /></label>
      {problem && <p className="sm" role="alert">{problem}</p>}
      <button className="btn p wrap" disabled={busy}>Ask a second person</button></form></details>
  </section>;
}

function PeriodicReview({ names, busy, run }: { names: Names; busy: boolean; run: Run }) {
  const post = usePost(), [review, setReview] = useState<AccessReview | null>(null);
  const start = submit(form => { setReview(null); return run(async () => {
    const result = await post("/v1/access-reviews", reviewResponse, { dormantAfterDays: Number(field(form, "dormant")), expiringWithinDays: Number(field(form, "expiring")) });
    if (!result.ok) return result;
    if (await sha256Hex(new TextEncoder().encode(canonical(result.data.review)).buffer) !== result.data.sha256) return { status: 502, error: "unexpected_response_shape" };
    setReview(result.data);
    return "Recorded, with the date and your name.";
  }); });
  /** The file holds exactly the bytes behind the recorded digest. It names people by identifier only. */
  function save({ review: content, shown }: AccessReview) {
    const link = document.createElement("a"), address = URL.createObjectURL(new Blob([canonical(content)], { type: "application/json" }));
    link.href = address; link.download = `access-review-${shown.generatedAt.slice(0, 10)}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(address), 1000);
  }
  const project = (id: string) => review?.shown.projects.find(row => row.projectId === id)?.name ?? names.project(id);
  const people = review?.shown.people.map(row => ({ row, findings: [...row.findings.map(findingLabel), ...row.grants.flatMap(grant => grant.findings.map(code => `${project(grant.projectId)}: ${findingLabel(code)}`))] })).filter(row => row.findings.length) ?? [];
  const projects = review?.shown.projects.filter(row => row.findings.length) ?? [];
  return <section className="card col" aria-labelledby="access-review" style={{ minWidth: 0 }}>
    <h2 className="b" id="access-review">Review who has access</h2>
    <form className="col" onSubmit={start}>
      <label className="col sm">Report people without activity for this many days<input className="btn" type="number" name="dormant" min={1} max={366} defaultValue={90} required /></label>
      <label className="col sm">Report access that ends within this many days<input className="btn" type="number" name="expiring" min={1} max={366} defaultValue={30} required /></label>
      <button className="btn wrap" disabled={busy}>Review and record it</button></form>
    {review && <div className="col" role="group" aria-label="Result of the review" style={{ minWidth: 0 }}>
      <p className="sm">{review.shown.people.length} people and {review.shown.projects.length} projects were checked.</p>
      {people.length > 0 && <><h3 className="b sm">People to look at</h3><ul className="sm" aria-label="People to look at">{people.map(({ row, findings }) => <li key={row.id}><b>{names.person(row.id)}</b> ({roleLabel(row.role)}): {findings.join("; ")}</li>)}</ul></>}
      {projects.length > 0 && <><h3 className="b sm">Projects to look at</h3><ul className="sm" aria-label="Projects to look at">{projects.map(row => <li key={row.projectId}><b>{row.name ?? row.projectId}</b>: {row.findings.map(findingLabel).join("; ")}{row.similarlyNamed.length > 0 && ` (${row.similarlyNamed.join(", ")})`}</li>)}</ul></>}
      {!people.length && !projects.length && <p className="sm">Nothing stood out.</p>}
      <button type="button" className="btn wrap" onClick={() => save(review)}>Save the review as a file</button>
      <p className="xs mu" style={{ overflowWrap: "anywhere" }}>SHA-256 of the file <code>{review.sha256}</code></p>
    </div>}
  </section>;
}
