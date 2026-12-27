"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { cashAmountText, cashCall, formatMinor } from "@/lib/m8/authorized-cash";
import { explainFunding, toUnits, type StoredGap } from "@/lib/m8/funding-records";
import { comparisonResponse, CONDITION, DECISION, FIELD, findCalls, fitText, fromBps, grantsResponse, OUTCOME, OVERALL, REASON, STATE, toBps, type Comparison, type ConditionId, type GrantCall, type GrantProfile, type Grants, type GrantSearch, type ListedCall, type ShortlistEntry } from "@/lib/m8/grant-shortlist";
import { Table } from "./dataset-parts";
import { Choice, DocumentDigest, field, lines, submit, Text, useSend, utc } from "./funding-parts";
import { StatePanel } from "./state-panel";

export type Chosen = { id: string; revision: string; funderId: string };
type Save = (path: "facts" | "calls" | "decisions" | "searches", body: unknown, done: string) => Promise<boolean>;
const name = { maxLength: 128, pattern: "[A-Za-z0-9_\\-]+", placeholder: "Letters, digits and dashes" }, ROLES = { "": "Not decided", lead: "Leads the application", partner: "Partner" };
const anyone = { place: null, programme: null, instrument: null, closesBefore: null };

/** #1569: which calls for grants a project could use. Each condition stands on its own: there is no score, and nothing here says how likely an award is. */
export function GrantShortlist({ base, gap, onError, onMessage, onLost, onPrepare }: { base: string; gap: StoredGap | null; onError: (code: string) => void; onMessage: (text: string) => void; onLost: () => void; onPrepare: (call: Chosen) => void }) {
  const send = useSend(), [data, setData] = useState<Grants | null>(null), [failed, setFailed] = useState(""), [compared, setCompared] = useState<Comparison | null>(null), [openId, setOpenId] = useState(""), [filter, setFilter] = useState<Omit<GrantSearch, "name">>(anyone), [busy, setBusy] = useState(false);
  const read = useCallback(async () => { const result = await cashCall(`${base}/grants`, grantsResponse); setData(result.ok ? result.data : null); setFailed(result.ok ? "" : result.error); }, [base]);
  useEffect(() => { void read(); }, [read]);
  const gapId = gap?.id, versions = data?.calls.map(row => `${row.call.id}.${row.version}`).join() ?? "";
  // The comparison is calculated by the service for the open calculation. An answer for another one is dropped.
  useEffect(() => {
    let current = true; setCompared(null);
    if (gapId && versions) void cashCall(`${base}/grants/comparisons/${gapId}`, comparisonResponse).then(result => { if (!current) return; if (result.ok) setCompared(result.data); else { onError(result.error); onLost(); } });
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the two callbacks only report; a new one asks for nothing new
  }, [base, gapId, versions]);
  const save: Save = async (path, body, done) => {
    onError(""); onMessage(""); setBusy(true);
    const result = await send(`${base}/grants/${path}`, grantsResponse, body);
    setBusy(false);
    if (result.ok) { setData(result.data); onMessage(done); return true; }
    onError(result.error); if (result.status === 401 || result.status === 403 || result.status === 404) { await read(); onLost(); } return false;
  };
  const heading = <><h2 className="b" id="grants">Calls for grants</h2><p className="sm">Only this project&apos;s members see this. Every condition stands on its own. There is no score, and nothing here says how likely an award is.</p></>;
  if (!data) return <section className="card col" aria-labelledby="grants">{heading}{failed ? <StatePanel title="The shortlist cannot be shown" tone="error">{explainFunding(failed)}</StatePanel> : <p className="sm mu">Loading…</p>}</section>;

  const shown = findCalls(data.calls, filter), open = data.calls.find(row => row.call.id === openId), fits = new Map(compared && compared.gapId === gapId ? compared.calls.map(row => [row.callId, row]) : []);
  const money = (minor: string) => formatMinor(minor, compared!.minorDigits, compared!.currency);
  const fit = (row: ListedCall) => { const found = fits.get(row.call.id); return !gapId ? "Open a calculation to compare" : found && found.version === row.version ? fitText(found.fit, money) : "Not compared"; };
  return <section className="card col" aria-labelledby="grants" style={{ minWidth: 0 }}>{heading}
    <ProjectFacts key={`facts ${data.profile?.version}`} data={data} busy={busy} save={save} />
    <SearchCalls data={data} filter={filter} onFilter={setFilter} busy={busy} save={save} />
    {data.calls.length === 0 ? <p className="sm mu">No call yet.{data.may.write ? " Add one you read." : ""}</p> : shown.length === 0 ? <p className="sm">No call fits this search. {data.calls.length} are on record.</p>
      : <Table label="Calls" head={["Call", "Now", "Deadline", "Conditions", "The shortfall", "Decision"]} rows={shown.map(row => { const entry = data.entries.find(item => item.callId === row.call.id); return [
        <button key="open" type="button" className="btn s wrap" style={{ minWidth: 120 }} aria-pressed={openId === row.call.id} onClick={() => setOpenId(openId === row.call.id ? "" : row.call.id)}>{row.call.title}</button>, row.assessment ? STATE[row.assessment.state] : "Not compared yet", row.call.deadline ? utc(row.call.deadline) : "Not stated",
        !row.assessment ? "Say what this project is first" : row.assessment.state === "open" ? OVERALL[row.assessment.outcome] : "Not looked at while it is not open", fit(row), entry ? `${DECISION[entry.decision]}${entry.outdated ? ". Look again: something changed" : ""}` : "None"]; })} />}
    {open && <OpenCall key={`${open.call.id} ${open.version} ${data.entries.find(row => row.callId === open.call.id)?.version}`} row={open} data={data} gapId={gapId} busy={busy} save={save} onPrepare={onPrepare} />}
    {data.may.write && <details key={`new ${data.calls.length}`}><summary className="sm b">Add a call you read</summary><CallForm busy={busy} save={save} onSaved={setOpenId} /></details>}
  </section>;
}

const Optional = ({ label, name: key, value, ...rest }: { label: string; name: string; value: string | null | undefined } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "name" | "value">) => <label className="col sm">{label}<input className="btn" name={key} defaultValue={value ?? ""} maxLength={200} {...rest} /></label>;
const said = (form: FormData, key: string) => field(form, key) || null;

function ProjectFacts({ data, busy, save }: { data: Grants; busy: boolean; save: Save }) {
  const facts = data.profile?.facts, [problem, setProblem] = useState("");
  const amount = (minor: string | null) => minor === null || !facts ? "Not stated" : formatMinor(minor, facts.minorDigits, facts.currency);
  async function store(form: FormData) {
    const minorDigits = Number(field(form, "digits")), of = (key: string) => { const text = field(form, key); return text === "" ? null : toUnits(text, minorDigits) ?? undefined; }, budgetMinor = of("budget"), matchingMinor = of("matching");
    if (budgetMinor === undefined || matchingMinor === undefined) return setProblem(`Enter each amount as a number with at most ${minorDigits} decimals, or leave it empty.`);
    setProblem("");
    const next: GrantProfile = { place: said(form, "place"), legalForm: said(form, "legalForm"), sector: said(form, "sector"), role: said(form, "role") as GrantProfile["role"], startsOn: said(form, "startsOn"), currency: field(form, "currency").toUpperCase(), minorDigits, budgetMinor, matchingMinor };
    await save("facts", { after: data.profile?.version ?? 0, facts: next }, "Saved. Every call was compared again.");
  }
  return <>
    {facts ? <dl className="kvs sm" aria-label="What this project is"><dt>Place</dt><dd>{facts.place ?? "Not stated"}</dd><dt>Legal form</dt><dd>{facts.legalForm ?? "Not stated"}</dd><dt>Sector</dt><dd>{facts.sector ?? "Not stated"}</dd><dt>Role</dt><dd>{ROLES[facts.role ?? ""]}</dd><dt>First day</dt><dd>{facts.startsOn ?? "Not stated"}</dd><dt>Budget</dt><dd>{amount(facts.budgetMinor)}</dd><dt>Own contribution</dt><dd>{amount(facts.matchingMinor)}</dd></dl>
      : <p className="sm">Nobody has said what this project is, so no call can be compared.</p>}
    {data.may.write && <details><summary className="sm b">{facts ? "Change what this project is" : "Say what this project is"}</summary><form className="col" onSubmit={submit(store)}>
      <p className="sm">Leave empty what you do not know. An empty field is never read as a yes. Use the same words as the notices do.</p>
      <Optional label="Place" name="place" value={facts?.place} placeholder="For example CH" /><Optional label="Legal form" name="legalForm" value={facts?.legalForm} placeholder="For example company" /><Optional label="Sector" name="sector" value={facts?.sector} />
      <label className="col sm">Role of the applicant<select className="btn" name="role" defaultValue={facts?.role ?? ""}>{Object.entries(ROLES).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>
      <Optional label="First day of the project" name="startsOn" value={facts?.startsOn} type="date" /><Optional label="Currency" name="currency" value={facts?.currency} required pattern="[A-Za-z]{3}" placeholder="USD" /><Optional label="Decimals of the currency" name="digits" value={String(facts?.minorDigits ?? 2)} required type="number" min={0} max={4} />
      <Optional label="Budget of the project" name="budget" value={facts?.budgetMinor ? cashAmountText(facts.budgetMinor, facts.minorDigits) : ""} inputMode="decimal" /><Optional label="Money the project brings itself" name="matching" value={facts?.matchingMinor ? cashAmountText(facts.matchingMinor, facts.minorDigits) : ""} inputMode="decimal" />
      {problem && <p role="alert" className="sm">{problem}</p>}<button className="btn p" disabled={busy}>Save these facts</button></form></details>}
  </>;
}

function SearchCalls({ data, filter, onFilter, busy, save }: { data: Grants; filter: Omit<GrantSearch, "name">; onFilter: (filter: Omit<GrantSearch, "name">) => void; busy: boolean; save: Save }) {
  const [title, setTitle] = useState(""), put = (change: Partial<typeof filter>) => onFilter({ ...filter, ...change }), set = Object.values(filter).some(value => value !== null);
  const field_ = (label: string, key: "place" | "programme" | "instrument" | "closesBefore", type = "text") => <label className="col sm">{label}<input className="btn" type={type} maxLength={200} value={filter[key] ?? ""} onChange={event => put({ [key]: event.target.value || null })} /></label>;
  if (!data.calls.length && !data.searches.length) return null;
  return <details><summary className="sm b">Search these calls{set ? " (a search is on)" : ""}</summary><div className="col">
    {data.searches.length > 0 && <ul className="sm col" aria-label="Saved searches">{data.searches.map(({ id, search, found }) => <li key={id}><button type="button" className="btn s wrap" onClick={() => onFilter({ place: search.place, programme: search.programme, instrument: search.instrument, closesBefore: search.closesBefore })}>{search.name}</button> finds {found.length} {data.may.write && <button type="button" className="btn s" disabled={busy} aria-label={`Remove ${search.name}`} onClick={() => void save("searches", { search, remove: true }, "Search removed.")}>Remove</button>}</li>)}</ul>}
    {field_("Place allowed", "place")}{field_("Programme", "programme")}{field_("Kind of money", "instrument")}{field_("Deadline before", "closesBefore", "date")}
    {set && <button type="button" className="btn s" onClick={() => onFilter(anyone)}>Show every call</button>}
    {set && data.may.write && <form className="col" onSubmit={submit(async () => { if (await save("searches", { search: { name: title.trim(), ...filter }, remove: false }, "Search saved.")) setTitle(""); })}><Text label="Name of this search" value={title} onChange={setTitle} maxLength={200} pattern=".*\S.*" /><button className="btn s" disabled={busy}>Save this search</button></form>}
  </div></details>;
}

function OpenCall({ row: { call, version, checkedAt, assessment }, data, gapId, busy, save, onPrepare }: { row: ListedCall; data: Grants; gapId: string | undefined; busy: boolean; save: Save; onPrepare: (call: Chosen) => void }) {
  const entry = data.entries.find(item => item.callId === call.id), award = (minor: string | null) => minor === null ? "Not stated" : formatMinor(minor, call.minorDigits!, call.currency!);
  const facts = data.profile?.facts, own = (minor: string | null) => minor === null || !facts ? "not stated" : formatMinor(minor, facts.minorDigits, facts.currency);
  const fact = (id: ConditionId) => !facts ? "Not stated" : { place: facts.place, legalForm: facts.legalForm, sector: facts.sector, role: facts.role && ROLES[facts.role], start: facts.startsOn, currency: facts.currency, matching: `${own(facts.matchingMinor)} of a budget of ${own(facts.budgetMinor)}` }[id] ?? "Not stated";
  return <section className="col" aria-labelledby="call" style={{ minWidth: 0 }}><h3 className="b" id="call">{call.title}</h3>
    <dl className="kvs sm"><dt>Funder</dt><dd>{call.funderId}</dd><dt>Programme</dt><dd>{call.programme}</dd><dt>Kind of money</dt><dd>{call.instrument}</dd><dt>Smallest award</dt><dd>{award(call.minimumMinor)}</dd><dt>Largest award</dt><dd>{award(call.maximumMinor)}</dd><dt>Money can arrive from</dt><dd>{call.paidOn ?? "Not stated"}</dd>
      <dt>Notice</dt><dd>{call.id}, version {call.revision}</dd><dt>Last read</dt><dd>{utc(checkedAt)}{version > 1 ? `, looked at ${version} times` : ""}</dd></dl>
    {assessment && assessment.state !== "open" && <StatePanel title={STATE[assessment.state]} tone="warning" headingLevel={4}>Its conditions are not compared now.</StatePanel>}
    {assessment && assessment.conditions.length > 0 && <Table label="Conditions" head={["Condition", "Result", "Why", "This project", "The notice says"]} rows={assessment.conditions.map(item => [CONDITION[item.id], OUTCOME[item.outcome], REASON[item.reason] ?? item.reason, fact(item.id), item.clause ?? "No quote on record"])} />}
    {assessment && data.profile && <p className="xs mu">Compared: version {call.revision} of the notice with version {data.profile.version} of the project&apos;s facts.</p>}
    {entry && <Decision entry={entry} data={data} />}
    {data.may.write && <>
      {assessment && <details><summary className="sm b">{entry ? "Decide again" : "Put it on the shortlist"}</summary><DecisionForm callId={call.id} callVersion={version} entry={entry} data={data} gapId={gapId} busy={busy} save={save} /></details>}
      {entry?.decision === "prepare" && !entry.outdated && <button type="button" className="btn p" onClick={() => onPrepare({ id: call.id, revision: call.revision, funderId: call.funderId })}>Use this call for an application</button>}
      <button type="button" className="btn s wrap" disabled={busy} onClick={() => void save("calls", call, "Recorded that you read the notice again.")}>I read the notice again and nothing changed</button>
      <details><summary className="sm b">The notice changed</summary><CallForm before={call} busy={busy} save={save} /></details></>}
  </section>;
}

function Decision({ entry, data }: { entry: ShortlistEntry; data: Grants }) {
  const person = (userId: string) => userId === data.readerId ? "You" : data.people?.find(row => row.userId === userId)?.name ?? userId, words = (fields: string[]) => [...new Set(fields.map(key => FIELD[key] ?? key))].join(", ");
  return <div className="col" data-testid="decision">
    {entry.outdated && <StatePanel title="Look at this decision again" tone="warning" headingLevel={4}>
      {entry.changed.call.length > 0 && <p>The notice changed since version {entry.assessedThen.revision}: {words(entry.changed.call)}.</p>}{entry.changed.project.length > 0 && <p>The project&apos;s facts changed: {words(entry.changed.project)}.</p>}
      {entry.assessedThen.state === "open" && entry.conditionsChanged.map(row => <p key={row.id}>{CONDITION[row.id]}: it was “{row.then ? OUTCOME[row.then] : "Not looked at"}”, now “{row.now ? OUTCOME[row.now] : "Not looked at"}”.</p>)}{entry.changed.call.length + entry.changed.project.length + entry.conditionsChanged.length === 0 && <p>The state of the call changed.</p>}</StatePanel>}
    {!entry.ownerActive && <StatePanel title="Nobody is responsible" tone="warning" headingLevel={4}>The person responsible can no longer work on funding in this project. Choose someone else.</StatePanel>}
    <dl className="kvs sm"><dt>Decision</dt><dd>{DECISION[entry.decision]}</dd><dt>Responsible</dt><dd>{person(entry.ownerId)}</dd><dt>Note</dt><dd style={{ overflowWrap: "anywhere" }}>{entry.note}</dd><dt>Open question</dt><dd style={{ overflowWrap: "anywhere" }}>{entry.question ?? "None"}</dd><dt>Due</dt><dd>{entry.dueOn ?? "No day"}</dd><dt>Decided</dt><dd>{person(entry.by)}, {utc(entry.at)}</dd></dl></div>;
}

function DecisionForm({ callId, callVersion, entry, data, gapId, busy, save }: { callId: string; callVersion: number; entry: ShortlistEntry | undefined; data: Grants; gapId: string | undefined; busy: boolean; save: Save }) {
  const people = Object.fromEntries((data.people ?? []).map(row => [row.userId, row.name])), owner = entry && people[entry.ownerId] ? entry.ownerId : people[data.readerId] ? data.readerId : undefined;
  return <form className="col" onSubmit={submit(async form => { await save("decisions", { callId, after: entry?.version ?? 0, callVersion, profileVersion: data.profile!.version, ownerId: field(form, "owner"), decision: field(form, "decision"), note: field(form, "note"), question: said(form, "question"), dueOn: said(form, "due"), gapId: gapId ?? null }, "Decision saved."); })}>
    <Choice label="Decision" name="decision" options={DECISION} value={entry?.decision} /><Choice label="Person responsible" name="owner" options={people} value={owner} empty="Choose a person" />
    <label className="col sm">Note<textarea className="btn" name="note" required maxLength={2000} rows={2} defaultValue={entry?.note} /></label><label className="col sm">Open question, if something is not known<textarea className="btn" name="question" maxLength={2000} rows={2} defaultValue={entry?.question ?? ""} /></label>
    <Optional label="Due" name="due" value={entry?.dueOn} type="date" /><p className="xs mu">{gapId ? "The open calculation is kept with this decision." : "No calculation is open, so none is kept with this decision."}</p><button className="btn p" disabled={busy}>Save this decision</button></form>;
}

type ScopeKey = "places" | "legalForms" | "sectors" | "roles";
const SCOPES: Record<ScopeKey, { label: string; condition: ConditionId }> = { places: { label: "Places", condition: "place" }, legalForms: { label: "Legal forms", condition: "legalForm" }, sectors: { label: "Sectors", condition: "sector" }, roles: { label: "Roles of the applicant (lead, partner)", condition: "role" } };
const SAYS = { silent: "The notice does not say", any: "No limit", only: "Only these" };
type Says = keyof typeof SAYS;
/** One thing the notice says or leaves open, with its own words beside it. */
function Says({ label, condition, value, says, clause, children }: { label: string; condition: ConditionId; value: Says; says: (value: Says) => void; clause: string | undefined; children: ReactNode }) {
  return <fieldset className="col sm"><legend className="b">{label}</legend><Choice label={`${label}: what the notice says`} options={SAYS} value={value} onChange={next => says(next as Says)} />{value === "only" && children}
    {value !== "silent" && <Optional label={`${label}: the words of the notice`} name={`clause-${condition}`} value={clause} maxLength={2000} />}</fieldset>;
}
function CallForm({ before, busy, save, onSaved }: { before?: GrantCall; busy: boolean; save: Save; onSaved?: (id: string) => void }) {
  const at = (scope: unknown): Says => scope === null || scope === undefined ? "silent" : scope === "any" ? "any" : "only";
  const [says, setSays] = useState<Record<ScopeKey | "start", Says>>({ places: at(before?.places), legalForms: at(before?.legalForms), sectors: at(before?.sectors), roles: at(before?.roles), start: at(before?.start) }), [problem, setProblem] = useState("");
  const amount = (minor: string | null | undefined) => minor && before?.minorDigits !== null ? cashAmountText(minor, before!.minorDigits!) : "", when = (value: string | null | undefined) => value ? new Date(value).toISOString().slice(0, 16) : "";
  async function store(form: FormData) {
    const currency = said(form, "currency")?.toUpperCase() ?? null, minorDigits = currency ? Number(field(form, "digits")) : null, of = (key: string) => { const text = field(form, key); return text === "" ? null : minorDigits === null ? undefined : toUnits(text, minorDigits) ?? undefined; };
    const minimumMinor = of("minimum"), maximumMinor = of("maximum"), share = field(form, "share"), matchingBps = share === "" ? null : toBps(share), scope = (key: ScopeKey) => says[key] === "silent" ? null : says[key] === "any" ? "any" as const : [...new Set(lines(field(form, key)))], time = (key: string) => { const text = said(form, key); return text && `${text}:00Z`; };
    if (minimumMinor === undefined || maximumMinor === undefined) return setProblem("Enter each award as a number in the currency of the call, or leave it empty.");
    if (share !== "" && matchingBps === null) return setProblem("Enter the own contribution as a percentage from 0 to 100, with at most two decimals.");
    if (minimumMinor !== null && maximumMinor !== null && BigInt(minimumMinor) > BigInt(maximumMinor)) return setProblem("The smallest award is larger than the largest.");
    const from = said(form, "startFrom"), until = said(form, "startUntil");
    if (says.start === "only" && (!from && !until || from && until && from > until)) return setProblem("Give the first or the last day a project may start, in this order.");
    setProblem("");
    const clauses = Object.fromEntries(Object.keys(CONDITION).flatMap(key => { const text = said(form, `clause-${key}`); return text ? [[key, text]] : []; }));
    const call: GrantCall = { id: before?.id ?? field(form, "id"), revision: field(form, "revision"), title: field(form, "title"), programme: field(form, "programme"), instrument: field(form, "instrument"), funderId: before?.funderId ?? field(form, "funder"), status: field(form, "status") as GrantCall["status"], opensAt: time("opens"), deadline: time("deadline"),
      places: scope("places"), legalForms: scope("legalForms"), sectors: scope("sectors"), roles: scope("roles"), start: says.start === "silent" ? null : says.start === "any" ? "any" : { from, until }, currency, minorDigits, minimumMinor, maximumMinor, matchingBps, paidOn: said(form, "paidOn"), clauses, sourceSha256: field(form, "source") };
    if (await save("calls", call, "Call saved and compared.")) onSaved?.(call.id);
  }
  return <form className="col" onSubmit={submit(store)}>
    {!before && <><Optional label="Name of the notice" name="id" value="" required {...name} /><Optional label="Funder (fictional only for now)" name="funder" value="fictional-" required {...name} pattern="(fictional|synthetic)-[A-Za-z0-9_\-]+" /></>}
    <Optional label="Version of the notice" name="revision" value="" required {...name} /><Optional label="Title" name="title" value={before?.title} required /><Optional label="Programme" name="programme" value={before?.programme} required /><Optional label="Kind of money" name="instrument" value={before?.instrument ?? "grant"} required />
    <Choice label="State" name="status" options={{ open: "Open", forecast: "Announced", closed: "Closed", withdrawn: "Withdrawn" }} value={before?.status} /><Optional label="Opens, in UTC" name="opens" value={when(before?.opensAt)} type="datetime-local" /><Optional label="Deadline, in UTC" name="deadline" value={when(before?.deadline)} type="datetime-local" />
    {(Object.keys(SCOPES) as ScopeKey[]).map(key => { const { label, condition } = SCOPES[key], list = before?.[key]; return <Says key={key} label={label} condition={condition} value={says[key]} says={value => setSays({ ...says, [key]: value })} clause={before?.clauses[condition]}><label className="col sm">{label}: one per line<textarea className="btn" name={key} required rows={2} defaultValue={Array.isArray(list) ? list.join("\n") : ""} /></label></Says>; })}
    <Says label="First day of a project" condition="start" value={says.start} says={value => setSays({ ...says, start: value })} clause={before?.clauses.start}><Optional label="Not before" name="startFrom" value={before?.start && before.start !== "any" ? before.start.from : ""} type="date" /><Optional label="Not after" name="startUntil" value={before?.start && before.start !== "any" ? before.start.until : ""} type="date" /></Says>
    <fieldset className="col sm"><legend className="b">Money</legend><p className="sm">Leave empty what the notice does not say.</p><Optional label="Currency of the call" name="currency" value={before?.currency} pattern="[A-Za-z]{3}" placeholder="USD" /><Optional label="Decimals of that currency" name="digits" value={String(before?.minorDigits ?? 2)} type="number" required min={0} max={4} />
      <Optional label="Smallest award" name="minimum" value={amount(before?.minimumMinor)} inputMode="decimal" /><Optional label="Largest award" name="maximum" value={amount(before?.maximumMinor)} inputMode="decimal" /><Optional label="Own contribution asked for, in per cent of the budget" name="share" value={before && before.matchingBps !== null ? fromBps(before.matchingBps) : ""} inputMode="decimal" />
      <Optional label="Own contribution: the words of the notice" name="clause-matching" value={before?.clauses.matching} maxLength={2000} /><Optional label="First day money can arrive" name="paidOn" value={before?.paidOn} type="date" /></fieldset>
    <DocumentDigest label="The notice you read" name="source" />{problem && <p role="alert" className="sm">{problem}</p>}<button className="btn p" disabled={busy}>{before ? "Save the new version" : "Save this call"}</button></form>;
}
