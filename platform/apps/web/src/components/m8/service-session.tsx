"use client";

import { Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { accessOutcome, refusalCode, serviceHeader, type ServiceHeader, type ServiceSessionView } from "@/lib/m8/workspace-access-state";

/**
 * Reads the query string for the header's return address. Only this reader sits inside the Suspense boundary, so
 * the page itself is rendered once rather than again as a fallback copy (duplicate IDs and fields while streaming).
 */
function QueryReader({ onQuery }: { onQuery: (query: string) => void }) {
  const query = useSearchParams().toString();
  useEffect(() => onQuery(query), [query, onQuery]);
  return null;
}

/**
 * Who the header of a service page says is here. A page that reads access itself publishes what it found; for the others
 * (`asks`) the header asks the access check once and uses the status, the user ID and which projects the person may open. It names
 * the project of the address only when that is one of them.
 */
export function useServiceSession(asks: boolean): { header: ServiceHeader; publish: (view: ServiceSessionView) => void; reader: ReactNode } {
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const [view, setView] = useState<ServiceSessionView>({ outcome: "checking" });
  const [online, setOnline] = useState(true);
  const [granted, setGranted] = useState<readonly string[]>([]);
  const publish = useCallback((next: ServiceSessionView) => setView(next), []);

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

  // A new page starts unchecked until its own access reader reports, or until this request is answered.
  useEffect(() => {
    setView({ outcome: "checking" });
    if (!asks || !online) return;
    const request = new AbortController();
    (async () => {
      try {
        const response = await fetch("/api/workspace/access", { cache: "no-store", signal: request.signal });
        const code = response.ok ? null : await refusalCode(response);
        if (request.signal.aborted) return;
        const outcome = accessOutcome(response.status, { online: navigator.onLine, hadSession: false }, code);
        if (outcome !== "current") return setView({ outcome });
        const body = (await response.json().catch(() => null)) as { userId?: unknown; projectIds?: unknown } | null;
        if (request.signal.aborted) return;
        setGranted(Array.isArray(body?.projectIds) ? body.projectIds : []);
        setView(typeof body?.userId === "string" ? { outcome: "current", userId: body.userId, projectId: null } : { outcome: "unavailable" });
      } catch {
        if (!request.signal.aborted) setView({ outcome: navigator.onLine ? "unavailable" : "offline" });
      }
    })();
    return () => request.abort();
  }, [pathname, asks, online]);

  const asked = new URLSearchParams(query).getAll("project"), project = asked.length === 1 && granted.includes(asked[0]!) ? asked[0]! : null;
  const shown: ServiceSessionView = !online ? { outcome: "offline" } : asks && view.outcome === "current" ? { ...view, projectId: project } : view;
  const header = serviceHeader(shown, query ? `${pathname}?${query}` : pathname);
  return { header, publish, reader: <Suspense fallback={null}><QueryReader onQuery={setQuery} /></Suspense> };
}
