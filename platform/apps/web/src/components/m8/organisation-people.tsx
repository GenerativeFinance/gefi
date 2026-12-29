"use client";
// Who belongs to the organisation (#1276): roles, removal and invitations. The page shows what the owner API returns.
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { joinLink } from "@/lib/m8/join";
import { changeRole, endedText, endSessions, invite, mayManage, organisationProblem, readOrganisation, removeMember, roleLabel, ROLES, withdraw, type Invitation, type Member, type Organisation, type RoleId } from "@/lib/m8/organisation-people";
import { signInHref } from "@/lib/m8/organization-sign-in";
import { peopleHref, Press, useStep } from "./venture-round-pack/pack-setup";

const tall = { minHeight: 44 }, control = { ...tall, alignSelf: "flex-start" as const }, line = { gap: 8, flexWrap: "wrap" as const };
const field = { ...tall, textAlign: "left" as const, minWidth: 0, width: "100%", maxWidth: 420, boxSizing: "border-box" as const };
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const STATUS = { open: "Waiting", accepted: "Accepted", revoked: "Withdrawn", expired: "Ended" } as const;

function RoleChoice({ mine, value, set, legend }: { mine: string; value: RoleId | null; set: (role: RoleId) => void; legend: string }) {
  const name = useId();
  return <fieldset className="col" style={{ border: 0, padding: 0, margin: 0, gap: 4, minWidth: 0 }}><legend className="b sm">{legend}</legend>
    {ROLES.map((role) => { const allowed = mayManage(mine, role.id); return <label key={role.id} className="row sm" style={{ ...tall, flexWrap: "nowrap", gap: 10, alignItems: "flex-start", paddingTop: 8 }}>
      <input type="radio" name={name} value={role.id} disabled={!allowed} checked={value === role.id} onChange={() => set(role.id)} style={{ width: 20, height: 20, flex: "none" }} />
      <span><span className="b">{role.label}</span><br />{role.does}{!allowed && " Only an owner can give this role."}</span></label>; })}</fieldset>;
}

/** Says what happened once its row has left the list. */
type Tell = (text: string, unmanaged?: string[]) => void;

function MemberCard({ member, me, mine, after, tell }: { member: Member; me: string; mine: string; after: () => void; tell: Tell }) {
  const step = useStep(after, organisationProblem), id = useId(), you = member.userId === me, name = member.displayName;
  const [open, setOpen] = useState<"role" | "remove" | "sessions" | null>(null), [role, setRole] = useState<RoleId | null>(null), [unmanaged, setUnmanaged] = useState<string[]>([]);
  const projects = (value: unknown) => (value as { projectsWithoutAdministrator: string[] }).projectsWithoutAdministrator;
  async function save() {
    if (!role) return step.say("Choose a role first. Nothing was sent.");
    const answer = await step.run(() => changeRole(member, role), `The role of ${name} is now ${roleLabel(role)}.`);
    if (answer?.ok) { setOpen(null); setUnmanaged(projects(answer.value)); }
  }
  async function remove() {
    const answer = await step.run(() => removeMember(member), `${name} was removed.`);
    if (answer?.ok) tell(`${name} was removed from your organisation.`, projects(answer.value));
  }
  async function signOut() {
    const answer = await step.run(() => endSessions(member), (value) => endedText(name, value.revoked));
    if (answer?.ok) setOpen(null);
  }
  return <li className="card col" aria-labelledby={id} data-member={member.userId} data-role={member.role}>
    <h3 className="b any" id={id}>{name}{you && " (you)"}</h3>
    <p className="sm any"><span className="mu">{member.email}</span> · <span className="b">{roleLabel(member.role)}</span>{member.disabled && " · account disabled"}</p>
    {open === null && (mayManage(mine, member.role) ? <div className="row" style={line}>
      <button type="button" className="btn wrap" style={control} onClick={() => { setRole(ROLES.find((row) => row.id === member.role)?.id ?? null); setOpen("role"); }}>Change role<span className="sr-only"> of {name}</span></button>
      {!you && <button type="button" className="btn wrap" style={control} onClick={() => setOpen("sessions")}>Sign out<span className="sr-only"> {name}</span></button>}
      <button type="button" className="btn wrap" style={control} onClick={() => setOpen("remove")}>Remove<span className="sr-only"> {name}</span></button></div>
      : <p className="xs mu">Only an owner can change an owner.</p>)}
    {open === "role" && <form className="col" noValidate onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <RoleChoice mine={mine} value={role} set={setRole} legend={`Role of ${name}`} />
      {you && <p className="sm">This changes what you can do yourself, from your next page on.</p>}
      <div className="row" style={line}><Press step={step} act={() => void save()}>{step.busy ? "Saving…" : "Save role"}</Press><button type="button" className="btn wrap" style={control} onClick={() => setOpen(null)}>Cancel</button></div></form>}
    {open === "sessions" && <div className="col"><p className="sm">{name} will be signed out on every device and lose any input that is not saved. Their role and project access stay, so they can sign in again. To stop that, remove them.</p>
      <div className="row" style={line}><Press step={step} act={() => void signOut()}>{step.busy ? "Signing out…" : `Sign ${name} out everywhere`}</Press><button type="button" autoFocus className="btn wrap" style={control} onClick={() => setOpen(null)}>Leave them signed in</button></div></div>}
    {open === "remove" && <div className="col"><p className="sm">{you ? "You" : name} will be signed out everywhere and lose access to every project. Stored results and decisions stay. An invitation can bring {you ? "you" : "them"} back, without the old project access.</p>
      <div className="row" style={line}><Press step={step} act={() => void remove()}>{step.busy ? "Removing…" : `Remove ${you ? "myself" : name} from the organisation`}</Press><button type="button" autoFocus className="btn wrap" style={control} onClick={() => setOpen(null)}>Keep {you ? "my" : "their"} membership</button></div></div>}
    {step.note}
    {unmanaged.length > 0 && <Unmanaged projects={unmanaged} />}
  </li>;
}
const Unmanaged = ({ projects }: { projects: string[] }) => <div className="call er sm" role="alert"><p>These projects now have no owner or administrator who can manage them. Ask GeFi&rsquo;s operator to give one access:</p>
  <ul>{projects.map((id) => <li key={id} className="any"><Link href={peopleHref(id)}>{id}</Link></li>)}</ul></div>;

function Invite({ mine, after }: { mine: string; after: () => void }) {
  const step = useStep(after, organisationProblem), id = useId();
  const [email, setEmail] = useState(""), [role, setRole] = useState<RoleId | null>(null), [made, setMade] = useState<{ email: string; link: string; until: string } | null>(null), [copied, setCopied] = useState<boolean | null>(null);
  async function send() {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return step.say("Enter one complete email address. Nothing was sent.");
    if (!role) return step.say("Choose a role first. Nothing was sent.");
    setMade(null); setCopied(null);
    const answer = await step.run(() => invite(email.trim(), role), "Invitation made. Send the link below to the person yourself.");
    if (!answer?.ok) { if (answer?.code === "invitation_unanswered") after(); return; }
    const sent = answer.value as { email: string; token: string; expiresAt: string };
    setMade({ email: sent.email, link: joinLink(window.location.origin, sent.token), until: sent.expiresAt }); setEmail(""); setRole(null);
  }
  const copy = () => navigator.clipboard.writeText(made!.link).then(() => setCopied(true), () => setCopied(false));
  return <section className="card col" aria-labelledby={id}>
    <h2 className="b" id={id}>Invite a person</h2>
    <form className="col" noValidate onSubmit={(event) => { event.preventDefault(); void send(); }}>
      <div className="col sm" style={{ gap: 4 }}><label className="b" htmlFor={`${id}-email`}>Email address of their Google account</label>
        <input id={`${id}-email`} type="email" className="btn" style={field} autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} /></div>
      <RoleChoice mine={mine} value={role} set={setRole} legend="Role" />
      <p className="xs mu">GeFi sends no email. You get a link to pass on. It works once, for 7 days, and only for this address.</p>
      <Press step={step} act={() => void send()}>{step.busy ? "Making the invitation…" : "Make an invitation"}</Press>
    </form>
    {step.note}
    {made && <div className="col" data-state="organisation.link" style={{ gap: 6, minWidth: 0 }}>
      <label className="b sm" htmlFor={`${id}-link`}>Link for {made.email}</label>
      <input id={`${id}-link`} className="btn mono" style={{ ...field, maxWidth: "none" }} readOnly value={made.link} onFocus={(event) => event.target.select()} />
      <p className="sm">This link is shown only now. It ends on {day(made.until)}.</p>
      <button type="button" className="btn wrap" style={control} onClick={() => void copy()}>Copy link</button>
      {copied !== null && <p className="sm" role="status">{copied ? "Copied." : "Your browser did not allow copying. Select the link and copy it."}</p>}</div>}
  </section>;
}

function InvitationRow({ row, mine, after, tell }: { row: Invitation; mine: string; after: () => void; tell: Tell }) {
  const step = useStep(after, organisationProblem);
  async function take() {
    const answer = await step.run(() => withdraw(row.id), "The invitation was withdrawn.");
    if (answer?.ok) tell(`The invitation for ${row.email} was withdrawn. Its link no longer works.`);
  }
  return <li className="col" data-invitation={row.status} style={{ gap: 6 }}>
    <p className="sm any"><span className="b">{row.email}</span> · {roleLabel(row.role)} · {STATUS[row.status]}{row.status === "open" && ` until ${day(row.expiresAt)}`}</p>
    {row.status === "open" && mayManage(mine, row.role) && <Press plain step={step} act={() => void take()}>{step.busy ? "Withdrawing…" : <>Withdraw<span className="sr-only"> the invitation for {row.email}</span></>}</Press>}
    {step.note}</li>;
}

export function OrganisationPeople() {
  const [state, setState] = useState<Organisation | { kind: "loading" }>({ kind: "loading" }), [count, setCount] = useState(0), [reloads, setReloads] = useState(0);
  const [news, setNews] = useState<{ text: string; unmanaged: string[] } | null>(null), message = useRef<HTMLParagraphElement>(null);
  const again = useCallback(() => setCount((value) => value + 1), []), tell: Tell = (text, unmanaged = []) => setNews({ text, unmanaged });
  useEffect(() => { if (news) message.current?.focus(); }, [news]);
  useEffect(() => {
    const request = new AbortController();
    readOrganisation(request.signal).then((answer) => { if (!request.signal.aborted) setState(answer); });
    return () => request.abort();
  }, [count]);
  if (state.kind === "loading") return <p role="status" data-state="organisation.loading">Reading who belongs to your organisation…</p>;
  if (state.kind === "refused") return <section className="card col" data-state="organisation.refused"><h2 className="b">You cannot manage people</h2><p>Owners and administrators of your organisation do this. Your own access is unchanged.</p></section>;
  if (state.kind === "signed_out") return <section className="card col" data-state="organisation.signin"><h2 className="b">Sign in to see this page</h2><p>No name is shown until you do.</p><Link className="btn p wrap" style={control} href={signInHref("/workspace/access/people")}>Sign in</Link></section>;
  if (state.kind === "unavailable") return <section className="card col" data-state="organisation.unavailable"><h2 className="b">This list cannot be read now</h2><p>Nothing was changed. Code: {state.code}</p>
    <button type="button" className="btn p wrap" style={control} onClick={() => { setState({ kind: "loading" }); again(); }}>Try again</button></section>;
  const list = { listStyle: "none", padding: 0, margin: 0, gap: 12 }, open = state.invitations.filter((row) => row.status === "open"), past = state.invitations.filter((row) => row.status !== "open");
  const rows = (items: Invitation[]) => items.map((row) => <InvitationRow key={`${row.id}-${reloads}`} row={row} mine={state.mine} after={again} tell={tell} />);
  return <div className="col" style={{ gap: 16, maxWidth: 760, minWidth: 0 }} data-state="organisation.ready">
    <p className="sm">A role sets the most a person can do. They also need access to each project, which you give on the project&rsquo;s own page. Every change is recorded with your name and the time.</p>
    <button type="button" className="btn wrap" style={control} onClick={() => { setNews(null); setReloads((value) => value + 1); again(); }}>Reload</button>
    {news && <><p ref={message} tabIndex={-1} className="call sm ok" role="status">{news.text}</p>{news.unmanaged.length > 0 && <Unmanaged projects={news.unmanaged} />}</>}
    <Invite key={`invite-${reloads}`} mine={state.mine} after={again} />
    <section className="card col" aria-labelledby="open-invitations"><h2 className="b" id="open-invitations">Open invitations</h2>
      {open.length ? <ul className="col" style={list}>{rows(open)}</ul> : <p className="sm">None.</p>}
      {past.length > 0 && <details className="sm"><summary style={{ padding: "12px 0" }}>Earlier invitations ({past.length})</summary><ul className="col" style={list}>{rows(past)}</ul></details>}</section>
    <h2 className="b" id="members">Members ({state.members.length})</h2>
    <ul className="col" aria-labelledby="members" style={list}>{state.members.map((member) => <MemberCard key={`${member.userId}-${reloads}`} member={member} me={state.me} mine={state.mine} after={again} tell={tell} />)}</ul>
  </div>;
}
