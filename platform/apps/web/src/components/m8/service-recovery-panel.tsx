"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ServiceRecovery } from "@/lib/m8/service-recovery";

/**
 * GF-P14 (#94) inline recovery for one failed owner-API request. The route stays rendered; this panel
 * names the state, what happened to the input, and the one safe next step. Focus moves to its heading when
 * it appears. A wait asked for by the service (429/503) keeps Retry focusable but inert until it ends.
 */
export function ServiceRecoveryPanel({ recovery, onRetry, pending = false, attempt = 0, focusOnMount = true }: {
  recovery: ServiceRecovery; onRetry: () => void; pending?: boolean; attempt?: number;
  /** false for a failure shown at page load: it is announced but leaves focus alone until the user acts. */
  focusOnMount?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const firstAttempt = useRef(attempt);
  const wait = recovery.retry?.waitSeconds ?? 0;
  const [remaining, setRemaining] = useState(wait);
  useEffect(() => { if (focusOnMount || attempt !== firstAttempt.current) heading.current?.focus(); }, [recovery, attempt, focusOnMount]);
  useEffect(() => {
    setRemaining(wait);
    if (!wait) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      const left = Math.max(wait - Math.floor((Date.now() - started) / 1000), 0);
      setRemaining(left);
      if (!left) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [wait, recovery, attempt]);
  const waiting = remaining > 0;
  const id = `service-recovery-${recovery.kind}`;
  return <section className="st err" aria-labelledby={`${id}-heading`} data-service-recovery={recovery.kind} data-status={recovery.status ?? "network"} style={{ overflowWrap: "anywhere" }}>
    <h2 id={`${id}-heading`} ref={heading} tabIndex={-1} className="sm b">{recovery.heading}</h2>
    <p className="sm">{recovery.detail}</p>
    <p className="sm mu" data-outcome>{recovery.outcome}</p>
    <p className="sm" role="status" aria-live="polite" data-wait>{waiting ? `You can retry in ${remaining} second${remaining === 1 ? "" : "s"}.` : wait ? "You can retry now." : ""}</p>
    <div className="acts">
      {recovery.retry && <button type="button" className="btn p wrap" aria-disabled={waiting || pending || undefined}
        aria-describedby={`${id}-heading`}
        onClick={() => { if (!waiting && !pending) onRetry(); }}>{pending ? "Working…" : recovery.retry.label}</button>}
      {recovery.links.map(link => <Link key={link.href} className="btn wrap" href={link.href}>{link.label}</Link>)}
    </div>
  </section>;
}
