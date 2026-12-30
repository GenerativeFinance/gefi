"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { membersResponse, type Member } from "@/lib/m8/access-control";
import { checkExport, COVERAGE, EXCLUSION, explainAudit, exportResponse, grantRow, grantStanding, joinPage, KIND, listResponse, mayResume, pageResponse, savedText, STANDING, type Checked, type Export, type ExportRow, type Grant, type Listed } from "@/lib/m8/audit-exports";
import { cashCall } from "@/lib/m8/authorized-cash";
import { listProjects, type ProjectRow } from "@/lib/m8/projects";
import { z } from "zod";
import { Table } from "./dataset-parts";
import { Choice, field, submit, useSend, utc } from "./funding-parts";
import { ServiceProblem } from "./service-problem";

const BASE = "/v1/audit-exports", list = (value: string) => { const items = [...new Set(value.split(/[\s,]+/).filter(Boolean))]; return items.length ? items : null; };
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString();
const Kinds = ({ kinds, legend }: { kinds: string[]; legend: string }) => <fieldset className="col sm"><legend>{legend}</legend><div className="row" style={{ flexWrap: "wrap", gap: 12 }}>{kinds.map(kind => <label key={kind} className="row"><input type="checkbox" name="kind" value={kind} /> {KIND[kind] ?? kind}</label>)}</div></fieldset>;

const limitedTo = (grant: Grant) => grant.projectId === undefined ? "" : `Only project ${grant.projectId}. `;

export function AuditExports() {
  const [listed, setListed] = useState<Listed | null>(null), [members, setMembers] = useState<Member[]>([]), [now, setNow] = useState(0), [error, setError] = useState(""), [message, setMessage] = useState(""), [busy, setBusy] = useState(false), send = useSend();
  const refresh = useCallback(async () => {
    const [result, people] = await Promise.all([cashCall(BASE, listResponse), cashCall("/v1/members", membersResponse)]);
    // Someone who lost access sees nothing of what was listed.
    setNow(Date.now()); setListed(result.ok ? result.data : null); setMembers(result.ok && people.ok ? people.data.items : []); if (!result.ok) setError(result.error);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  async function save<T>(path: string, parse: z.ZodType<T>, body: unknown, done: string) {
    setBusy(true); setError(""); setMessage("");
    const result = await send(`${BASE}${path}`, parse, body);
    await refresh();
    if (result.ok) setMessage(done); else setError(result.error);
    setBusy(false);
  }
  const administers = listed?.protectedSubjectIds !== undefined, who = (id: string) => id === listed?.readerId ? "you" : members.find(row => row.userId === id)?.displayName ?? <code className="xs">{id}</code>;
  const mine = listed?.grants.filter(grant => grant.auditorId === listed.readerId) ?? [], own = listed?.exports.filter(item => mine.some(grant => grant.grantId === item.grantId)) ?? [];
  return <div className="col" style={{ gap: 16, minWidth: 0 }}>
    <div role="alert">{error && <Suspense fallback={null}><ServiceProblem code={error} explain={explainAudit} onRetry={listed ? undefined : () => { setError(""); void refresh(); }} /></Suspense>}</div>
    <p role="status" className="sm">{listed || error ? message : "Loading…"}</p>
    {listed && <>
      {administers && <section className="card col" aria-labelledby="give"><h2 className="b" id="give">Who may export the audit history</h2>
        {listed.grants.length ? <ul className="col sm" aria-label="Access given">{listed.grants.map(grant => <li key={grant.grantId}>{who(grant.auditorId)}: {STANDING[grantStanding(grant, now)]}, {utc(grant.from)} to {utc(grant.until)}. {limitedTo(grant)}{grant.subjectTypes.map(kind => KIND[kind] ?? kind).join(", ")}. Policy {grant.policyRevision}.
          {grant.revokedAt === null && Date.parse(grant.until) > now && <form className="row" aria-label="End this access" onSubmit={submit(form => save(`/grants/${grant.grantId}/revocation`, grantRow, { reason: field(form, "reason") }, "The access ended now. Exports made with it can no longer be read here."))}><label className="col sm">Reason<input className="btn" name="reason" required maxLength={500} /></label><button className="btn s wrap" disabled={busy}>End this access</button></form>}</li>)}</ul> : <p className="sm mu">Nobody.</p>}
        <details><summary className="sm b">Give someone access for a limited time</summary><GrantForm members={members.filter(row => row.userId !== listed.readerId)} busy={busy} onSave={body => save("/grants", grantRow, body, "They can make exports now. Every use is recorded.")} onError={setError} /></details></section>}
      {administers && <section className="card col" aria-labelledby="protect"><h2 className="b" id="protect">Records kept out of exports</h2>
        <p className="sm">For example under a legal hold. An export that already holds such a record can no longer be read here.</p>
        {listed.protectedSubjectIds!.length ? <ul className="sm" aria-label="Protected records">{listed.protectedSubjectIds!.map(id => <li key={id} style={{ overflowWrap: "anywhere" }}><code>{id}</code></li>)}</ul> : <p className="sm mu">None.</p>}
        <form className="col" onSubmit={submit(form => save("/protections", z.object({ subjectId: z.string() }), { subjectId: field(form, "id"), protected: field(form, "what") === "protect", reason: field(form, "reason") }, "Recorded."))}>
          <label className="col sm">Identifier of the record<input className="btn" name="id" required maxLength={200} /></label><Choice label="What to do" name="what" options={{ protect: "Keep it out of exports", release: "Allow it in exports again" }} empty="Choose" /><label className="col sm">Reason<input className="btn" name="reason" required maxLength={500} /></label><button className="btn wrap" disabled={busy}>Record it</button></form></section>}
      <section className="card col" aria-labelledby="own" style={{ minWidth: 0 }}><h2 className="b" id="own">Your exports</h2>
        {!mine.length && <p className="sm">Nobody has given you access to export the audit history.{!administers && " An owner or an administrator can."}</p>}
        {mine.map(grant => <GrantCard key={grant.grantId} grant={grant} standing={grantStanding(grant, now)} busy={busy} onMake={filter => save("", exportResponse, { grantId: grant.grantId, filter }, "The export is fixed. Later events are not in it.")} />)}
        {own.map(item => <ExportCard key={item.id} item={item} pageLimit={mine.find(grant => grant.grantId === item.grantId)!.pageLimit} onRefused={async code => { await refresh(); setMessage(""); setError(code); }} />)}</section>
    </>}
    <section className="card col" aria-labelledby="limits"><h2 className="b" id="limits">What an export can and cannot show</h2><ul className="sm">
      <li>It never holds the content of an event, a name or an identifier. A person appears as a role.</li>
      <li>The role is the one that person had when the export was made, not when the event happened.</li>
      <li>Events from before the audit chain began are not in any export.</li>
      <li>The check shows that an export was not changed after it was made. It does not show that every action was recorded.</li></ul></section>
    <CheckFile />
  </div>;
}

function GrantForm({ members, busy, onSave, onError }: { members: Member[]; busy: boolean; onSave: (body: unknown) => Promise<void>; onError: (code: string) => void }) {
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  useEffect(() => { void listProjects().then(result => { if (result.ok) setProjects(result.projects); }); }, []);
  return <form className="col" aria-label="Give access" onSubmit={submit(form => {
    const subjectTypes = form.getAll("kind").map(String);
    if (!subjectTypes.length) return onError("invalid_audit_export_request");
    return onSave({ auditorId: field(form, "person"), policyRevision: field(form, "policy"), from: `${field(form, "from")}T00:00:00Z`, until: nextDay(field(form, "until")), subjectTypes, pageLimit: 500, ...(field(form, "project") ? { projectId: field(form, "project") } : {}), reason: field(form, "reason") });
  })}><Choice label="Person" name="person" options={Object.fromEntries(members.map(row => [row.userId, row.displayName]))} empty="Choose" />
    <label className="col sm">Which records<select className="btn" name="project" defaultValue=""><option value="">The whole organization</option>{projects.map(row => <option key={row.id} value={row.id}>Only project {row.name ?? row.id}</option>)}</select></label>
    <p className="sm mu">A limit to one project leaves out members, sign-ins, billing and every other record that belongs to no single project.</p>
    <Kinds legend="Kinds of record they may export" kinds={Object.keys(KIND)} />
    <label className="col sm">Version of the policy that allows it<input className="btn" name="policy" required maxLength={128} pattern="[A-Za-z0-9_\-]+" placeholder="Letters, digits and dashes" /></label>
    <label className="col sm">From, in UTC<input className="btn" type="date" name="from" required /></label><label className="col sm">Until the end of, in UTC, at most 90 days<input className="btn" type="date" name="until" required /></label>
    <label className="col sm">Reason<input className="btn" name="reason" required maxLength={500} /></label><button className="btn p wrap" disabled={busy}>Give access</button></form>;
}

function GrantCard({ grant, standing, busy, onMake }: { grant: Grant; standing: keyof typeof STANDING; busy: boolean; onMake: (filter: unknown) => Promise<void> }) {
  return <div className="col sm"><p style={{ overflowWrap: "anywhere" }}>Your access: <b>{STANDING[standing]}</b>, {utc(grant.from)} to {utc(grant.until)}. {limitedTo(grant)}{grant.subjectTypes.map(kind => KIND[kind] ?? kind).join(", ")}.</p>
    {standing === "active" && <details><summary className="b">Make an export</summary><form className="col" aria-label="Make an export" onSubmit={submit(form => { const kinds = form.getAll("kind").map(String), until = field(form, "until"), from = field(form, "from");
      return onMake({ from: from ? `${from}T00:00:00Z` : null, until: until ? nextDay(until) : null, subjectTypes: kinds.length ? kinds : null, kinds: list(field(form, "action")), actorRoles: list(field(form, "roles")), results: list(field(form, "results")) }); })}>
      <p>Leave a field empty to include everything your access allows.</p><Kinds legend="Only these kinds of record" kinds={grant.subjectTypes} />
      <label className="col">From, in UTC<input className="btn" type="date" name="from" /></label><label className="col">Until the end of, in UTC<input className="btn" type="date" name="until" /></label>
      <label className="col">Only these actions, separated by commas<input className="btn" name="action" placeholder="For example member.role.changed" /></label><label className="col">Only actions by these roles<input className="btn" name="roles" placeholder="For example owner, admin" /></label><label className="col">Only these results<input className="btn" name="results" placeholder="For example approve, reject" /></label>
      <button className="btn p wrap" disabled={busy}>Fix the export now</button></form></details>}</div>;
}

/** Read an export page by page, check it here, and save it. A lost connection keeps what was confirmed, and the next try goes on from there. */
function ExportCard({ item, pageLimit, onRefused }: { item: Export; pageLimit: number; onRefused: (code: string) => Promise<void> }) {
  const send = useSend(), held = useRef<ExportRow[]>([]), [confirmed, setConfirmed] = useState(0), [state, setState] = useState<"idle" | "reading" | "stopped">("idle"), [checked, setChecked] = useState<Checked | null>(null), [lost, setLost] = useState(false), { manifest } = item;
  const drop = (code: string) => { held.current = []; setConfirmed(0); setChecked(null); setLost(false); setState("idle"); return onRefused(code); };
  /** Ask again before anything already read is used, because the access may have ended since. The service records the question. */
  async function allowed() {
    const result = await send(`${BASE}/${item.id}/pages`, pageResponse, { after: held.current.length, limit: 1 });
    if (!result.ok && !mayResume(result.status, result.error)) await drop(result.error);
    setLost(!result.ok && mayResume(result.status, result.error));
    return result.ok;
  }
  async function read() {
    setState("reading"); setChecked(null);
    for (let more = true; more;) {
      const result = await send(`${BASE}/${item.id}/pages`, pageResponse, { after: held.current.length, limit: pageLimit });
      if (!result.ok && mayResume(result.status, result.error)) return setState("stopped");
      const rows = result.ok && result.data.manifestDigest === item.manifestDigest ? joinPage(held.current, result.data) : null;
      if (!result.ok || !rows) return drop(result.ok ? "audit_export_source_changed" : result.error);
      held.current = rows; setConfirmed(rows.length); more = result.data.next !== null;
    }
    setChecked(await checkExport(savedText(item, held.current), item.manifestDigest)); setState("idle");
  }
  async function save() {
    if (!await allowed()) return;
    const link = document.createElement("a"), address = URL.createObjectURL(new Blob([savedText(item, held.current)], { type: "application/json" }));
    link.href = address; link.download = `audit-export-${item.id}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(address), 1000);
  }
  return <article className="col sm" aria-label={`Export ${item.id}`} style={{ minWidth: 0 }}><h3 className="b">Export of {utc(manifest.frozenAt)}: {manifest.rows} {manifest.rows === 1 ? "record" : "records"}</h3>
    <p>{COVERAGE[manifest.coverage]}{manifest.projectRef && " It is limited to one project."}{manifest.exclusions.length > 0 && ` Left out: ${manifest.exclusions.map(name => EXCLUSION[name]).join(", ")}.`}</p>
    <p className="xs" style={{ overflowWrap: "anywhere" }}>Note this SHA-256 apart from the file: <code>{item.manifestDigest}</code></p>
    <div aria-live="polite">{state === "reading" && <p>Reading. {confirmed} of {manifest.rows} confirmed.</p>}{state === "stopped" && <p>The service cannot be reached. {confirmed} of {manifest.rows} records are confirmed, and nothing is lost.</p>}{lost && <p>The service cannot be reached, so your access could not be checked. Try again.</p>}
      {checked && (checked.ok ? <p>All {checked.rows} records are here, in order and unchanged. Checked in this browser.</p> : checked.problems.map(text => <p key={text}>{text}</p>))}</div>
    {checked?.ok ? <button type="button" className="btn wrap" onClick={() => void save()}>Save the export as a file</button> : <button type="button" className="btn wrap" disabled={state === "reading"} onClick={() => void read()}>{state === "stopped" ? `Go on from record ${confirmed + 1}` : "Read and check it"}</button>}
    {checked?.ok && held.current.length > 0 && <Records rows={held.current} allowed={allowed} />}
  </article>;
}
const SHOWN = 25;
function Records({ rows, allowed }: { rows: ExportRow[]; allowed: () => Promise<boolean> }) {
  const [at, setAt] = useState(0), turn = async (to: number) => { if (await allowed()) setAt(to); };
  return <><Table label="Records" head={["Number", "When", "Action", "Kind", "By (role)", "Result"]} rows={rows.slice(at, at + SHOWN).map(row => [row.position, utc(row.createdAt), row.kind, KIND[row.subjectType] ?? row.subjectType, row.actorRole, row.result])} />
    {rows.length > SHOWN && <div className="row"><button type="button" className="btn s" disabled={at === 0} onClick={() => void turn(at - SHOWN)}>Earlier</button><span>{at + 1} to {Math.min(at + SHOWN, rows.length)} of {rows.length}</span><button type="button" className="btn s" disabled={at + SHOWN >= rows.length} onClick={() => void turn(at + SHOWN)}>Later</button></div>}</>;
}

function CheckFile() {
  const [result, setResult] = useState<Checked | null>(null);
  return <section className="card col" aria-labelledby="check"><h2 className="b" id="check">Check a saved export</h2><p className="sm">The file stays on your computer. The check needs no access and does not ask the service.</p>
    <form className="col" onChange={() => setResult(null)} onSubmit={submit(async form => setResult(await checkExport(await (form.get("file") as File).text(), field(form, "digest"))))}><label className="col sm">The file<input className="btn" type="file" name="file" required /></label>
      <label className="col sm">The SHA-256 noted when it was made<input className="btn" name="digest" required pattern="\s*[0-9a-fA-F]{64}\s*" /></label><button className="btn wrap">Check it</button></form>
    <div role="status" aria-label="Result of the check" className="sm">{result && (result.ok ? `Unchanged and complete: ${result.rows} records. ${COVERAGE[result.coverage]}` : result.problems.join(" "))}</div></section>;
}
