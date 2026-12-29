"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { endedSession } from "@/lib/m8/workspace-access-state";
import { signInHref } from "@/lib/m8/organization-sign-in";
import { StatePanel } from "./state-panel";

/**
 * What a service refused, in the page's own words, and the way on: sign in and come back here when the session has ended,
 * or try again when the page itself could not be read (`onRetry`). A refused change has no retry here; its form is still open.
 */
export function ServiceProblem({ code, explain, onRetry }: { code: string; explain: (code: string) => string; onRetry?: () => void }) {
  const pathname = usePathname(), query = useSearchParams().toString(), ended = endedSession(code);
  return <StatePanel title={ended ? "You are signed out" : "Not done"} tone="error">
    <p>{ended ? "Your session has ended or was closed. Nothing was changed. Sign in and you come back to this page." : explain(code)}</p>
    {(ended || onRetry) && <p className="row wrap" style={{ gap: 8, marginTop: 8 }}>
      {ended && <Link className="btn s p" href={signInHref(query ? `${pathname}?${query}` : pathname)} style={{ minHeight: 44 }}>Sign in through your organization</Link>}
      {onRetry && <button type="button" className="btn s" onClick={onRetry} style={{ minHeight: 44 }}>Try again</button>}</p>}
  </StatePanel>;
}
