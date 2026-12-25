"use client";

// My workspace (#1256): the reader behind /workspace/personal. One access question is asked first; nothing private
// is rendered before it is answered, and a 401 from any later request clears what was shown. The views are chosen
// by the address: ?step=save (the save step), ?run=RUN-0001&v=1 (one saved run), ?view=report (a private report from a
// saved run; ?run= and ?v= then only preselect), otherwise the list of saved runs.
// Personal workspaces are a proposal that no deployment switches on: where they are not offered the page says so.
import { useCallback, useEffect, useState } from "react";
import {
  NOTICE_TEXT, SCOPE_LINE, addressedRun, readWorkspace, type Outcome, type Refusal, type WorkspaceView,
} from "@/lib/m8/personal-workspace";
import { Checking, FirstVisit, SignedOut, Unavailable } from "./first-visit";
import { PersonalReport } from "./personal-report";
import { RunVersions } from "./run-versions";
import { SaveRun } from "./save-run";
import { SavedRuns } from "./saved-runs";
import css from "./personal.module.css";

type Props = { step?: string; run?: string; version?: string; view?: string };

export function PersonalWorkspace({ step, run, version, view }: Props) {
  const [access, setAccess] = useState<Outcome<WorkspaceView> | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void readWorkspace(controller.signal).then((outcome) => { if (!controller.signal.aborted) setAccess(outcome); });
    return () => controller.abort();
  }, [attempt]);
  const retry = useCallback(() => { setAccess(null); setAttempt((n) => n + 1); }, []);
  // Any request that is refused for the whole page (signed out, not offered) replaces the access answer, so the
  // views that held private records unmount.
  const onRefusal = useCallback((refusal: Refusal) => setAccess(refusal), []);
  const onCreated = useCallback((workspace: WorkspaceView) => setAccess({ kind: "ok", data: workspace, replayed: false }), []);

  const saving = step === "save";
  const open = access?.kind === "ok" ? access.data : null;
  const named = run !== undefined || version !== undefined;
  const address = addressedRun(run, version);
  return (
    <div className={css.root} data-testid="personal-workspace" data-access={access?.kind ?? "checking"}>
      <h1 className={css.h1}>My workspace</h1>
      {open && <p className={css.row}><span className={css.pill} data-testid="personal-scope">{SCOPE_LINE}</span></p>}
      <p className={css.notice} role="note" data-testid="personal-notice">{NOTICE_TEXT}</p>
      {saving ? <SaveRun access={access} onCreated={onCreated} onRefusal={onRefusal} onRetry={retry} /> : (
        <>
          {access === null && <Checking />}
          {access?.kind === "signed_out" && <SignedOut step={null} draftKept={false} />}
          {access?.kind === "first_visit" && <FirstVisit onCreated={onCreated} onRefusal={onRefusal} />}
          {access && access.kind !== "ok" && access.kind !== "signed_out" && access.kind !== "first_visit"
            && <Unavailable refusal={access} draftKept={false} onRetry={retry} />}
          {open && view === "report" && <PersonalReport address={address} onRefusal={onRefusal} />}
          {open && view !== "report" && (named
            ? <RunVersions runId={address?.runId ?? null} version={address?.version ?? null} onRefusal={onRefusal} />
            : <SavedRuns workspace={open} onRefusal={onRefusal} />)}
        </>
      )}
    </div>
  );
}
