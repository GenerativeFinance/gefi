"use client";

// #1293: the staging deployment's synthetic-data notice and its acknowledgement. In demo and production this module
// draws nothing and sends nothing.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ModeContext } from "@/components/web-mode";
import { NOTICE_TEXT, PILOT_NOTICE, acceptsPerSave, noticeState, showsNotice, type NoticeState, type WebMode } from "@/lib/pilot-notice";

export function PilotFrame({ mode: served, children }: { mode: WebMode; children: ReactNode }) {
  const [mode, setMode] = useState(served);
  const value = useMemo(() => ({ mode, setMode }), [mode]);
  return <ModeContext.Provider value={value}>{showsNotice(mode) && <Notice />}{children}</ModeContext.Provider>;
}

const SESSION = "/api/control/v1/browser-sessions/current";

function Notice() {
  const [found, setState] = useState<NoticeState>("checking");
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const status = useRef<HTMLParagraphElement>(null);
  const pathname = usePathname(), perSave = acceptsPerSave(pathname);
  const state = perSave ? "per-save" : found;

  // Read again on each page, so signing in elsewhere shows here. The API decides; nothing is remembered in the browser.
  useEffect(() => {
    if (perSave) return;
    const request = new AbortController();
    fetch(SESSION, { cache: "no-store", signal: request.signal })
      .then(async (response) => noticeState(response.status, await response.json().catch(() => null)), () => "unavailable" as const)
      .then((next) => { if (!request.signal.aborted) setState(next); });
    return () => request.abort();
  }, [pathname, perSave, attempt]);

  async function accept() {
    setSaving(true);
    let next: NoticeState = "unavailable";
    try {
      const response = await fetch(`${SESSION}/acknowledgements`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ noticeVersion: PILOT_NOTICE.version }) });
      next = noticeState(response.status, await response.json().catch(() => null));
    } catch { /* Not known to be saved: the text says so and the button stays. */ }
    setSaving(false);
    setState(next);
    // The button is gone, or its answer changed: say so where the reader is.
    requestAnimationFrame(() => status.current?.focus());
  }

  return (
    <section aria-label="Pilot notice" data-notice={state} className="border-b border-amber-300 bg-amber-100 px-4 py-2 text-sm text-slate-950">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <strong>{PILOT_NOTICE.text}</strong>
        <p ref={status} role="status" tabIndex={-1} className="m-0">{saving ? "Saving your answer." : NOTICE_TEXT[state]}</p>
        {state === "needed" && <button type="button" disabled={saving} onClick={accept} className="min-h-8 rounded border border-slate-900 bg-slate-950 px-3 py-1 text-white">I will enter synthetic data only</button>}
        {state === "unavailable" && <button type="button" disabled={saving} onClick={() => { setState("checking"); setAttempt((n) => n + 1); status.current?.focus(); }} className="min-h-8 rounded border border-slate-900 bg-slate-950 px-3 py-1 text-white">Check again</button>}
        {state === "reload" && <button type="button" onClick={() => window.location.reload()} className="min-h-8 rounded border border-slate-900 bg-slate-950 px-3 py-1 text-white">Reload the page</button>}
        {(state === "signed-out" || state === "sign-in-again") && <Link href="/workspace/access" className="underline">Go to Projects to sign in</Link>}
      </div>
    </section>
  );
}
