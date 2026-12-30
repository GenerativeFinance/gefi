"use client";
import { useEffect, useMemo, useState } from "react";
import { projectLabel, readProjectNames } from "@/lib/m8/projects";

const NONE: ReadonlyMap<string, string> = new Map();

/**
 * How to print each project that the person can open now: its name and ID, or the ID alone while the name is unknown. The
 * names go with the list: a page that withholds its projects, or gets a shorter list, has no name left of the others.
 */
export function useProjectLabels(projectIds: readonly string[] | null | undefined): { name: (id: string) => string | null; label: (id: string) => string } {
  const key = JSON.stringify(projectIds ?? []);
  const [read, setRead] = useState<{ key: string; names: ReadonlyMap<string, string> }>({ key: "[]", names: NONE });
  useEffect(() => {
    const ids = JSON.parse(key) as string[], request = new AbortController();
    if (!ids.length) { setRead({ key, names: NONE }); return; }
    void readProjectNames(ids, request.signal).then((names) => { if (!request.signal.aborted) setRead({ key, names }); });
    return () => request.abort();
  }, [key]);
  const names = read.key === key ? read.names : NONE;
  return useMemo(() => ({ name: (id) => names.get(id) ?? null, label: (id) => projectLabel(id, names.get(id)) }), [names]);
}
