"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import { baselineDraft } from "@/lib/m8/model-workspace";
import {
  workspaceAccess,
  type WorkspaceAccess,
} from "@/lib/m8/workspace-access";
import { accessMessage, accessOutcome, formatCheckedAt, refusalCode, type AccessReason } from "@/lib/m8/workspace-access-state";
import { signInHref } from "@/lib/m8/organization-sign-in";
import { canAdminister } from "@/lib/m8/project-settings";
import { firstSentence } from "@/lib/m8/access-states";
import { MY_WORKSPACE_ENTRY, PERSONAL_HREF } from "@/lib/site/public-entry";

import { currentWorkspaceSelection, workspaceProjectHint, workspaceProjectHref, type WorkspaceSelection as Selection } from "@/lib/m8/workspace-project-link";
import { OpenWorkPanel } from "./open-work";
import { useWorkspace } from "./workspace-provider";
import { usePublishServiceSession } from "./service-frame";
import { useProjectLabels } from "./use-project-names";
type Ready = {
  kind: "ready";
  query: string;
  access: WorkspaceAccess;
  selection: Selection | null;
  selectionLost: boolean;
  /** When the successful answer arrived (G01-S06 "Access last checked"). */
  checkedAt: Date;
};
type AccessState =
  | { kind: "loading" | "signed_out" | "expired" | "denied" | "unavailable" | AccessReason }
  /** Offline keeps the last successful answer of this page, shown with its time and without next-step links. */
  | { kind: "offline"; snapshot: Ready | null }
  | Ready;

/** The pages of one project. Only an owner or administrator can use the last two; the service decides again on each. */
const projectPages = (roles: readonly string[]) => [
  ["/workspace/models", "Inspect project model versions"], ["/workspace/datasets", "Run with a dataset snapshot"],
  ["/venture-round-pack", "Open the venture round pack"], ["/reviews/cash", "Inspect authorized cash runs"], ["/workspace/jobs", "Inspect project jobs"],
  ...(canAdminister(roles) ? [["/workspace/access/project", "Choose who can open it"], ["/workspace/access/settings", "Rename or archive it"]] as const : []),
] as const;

export function WorkspaceAccessPanel({ confirmAssumptionDiscard = false, entryActions = false, openWork = false }: {
  confirmAssumptionDiscard?: boolean;
  /** G01-S04: sign-in, request-access and demo entry links for states without a usable project. */
  entryActions?: boolean;
  /** #1529: also list what waits for this person. A reviewer may have work here and no project to open. */
  openWork?: boolean;
}) {
  return <Suspense fallback={<p role="status">Checking workspace access…</p>}>
    <WorkspaceAccessReader confirmAssumptionDiscard={confirmAssumptionDiscard} entryActions={entryActions} openWork={openWork} />
  </Suspense>;
}

function WorkspaceAccessReader({ confirmAssumptionDiscard, entryActions, openWork }: { confirmAssumptionDiscard: boolean; entryActions: boolean; openWork: boolean }) {
  const { hasEditedAssumptions, setDraft } = useWorkspace();
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const currentQuery = useRef(query);
  currentQuery.current = query;
  const [state, setState] = useState<AccessState>({ kind: "loading" });
  const pending = useRef<AbortController | null>(null);
  const requested = useRef<Selection | null>(null);
  // Per mount only: a 401 after a successful answer on this page is an ended session, not a first visit.
  const hadSession = useRef(false);
  const lastReady = useRef<Ready | null>(null);
  const statusId = useId();
  const entryId = useId();
  const retryButton = useRef<HTMLButtonElement>(null);
  const projectPicker = useRef<HTMLSelectElement>(null);
  const switchDialog = useRef<HTMLDialogElement>(null);
  const [switchTarget, setSwitchTarget] = useState<Selection | null>(null);
  const [discardedFor, setDiscardedFor] = useState<string | null>(null);
  const focusAfterCheck = useRef<"retry" | "picker" | null>(null);
  const publish = usePublishServiceSession();

  const goOffline = useCallback(() => {
    pending.current?.abort();
    setState({ kind: "offline", snapshot: lastReady.current });
  }, []);

  const checkAccess = useCallback(
    async (selection: Selection | null = requested.current) => {
      const search = currentQuery.current;
      const hint = workspaceProjectHint(search);
      pending.current?.abort();
      requested.current = selection;
      // Offline: no request is made.
      if (!navigator.onLine) return goOffline();
      const request = new AbortController();
      pending.current = request;
      setState({ kind: "loading" });

      try {
        const response = await fetch("/api/workspace/access", {
          cache: "no-store",
          signal: request.signal,
        });
        if (!response.ok) {
          const code = await refusalCode(response);
          if (request.signal.aborted) return;
          const outcome = accessOutcome(response.status, { online: navigator.onLine, hadSession: hadSession.current }, code);
          lastReady.current = null;
          if (outcome === "offline") return goOffline();
          setState({ kind: outcome === "current" ? "unavailable" : outcome });
          return;
        }
        const access = workspaceAccess.parse(await response.json());
        if (request.signal.aborted) return;
        const current = currentWorkspaceSelection(access, hint, selection);
        // Retain the prior chooser on identity/grant loss until an explicit choice is made.
        if (current) requested.current = current;
        hadSession.current = true;
        const ready: Ready = {
          kind: "ready",
          query: search,
          access,
          selection: current,
          selectionLost: hint.kind === "project" && current === null,
          checkedAt: new Date(),
        };
        lastReady.current = ready;
        setState(ready);
      } catch {
        if (request.signal.aborted) return;
        lastReady.current = null;
        if (!navigator.onLine) goOffline();
        else setState({ kind: "unavailable" });
      }
    },
    [goOffline],
  );

  useEffect(() => {
    void checkAccess();

    function clearAccess() {
      pending.current?.abort();
      // Nothing from an earlier answer survives a hidden or restored page.
      lastReady.current = null;
      setState({ kind: "loading" });
    }

    function refreshOnVisibility() {
      if (document.visibilityState === "visible") void checkAccess();
      else clearAccess();
    }

    function refreshOnRestore(event: PageTransitionEvent) {
      if (event.persisted) void checkAccess();
    }

    function recheckOnline() {
      void checkAccess();
    }

    document.addEventListener("visibilitychange", refreshOnVisibility);
    window.addEventListener("pagehide", clearAccess);
    window.addEventListener("pageshow", refreshOnRestore);
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", recheckOnline);
    return () => {
      pending.current?.abort();
      document.removeEventListener("visibilitychange", refreshOnVisibility);
      window.removeEventListener("pagehide", clearAccess);
      window.removeEventListener("pageshow", refreshOnRestore);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", recheckOnline);
    };
  }, [checkAccess, goOffline, query]);

  const ready = state.kind === "ready" && state.query === query ? state : null;
  const snapshot = state.kind === "offline" && state.snapshot?.query === query ? state.snapshot : null;
  const shown = ready ?? snapshot;
  const projects = useProjectLabels(shown?.access.projectIds);
  const hint = workspaceProjectHint(query);
  const hintId = hint.kind === "project" ? hint.projectId : null;
  const hasProjects = Boolean(ready?.access.projectIds.length);
  const checking = state.kind === "loading" || (state.kind === "ready" && !ready);

  // The shared service header (G01-S13) shows this answer; it asks nothing itself.
  useEffect(() => {
    if (checking) publish({ outcome: "checking" });
    else if (ready) publish({ outcome: "current", userId: ready.access.userId, projectId: ready.selection?.projectId ?? null });
    else if (state.kind !== "ready" && state.kind !== "loading") publish({ outcome: state.kind });
  }, [checking, ready, state.kind, publish]);

  useEffect(() => {
    if (ready && discardedFor && ready.selection?.projectId !== discardedFor) setDiscardedFor(null);
  }, [ready, discardedFor]);

  useEffect(() => {
    if (checking) return;
    const action = focusAfterCheck.current;
    focusAfterCheck.current = null;
    const focused = document.activeElement;
    if (action === "retry" && ready?.selectionLost && hasProjects && focused === retryButton.current) {
      projectPicker.current?.focus();
    } else if (action === "picker" && focused === document.body) {
      (hasProjects ? projectPicker.current : retryButton.current)?.focus();
    }
  }, [checking, ready, hasProjects]);

  function selectProject(projectId: string) {
    if (!ready || (projectId && !ready.access.projectIds.includes(projectId))) return;
    const { organizationId, userId } = ready.access;
    if (document.activeElement === projectPicker.current) focusAfterCheck.current = "picker";
    pending.current?.abort();
    setState({ kind: "loading" });
    setDiscardedFor(null);
    requested.current = projectId ? { organizationId, userId, projectId } : null;
    const href = projectId ? `${pathname}?${new URLSearchParams({ project: projectId })}` : pathname;
    if (projectId === (hint.kind === "project" ? hint.projectId : null)) void checkAccess();
    else router.push(href, { scroll: false });
  }

  function dismissSwitch() {
    switchDialog.current?.close();
    setSwitchTarget(null);
    (projectPicker.current?.disabled ? retryButton.current : projectPicker.current)?.focus();
  }

  function confirmSwitch() {
    dismissSwitch();
    if (!switchTarget || !ready || switchTarget.organizationId !== ready.access.organizationId ||
        switchTarget.userId !== ready.access.userId || !ready.access.projectIds.includes(switchTarget.projectId)) return;
    setDraft(baselineDraft());
    selectProject(switchTarget.projectId);
    setDiscardedFor(switchTarget.projectId);
  }

  let message: string;
  if (state.kind === "offline") message = accessMessage({ kind: "offline", hint: hintId, checkedAt: snapshot?.checkedAt ?? null });
  else if (!ready) {
    const kind = state.kind === "ready" ? "loading" : state.kind;
    message = kind === "signed_out" || kind === "denied" ? accessMessage({ kind }) : accessMessage({ kind, hint: hintId });
  }
  else if (hint.kind === "invalid") message = accessMessage({ kind: "invalid", projectCount: ready.access.projectIds.length });
  else if (ready.selectionLost && hintId) message = accessMessage({
    kind: "revoked", hint: hintId, projectCount: ready.access.projectIds.length,
    cause: ready.access.projectIds.includes(hintId) ? "identity" : "grant",
  });
  else if (ready.selection) message = accessMessage({ kind: "active", projectId: ready.selection.projectId, discarded: discardedFor === ready.selection.projectId });
  else message = hasProjects ? accessMessage({ kind: "choose", projectCount: ready.access.projectIds.length }) : accessMessage({ kind: "noprojects" });

  // Entry links (G01-S04) only where no project can be used; with projects, the picker is the next step.
  const entry = !entryActions || checking ? null
    : state.kind === "offline" ? (snapshot ? null : "offline")
    : ready ? (hasProjects ? null : "noprojects")
    : state.kind === "ready" ? null : state.kind;
  const returnPath = query ? `${pathname}?${query}` : pathname;
  const checkedAt = shown ? formatCheckedAt(shown.checkedAt) : null;
  const linkClass = "inline-flex min-h-11 items-center rounded-md border border-slate-500 px-3 py-2 text-sm text-cyan-300";

  return (
    <>
    <div className="min-w-0 flex flex-col gap-4 rounded-lg border border-slate-700 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Project access</h2>
        <button
          ref={retryButton}
          type="button"
          aria-describedby={statusId}
          aria-busy={checking || undefined}
          className="min-h-11 w-full rounded-md border border-slate-500 px-3 py-2 text-sm hover:border-cyan-300 sm:w-auto"
          onClick={() => {
            focusAfterCheck.current = "retry";
            void checkAccess();
          }}
        >
          Check access again
        </button>
      </div>
      <p id={statusId} role="status" className="break-words">
        {message}
      </p>
      {/* G01-S06: an unavailable or offline answer is also an alert; focus stays on "Check access again". */}
      {!checking && (state.kind === "unavailable" || state.kind === "identity_unavailable" || state.kind === "offline") && (
        <p role="alert" className="sr-only">{firstSentence(message)}</p>
      )}
      {entry && (
        <section className="flex flex-col gap-3" aria-labelledby={`${entryId}-title`}>
          <h3 id={`${entryId}-title`} className="font-semibold">Ways in</h3>
          <ul className="grid gap-3 sm:grid-cols-2">
            {(entry === "signed_out" || entry === "expired" || entry === "session_revoked" || entry === "mfa_required") && (
              <li className="flex flex-col gap-2 rounded-md border border-slate-700 p-3">
                <p id={`${entryId}-sign-in`} className="text-sm">Your organization signs you in; GeFi keeps no passwords. This link opens the organization sign-in page and brings you back to this address.</p>
                <Link className={`${linkClass} w-full justify-center sm:w-auto sm:self-start`} href={signInHref(returnPath)} aria-describedby={`${entryId}-sign-in`}>
                  Sign in through your organization
                </Link>
              </li>
            )}
            {entry === "denied" && (
              <li className="flex flex-col gap-2 rounded-md border border-slate-700 p-3">
                <p id={`${entryId}-request`} className="text-sm">Tell GeFi which organization you belong to and what you need. Sending a request grants no access.</p>
                <Link className={`${linkClass} w-full justify-center sm:w-auto sm:self-start`} href="/contact?topic=access" aria-describedby={`${entryId}-request`}>
                  Request access
                </Link>
              </li>
            )}
            {entry !== "unavailable" && entry !== "offline" && (
              <li className="flex flex-col gap-2 rounded-md border border-slate-700 p-3">
                <p id={`${entryId}-personal`} className="text-sm">{MY_WORKSPACE_ENTRY}</p>
                <Link className={`${linkClass} w-full justify-center sm:w-auto sm:self-start`} href={PERSONAL_HREF} aria-describedby={`${entryId}-personal`}>
                  Open My workspace
                </Link>
              </li>
            )}
            <li className="flex flex-col gap-2 rounded-md border border-slate-700 p-3">
              <p id={`${entryId}-demo`} className="text-sm">Look around with fictional Northwind Analytics (demo) records. Nothing there is saved or grants access.</p>
              <Link className={`${linkClass} w-full justify-center sm:w-auto sm:self-start`} href="/home" aria-describedby={`${entryId}-demo`}>
                Open the demo workspace
              </Link>
            </li>
          </ul>
        </section>
      )}
      {shown && (
        <dl className="grid grid-cols-1 gap-2 text-sm min-[390px]:grid-cols-2">
          <div className="min-w-0">
            <dt className="font-semibold">Current user ID</dt>
            <dd className="break-all">{shown.access.userId}</dd>
          </div>
          <div className="min-w-0">
            <dt className="font-semibold">Organization ID</dt>
            <dd className="break-all">{shown.access.organizationId}</dd>
          </div>
          <div className="min-w-0">
            <dt className="font-semibold">Returned workspace roles</dt>
            <dd className="break-words">{shown.access.roles.join(", ")}</dd>
          </div>
          <div className="min-w-0">
            <dt className="font-semibold">Projects you can open</dt>
            <dd>{shown.access.projectIds.length ? shown.access.projectIds.length : "None granted"}</dd>
          </div>
          <div className="min-w-0">
            <dt className="font-semibold">Access last checked</dt>
            <dd>{checkedAt}{snapshot && " · not rechecked while offline"}</dd>
          </div>
        </dl>
      )}
      {shown && <p className="text-sm">These workspace roles and projects do not say what you may do in a project. Each page asks the service again.</p>}
      {shown?.selection && (
        <section className="flex flex-col gap-2" aria-labelledby="permitted-next-step">
          <h3 id="permitted-next-step" className="font-semibold">Next supported actions</h3>
          {ready ? <>
            <p className="text-sm">Continue with <span className="break-all font-semibold">{projects.label(shown.selection.projectId)}</span>. Each page checks your current access before it shows anything.</p>
            <div className="flex flex-wrap gap-3">
              {projectPages(shown.access.roles).map(([path, text]) => <Link key={path} className={linkClass} href={workspaceProjectHref(path, shown.selection!.projectId)}>{text}</Link>)}
            </div>
          </> : <>
            <p className="text-sm">Unavailable while offline: access to {shown.selection.projectId} cannot be checked again until the connection returns.</p>
            <div className="flex flex-wrap gap-3">
              <span aria-disabled="true" className="inline-block rounded-md border border-slate-700 px-3 py-2 text-sm text-slate-400">Inspect project model versions · unavailable offline</span>
              <span aria-disabled="true" className="inline-block rounded-md border border-slate-700 px-3 py-2 text-sm text-slate-400">Inspect authorized cash runs · unavailable offline</span>
            </div>
          </>}
        </section>
      )}
      <div className="grid gap-2">
        <label htmlFor="authorized-project" className="text-sm font-semibold">
          Project
        </label>
        <select
          ref={projectPicker}
          id="authorized-project"
          aria-describedby={statusId}
          className="min-h-11 w-full min-w-0 rounded-md border border-slate-500 bg-slate-950 px-3 py-2 text-slate-100 sm:max-w-md"
          disabled={!ready?.access.projectIds.length}
          value={shown?.selection?.projectId ?? ""}
          onChange={(event) => {
            const projectId = event.currentTarget.value;
            if (!ready) return;
            if (confirmAssumptionDiscard && hasEditedAssumptions && projectId && projectId !== ready.selection?.projectId &&
                ready.access.projectIds.includes(projectId)) {
              const { organizationId, userId } = ready.access;
              setSwitchTarget({ organizationId, userId, projectId });
              switchDialog.current?.showModal();
              return;
            }
            selectProject(projectId);
          }}
        >
          <option value="">Select a project</option>
          {shown?.access.projectIds.map((projectId) => (
            <option key={projectId} value={projectId}>
              {projects.label(projectId)}
            </option>
          ))}
        </select>
      </div>
      {shown && shown.access.projectIds.length > 0 && (
        <div role="region" aria-label="Projects returned for this session" tabIndex={0} className="min-w-0 overflow-x-auto rounded-md border border-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">
          <table className="w-full min-w-[30rem] text-left text-sm">
            <caption className="px-3 py-2 text-left text-xs text-slate-300">
              A dash means that the project has no name yet, or that its name could not be read. Names can repeat; IDs cannot.
            </caption>
            <thead>
              <tr className="border-b border-slate-700">
                <th scope="col" className="px-3 py-2">ID</th>
                <th scope="col" className="px-3 py-2">Name</th>
                <th scope="col" className="px-3 py-2">Your access</th>
                <th scope="col" className="px-3 py-2">Action</th>
              </tr>
            </thead>
            <tbody>
              {shown.access.projectIds.map((projectId) => (
                <tr key={projectId} className="border-b border-slate-800 align-top">
                  <td className="max-w-[12rem] break-all px-3 py-2 font-mono">{projectId}</td>
                  <td className="px-3 py-2 break-words">{projects.name(projectId) ?? <><span aria-hidden="true">—</span><span className="sr-only">No name</span></>}</td>
                  <td className="px-3 py-2">{ready ? `Granted · ${checkedAt}` : `Granted at ${checkedAt} · not rechecked`}</td>
                  <td className="px-3 py-2">
                    {ready
                      ? <Link className={`${linkClass} max-w-[14rem] break-all`} href={workspaceProjectHref("/workspace/models", projectId)}>Open models for {projectId}</Link>
                      : <span className="text-slate-400">Unavailable offline</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {confirmAssumptionDiscard && (
        <dialog
          ref={switchDialog}
          aria-labelledby="project-switch-title"
          aria-describedby="project-switch-description"
          className="m-auto w-11/12 max-w-md rounded-lg border border-slate-500 bg-slate-950 p-5 text-slate-100 backdrop:bg-black/70"
          onCancel={(event) => {
            event.preventDefault();
            dismissSwitch();
          }}
        >
          <h3 id="project-switch-title" className="text-lg font-semibold">Discard unsaved assumptions?</h3>
          <p id="project-switch-description" className="my-3 break-words text-sm">
            The Atlas Runway Plan demo has unsaved assumption edits in this tab. Choose “Discard assumptions and switch” to open{" "}
            <span className="break-all">{switchTarget && projects.label(switchTarget.projectId)}</span> without them, or “Keep assumptions” to stay in{" "}
            <span className="break-all">{ready?.selection ? projects.label(ready.selection.projectId) : "the current project"}</span> and keep editing.
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="rounded-md border border-slate-500 px-3 py-2 text-sm" onClick={dismissSwitch}>Keep assumptions</button>
            <button type="button" className="rounded-md border border-cyan-400 px-3 py-2 text-sm" onClick={confirmSwitch}>Discard assumptions and switch</button>
          </div>
        </dialog>
      )}
    </div>
    {openWork && (ready || state.kind === "denied") && <OpenWorkPanel key={ready?.access.userId ?? "denied"} />}
    </>
  );
}
