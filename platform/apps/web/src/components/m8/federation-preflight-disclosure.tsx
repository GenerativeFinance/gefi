"use client";
import { useEffect, useRef, type ReactNode } from "react";

/**
 * The /federations disclosure around the separate dataset preflight. Choosing a
 * version inside it is a same-route navigation that remounts the preflight, which
 * dropped keyboard focus to the page body. When the selected version changes
 * while this page stays mounted, keep the disclosure open and return focus to the
 * version selector. Nothing moves on a full load or on arrival from another page.
 */
export function FederationPreflightDisclosure({
  selected,
  summary,
  children,
}: {
  selected?: string;
  summary: string;
  children: ReactNode;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const shown = useRef(selected);
  useEffect(() => {
    if (shown.current === selected) return;
    shown.current = selected;
    const root = details.current;
    if (!root) return;
    root.open = true;
    (root.querySelector<HTMLElement>('select[name="dataset"]') ?? root.querySelector<HTMLElement>("summary"))?.focus();
  }, [selected]);
  return (
    <details ref={details} className="card col">
      <summary>{summary}</summary>
      {children}
    </details>
  );
}
