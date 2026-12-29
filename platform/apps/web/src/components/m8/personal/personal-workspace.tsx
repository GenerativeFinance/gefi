"use client";

// My workspace (#1256): the reader behind /workspace/personal. One access question is asked first; nothing private
// is rendered before it is answered, and a 401 from any later request clears what was shown. So does the answer that
// another account has signed in: every request of an open view names the workspace on screen. The views are chosen
// by the address: ?step=save (the save step), ?run=RUN-0001&v=1 (one saved run), ?view=report (a private report from a
// saved run; ?run= and ?v= then only preselect), otherwise the home view: saved
// runs, report drafts, the person's projects and their own history.
// Every state names its view and says what the space is and who can open it, before and after signing in.
// No deployment switches personal workspaces on yet: where they are not offered the page says so.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCameWithPage } from "@/components/m8/focus-on-mount";
import {
  ABOUT_TEXT, NOTICE_TEXT, SCOPE_LINE, VIEW_NAMES, addressedRun, checkedAgainText, forVisitor, forWorkspace, personalView, readWorkspace,
  type Fetcher, type Outcome, type PersonalView, type Refusal, type WorkspaceView,
} from "@/lib/m8/personal-workspace";
import { Gate, WaysOn, type GateProps } from "./first-visit";
import { PersonalReport } from "./personal-report";
import { RunVersions } from "./run-versions";
import { SaveRun } from "./save-run";
import { SavedRuns } from "./saved-runs";
import { WorkspaceOverview } from "./workspace-overview";
import css from "./personal.module.css";

type Props = { step?: string; run?: string; version?: string; view?: string };

export function PersonalWorkspace({ step, run, version, view }: Props) {
  const name = personalView({ step, run, version, view });
  const [access, setAccess] = useState<Outcome<WorkspaceView> | null>(null);
  const [offered, setOffered] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // The status line: what "Check again", or a refused request, has to say in one view, and whether an answer is still awaited.
  const [again, setAgain] = useState<{ view: PersonalView; busy: boolean; text: string } | null>(null);
  // Whose page this is: the workspace it opened, or the mark of a person who has none yet. "Check again" names that, so it
  // never opens the workspace of someone who has signed in since.
  const opened = useRef<Fetcher | undefined>(undefined);
  // The answer the page stands on. An older request can still be answered after "another account is signed in": that state
  // stays until a full page load, so nothing of the earlier account comes back.
  const standing = useRef<Outcome<WorkspaceView> | null>(null);
  const answer = useCallback((outcome: Outcome<WorkspaceView>) => {
    if (standing.current?.kind === "changed") return;
    standing.current = outcome;
    setAccess(outcome);
    if (outcome.kind === "ok" || outcome.kind === "first_visit") setOffered(true);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void readWorkspace(controller.signal, opened.current).then((outcome) => {
      if (controller.signal.aborted) return;
      answer(outcome);
      setAgain((before) => before && { ...before, busy: false, text: checkedAgainText(outcome) });
    });
    return () => controller.abort();
  }, [attempt, answer]);
  const busy = again?.busy ?? false;
  // The answer on the page stays until the new one arrives, so the button that was pressed keeps focus.
  const retry = useCallback(() => {
    if (busy) return;
    setAgain({ view: name, busy: true, text: "Checking again." });
    setAttempt((n) => n + 1);
  }, [busy, name]);
  // Any request that is refused for the whole page (signed out, not offered) replaces the access answer, so the
  // views that held private records unmount. What an earlier "Check again" said no longer holds then. `said` tells what
  // became of that request, in the view the person is in by then: what replaces the views would not tell.
  const onRefusal = useCallback((refusal: Refusal, said = "") => { setAgain(named.current && { view: named.current, busy: false, text: said }); answer(refusal); }, [answer]);
  // How often this page saved or erased a run. The person may be in another view by the time of the answer: that view then
  // reads its runs again, so it lists the new version and keeps no figure of an erased run.
  const [changes, setChanges] = useState(0);
  const onChanged = useCallback(() => setChanges((n) => n + 1), []);
  const onCreated = useCallback((workspace: WorkspaceView) => { setAgain(null); answer({ kind: "ok", data: workspace, replayed: false }); }, [answer]);

  const open = access?.kind === "ok" ? access.data : null;
  const openId = open?.workspaceId ?? null;
  const asks = useMemo(() => (openId ? forWorkspace(openId) : null), [openId]);
  const visitor = access?.kind === "first_visit" ? access.visitor : null;
  const names = useMemo(() => asks ?? (visitor ? forVisitor(visitor) : null), [asks, visitor]);
  useEffect(() => { if (names) opened.current = names; }, [names]);
  // Another tab can sign out or sign in with another account. The question is asked again when this tab comes back into
  // view, also from the browser's page cache. Only an ended or changed session alters the page; a failed answer does not.
  useEffect(() => {
    if (!names) return;
    let controller = new AbortController();
    const ask = () => {
      controller.abort();
      controller = new AbortController();
      const { signal } = controller;
      void readWorkspace(signal, names).then((outcome) => {
        if (!signal.aborted && (outcome.kind === "signed_out" || outcome.kind === "changed")) onRefusal(outcome);
      });
    };
    const seen = () => { if (document.visibilityState === "visible") ask(); };
    const shown = (event: PageTransitionEvent) => { if (event.persisted) ask(); };
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("pageshow", shown);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("pageshow", shown);
    };
  }, [names, onRefusal]);

  // The heading that names the view takes focus when a person arrives by a link or changes the view. A full page load
  // leaves focus alone, so the first Tab still reaches the skip link.
  const heading = useRef<HTMLHeadingElement>(null);
  const loaded = useCameWithPage();
  const named = useRef<PersonalView | null>(loaded ? name : null);
  useEffect(() => {
    if (named.current === name) return;
    named.current = name;
    heading.current?.focus();
  }, [name]);
  // When an answer takes away the control that had focus, focus goes to the heading of what replaced it, not to the body.
  const held = useRef<Element | null>(null);
  const panelTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (held.current && !held.current.isConnected && document.activeElement === document.body) (panelTitle.current ?? heading.current)?.focus();
  }, [access]);

  const address = addressedRun(run, version);
  const gate: GateProps = { access, offered, busy, said: again?.view === name ? again.text : "", onCreated, onRefusal, onRetry: retry, panelTitle };
  return (
    <div className={css.root} data-testid="personal-workspace" data-access={access?.kind ?? "checking"}
      onFocus={(event) => { held.current = event.target; }} onBlur={() => { held.current = null; }}>
      <h1 ref={heading} tabIndex={-1} className={css.h1}>{VIEW_NAMES[name].heading}</h1>
      <div data-testid="personal-about">{ABOUT_TEXT.map((line) => <p key={line}>{line}</p>)}</div>
      {open && <p className={css.row}><span className={css.pill} data-testid="personal-scope">{SCOPE_LINE}</span></p>}
      <p className={css.notice} role="note" data-testid="personal-notice">{NOTICE_TEXT}</p>
      {name === "save" ? <SaveRun gate={gate} asks={asks} onChanged={onChanged} /> : (
        <>
          {/* Before that, each panel holds these links itself. */}
          {(open || access?.kind === "first_visit") && <WaysOn calculator />}
          <Gate {...gate} view={name} draftId={null} />
          {asks && name === "report" && <PersonalReport asks={asks} address={address} changes={changes} onRefusal={onRefusal} />}
          {asks && name === "run" && <RunVersions asks={asks} runId={address?.runId ?? null} version={address?.version ?? null} onChanged={onChanged} onRefusal={onRefusal} />}
          {open && asks && name === "runs" && (
            <>
              <SavedRuns asks={asks} workspace={open} changes={changes} onRefusal={onRefusal} />
              <WorkspaceOverview asks={asks} changes={changes} onRefusal={onRefusal} />
            </>
          )}
        </>
      )}
    </div>
  );
}
