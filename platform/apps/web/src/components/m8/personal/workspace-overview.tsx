"use client";

// My workspace (#1256): what stands below the saved runs on the home view. Report drafts and the history are the
// person's own and come from the personal service. Projects belong to an organization and come from its access check:
// they are named here so that a person finds them, and nothing of a project is copied into My workspace.
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { activityLine, erasedRuns, readActivity } from "@/lib/m8/personal-activity";
import { partNames, reportHref } from "@/lib/m8/personal-report";
import { listDrafts } from "@/lib/m8/personal-stored-report";
import { readWorkspace, runHref, savedAtText, type Fetcher, type Outcome, type Refusal } from "@/lib/m8/personal-workspace";
import { listProjects, projectLabel, type ProjectRow } from "@/lib/m8/projects";
import css from "./personal.module.css";

type Props = { asks: Fetcher; changes: number; onRefusal: (refusal: Refusal) => void };
type Read<T> = (signal: AbortSignal, asks: Fetcher) => Promise<Outcome<T>>;

/** One list of the home view, read again after a save or an erasure. The old answer stays until the new one is here, so "Read again" keeps focus. */
function useList<T>(read: Read<T>, { asks, changes, onRefusal }: Props) {
  const [state, setState] = useState<Outcome<T> | null>(null);
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    void read(controller.signal, asks).then((outcome) => {
      if (controller.signal.aborted) return;
      // Signed out or another account: the whole page changes state and every list is dropped.
      if (outcome.kind === "signed_out" || outcome.kind === "changed") return onRefusal(outcome);
      setState(outcome);
      setBusy(false);
    });
    return () => controller.abort();
  }, [read, asks, attempt, changes, onRefusal]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, busy, retry };
}

function Section<T>({ id, title, reading, absent, list, children }: {
  id: string; title: string; reading: string; absent: string; list: ReturnType<typeof useList<T>>; children: (data: T) => ReactNode;
}) {
  const { state, busy, retry } = list;
  // The answer to "Read again" takes the button away: focus then goes to this heading, not to the body.
  // It moves in the same step as the button leaves, so focus is never without a place.
  const heading = useRef<HTMLHeadingElement>(null), pressed = useRef(false);
  useLayoutEffect(() => {
    if (busy || !pressed.current) return;
    pressed.current = false;
    if (document.activeElement === document.body) heading.current?.focus();
  }, [busy]);
  return (
    <section className={css.panel} aria-labelledby={id} data-testid={id}>
      <h2 id={id} ref={heading} tabIndex={-1} className={css.h2}>{title}</h2>
      {state === null && <p role="status">{reading}</p>}
      {state?.kind === "not_found" && <p>{absent}</p>}
      {state && state.kind !== "ok" && state.kind !== "not_found" && (
        <>
          <p className={`${css.message} ${css.warn}`} role="alert">{"reason" in state ? state.reason : "The service did not answer."}</p>
          <div className={css.row}><button type="button" className={css.button} aria-disabled={busy} onClick={() => { if (busy) return; pressed.current = true; retry(); }}>{busy ? "Reading" : "Read again"}</button></div>
        </>
      )}
      {state?.kind === "ok" && children(state.data)}
    </section>
  );
}

function ReportDrafts(props: Props) {
  return (
    <Section id="personal-drafts" title="Private reports" reading="Reading your report drafts." absent="This service keeps no report drafts." list={useList(listDrafts, props)}>
      {({ reports }) => reports.length === 0 ? (
        <>
          <p>No report draft. A report is made from a run you saved.</p>
          <div className={css.row}><Link className={css.link} href={reportHref()}>Start a private report</Link></div>
        </>
      ) : (
        <>
          <p className={css.muted}>The latest version of each draft, newest first. Only you can open them, and nobody else has reviewed them.</p>
          <div className={css.scroll} role="region" tabIndex={0} aria-label="Report drafts in My workspace">
            <table className={css.table}>
              <thead><tr><th scope="col">Draft</th><th scope="col">Made from</th><th scope="col">Parts</th><th scope="col">Saved</th></tr></thead>
              <tbody>
                {reports.map((draft) => (
                  <tr key={draft.recordId}>
                    <th scope="row" className={css.whole}>{draft.displayId} v{draft.version}</th>
                    <td className={css.whole}>{draft.source.runId} v{draft.source.version}</td>
                    <td>{partNames(draft.contents).join(", ")}</td>
                    <td>{savedAtText(draft.savedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={css.row}><Link className={css.link} href={reportHref()}>Reopen a draft or start another</Link></div>
        </>
      )}
    </Section>
  );
}

function Activity(props: Props) {
  return (
    <Section id="personal-activity" title="Your activity" reading="Reading your history." absent="This service keeps no history for you." list={useList(readActivity, props)}>
      {({ events, total }) => {
        const erased = erasedRuns(events);
        return (
          <>
            <p className={css.muted}>What you saved, checked or erased here, newest first. Opening a page is not recorded.</p>
            <ul className={css.history}>
              {events.map((event, index) => {
                const { text, run } = activityLine(event);
                return (
                  <li key={`${total - index}`}>
                    <time dateTime={event.at}>{savedAtText(event.at)}</time>
                    {run && !erased.has(run.id) ? <Link className={css.link} href={runHref(run.id, run.version)}>{text}</Link> : <span>{text}</span>}
                  </li>
                );
              })}
            </ul>
            {total > events.length && <p className={css.muted}>The latest {events.length} of {total} are listed.</p>}
          </>
        );
      }}
    </Section>
  );
}

const PROJECTS_UNREAD = "Your projects could not be read just now. This does not mean that you have none.";
/** The projects of the account that opened this workspace: the workspace is asked for again after the list, so another person's list is never shown here. */
const readProjects: Read<ProjectRow[]> = async (signal, asks) => {
  const listed = await listProjects(signal), still = await readWorkspace(signal, asks);
  if (still.kind === "signed_out" || still.kind === "changed") return still;
  if (still.kind !== "ok") return { kind: "unconfirmed", status: null, reason: PROJECTS_UNREAD };
  if (listed.ok) return { kind: "ok", data: listed.projects, replayed: false };
  // A personal sign-in is no member of an organization, so the project routes refuse it. My workspace itself is still open.
  return listed.status === 401 || listed.status === 403 || listed.status === 404 ? { kind: "not_found" } : { kind: "unconfirmed", status: listed.status, reason: PROJECTS_UNREAD };
};

const WORK = [
  { name: "Files", path: "/data/uploads" }, { name: "Jobs", path: "/workspace/jobs" }, { name: "Reports", path: "/reports/institutional" },
] as const;

function Projects(props: Props) {
  return (
    <Section id="personal-projects" title="Projects and datasets" reading="Reading your projects."
      absent="This sign-in cannot open projects. They belong to an organization, and its administrator gives access." list={useList(readProjects, props)}>
      {(projects) => (
        <>
          <p className={css.muted}>Projects belong to an organization, and so do their datasets. My workspace holds no files, and nothing you save here is added to a project.</p>
          {projects.length === 0 ? (
            <>
              <p>You have no project yet. Ask its administrator for access, or see what you can open now.</p>
              <div className={css.row}><Link className={css.link} href="/workspace/access">Check your access</Link></div>
            </>
          ) : (
            <ul className={css.history}>
              {projects.map(({ id, name }) => (
                <li key={id}>
                  <span className={css.projectName}>{projectLabel(id, name)}</span>
                  <span className={css.row}>
                    {WORK.map((work) => (
                      <Link key={work.path} className={css.link} href={`${work.path}?project=${encodeURIComponent(id)}`}>{work.name}<span className="sr-only"> of {name ?? id}</span></Link>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Section>
  );
}

export function WorkspaceOverview(props: Props) {
  return <><ReportDrafts {...props} /><Projects {...props} /><Activity {...props} /></>;
}
