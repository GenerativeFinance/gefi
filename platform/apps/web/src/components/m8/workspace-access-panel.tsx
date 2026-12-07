"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  workspaceAccess,
  type WorkspaceAccess,
} from "@/lib/m8/workspace-access";

import { currentWorkspaceSelection, workspaceProjectHint, workspaceProjectHref, type WorkspaceSelection as Selection } from "@/lib/m8/workspace-project-link";
type AccessState =
  | { kind: "loading" | "signed_out" | "denied" | "unavailable" }
  | {
      kind: "ready";
      query: string;
      access: WorkspaceAccess;
      selection: Selection | null;
      selectionLost: boolean;
    };

const accessMessages = {
  loading: "Checking workspace access…",
  signed_out:
    "A current browser session is required. Sign in through your organization and check again.",
  denied: "This session does not have workspace access.",
  unavailable:
    "The workspace access service is unavailable. Try checking again.",
};

export function WorkspaceAccessPanel() {
  return <Suspense fallback={<p role="status">Checking workspace access…</p>}><WorkspaceAccessReader /></Suspense>;
}

function WorkspaceAccessReader() {
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const currentQuery = useRef(query);
  currentQuery.current = query;
  const [state, setState] = useState<AccessState>({ kind: "loading" });
  const pending = useRef<AbortController | null>(null);
  const requested = useRef<Selection | null>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const projectPicker = useRef<HTMLSelectElement>(null);
  const focusAfterCheck = useRef<"retry" | "picker" | null>(null);

  const checkAccess = useCallback(
    async (selection: Selection | null = requested.current) => {
      const search = currentQuery.current;
      const hint = workspaceProjectHint(search);
      pending.current?.abort();
      const request = new AbortController();
      pending.current = request;
      requested.current = selection;
      setState({ kind: "loading" });

      try {
        const response = await fetch("/api/workspace/access", {
          cache: "no-store",
          signal: request.signal,
        });
        if (!response.ok) {
          if (request.signal.aborted) return;
          setState({
            kind:
              response.status === 401
                ? "signed_out"
                : response.status === 403
                  ? "denied"
                  : "unavailable",
          });
          return;
        }
        const access = workspaceAccess.parse(await response.json());
        if (request.signal.aborted) return;
        const current = currentWorkspaceSelection(access, hint, selection);
        // Retain the prior chooser on identity/grant loss until an explicit choice is made.
        if (current) requested.current = current;
        setState({
          kind: "ready",
          query: search,
          access,
          selection: current,
          selectionLost: hint.kind === "project" && current === null,
        });
      } catch {
        if (!request.signal.aborted) setState({ kind: "unavailable" });
      }
    },
    [],
  );

  useEffect(() => {
    void checkAccess();

    function clearAccess() {
      pending.current?.abort();
      setState({ kind: "loading" });
    }

    function refreshOnVisibility() {
      if (document.visibilityState === "visible") void checkAccess();
      else clearAccess();
    }

    function refreshOnRestore(event: PageTransitionEvent) {
      if (event.persisted) void checkAccess();
    }

    document.addEventListener("visibilitychange", refreshOnVisibility);
    window.addEventListener("pagehide", clearAccess);
    window.addEventListener("pageshow", refreshOnRestore);
    return () => {
      pending.current?.abort();
      document.removeEventListener("visibilitychange", refreshOnVisibility);
      window.removeEventListener("pagehide", clearAccess);
      window.removeEventListener("pageshow", refreshOnRestore);
    };
  }, [checkAccess, query]);

  const ready = state.kind === "ready" && state.query === query ? state : null;
  const hint = workspaceProjectHint(query);
  const hasProjects = Boolean(ready?.access.projectIds.length);

  useEffect(() => {
    if (state.kind === "loading" || (state.kind === "ready" && !ready)) return;
    const action = focusAfterCheck.current;
    focusAfterCheck.current = null;
    const focused = document.activeElement;
    if (action === "retry" && ready?.selectionLost && hasProjects && focused === retryButton.current) {
      projectPicker.current?.focus();
    } else if (action === "picker" && focused === document.body) {
      (hasProjects ? projectPicker.current : retryButton.current)?.focus();
    }
  }, [state.kind, ready, hasProjects]);

  let message: string;
  if (!ready) message = accessMessages[state.kind === "ready" ? "loading" : state.kind];
  else if (hint.kind === "invalid") message = "The project link is invalid or ambiguous.";
  else if (ready.selectionLost) {
    message = "Your previous project is no longer available in this session.";
    if (!hasProjects) message += " This session has no authorized projects.";
  }
  else if (ready.selection) message = `Active project ${ready.selection.projectId}. This link preserves your choice; every reader checks current access again.`;
  else message = hasProjects ? "Choose an authorized project." : "This session has no authorized projects.";

  const recovery = state.kind === "denied"
    ? "Ask your organization administrator to confirm your GeFi profile and workspace membership, then check access again."
    : ready && !hasProjects
      ? "Ask the project owner to grant you access, then check access again."
      : ready && (hint.kind === "invalid" || ready.selectionLost)
        ? "Choose an authorized project below. If you still need the previous project, ask its owner to confirm your access."
        : null;

  return (
    <div className="space-y-4 rounded-lg border border-slate-700 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Project access</h2>
        <button
          ref={retryButton}
          type="button"
          className="rounded-md border border-slate-500 px-3 py-2 text-sm hover:border-cyan-300"
          onClick={() => {
            focusAfterCheck.current = "retry";
            void checkAccess();
          }}
        >
          Check access again
        </button>
      </div>
      <p role="status" className="break-words">
        {message}{recovery && ` ${recovery}`}
      </p>
      {ready && (
        <dl className="grid gap-2 text-sm">
          <div>
            <dt className="font-semibold">Current user ID</dt>
            <dd className="break-all">{ready.access.userId}</dd>
          </div>
          <div>
            <dt className="font-semibold">Organization ID</dt>
            <dd className="break-all">{ready.access.organizationId}</dd>
          </div>
          <div>
            <dt className="font-semibold">Returned workspace roles</dt>
            <dd className="break-words">{ready.access.roles.join(", ")}</dd>
          </div>
        </dl>
      )}
      {ready && <p className="text-sm">Identifiers are shown because this response supplies no approved display names. These workspace roles and project IDs do not specify a project role, permission list or authority to change access. No administrative operation is authorized by this reader.</p>}
      {ready?.selection && (
        <section className="space-y-2" aria-labelledby="permitted-next-step">
          <h3 id="permitted-next-step" className="font-semibold">Next supported actions</h3>
          <p className="text-sm">Continue with this project. Each reader checks your current access before showing its model versions or cash runs.</p>
          <div className="flex flex-wrap gap-3">
            <Link className="inline-block rounded-md border border-slate-500 px-3 py-2 text-sm text-cyan-300" href={workspaceProjectHref("/workspace/models", ready.selection.projectId)}>Inspect project model versions</Link>
            <Link className="inline-block rounded-md border border-slate-500 px-3 py-2 text-sm text-cyan-300" href={workspaceProjectHref("/reviews/cash", ready.selection.projectId)}>Inspect authorized cash runs</Link>
          </div>
        </section>
      )}
      <div className="grid gap-2">
        <label htmlFor="authorized-project" className="text-sm font-semibold">
          Project
        </label>
        <select
          ref={projectPicker}
          id="authorized-project"
          className="w-full min-w-0 rounded-md border border-slate-500 bg-slate-950 px-3 py-2 text-slate-100 sm:max-w-md"
          disabled={!ready?.access.projectIds.length}
          value={ready?.selection?.projectId ?? ""}
          onChange={(event) => {
            if (!ready) return;
            const projectId = event.currentTarget.value;
            if (projectId && !ready.access.projectIds.includes(projectId))
              return;
            const { organizationId, userId } = ready.access;
            if (document.activeElement === event.currentTarget) focusAfterCheck.current = "picker";
            pending.current?.abort();
            setState({ kind: "loading" });
            requested.current = projectId ? { organizationId, userId, projectId } : null;
            const href = projectId ? `${pathname}?${new URLSearchParams({ project: projectId })}` : pathname;
            if (projectId === (hint.kind === "project" ? hint.projectId : null)) void checkAccess();
            else router.push(href, { scroll: false });
          }}
        >
          <option value="">Select a project</option>
          {ready?.access.projectIds.map((projectId) => (
            <option key={projectId} value={projectId}>
              {projectId}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
