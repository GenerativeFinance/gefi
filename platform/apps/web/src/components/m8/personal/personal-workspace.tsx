"use client";

// My workspace (#1256): the reader behind /workspace/personal. One access question is asked first; nothing private
// is rendered before it is answered, and a 401 from any later request clears what was shown. The views are chosen
// by the address: ?step=save (the save step), ?run=RUN-0001&v=1 (one saved run), ?view=report (a private report from a
// saved run; ?run= and ?v= then only preselect), otherwise the list of saved runs.
// Every state names its view and says what the space is and who can open it, before and after signing in.
// No deployment switches personal workspaces on yet: where they are not offered the page says so.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  ABOUT_TEXT, NOTICE_TEXT, SCOPE_LINE, VIEW_NAMES, addressedRun, checkedAgainText, personalView, readWorkspace,
  type Outcome, type PersonalView, type Refusal, type WorkspaceView,
} from "@/lib/m8/personal-workspace";
import { Gate, WaysOn, type GateProps } from "./first-visit";
import { PersonalReport } from "./personal-report";
import { RunVersions } from "./run-versions";
import { SaveRun } from "./save-run";
import { SavedRuns } from "./saved-runs";
import css from "./personal.module.css";

type Props = { step?: string; run?: string; version?: string; view?: string };
const never = () => () => {};

export function PersonalWorkspace({ step, run, version, view }: Props) {
  const name = personalView({ step, run, version, view });
  const [access, setAccess] = useState<Outcome<WorkspaceView> | null>(null);
  const [offered, setOffered] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // "Check again", for the view it was pressed in: what the status line says, and whether the answer is still awaited.
  const [again, setAgain] = useState<{ view: PersonalView; busy: boolean; text: string } | null>(null);
  const answer = useCallback((outcome: Outcome<WorkspaceView>) => {
    setAccess(outcome);
    if (outcome.kind === "ok" || outcome.kind === "first_visit") setOffered(true);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void readWorkspace(controller.signal).then((outcome) => {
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
  // views that held private records unmount. What an earlier "Check again" said no longer holds then.
  const onRefusal = useCallback((refusal: Refusal) => { setAgain(null); answer(refusal); }, [answer]);
  const onCreated = useCallback((workspace: WorkspaceView) => { setAgain(null); answer({ kind: "ok", data: workspace, replayed: false }); }, [answer]);

  // The heading that names the view takes focus when a person arrives by a link or changes the view. A full page load
  // leaves focus alone, so the first Tab still reaches the skip link.
  const heading = useRef<HTMLHeadingElement>(null);
  const [loaded] = useState(useSyncExternalStore(never, () => false, () => true));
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

  const open = access?.kind === "ok" ? access.data : null;
  const address = addressedRun(run, version);
  const gate: GateProps = { access, offered, busy, said: again?.view === name ? again.text : "", onCreated, onRefusal, onRetry: retry, panelTitle };
  return (
    <div className={css.root} data-testid="personal-workspace" data-access={access?.kind ?? "checking"}
      onFocus={(event) => { held.current = event.target; }} onBlur={() => { held.current = null; }}>
      <h1 ref={heading} tabIndex={-1} className={css.h1}>{VIEW_NAMES[name].heading}</h1>
      <div data-testid="personal-about">{ABOUT_TEXT.map((line) => <p key={line}>{line}</p>)}</div>
      {open && <p className={css.row}><span className={css.pill} data-testid="personal-scope">{SCOPE_LINE}</span></p>}
      <p className={css.notice} role="note" data-testid="personal-notice">{NOTICE_TEXT}</p>
      {/* Before that, each panel holds these links itself. In the save step the form and the saved record link to the calculator. */}
      {(open || access?.kind === "first_visit") && <WaysOn calculator={!(open && name === "save")} />}
      {name === "save" ? <SaveRun gate={gate} /> : (
        <>
          <Gate {...gate} view={name} draftKept={false} />
          {open && name === "report" && <PersonalReport address={address} onRefusal={onRefusal} />}
          {open && name === "run" && <RunVersions runId={address?.runId ?? null} version={address?.version ?? null} onRefusal={onRefusal} />}
          {open && name === "runs" && <SavedRuns workspace={open} onRefusal={onRefusal} />}
        </>
      )}
    </div>
  );
}
