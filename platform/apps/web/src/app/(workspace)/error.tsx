"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Shell } from "@/components/m8/shell";
import { classifyFailure, errorReference, recoveryCopy, retryAnnouncement } from "@/lib/m8/route-recovery";

// A failed retry remounts this boundary, so attempts are kept per path for this tab, outside component state.
const attemptsByPath = new Map<string, number>();

/**
 * GF-P14 (#94) workspace error boundary. It renders inside the shell, so navigation and workspace
 * context held in this tab stay available, and it is worded apart from the not-found page (#999):
 * the page exists, and nothing was refused, saved or changed.
 */
export default function WorkspaceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const heading = useRef<HTMLHeadingElement>(null);
  const [online, setOnline] = useState(true);
  const [attempts, setAttempts] = useState(() => attemptsByPath.get(pathname) ?? 0);
  const [pending, startTransition] = useTransition();
  const kind = classifyFailure(error, online);
  const copy = recoveryCopy(kind);
  const reference = errorReference(error.digest);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  // Move focus to the explanation when the boundary appears and after each failed retry.
  useEffect(() => { heading.current?.focus(); }, [error]);

  const retry = () => {
    const next = attempts + 1;
    attemptsByPath.set(pathname, next);
    setAttempts(next);
    if (kind === "offline") { heading.current?.focus(); return; }
    if (kind === "stale_bundle") { window.location.reload(); return; }
    startTransition(() => { router.refresh(); reset(); });
  };

  return <Shell active="" crumbs={["Workspace", copy.heading]}>
    <section className="card col" aria-labelledby="recovery-heading" data-recovery={kind} style={{ overflowWrap: "anywhere" }}>
      <h1 id="recovery-heading" ref={heading} tabIndex={-1}>{copy.heading}</h1>
      <p>{copy.detail}</p>
      <p className="sm">This is not a missing page or an access decision: the address exists, and nothing was refused, saved or changed by this failure.</p>
      {reference && <p className="xs mu">Error reference <span className="mono">{reference}</span> · quote it when reporting the problem.</p>}
      <p className="sm" role="status" aria-live="polite" data-recovery-status>{retryAnnouncement(kind, attempts)}</p>
      <div className="acts">
        <button type="button" className="btn p wrap" onClick={retry} aria-disabled={pending || undefined} disabled={pending}>{pending ? "Retrying…" : copy.retryLabel}</button>
      </div>
      <nav aria-label="Recovery">
        <ul className="col" style={{ listStyle: "none", padding: 0 }}>
          {copy.links.map(link => <li key={link.href}><Link className="btn wrap" href={link.href}>{link.label}</Link></li>)}
        </ul>
      </nav>
    </section>
  </Shell>;
}
