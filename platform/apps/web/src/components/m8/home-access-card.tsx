"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { workspaceAccess } from "@/lib/m8/workspace-access";
import { workspaceProjectHref } from "@/lib/m8/workspace-project-link";
import { accessMessage } from "@/lib/m8/workspace-access-state";
import { ROLE_UNAVAILABLE, homeAccess, workspaceRoleText, type HomeAccess } from "@/lib/m8/home-start";

/**
 * "Open a permitted project" on Home (G01-S09 member / expired, G01-S15 role states). One read of the existing access
 * check; it re-runs only on "Check access again" or when the connection returns. Roles and project IDs are shown
 * exactly as returned; no last project is remembered and the demo perspective never stands in for a role.
 */
export function HomeAccessCard({ offline }: { offline: boolean }) {
  const [access, setAccess] = useState<HomeAccess>({ kind: "checking" });
  const sequence = useRef(0);
  const check = useCallback(async (signal?: AbortSignal) => {
    const current = ++sequence.current;
    const live = () => current === sequence.current && !signal?.aborted;
    if (!navigator.onLine) {
      setAccess({ kind: "offline" });
      return;
    }
    setAccess({ kind: "checking" });
    let status: number | null = null;
    let body: { roles: string[]; projectIds: string[] } | null = null;
    try {
      const response = await fetch("/api/workspace/access", { cache: "no-store", signal });
      status = response.status;
      if (response.ok) {
        const parsed = workspaceAccess.safeParse(await response.json().catch(() => null));
        body = parsed.success ? parsed.data : null;
      } else await response.body?.cancel();
    } catch {
      status = null;
    }
    if (live()) setAccess(homeAccess(status, body, navigator.onLine));
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void check(controller.signal);
    return () => controller.abort();
  }, [check]);
  // Going offline replaces the read with plain text; coming back online checks again.
  const wasOffline = useRef(false);
  useEffect(() => {
    if (offline) {
      wasOffline.current = true;
      sequence.current += 1;
      setAccess({ kind: "offline" });
    } else if (wasOffline.current) {
      wasOffline.current = false;
      void check();
    }
  }, [offline, check]);
  const role = workspaceRoleText(access);
  return (
    <section className="card col" aria-labelledby="h-permitted">
      <h2 id="h-permitted">Open a permitted project</h2>
      <p>
        Real projects come from your organization&apos;s grants. Checking
        them needs a signed-in session. A demo perspective, such as
        &ldquo;Model builder&rdquo;, only changes page emphasis; it does not
        sign you in or grant access.
      </p>
      <div className="col" data-testid="home-access" aria-busy={access.kind === "checking"}>
        {access.kind === "checking" && <p className="sm mu">Checking project access…</p>}
        {access.kind === "offline" && (
          <p className="sm">You are offline, so project access cannot be checked. No project or role is shown until the connection returns.</p>
        )}
        {access.kind === "member" && (
          <>
            <h3 className="b">Continue in a permitted project</h3>
            <p className="sm">
              Your session is current. Your access is checked again when you open a project. Local work in this tab is kept.
            </p>
            {access.projectIds.length ? (
              <ul className="home-projects">
                {access.projectIds.map((projectId) => (
                  <li key={projectId}>
                    <Link href={workspaceProjectHref("/workspace/access", projectId)}>Open project {projectId}</Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="sm">{accessMessage({ kind: "noprojects" })}</p>
            )}
          </>
        )}
        {access.kind === "signed_out" && (
          <>
            <h3 className="b">You are signed out — the demo still works</h3>
            <p className="sm">
              Nothing from an earlier session is shown. Local demo work in this tab is kept; check project access to sign in again.
            </p>
          </>
        )}
        {access.kind === "denied" && <p className="sm">{accessMessage({ kind: "denied" })}</p>}
        {access.kind === "unknown" && (
          <>
            <h3 className="b">{ROLE_UNAVAILABLE.heading}</h3>
            <p className="sm">{ROLE_UNAVAILABLE.text}</p>
            <button type="button" className="btn" onClick={() => void check()}>Check access again</button>
          </>
        )}
        {role && (
          <div className="col" data-testid="home-role">
            <p className="sm"><b>{role.label}</b></p>
            {role.notes.map((note) => <p key={note} className="xs mu">{note}</p>)}
            {access.kind === "member" && <Link className="sm" href="/workspace/access">See project access</Link>}
          </div>
        )}
        <p className="sr-only" role="status">{announce(access)}</p>
      </div>
      <Link className="btn" href="/workspace/access">
        Check project access
      </Link>
    </section>
  );
}

function announce(access: HomeAccess) {
  switch (access.kind) {
    case "checking": return "";
    case "offline": return "Offline: project access not checked.";
    case "member": return `Project access checked: ${access.projectIds.length} ${access.projectIds.length === 1 ? "project" : "projects"} returned.`;
    case "signed_out": return "Project access checked: signed out.";
    case "denied": return "Project access checked: no workspace membership.";
    case "unknown": return "Project access could not be checked.";
  }
}
