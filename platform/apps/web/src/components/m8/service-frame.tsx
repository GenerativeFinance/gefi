"use client";

// G01-S13: the service pages share the workspace shell. The header shows what the page's own access check found; on pages
// that already read access it makes no request, so the owner API sees no extra calls. /federation and the sign-in forwarding
// page keep the site header.
import { usePathname } from "next/navigation";
import { createContext, useContext, type ReactNode } from "react";
import { Nav } from "@/components/nav";
import { PrototypeLabel } from "@/components/web-mode";
import { DESTINATIONS } from "@/lib/m8/navigation";
import type { ServiceSessionView } from "@/lib/m8/workspace-access-state";
import { useServiceSession } from "./service-session";
import { Shell, type Axis, type ShellSession } from "./shell";

type Publish = (view: ServiceSessionView) => void;
const ServiceSessionContext = createContext<Publish>(() => {});

/** Pages report their access outcome to the header. Outside a service frame (for example /admin) this is a no-op. */
export function usePublishServiceSession(): Publish {
  return useContext(ServiceSessionContext);
}

const PAGES: Record<string, string> = {
  "/workspace": "Model workspace",
  "/workspace/access": "Authorized workspace",
  "/workspace/access/settings": "Project name and archive",
  "/workspace/models": "Authorized models",
  "/workspace/model-uses": "Models in use",
  "/workspace/runs": "Run record",
  "/workspace/access/project": "Project access",
  "/workspace/access/people": "Organisation people",
  "/workspace/backtests": "Project backtests",
  "/workspace/jobs": "Project jobs",
  "/workspace/datasets": "Run with a dataset",
  "/workspace/personal": "My workspace",
};
/** The sidebar entry of each service page that has one of its own; the others belong to Projects. */
const KEYS = Object.fromEntries(DESTINATIONS.filter(item => item.href in PAGES).map(item => [item.href, item.key]));

/** Provenance of the service pages: records come from the owner API, never from the demo fixtures. */
const SERVICE_AXES: Axis[] = [
  { icon: "db", label: "Data", value: "Owner-authorized records" },
  { icon: "cpu", label: "Compute", value: "None on this page" },
  { icon: "shield", label: "Verification", value: "Access checked per page" },
  { icon: "flag", label: "Environment", value: "Owner API · deployment not asserted" },
];

const BACKTESTS = "/workspace/backtests";
const BACKTEST_AXES = SERVICE_AXES.map(axis => axis.label === "Compute" ? { ...axis, value: "Backtests on the owner API" } : axis);

/**
 * My workspace has its own account and its own gate, which the page shows. An organisation session says nothing about it,
 * so the header names the space and no person.
 */
const PERSONAL = "/workspace/personal";
const PERSONAL_HEADER: ShellSession = { identity: "Private space", project: "My workspace", projectHref: PERSONAL, action: null, announce: "" };
const PERSONAL_AXES: Axis[] = [
  { icon: "db", label: "Data", value: "Your own saved runs, synthetic only" },
  { icon: "cpu", label: "Compute", value: "In your browser" },
  { icon: "shield", label: "Verification", value: "Not reviewed by anyone else" },
  { icon: "flag", label: "Environment", value: "Private service · deployment not asserted" },
];

/** Service pages without an access reader of their own. */
const SELF_CHECKED = new Set(["/workspace", "/workspace/jobs", "/workspace/datasets", "/workspace/access/project", "/workspace/access/people", "/workspace/runs"]);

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

function ServiceShell({ pathname, label, children }: { pathname: string; label: string; children: ReactNode }) {
  const personal = pathname === PERSONAL;
  const { header, publish, reader } = useServiceSession(SELF_CHECKED.has(pathname));
  return (
    <ServiceSessionContext.Provider value={publish}>
      {reader}
      <Shell active={KEYS[pathname] ?? "projects"} serviceScope crumbs={personal ? [label] : ["Projects", label]} session={personal ? PERSONAL_HEADER : header}
        role={!personal && header.identity === "Signed out" ? "Signed-out visitor" : personal ? "Yourself" : "Project member"} axes={personal ? PERSONAL_AXES : pathname === BACKTESTS ? BACKTEST_AXES : SERVICE_AXES}>{children}</Shell>
    </ServiceSessionContext.Provider>
  );
}
