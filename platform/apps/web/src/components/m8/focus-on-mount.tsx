"use client";
// Moves focus to an element once it has rendered, for server-rendered pages whose address chooses what is shown
// (a selected answer or revision). Key it by the selection so it runs again after each in-page navigation. With
// `within`, focus that the reader has already moved into that container (before hydration) is left where it is.
import { useEffect } from "react";

export function FocusOnMount({ id, within }: { id: string; within?: string }) {
  useEffect(() => {
    const target = document.getElementById(id);
    if (!target) return;
    const active = document.activeElement;
    if (within && active && active !== target && document.getElementById(within)?.contains(active)) return;
    target.scrollIntoView({ block: "start" });
    target.focus({ preventScroll: true });
  }, [id, within]);
  return null;
}
