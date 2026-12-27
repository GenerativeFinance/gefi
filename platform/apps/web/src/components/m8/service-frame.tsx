"use client";

// G01-S13: the three service pages (/workspace, /workspace/access, /workspace/models) and the organization sign-in
// hand-off share the workspace shell. The header shows what the page's own access check found; it makes no request
// of its own on pages that already read access, so the owner API sees no extra calls. Other (services) routes keep
// the earlier site header unchanged.
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, Suspense, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Nav } from "@/components/nav";
import { PrototypeLabel } from "@/components/web-mode";
import { accessOutcome, refusalCode, serviceHeader, type ServiceSessionView } from "@/lib/m8/workspace-access-state";
import { Shell, type Axis } from "./shell";

type Publish = (view: ServiceSessionView) => void;
const ServiceSessionContext = createContext<Publish>(() => {});

/** Pages report their access outcome to the header. Outside a service frame (for example /admin) this is a no-op. */
export function usePublishServiceSession(): Publish {
  return useContext(ServiceSessionContext);
}

const PAGES: Record<string, string> = {
  "/workspace": "Model workspace",
  "/workspace/access": "Authorized workspace",
  "/workspace/access/sign-in": "Sign in through your organization",
  "/workspace/access/settings": "Project name and archive",
  "/workspace/models": "Authorized models",
  "/workspace/model-uses": "Models in use",
  "/workspace/runs": "Run record",
  "/workspace/access/project": "Project access",
  "/workspace/access/people": "Organisation people",
  "/workspace/backtests": "Project backtests",
};

/** Provenance of the service pages: records come from the owner API, never from the demo fixtures. */
const SERVICE_AXES: Axis[] = [
  { icon: "db", label: "Data", value: "Owner-authorized records" },
  { icon: "cpu", label: "Compute", value: "None on this page" },
  { icon: "shield", label: "Verification", value: "Access checked per page" },
  { icon: "flag", label: "Environment", value: "Owner API · deployment not asserted" },
];

/** Service pages without an access reader of their own. */
const SELF_CHECKED = new Set(["/workspace", "/workspace/access/sign-in", "/workspace/access/project", "/workspace/access/people", "/workspace/runs"]);

export function ServiceFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const label = PAGES[pathname];
  if (!label) return (
    <>
      {/* Bypass the header links (WCAG 2.4.1), as the public and workspace layouts already do. */}
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:text-slate-950">
        Skip to content
      </a>
      <Nav />
      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 py-8 focus:outline-none"><PrototypeLabel />{children}</main>
    </>
  );
  return <ServiceShell pathname={pathname} label={label}>{children}</ServiceShell>;
}

/**
 * Reads the query string for the header's return address. Only this reader sits inside the Suspense boundary, so
 * the page itself is rendered once rather than again as a fallback copy (duplicate IDs and fields while streaming).
 */
function QueryReader({ onQuery }: { onQuery: (query: string) => void }) {
  const query = useSearchParams().toString();
  useEffect(() => onQuery(query), [query, onQuery]);
  return null;
}

function ServiceShell({ pathname, label, children }: { pathname: string; label: string; children: ReactNode }) {
  const [query, setQuery] = useState("");
  const [view, setView] = useState<ServiceSessionView>({ outcome: "checking" });
  const [online, setOnline] = useState(true);
  const publish = useCallback<Publish>((next) => setView(next), []);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  // A new page starts unchecked until its own access reader reports. /workspace, the sign-in hand-off and the run record have no
  // reader, so the header asks the access check once (only the status and the user ID are used).
  useEffect(() => {
    setView({ outcome: "checking" });
    if (!SELF_CHECKED.has(pathname) || !online) return;
    const request = new AbortController();
    (async () => {
      try {
        const response = await fetch("/api/workspace/access", { cache: "no-store", signal: request.signal });
        const code = response.ok ? null : await refusalCode(response);
        if (request.signal.aborted) return;
        const outcome = accessOutcome(response.status, { online: navigator.onLine, hadSession: false }, code);
        if (outcome !== "current") return setView({ outcome });
        const body = (await response.json().catch(() => null)) as { userId?: unknown } | null;
        if (request.signal.aborted) return;
        setView(typeof body?.userId === "string" ? { outcome: "current", userId: body.userId, projectId: null } : { outcome: "unavailable" });
      } catch {
        if (!request.signal.aborted) setView({ outcome: navigator.onLine ? "unavailable" : "offline" });
      }
    })();
    return () => request.abort();
  }, [pathname, online]);

  const header = serviceHeader(online ? view : { outcome: "offline" }, query ? `${pathname}?${query}` : pathname);
  const crumbs = ["Projects", label];
  return (
    <ServiceSessionContext.Provider value={publish}>
      <Suspense fallback={null}><QueryReader onQuery={setQuery} /></Suspense>
      <Shell active="projects" serviceScope crumbs={crumbs} session={header}
        role={header.identity === "Signed out" ? "Signed-out visitor" : "Project member"} axes={SERVICE_AXES.map(axis => axis.label === "Compute" && pathname === "/workspace/backtests" ? { ...axis, value: "Backtests on the owner API" } : axis)}>{children}</Shell>
    </ServiceSessionContext.Provider>
  );
}
