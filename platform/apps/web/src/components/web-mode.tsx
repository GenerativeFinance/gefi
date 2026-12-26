"use client";

// #1293: the deployment's mode for client components, and the label of pages outside the pilot. Sends nothing.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect } from "react";
import { pilotKeyFor } from "@/lib/m8/navigation";
import { prototypeLabel, type WebMode } from "@/lib/pilot-notice";

/** Set by the workspace and service layouts. */
export const ModeContext = createContext<{ mode: WebMode; setMode: (mode: WebMode) => void }>({ mode: "demo", setMode: () => {} });
export const useWebMode = () => useContext(ModeContext).mode;

/** For a page rendered at build time, whose layout could not read the mode. It asks the server once the page is open. */
export function ReadWebMode() {
  const { setMode } = useContext(ModeContext);
  useEffect(() => {
    const request = new AbortController();
    fetch("/api/web-mode", { cache: "no-store", signal: request.signal }).then((response) => response.json())
      .then((body: { mode?: unknown }) => { if (body.mode === "staging" || body.mode === "production") setMode(body.mode); }, () => {});
    return () => request.abort();
  }, [setMode]);
  return null;
}

/** Printed directly above the title of a page that is not part of the pilot. */
export function PrototypeLabel() {
  const mode = useWebMode(), label = prototypeLabel(mode, pilotKeyFor(usePathname()));
  if (!label) return null;
  return (
    <p data-prototype className="mb-3 text-sm">
      <strong className="mr-2 inline-block rounded border border-current px-2 py-0.5">{label}</strong>
      Not part of the pilot. <Link href="/workspace/access" className="underline">Back to your projects</Link>
    </p>
  );
}
