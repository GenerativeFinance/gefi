"use client";

/** Keep the native no-JavaScript anchor, but don't add a hash-only router history entry when hydrated. */
export function SkipToContent() {
  return <a className="skip" href="#main" onClick={(event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const main = document.getElementById("main");
    if (!main) return;
    event.preventDefault();
    main.focus({ preventScroll: true });
    main.scrollIntoView({ block: "start" });
  }}>Skip to content</a>;
}
