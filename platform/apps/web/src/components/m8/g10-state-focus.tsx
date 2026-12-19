"use client";

import { useEffect, useRef } from "react";

/**
 * G10 (#96): after a state is chosen on a reference page (a ?state= link), focus moves to the page heading so the
 * new state title is read next. Never on the first load: focus only moves after a user action.
 */
export function StateFocus({ stateKey }: { stateKey: string }) {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    document.getElementById("g10-heading")?.focus();
  }, [stateKey]);
  return null;
}
