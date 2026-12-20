"use client";
import { useEffect } from "react";

/**
 * Old bookmarks to /data#reg (G01-S12): the registration example sits inside a closed reference disclosure, so a
 * plain fragment lands on nothing. Open the disclosure, bring the section to the top and focus its heading.
 * Runs before the shell's own fragment landing, which then finds the section already in view.
 */
export function RegistrationLanding() {
  useEffect(() => {
    if (decodeURIComponent(window.location.hash) !== "#reg") return;
    const section = document.getElementById("reg");
    const heading = document.getElementById("h-reg");
    if (!section || !heading) return;
    for (let closed = section.closest("details:not([open])"); closed; closed = section.closest("details:not([open])"))
      (closed as HTMLDetailsElement).open = true;
    section.scrollIntoView({ block: "start" });
    heading.focus({ preventScroll: true });
  }, []);
  return null;
}
