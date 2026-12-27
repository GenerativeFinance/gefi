"use client";

// #1276 / #82: the name of one project and its archive, and the list of projects it is chosen from. The address names
// the project, so a reload or a shared link asks for the same one after the session is checked again. The service decides
// who may read, rename or archive: controls are shown to owners and administrators only, and nothing is called renamed
// or archived without the service's record of it.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode, type Ref, type RefObject } from "react";
import { firstSentence } from "@/lib/m8/access-states";
import { recordedTime } from "@/lib/m8/authorized-cash";
import { signInHref } from "@/lib/m8/organization-sign-in";
import {
  ARCHIVE_FACTS, NAME_LIMIT, SETTINGS_ROUTE, WHO_CAN, archiveProject, canAdminister, loadSettings, nameProblem, recheckArchive, recheckRename,
  renameProject, type ArchivedProject, type ArchiveResult, type Loaded, type ProjectNames, type RenameResult, type SentName,
} from "@/lib/m8/project-settings";
import { NO_ANSWER } from "@/lib/m8/service-state-copy";
import { accessMessage } from "@/lib/m8/workspace-access-state";
import { workspaceProjectHint, workspaceProjectHref } from "@/lib/m8/workspace-project-link";
import { usePublishServiceSession } from "./service-frame";

type ListView = Extract<Loaded, { kind: "list" }>;
type ProjectView = Extract<Loaded, { kind: "project" }>;
/** The request that ended a view. `lost`: it had no clear answer, so whether it was carried out stays open. */
type Ended = { what: "rename" | "archive"; lost: boolean };
type MissingView = { kind: "missing"; projectId: string; after?: Ended };
type AccessView = { kind: "signed_out" | "expired" | "denied" | "unavailable" | "offline"; after?: Ended };
type View = { kind: "checking" } | AccessView | ListView | ProjectView | MissingView | { kind: "archived"; record: ArchivedProject };
/** Typed text that was not sent, with the version of the name it was typed for. Kept in memory for one user and project. */
type Draft = { owner: string; text: string; base: number };
type Note = { tone: "ok" | "wa"; lead: string; text: ReactNode; again?: () => void };
/** What the page gives the project shown on it. */
type Page = {
  landing: RefObject<HTMLElement | null>; draft: RefObject<Draft | null>;
  send: <T>(request: () => Promise<T>) => Promise<T | null>; show: (projectId: string, next: View, moveFocus: boolean) => void;
};

const FIELD = "project-name";
const DENIED = "This session does not have workspace access. You are signed in, but the service refused: your account is not a member of the organization, or its role may not read project names. Ask your organization administrator to confirm your membership and role, then check again.";
const UNAVAILABLE = `${NO_ANSWER.text} No project is shown rather than something out of date. Check again in a moment.`;
/** m8.css gives buttons 38 px, and its rules win over utility classes, so the 44 px target is set on the element. */
const tall = { minHeight: 44 };
const focused = "focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-[var(--prit)]";
const ownerOf = ({ userId, names }: ProjectView) => `${userId} ${names.projectId}`;

const Name = ({ children }: { children: string }) => <bdi>“{children}”</bdi>;
const Id = ({ children }: { children: string }) => <span className="mono any">{children}</span>;
/** Which version a name is, when it was given and by whom. A person is known here only by the ID the service returns. */
const Given = ({ row, userId }: { row: ProjectNames["history"][number]; userId: string | null }) => (
  <>Version {row.revision} · {recordedTime(row.createdAt)} · by user ID <Id>{row.actorId}</Id>{row.actorId === userId && " (you)"}</>
);
/** The first sentence says what is the case, the rest explains it. `then` is said in between. */
function Said({ text, then }: { text: string; then?: string }) {
  const lead = firstSentence(text);
  return <><b>{lead}</b>{then && ` ${then}`}{text.slice(lead.length)}</>;
}
/** The heading that takes focus after a step on this page. */
const Heading = ({ id, landing, children }: { id: string; landing: Ref<HTMLElement>; children: ReactNode }) => (
  <h2 id={id} ref={landing as Ref<HTMLHeadingElement>} tabIndex={-1} className={`any text-xl font-semibold ${focused}`}>{children}</h2>
);

export function ProjectSettings() {
  const query = useSearchParams().toString();
  const hint = workspaceProjectHint(query);
  const projectId = hint.kind === "project" ? hint.projectId : null;
  const [view, setView] = useState<View>({ kind: "checking" });
  const [userId, setUserId] = useState<string | null>(null);
  const publish = usePublishServiceSession();
  const reading = useRef<AbortController | null>(null);
  const hadSession = useRef(false);
  /** The request that is waiting for its answer. Until it is there nothing else is sent, read or taken off the page. */
  const writing = useRef<Promise<unknown> | null>(null);
  /** An answer that came while the tab was away. It stays until it has been seen. */
  const unseen = useRef(false);
  const draft = useRef<Draft | null>(null);
  /** The view a request ended in when the project is not found from then on, and who sent it. */
  const ending = useRef<{ userId: string | null; view: View } | null>(null);
  const root = useRef<HTMLDivElement>(null), landing = useRef<HTMLElement>(null);
  /** What takes focus once the next view is there. An outcome always does, the rest not when focus is outside this part. */
  const move = useRef<"outcome" | "heading" | "field" | null>(null);
  const address = useRef({ query, projectId });

  const read = useCallback(async () => {
    reading.current?.abort();
    if (!navigator.onLine) return setView({ kind: "offline" });
    const { signal } = reading.current = new AbortController();
    setView({ kind: "checking" });
    await writing.current;
    if (signal.aborted) return;
    const next = await loadSettings(query, signal);
    if (signal.aborted) return;
    if (next.kind !== "list" && next.kind !== "project" && next.kind !== "missing") {
      setUserId(null);
      return setView({ kind: next.kind === "signed_out" && hadSession.current ? "expired" : next.kind });
    }
    hadSession.current = true;
    setUserId(next.kind === "list" ? next.access.userId : next.userId);
    // Still not found, for the same person: what their request led to is shown again, not a guess at the reason.
    if (next.kind === "missing" && ending.current?.userId === next.userId) return setView(ending.current.view);
    ending.current = null;
    const typed = draft.current;
    if (typed && next.kind === "project" && (typed.owner !== ownerOf(next) || typed.text.trim() === next.names.name)) draft.current = null;
    setView(next);
  }, [query]);

  useEffect(() => {
    // Another project or the list was chosen on this page: its heading takes focus once it is there. A page load moves none.
    if (address.current.query !== query) { move.current = "heading"; ending.current = null; }
    address.current = { query, projectId };
    void read();
    return () => reading.current?.abort();
  }, [query, projectId, read]);

  // As on the other signed-in pages, nothing read earlier survives a hidden tab or a lost connection: it is read again.
  useEffect(() => {
    // What had focus goes away. The field gets it back, anything else hands it to the heading of what comes next.
    const keepPlace = () => {
      const at = document.activeElement;
      if (at?.id === FIELD) move.current = "field";
      else if (root.current?.contains(at)) move.current = "heading";
    };
    const drop = (next: View) => {
      if (writing.current) return;
      reading.current?.abort();
      keepPlace();
      setView(next);
    };
    const again = () => {
      if (writing.current) return;
      keepPlace();
      void read();
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return drop({ kind: "checking" });
      if (!unseen.current) again();
      unseen.current = false;
    };
    const onOffline = () => drop({ kind: "offline" });
    const onRestore = (event: PageTransitionEvent) => { if (event.persisted) again(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onRestore);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", again);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onRestore);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", again);
    };
  }, [read]);

  const failed = view.kind === "signed_out" || view.kind === "expired" || view.kind === "denied" || view.kind === "unavailable" || view.kind === "offline";
  const outcome = view.kind === "checking" || failed ? view.kind : userId ? "current" : "denied";
  const openId = view.kind === "project" ? view.names.projectId : null;
  useEffect(() => {
    publish(outcome === "current" ? { outcome, userId: userId!, projectId: openId } : { outcome });
  }, [outcome, userId, openId, publish]);

  useEffect(() => {
    const to = move.current;
    if (view.kind === "checking" || (to === "field" && view.kind !== "project")) return;
    move.current = null;
    // Someone who has gone on to the search field of the header by then keeps typing there.
    const at = document.activeElement, here = at === document.body || root.current?.contains(at);
    if (to === "outcome" || (to && here)) (to === "field" ? document.getElementById(FIELD) : landing.current)?.focus();
  }, [view]);

  /** Sends one request at a time: a second press while one is on its way sends nothing. */
  async function send<T>(request: () => Promise<T>): Promise<T | null> {
    if (writing.current) return null;
    const sent = writing.current = request();
    const result = await sent;
    writing.current = null;
    unseen.current = document.visibilityState === "hidden";
    return result;
  }
  /** Shows what a request led to. Someone who has moved on by then keeps their page, which was read after the answer. */
  function show(id: string, next: View, moveFocus: boolean) {
    if (address.current.projectId !== id) return;
    reading.current?.abort();
    if (moveFocus) move.current = "outcome";
    if (next.kind === "expired" || next.kind === "denied") setUserId(null);
    ending.current = next.kind === "missing" || next.kind === "archived" ? { userId, view: next } : null;
    setView(next);
  }
  const checkAgain = () => { move.current = "heading"; void read(); };

  const message = view.kind === "checking" ? "Checking workspace access…"
    : view.kind === "denied" ? DENIED : view.kind === "unavailable" ? UNAVAILABLE
    : view.kind === "signed_out" ? accessMessage({ kind: "signed_out" })
    : view.kind === "expired" ? accessMessage({ kind: "expired", hint: null })
    : view.kind === "offline" ? accessMessage({ kind: "offline", hint: null, checkedAt: null })
    : view.kind === "list" ? `${view.rows.length} ${view.rows.length === 1 ? "project" : "projects"} listed.`
    : view.kind === "project" ? "The project is shown."
    : view.kind === "missing" && !view.after ? "Project not found." : ""; // after a request the focused heading says it

  return (
    <div ref={root} className="flex min-w-0 flex-col gap-4" data-testid="project-settings" data-view={view.kind}>
      {projectId && view.kind !== "archived" && (
        <p><Link className="btn" style={tall} href={SETTINGS_ROUTE}>All projects</Link></p>
      )}
      {/* One status line for every state, so each answer is announced where the last one was. */}
      <div className={failed ? "card col" : view.kind === "checking" ? undefined : "sr-only"}>
        <p role="status" ref={failed ? (landing as Ref<HTMLParagraphElement>) : undefined} tabIndex={failed ? -1 : undefined}
          className={failed ? focused : undefined} data-testid="project-settings-status">
          {failed ? <Said text={message} then={view.after && endedText(view.after)} /> : message}
        </p>
        {failed && (
          <div className="row">
            {(view.kind === "signed_out" || view.kind === "expired") && (
              <Link className="btn p" style={tall} href={signInHref(query ? `${SETTINGS_ROUTE}?${query}` : SETTINGS_ROUTE)}>Sign in through your organization</Link>
            )}
            <button type="button" className="btn" style={tall} onClick={checkAgain}>Check again</button>
          </div>
        )}
      </div>
      {view.kind === "list" && <ProjectList view={view} landing={landing} onAgain={checkAgain} />}
      {view.kind === "project" && <ProjectPanel key={view.names.projectId} view={view} page={{ landing, draft, send, show }} />}
      {view.kind === "missing" && <MissingProject view={view} landing={landing} onAgain={checkAgain} />}
      {view.kind === "archived" && <ArchivedPanel record={view.record} landing={landing} />}
    </div>
  );
}

/** Said when nothing came back, an error did, or an answer that is no record. The request may have been carried out. */
const UNCLEAR = "There was no clear answer to your request";
const endedText = ({ what, lost }: Ended) => {
  const done = what === "rename" ? "renamed" : "archived";
  return lost ? `${UNCLEAR}, so this page cannot say whether the project was ${done}.` : `The project was not ${done} by your request.`;
};

function ProjectList({ view: { rows, access, badLink }, landing, onAgain }: { view: ListView; landing: Ref<HTMLElement>; onAgain: () => void }) {
  return (
    <section className="card col" aria-labelledby="project-list">
      <Heading id="project-list" landing={landing}>Your projects</Heading>
      {badLink && <div className="call wa" role="alert"><p><Said text={accessMessage({ kind: "invalid", projectCount: rows.length })} /></p></div>}
      {rows.length > 0 && <>
        <p className="mu">{canAdminister(access.roles) ? "Choose a project to rename or archive it." : "Choose a project to see its name and its earlier names."}</p>
        <ul>
          {rows.map((row) => (
            <li key={row.projectId} className="border-t border-[var(--ln)]">
              <Link className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 py-2.5" href={workspaceProjectHref(SETTINGS_ROUTE, row.projectId)}>
                <bdi className={row.name ? "any font-semibold" : undefined}>{row.name ?? (row.read ? "No name yet" : "Name could not be read")}</bdi>
                <span className="mono sm mu any">{row.projectId}</span>
              </Link>
            </li>
          ))}
        </ul>
      </>}
      {rows.length === 0 && !badLink && <p><Said text={accessMessage({ kind: "noprojects" })} /></p>}
      <p className="sm mu">Archived projects are not listed.</p>
      {(rows.length === 0 || rows.some((row) => !row.read)) && (
        <div className="row"><button type="button" className="btn" style={tall} onClick={onAgain}>Check again</button></div>
      )}
    </section>
  );
}

function ProjectPanel({ view, page: { landing, draft, send, show } }: { view: ProjectView; page: Page }) {
  const { names, userId } = view, { projectId } = names, owner = ownerOf(view);
  // Text typed for an earlier version of the name comes back with a word about the newer one, never silently on top of it.
  const [text, setText] = useState(() => draft.current?.text ?? names.name ?? "");
  const [base, setBase] = useState(() => draft.current?.base ?? names.revision);
  const [problem, setProblem] = useState<string | null>(null);
  const [renameNote, setRenameNote] = useState<Note | null>(() => base === names.revision ? null : changedNote("The name has changed.", names, userId));
  const [archiveNote, setArchiveNote] = useState<Note | null>(null);
  /** The version of the name that the box was ticked for. Under another name the box is empty again. */
  const [ticked, setTicked] = useState<number | null>(null);
  const [unticked, setUnticked] = useState(false);
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState<"rename" | "archive" | "check" | null>(null);
  /** An archive request had no answer. From then on "not found" may be its effect. */
  const unsure = useRef(false);
  const field = useRef<HTMLInputElement>(null), tick = useRef<HTMLInputElement>(null);
  const renameBox = useRef<HTMLDivElement>(null), archiveBox = useRef<HTMLDivElement>(null), refusedBox = useRef<HTMLParagraphElement>(null);
  const [focusBox, setFocusBox] = useState<"rename" | "archive" | "refused" | null>(null);
  const confirmed = ticked === names.revision, administers = view.administers && !refused;
  const current = names.history.at(-1), earlier = names.history.slice(0, -1).reverse();

  useEffect(() => {
    if (!focusBox) return;
    ({ rename: renameBox, archive: archiveBox, refused: refusedBox })[focusBox].current?.focus();
    setFocusBox(null);
  }, [focusBox]);

  async function run<T>(what: "rename" | "archive" | "check", request: () => Promise<T>, done: (result: T) => void) {
    setBusy(what);
    const result = await send(request);
    if (result === null) return;
    setBusy(null);
    done(result);
  }
  /** The answers after which this project is not on the page any more, or its controls are not. */
  function ended(result: RenameResult | ArchiveResult, what: Ended["what"]): boolean {
    if (result.kind === "not_allowed") {
      setRefused(true);
      setFocusBox("refused");
      return true;
    }
    if (result.kind !== "signed_out" && result.kind !== "denied" && result.kind !== "not_found") return false;
    const after = { what, lost: result.lost || (what === "archive" && unsure.current) };
    show(projectId, result.kind === "not_found" ? { kind: "missing", projectId, after }
      : { kind: result.kind === "denied" ? "denied" : "expired", after }, true);
    return true;
  }

  /** The project has another name now. Text that was typed for the earlier one stays, with a word about it. */
  function follow(next: ProjectNames) {
    show(projectId, { ...view, names: next }, false);
    if (next.revision === names.revision) return;
    const typed = draft.current?.text.trim();
    if (typed && typed !== names.name && typed !== next.name) return setRenameNote(changedNote("The name has changed.", next, userId));
    draft.current = null;
    setText(next.name ?? "");
    setBase(next.revision);
    setProblem(null);
    setRenameNote(null);
  }

  function type(value: string) {
    setText(value);
    setProblem(null);
    draft.current = { owner, text: value, base };
  }
  function rename(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const wrong = nameProblem(text, names.name);
    setProblem(wrong);
    // A word about someone else's name stays until the text is sent. A word about a success does not stay beside a mistake.
    setRenameNote((note) => wrong && note?.tone === "wa" ? note : null);
    if (wrong) return field.current?.focus();
    const sent = { name: text.trim(), revision: names.revision };
    void run("rename", () => renameProject(projectId, sent), (result) => renamed(result, sent));
  }
  function renamed(result: RenameResult, sent: SentName) {
    if (ended(result, "rename")) return;
    if ("names" in result) {
      show(projectId, { ...view, names: result.names }, false);
      setArchiveNote(null); // the project answered, so it is open: an earlier "may be archived" is out of date
    }
    if (result.kind === "renamed" || result.kind === "same") {
      // Text that was typed after this name was sent stays. It is a new wish, on top of this version.
      if (draft.current && draft.current.text.trim() !== sent.name) draft.current.base = result.names.revision;
      else { draft.current = null; setText(result.names.name ?? ""); }
      setBase(result.names.revision);
      return setRenameNote(result.kind === "same"
        ? { tone: "ok", lead: "The project already has this name.", text: "Your request changed nothing." }
        : { tone: "ok", lead: "Renamed.", text: <>
            {result.lost && `${UNCLEAR}, so this page read the name again. `}
            The project is now called <Name>{sent.name}</Name> (version {result.names.revision}).
          </> });
    }
    setRenameNote(result.kind === "conflict" ? changedNote("Not renamed.", result.names, userId, " first")
      : result.kind === "replaced" ? changedNote("Renamed, then renamed again.", result.names, userId, " after that", <><Name>{sent.name}</Name> was recorded as version {result.revision}. </>)
      : result.kind === "not_renamed" ? { tone: "wa", lead: "Not renamed so far.",
          text: `${UNCLEAR}, so this page read the name again. It was still the earlier one. Your text is still in the field, and you can send it again.` }
      : result.kind === "unknown" ? { tone: "wa", lead: "Not confirmed.",
          text: `${UNCLEAR}, and the name could not be read again. The project may have the new name or still the earlier one.`,
          again: () => void run("check", () => recheckRename(projectId, sent), (next) => renamed(next, sent)) }
      : { tone: "wa", lead: "Not renamed.", text: "The service did not accept this request and changed nothing. Your text is still in the field." });
    setFocusBox("rename");
  }

  function choose(sure: boolean) {
    if (busy === "archive") return; // the request for this tick is on its way
    setTicked(sure ? names.revision : null);
    setUnticked(false);
  }
  function archive() {
    if (busy) return;
    if (!confirmed) return archived({ kind: "not_confirmed" });
    setArchiveNote(null);
    void run("archive", () => archiveProject(projectId, ticked), archived);
  }
  function archived(result: ArchiveResult) {
    if (ended(result, "archive")) return;
    if (result.kind === "archived") return show(projectId, { kind: "archived", record: result.record }, true);
    if (result.kind === "not_confirmed") {
      setUnticked(true);
      return tick.current?.focus();
    }
    // Sending it once more is a new choice, so the box is ticked again for it.
    setTicked(null);
    if (result.kind === "still_open" || result.kind === "unknown") unsure.current = true;
    if ("names" in result) follow(result.names);
    setArchiveNote(result.kind === "still_open" ? { tone: "wa", lead: "Not archived so far.", text: <>
        {UNCLEAR}, so this page read the project again. It was still open. You can send the request again.
        {result.names.revision !== names.revision && <> <NowCalled names={result.names} userId={userId} /></>}
      </> }
      : result.kind === "changed" ? { tone: "wa", lead: "Not archived.", text: <>
          <NowCalled names={result.names} userId={userId} when=" in the meantime" /> To archive it under this name, open the part above and tick the box again.
        </> }
      : result.kind === "unknown" ? { tone: "wa", lead: "Not confirmed.",
          text: `${UNCLEAR}, and the project could not be read again. It may be archived or still open.`,
          again: () => void run("check", () => recheckArchive(projectId), archived) }
      : { tone: "wa", lead: "Not archived.", text: "The service did not accept this request and changed nothing." });
    setFocusBox("archive");
  }

  return (
    <>
      <section className="card col" aria-labelledby="project-heading">
        <Heading id="project-heading" landing={landing}>{names.name ? <bdi>{names.name}</bdi> : "Project without a name"}</Heading>
        <dl className="kvs">
          <dt>Project ID</dt><dd><Id>{projectId}</Id></dd>
          {current && <><dt>This name</dt><dd className="sm"><Given row={current} userId={userId} /></dd></>}
        </dl>
      </section>
      {administers ? (
        <section className="card col" style={{ gap: 12 }} aria-labelledby="project-rename">
          <h3 id="project-rename" className="text-base font-semibold">{names.name ? "Rename this project" : "Name this project"}</h3>
          <p>The project ID stays the same, so runs, reports and evidence still point to this project. Pages that list your projects show the new name. Records made earlier keep the ID.</p>
          <form className="col" style={{ gap: 12 }} onSubmit={rename} noValidate>
            {renameNote && renameNote.tone !== "ok" && <NoteBox note={renameNote} box={renameBox} busy={busy} />}
            <div className="flex flex-col gap-1">
              <label htmlFor={FIELD} className="font-semibold">Project name</label>
              <input ref={field} id={FIELD} type="text" autoComplete="off" dir="auto" readOnly={busy !== null} value={text} onChange={(event) => type(event.target.value)}
                className="min-h-11 w-full px-3 py-2" style={problem ? { borderColor: "var(--bad)" } : undefined}
                aria-invalid={problem ? true : undefined} aria-describedby={`${problem ? "project-name-problem " : ""}project-name-hint`} />
              {problem && <p id="project-name-problem" role="alert" className="bad-t">{problem} Nothing was sent.</p>}
              <p id="project-name-hint" className="sm mu">1 to {NAME_LIMIT} characters.</p>
            </div>
            <div className="row">
              <button type="submit" className="btn p" style={tall} aria-disabled={busy !== null}>
                {busy === "rename" ? "Sending…" : base !== names.revision ? "Rename anyway" : names.name ? "Rename project" : "Name project"}
              </button>
            </div>
          </form>
          <div role="status" className="empty:-mt-3">{renameNote?.tone === "ok" && <p className="any" data-testid="rename-done"><b className="ok-t">{renameNote.lead}</b> {renameNote.text}</p>}</div>
        </section>
      ) : (
        <p ref={refusedBox} tabIndex={-1} role={refused ? "alert" : undefined} className={`call ${focused}`} data-testid="who-can">
          <span>{refused && <><b>Nothing was changed.</b> The service answered that your role does not allow this. </>}{WHO_CAN}</span>
        </p>
      )}
      <section className="card col" aria-labelledby="project-earlier">
        <h3 id="project-earlier" className="text-base font-semibold">Earlier names</h3>
        {earlier.length ? (
          <ul>
            {earlier.map((row) => (
              <li key={row.revision} className="border-t border-[var(--ln)] py-2.5">
                <bdi className="any block font-semibold">{row.name}</bdi>
                <span className="sm mu"><Given row={row} userId={userId} /></span>
              </li>
            ))}
          </ul>
        ) : <p className="mu">There are no earlier names.</p>}
      </section>
      {administers && (
        <section className="card col" style={{ gap: 12 }} aria-labelledby="project-archive">
          <h3 id="project-archive" className="text-base font-semibold">Archive this project</h3>
          <p>Closes the project for everyone, including you. This cannot be undone.</p>
          {/* Not a form: Enter on the box must not send this. Closing the part, or a new name, empties the box. */}
          <details key={names.revision}>
            <summary className="py-3" onClick={() => choose(false)}>See what happens, then archive</summary>
            <div className="col" style={{ gap: 12 }}>
              <dl className="kvs">
                {ARCHIVE_FACTS.map((fact) => <div key={fact.label} className="contents"><dt>{fact.label}</dt><dd>{fact.text}</dd></div>)}
              </dl>
              <label className="any flex min-h-11 items-start gap-3 py-2">
                <input ref={tick} type="checkbox" className={`mt-0.5 size-5 flex-none accent-[var(--pri)] ${focused}`} checked={confirmed}
                  onChange={(event) => choose(event.target.checked)} aria-describedby={unticked ? "project-archive-problem" : undefined} />
                <span className="min-w-0">Archive {names.name ? <Name>{names.name}</Name> : "the project without a name"} (project ID <Id>{projectId}</Id>). I know that it cannot be opened again.</span>
              </label>
              {unticked && <p id="project-archive-problem" role="alert" className="bad-t">Tick the box first. Nothing was sent.</p>}
              {/* The second press of a double click lands on the row, which must not start a selection. */}
              <div className="row select-none">
                <button type="button" className="btn d" style={tall} aria-disabled={busy !== null} onClick={archive}>
                  {busy === "archive" ? "Sending…" : <span>Archive {names.name ? <Name>{names.name}</Name> : <Id>{projectId}</Id>}</span>}
                </button>
              </div>
            </div>
          </details>
          {/* Outside the part that closes, so closing it while the service works hides no answer. */}
          {archiveNote && <NoteBox note={archiveNote} box={archiveBox} busy={busy} />}
        </section>
      )}
    </>
  );
}

/** Another name is in the record: who gave it, and which one it is. */
const NowCalled = ({ names, userId, when }: { names: ProjectNames; userId: string | null; when?: string }) => (
  <>
    {names.history.at(-1)?.actorId === userId ? "The project was renamed from your own account" : "Someone else renamed the project"}{when}.
    It is now called <Name>{names.name ?? ""}</Name> (version {names.revision}).
  </>
);
/** The person's text stays, and sending it on top of the other name is their choice. */
function changedNote(lead: string, names: ProjectNames, userId: string | null, when?: string, recorded?: ReactNode): Note {
  return { tone: "wa", lead, text: <>{recorded}<NowCalled names={names} userId={userId} when={when} /> Your text is still in the field. To use it instead, choose Rename anyway.</> };
}

function NoteBox({ note, box, busy }: { note: Note; box: Ref<HTMLDivElement>; busy: string | null }) {
  return (
    <div ref={box} tabIndex={-1} role="alert" className={`call wa flex-wrap ${focused}`} data-testid="note">
      <p className="any min-w-0 basis-full"><b>{note.lead}</b> {note.text}</p>
      {note.again && <button type="button" className="btn" style={tall} aria-disabled={busy !== null} onClick={note.again}>{busy === "check" ? "Checking…" : "Check again"}</button>}
    </div>
  );
}

const ABSENT = "The service does not find a project with this ID for you. It may be archived, it may never have existed, or you may have no access to it. The service gives the same answer in each case.";
const GONE = "The service does not find the project any more. That is what an archived project answers, so it may have been archived in the meantime. It is also the answer when your access has ended.";
const LOST = `${UNCLEAR}, so this page asked for the project again, and the service does not find it. That is what an archived project answers. It is also the answer when your access has ended, so this page does not call the project archived.`;

function MissingProject({ view: { projectId, after }, landing, onAgain }: { view: MissingView; landing: Ref<HTMLElement>; onAgain: () => void }) {
  const lost = after?.what === "archive" && after.lost;
  return (
    <section className="card col" aria-labelledby="project-missing">
      <Heading id="project-missing" landing={landing}>{lost ? "Not confirmed: the project may be archived" : "Project not found"}</Heading>
      <p>{lost ? LOST : after ? `${endedText(after)} ${GONE}` : ABSENT}</p>
      <dl className="kvs"><dt>Project ID</dt><dd><Id>{projectId}</Id></dd></dl>
      {after && <p>If it was archived, <Link href="/admin/activity">organization activity</Link> lists <span className="mono">project.archived</span> with this ID.</p>}
      <div className="row"><button type="button" className="btn" style={tall} onClick={onAgain}>Check again</button></div>
    </section>
  );
}

/** Shown from the service's record only. */
function ArchivedPanel({ record: { projectId, name, archivedAt }, landing }: { record: ArchivedProject; landing: Ref<HTMLElement> }) {
  return (
    <section className="card col" aria-labelledby="project-archived">
      <Heading id="project-archived" landing={landing}>{name ? <Name>{name}</Name> : <Id>{projectId}</Id>} was archived</Heading>
      <p>The project is closed for everyone. Its records and its activity entries are kept.</p>
      <dl className="kvs">
        <dt>Project ID</dt><dd><Id>{projectId}</Id></dd>
        <dt>Archived</dt><dd>{recordedTime(archivedAt)} (the service’s time)</dd>
      </dl>
      <div className="row"><Link className="btn p" style={tall} href={SETTINGS_ROUTE}>All projects</Link></div>
    </section>
  );
}
