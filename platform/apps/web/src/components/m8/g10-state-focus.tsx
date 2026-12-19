"use client";

import { useEffect } from "react";

/** The address this document was first loaded at. Read once when this module is evaluated in the browser. */
const initialAddress = typeof window === "undefined" ? null : window.location.pathname + window.location.search;
let initialLoadSeen = false;

/**
 * G10 (#96): after a user moves to a reference page or to another state of it (an Open link, a ?state= link, Back),
 * focus moves to the page heading so the page and state titles are read next. Never on the first load of the
 * document: focus only moves after a user action, so the skip link stays the first Tab stop.
 */
export function StateFocus({ stateKey }: { stateKey: string }) {
  useEffect(() => {
    const here = window.location.pathname + window.location.search;
    if (!initialLoadSeen && here === initialAddress) { initialLoadSeen = true; return; }
    initialLoadSeen = true;
    document.getElementById("g10-heading")?.focus();
  }, [stateKey]);
  return null;
}
