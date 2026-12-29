/**
 * The control the reader last used, so that a page can tell "the reader's own control went away" from "nothing was used yet".
 * The workspace provider of the root layout loads this, so it knows of a control on the page before a link was followed.
 */
let last: Element | null = null;

if (typeof document !== "undefined") {
  document.addEventListener("focusin", ({ target }) => { if (target instanceof Element) last = target; }, true);
  // Safari does not focus a button or a link that is clicked.
  document.addEventListener("click", ({ target }) => { last = (target instanceof Element && target.closest("a, button, input, select, summary, textarea")) || last; }, true);
}

/** True when the control the reader last used is no longer on the page. A click or a key press on nothing does not count. */
export const lastControlIsGone = () => last !== null && !last.isConnected;
