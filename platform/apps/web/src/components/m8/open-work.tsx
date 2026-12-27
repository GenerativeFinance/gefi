"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { readOpenWork, type OpenWork } from "@/lib/m8/open-work";
import { useProjectLabels } from "./use-project-names";

const day = (value: string) => new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const link = "inline-flex min-h-11 items-center break-words text-cyan-300 underline";

/**
 * What waits for the person who is signed in, with a link to each exact record (#1529). The access panel renders it only while
 * it knows that somebody is signed in, and takes it away when the page is hidden or the session ends: another account may be back.
 */
export function OpenWorkPanel() {
  const [work, setWork] = useState<OpenWork | null>(null), [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null), heading = useRef<HTMLHeadingElement>(null), pressed = useRef(false);
  const read = useCallback(async () => {
    pending.current?.abort();
    const request = pending.current = new AbortController();
    setBusy(true);
    const next = await readOpenWork(request.signal);
    if (request.signal.aborted) return;
    setWork(next); setBusy(false);
  }, []);
  useEffect(() => {
    void read();
    return () => pending.current?.abort();
  }, [read]);
  // "Read again" is gone once everything was read: focus then goes to the heading, not to the body.
  useEffect(() => {
    if (busy || !pressed.current) return;
    pressed.current = false;
    if (document.activeElement === document.body) heading.current?.focus();
  }, [busy]);
  const items = work?.kind === "ready" ? work.items : [];
  const names = useProjectLabels([...new Set(items.flatMap((item) => item.projectId ?? []))]);
  if (!work || work.kind === "none") return null;
  const missing = work.kind === "failed" ? "What waits for you could not be read. This does not mean that nothing does."
    : work.unread.length ? `Not everything could be read: your ${work.unread.join(" and ")} are missing here.` : "";
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-lg border border-slate-700 p-4 sm:p-6" aria-labelledby="open-work" data-testid="open-work">
      <h2 id="open-work" ref={heading} tabIndex={-1} className="text-xl font-semibold">Waiting for you</h2>
      {missing && <><p role="alert">{missing}</p>
        <button type="button" className="min-h-11 self-start rounded-md border border-slate-500 px-3 py-2 text-sm hover:border-cyan-300" aria-disabled={busy} onClick={() => { if (busy) return; pressed.current = true; void read(); }}>Read again</button></>}
      {!missing && !items.length && <p>No decision, question or report waits for you.</p>}
      {items.length > 0 && <ul className="flex flex-col gap-2" aria-label="Open work">{items.map((item) => (
        <li key={item.key} className="flex min-w-0 flex-col border-b border-slate-800 pb-2">
          <Link className={link} href={item.href}>{item.text}{item.id && <span className="sr-only">, {item.id}</span>}</Link>
          <span className="break-words text-sm text-slate-300">
            {item.overdue && <b>Overdue. </b>}{item.due && <>Due {day(item.due)}. </>}{item.projectId && <>Project {names.label(item.projectId)}. </>}{item.id && <span className="break-all font-mono">{item.id}</span>}
          </span>
        </li>))}</ul>}
    </section>
  );
}
