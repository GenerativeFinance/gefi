"use client";
import { useEffect, useRef, type FormEvent, type ReactNode } from "react";

/**
 * The /federations disclosure around the separate dataset preflight. Choosing a
 * version inside it is a same-route navigation that remounts the preflight, which
 * dropped keyboard focus to the page body. When the selected version changes
 * while this page stays mounted, keep the disclosure open and return focus to the
 * version selector. Focus moves only when the version came from this disclosure's
 * own picker: a participant link elsewhere on the page also changes the selected
 * version, and must leave focus on the participant details it targets. Nothing
 * moves on a full load or on arrival from another page.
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
  // The version this disclosure's picker last submitted, until the page reaches a new version.
  const requested = useRef<string | null>(null);
  const remember = (event: FormEvent<HTMLDetailsElement>) => {
    const form = event.target instanceof HTMLFormElement ? event.target : null;
    const picker = form?.elements.namedItem("dataset");
    requested.current = picker instanceof HTMLSelectElement ? picker.value : null;
  };
  useEffect(() => {
    if (shown.current === selected) return;
    shown.current = selected;
    const fromPicker = requested.current !== null && requested.current === selected;
    requested.current = null;
    const root = details.current;
    if (!root || !fromPicker) return;
    root.open = true;
    (root.querySelector<HTMLElement>('select[name="dataset"]') ?? root.querySelector<HTMLElement>("summary"))?.focus();
  }, [selected]);
  return (
    <details ref={details} className="card col" onSubmitCapture={remember}>
      <summary>{summary}</summary>
      {children}
    </details>
  );
}
