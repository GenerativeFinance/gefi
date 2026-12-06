"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  workspaceAccess,
  type WorkspaceAccess,
} from "@/lib/m8/workspace-access";

type Selection = { organizationId: string; userId: string; projectId: string };
type AccessState =
  | { kind: "loading" | "signed_out" | "denied" | "unavailable" }
  | {
      kind: "ready";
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
  const [state, setState] = useState<AccessState>({ kind: "loading" });
  const pending = useRef<AbortController | null>(null);
  const requested = useRef<Selection | null>(null);

  const checkAccess = useCallback(
    async (selection: Selection | null = requested.current) => {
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
          if (response.status === 401 || response.status === 403)
            requested.current = null;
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
        const selectionCurrent =
          selection?.organizationId === access.organizationId &&
          selection.userId === access.userId &&
          access.projectIds.includes(selection.projectId);
        const current = selectionCurrent ? selection : null;
        requested.current = current;
        setState({
          kind: "ready",
          access,
          selection: current,
          selectionLost: selection !== null && !selectionCurrent,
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
  }, [checkAccess]);

  const ready = state.kind === "ready" ? state : null;
  const message =
    state.kind !== "ready"
      ? accessMessages[state.kind]
      : state.selectionLost
        ? "Your previous project is no longer available in this session."
        : state.access.projectIds.length === 0
          ? "This session has no authorized projects."
          : state.selection
            ? `Active project ${state.selection.projectId}. The server granted it in this check; the choice is kept in this tab only and is not saved.`
            : "Choose an authorized project.";

  return (
    <div className="space-y-4 rounded-lg border border-slate-700 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Project access</h2>
        <button
          type="button"
          className="rounded-md border border-slate-500 px-3 py-2 text-sm hover:border-cyan-300"
          onClick={() => void checkAccess()}
        >
          Check access again
        </button>
      </div>
      <p role="status" className="break-words">
        {message}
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
      {ready?.selection && <section className="space-y-2" aria-labelledby="permitted-next-step"><h3 id="permitted-next-step" className="font-semibold">Next supported action</h3><p className="text-sm">Inspect cash runs through the supported review interface. It rechecks authorization and asks you to choose the project again; this tab’s choice does not grant access or silently select a demo project.</p><Link className="inline-block rounded-md border border-slate-500 px-3 py-2 text-sm text-cyan-300" href="/reviews/cash">Inspect authorized cash runs</Link></section>}
      <div className="grid gap-2">
        <label htmlFor="authorized-project" className="text-sm font-semibold">
          Project
        </label>
        <select
          id="authorized-project"
          className="w-full min-w-0 rounded-md border border-slate-500 bg-slate-950 px-3 py-2 text-slate-100 sm:max-w-md"
          aria-disabled={!ready?.access.projectIds.length}
          value={ready?.selection?.projectId ?? ""}
          onChange={(event) => {
            if (!ready) return;
            const projectId = event.currentTarget.value;
            if (projectId && !ready.access.projectIds.includes(projectId))
              return;
            const { organizationId, userId } = ready.access;
            void checkAccess(
              projectId ? { organizationId, userId, projectId } : null,
            );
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
