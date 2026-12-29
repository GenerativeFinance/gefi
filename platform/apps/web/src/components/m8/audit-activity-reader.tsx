"use client";
// #112 / #83: organization activity as GET /v1/audit returns it for the current caller. No client-side filtering.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AUDIT_FEED_LIMIT, auditView, type AuditView } from "@/lib/m8/audit-activity";
import { SIGN_IN_OPTIONS, serviceAnswer } from "@/lib/m8/service-state-copy";

export function AuditActivityReader() {
  const [view, setView] = useState<AuditView>({ phase: "idle" });
  const request = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const moveFocus = useRef(false);

  async function load(fromRetry = false) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    moveFocus.current = fromRetry;
    setView({ phase: "loading" });
    let next: AuditView;
    try {
      const response = await fetch("/api/control/v1/audit", {
        cache: "no-store", signal: controller.signal, headers: { accept: "application/json" },
      });
      next = auditView(response.status, await response.json().catch(() => null));
    } catch {
      if (controller.signal.aborted) return;
      next = auditView(0, null); // no answer reached the browser
    }
    if (request.current === controller) setView(next);
  }

  useEffect(() => {
    void load();
    // The account or its grants can change while this tab is away (another tab, sign-in, revocation). Leaving clears
    // what was shown; returning, or a back/forward cache restore, reads again before anything is displayed.
    function clear() {
      request.current?.abort();
      request.current = null;
      setView({ phase: "loading" });
    }
    function onVisibility() {
      if (document.visibilityState === "visible") void load();
      else clear();
    }
    function onRestore(event: PageTransitionEvent) {
      if (event.persisted) void load();
    }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", clear);
    window.addEventListener("pageshow", onRestore);
    return () => {
      request.current?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", clear);
      window.removeEventListener("pageshow", onRestore);
    };
  }, []);

  useEffect(() => {
    if (moveFocus.current && view.phase !== "loading") {
      moveFocus.current = false;
      heading.current?.focus();
    }
  }, [view]);

  return (
    <section className="card col" aria-labelledby="activity-title" data-testid="audit-activity">
      <h2 className="b" id="activity-title" ref={heading} tabIndex={-1}>
        Organization activity you can view
      </h2>
      <p className="sm mu">
        The server returns at most the {AUDIT_FEED_LIMIT} newest events your current access allows, oldest first. Older
        events cannot be paged here, so this is not the complete history.
      </p>
      <div role="status" aria-live="polite" data-testid="audit-activity-status">
        {view.phase === "loading" && <p className="sm">Reading activity…</p>}
        {view.phase === "empty" && (
          <p className="sm">
            <b>No activity you can view.</b> The server found no events your current access allows. Events may exist
            that you cannot see.
          </p>
        )}
        {view.phase === "loaded" && (
          <p className="sm">
            {view.items.length} event{view.items.length === 1 ? "" : "s"} you can view.
          </p>
        )}
      </div>
      {(view.phase === "refused" || view.phase === "unavailable") && (
        <section className={`st${view.phase === "unavailable" ? " warn" : " err"}`} role="alert" data-testid="audit-activity-problem">
          <h3 className="sm b">{view.title}</h3>
          <div className="sm mu">{view.detail}</div>
          {view.phase === "refused" && view.next && (
            <p className="sm" data-testid="audit-activity-next">
              <Link className="btn s" href={view.next.href}>{view.next.label}</Link>{" "}
              <span className="mu">{view.next.detail}</span>
            </p>
          )}
          <div className="row">
            {view.phase === "unavailable" && (
              <button className="btn s" type="button" onClick={() => void load(true)}>
                Try again
              </button>
            )}
            {view.phase === "refused" && view.status === 401 && (
              <Link className="btn s" href={SIGN_IN_OPTIONS.href}>{SIGN_IN_OPTIONS.label}</Link>
            )}
            <Link className="btn s" href="/admin">Back to Administration</Link>
          </div>
          <details className="sm mu">
            <summary style={{ minHeight: 44, paddingBlock: 12 }}>Details</summary>
            <p>{serviceAnswer(view.status, view.phase === "refused" ? view.error : "")}</p>
          </details>
        </section>
      )}
      {view.phase === "loaded" && (
        <div className="tw" role="region" tabIndex={0} aria-labelledby="activity-caption">
          <table className="tbl">
            <caption id="activity-caption">Activity events returned for your access, oldest first</caption>
            <thead>
              <tr>
                <th scope="col">When (UTC)</th>
                <th scope="col">Event</th>
                <th scope="col">Subject</th>
                <th scope="col">Actor</th>
              </tr>
            </thead>
            <tbody>
              {view.items.map((item) => (
                <tr key={item.id} data-event-id={item.id}>
                  <td className="mono xs"><time dateTime={item.createdAt}>{item.createdAt}</time></td>
                  <th scope="row" className="sm">{item.kind}</th>
                  <td className="sm">
                    {item.subjectType} · <span className="mono xs">{item.subjectId}</span>
                  </td>
                  <td className="mono xs">{item.actorId ?? <span className="mu">No actor ID returned</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="xs mu" data-testid="audit-activity-fields">
            Each row shows only the fields the server returns: time, event kind, subject type and ID, and actor ID. The
            server does not return actor names or which service recorded an event, so none are shown.
          </p>
        </div>
      )}
    </section>
  );
}
