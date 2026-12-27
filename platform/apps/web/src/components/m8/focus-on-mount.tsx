"use client";
// Moves focus to an element once it has rendered, for server-rendered pages whose address chooses what is shown
// (a selected answer or revision). Key it by the selection so it runs again after each in-page navigation. With
// `within`, focus that the reader has already moved into that container (before hydration) is left where it is. On a page
// that was just loaded, focus that the reader has already moved to any control stays there: moving it would also lose the
// key they are pressing.
import { useEffect, useState, useSyncExternalStore } from "react";

const never = () => () => {};
/** True for a part that came with the loaded page, false for one that a later choice in the page has brought. */
export function useCameWithPage() {
  const [came] = useState(useSyncExternalStore(never, () => false, () => true));
  return came;
}
/** The reader is on a control already. */
export const readerHasFocus = () => document.activeElement !== null && document.activeElement !== document.body;

export function FocusOnMount({ id, within }: { id: string; within?: string }) {
  const cameWithPage = useCameWithPage();
  useEffect(() => {
    const target = document.getElementById(id);
    if (!target) return;
    const active = document.activeElement;
    if (active !== target && cameWithPage && readerHasFocus()) return;
    if (within && active && active !== target && document.getElementById(within)?.contains(active)) return;
    target.scrollIntoView({ block: "start" });
    target.focus({ preventScroll: true });
  }, [id, within, cameWithPage]);
  return null;
}
