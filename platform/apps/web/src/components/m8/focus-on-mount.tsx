"use client";
// Moves focus to an element once it has rendered, for server-rendered pages whose address chooses what is shown
// (a selected answer or revision). Key it by the selection so it runs again after each in-page navigation. With
// `within`, focus that the reader has already moved into that container (before hydration) is left where it is. On a page
// that was just loaded, focus that the reader has already moved to any control stays there: moving it would also lose the
// key they are pressing. In the same way, a page that they have already scrolled stays where it is.
import { useEffect, useState, useSyncExternalStore, type RefObject } from "react";
import { lastControlIsGone } from "./last-control";

const never = () => () => {};
/** True for a part that came with the loaded page, false for one that a later choice in the page has brought. */
export function useCameWithPage() {
  const [came] = useState(useSyncExternalStore(never, () => false, () => true));
  return came;
}
/** The reader is on a control already. */
export const readerHasFocus = () => document.activeElement !== null && document.activeElement !== document.body;

/** The reader has moved down the page before its code ran. A jump back up would take the page away under a finger or a pointer. */
export const readerHasScrolled = () => window.scrollY > 0;

export function FocusOnMount({ id, within }: { id: string; within?: string }) {
  const cameWithPage = useCameWithPage();
  useEffect(() => {
    const target = document.getElementById(id);
    if (!target) return;
    const active = document.activeElement;
    if (active !== target && cameWithPage && readerHasFocus()) return;
    if (within && active && active !== target && document.getElementById(within)?.contains(active)) return;
    if (!cameWithPage || !readerHasScrolled()) target.scrollIntoView({ block: "start" });
    target.focus({ preventScroll: true });
  }, [id, within, cameWithPage]);
  return null;
}

/**
 * Focuses a result or a message that a request put on the page, but only when an action of the reader left them on nothing:
 * "Try again" removes itself, and a link takes its page with it. On a page that was just loaded the focus stays at the top, so
 * the skip link and the menu are still the first stops, however late the message comes. `role="alert"` or the heading order tells a reader what appeared.
 */
export function useFocusAfterAction(target: RefObject<HTMLElement | null>, shown = "") {
  useEffect(() => {
    if (lastControlIsGone() && !readerHasFocus()) target.current?.focus();
  }, [target, shown]);
}
