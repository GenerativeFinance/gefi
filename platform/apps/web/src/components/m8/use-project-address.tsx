"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";

const RECORDS = ["report", "application"] as const;
/** The one record that the address names inside its project. The service decides whether the person may read it. */
export function addressedRecord(name: (typeof RECORDS)[number]): string {
  const asked = new URLSearchParams(window.location.search).getAll(name);
  return asked.length === 1 && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(asked[0]!) ? asked[0]! : "";
}

/** Names the opened record in the address, so that a reload, a shared link and the return from sign-in open it again. */
export function nameRecord(name: (typeof RECORDS)[number], id: string) {
  const query = new URLSearchParams(window.location.search);
  if (id) query.set(name, id); else query.delete(name);
  window.history.replaceState(null, "", `${window.location.pathname}${query.size ? `?${query}` : ""}`);
}

/**
 * Keeps the chosen project in the address (?project=), so a shared link, a reload, Back and the return from sign-in open
 * the same project. The address is a hint: only a project the service listed for this person is ever chosen from it.
 */
export function useProjectAddress(ids: readonly string[] | null, current: string, choose: (id: string) => void) {
  const pathname = usePathname(), asked = useSearchParams().getAll("project"), wanted = asked.length === 1 ? asked[0]! : "";
  const latest = useRef({ current, choose });
  useEffect(() => { latest.current = { current, choose }; });
  useEffect(() => {
    if (!ids || wanted === latest.current.current) return;
    const next = ids.includes(wanted) ? wanted : "";
    if (next || latest.current.current) latest.current.choose(next);
  }, [ids, wanted]);
  function remember(id: string) {
    const query = new URLSearchParams(window.location.search);
    if (query.getAll("project").join() === id) return;
    if (id) query.set("project", id); else query.delete("project");
    // A record named in the address belongs to the project before.
    for (const name of RECORDS) query.delete(name);
    window.history.pushState(null, "", query.size ? `${pathname}?${query}` : pathname);
  }
  return { remember, unlisted: ids !== null && asked.length > 0 && !ids.includes(wanted) && wanted !== current };
}

export const UnlistedProject = () => <p className="sm" role="status">The project in the address is not one you can open now. Choose one from the list, or ask its owner to check your access.</p>;
