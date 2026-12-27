"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";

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
    window.history.pushState(null, "", query.size ? `${pathname}?${query}` : pathname);
  }
  return { remember, unlisted: ids !== null && asked.length > 0 && !ids.includes(wanted) && wanted !== current };
}

export const UnlistedProject = () => <p className="sm" role="status">The project in the address is not one you can open now. Choose one from the list, or ask its owner to check your access.</p>;
