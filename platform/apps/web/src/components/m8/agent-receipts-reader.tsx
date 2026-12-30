"use client";
// The signed-in person's agent receipts, as GET /v1/agent/receipts returns them (#2196). Newest first, no client-side filtering.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { RECEIPT_LIMIT, budgetText, effectText, outcome, receiptsView, type ReceiptsView } from "@/lib/m8/agent-receipts";
import { SIGN_IN_OPTIONS, serviceAnswer } from "@/lib/m8/service-state-copy";

export function AgentReceiptsReader() {
  const [view, setView] = useState<ReceiptsView>({ phase: "idle" });
  const request = useRef<AbortController | null>(null);

  async function load() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setView({ phase: "loading" });
    let next: ReceiptsView;
    try {
      const response = await fetch("/api/control/v1/agent/receipts", { cache: "no-store", signal: controller.signal, headers: { accept: "application/json" } });
      next = receiptsView(response.status, await response.json().catch(() => null));
    } catch {
      if (controller.signal.aborted) return;
      next = receiptsView(0, null);
    }
    if (request.current === controller) setView(next);
  }

  useEffect(() => {
    void load();
    // Leaving the tab clears what was shown; returning reads again, as the activity list above does.
    function clear() { request.current?.abort(); request.current = null; setView({ phase: "loading" }); }
    function onVisibility() { if (document.visibilityState === "visible") void load(); else clear(); }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", clear);
    return () => { request.current?.abort(); document.removeEventListener("visibilitychange", onVisibility); window.removeEventListener("pagehide", clear); };
  }, []);

  return (
    <section className="card col" aria-labelledby="agent-receipts-title" data-testid="agent-receipts">
      <h2 className="b" id="agent-receipts-title">Your agent activity</h2>
      <p className="sm mu">
        Each tool call that an agent made as you over the agent interface, newest first, up to {RECEIPT_LIMIT}. Only you see these. A receipt keeps
        digests of what was sent and returned, never the content, so this list cannot show what the agent read. No tool approves, applies,
        publishes, spends or changes access.
      </p>
      <div role="status" aria-live="polite" data-testid="agent-receipts-status">
        {view.phase === "loading" && <p className="sm">Reading agent activity…</p>}
        {view.phase === "empty" && <p className="sm"><b>No agent activity.</b> No agent has made a tool call as you, or the interface is off.</p>}
        {view.phase === "loaded" && (
          <p className="sm">{view.items.length} tool call{view.items.length === 1 ? "" : "s"}.{view.truncated && ` Older calls exist and are not shown.`}</p>
        )}
      </div>
      {(view.phase === "loaded" || view.phase === "empty") && (
        <ul className="sm" aria-label="Today's agent budget" data-testid="agent-budget">
          {budgetText(view.budget).map((line) => <li key={line}>{line}</li>)}
        </ul>
      )}
      {(view.phase === "refused" || view.phase === "unavailable") && (
        <section className={`st${view.phase === "unavailable" ? " warn" : " err"}`} role="alert" data-testid="agent-receipts-problem">
          <h3 className="sm b">{view.title}</h3>
          <div className="sm mu">{view.detail}</div>
          <div className="row">
            {view.phase === "unavailable" && view.status !== 404 && <button className="btn s" type="button" onClick={() => void load()}>Try again</button>}
            {view.phase === "refused" && view.status === 401 && <Link className="btn s" href={SIGN_IN_OPTIONS.href}>{SIGN_IN_OPTIONS.label}</Link>}
          </div>
          <details className="sm mu">
            <summary style={{ minHeight: 44, paddingBlock: 12 }}>Details</summary>
            <p>{serviceAnswer(view.status, view.phase === "refused" ? view.error : "")}</p>
          </details>
        </section>
      )}
      {view.phase === "loaded" && (
        <div className="tw" role="region" tabIndex={0} aria-labelledby="agent-receipts-caption">
          <table className="tbl">
            <caption id="agent-receipts-caption">Tool calls an agent made as you, newest first</caption>
            <thead>
              <tr>
                <th scope="col">When (UTC)</th>
                <th scope="col">Tool</th>
                <th scope="col">Effect</th>
                <th scope="col">Outcome</th>
                <th scope="col">Digests</th>
              </tr>
            </thead>
            <tbody>
              {view.items.map((item) => {
                const result = outcome(item);
                return (
                  <tr key={item.auditId} data-receipt-id={item.auditId}>
                    <td className="mono xs"><time dateTime={item.createdAt}>{item.createdAt}</time></td>
                    <th scope="row" className="sm">{item.tool}<div className="mono xs mu">{item.method} {item.path}</div></th>
                    <td className="sm">{effectText(item)}</td>
                    <td className="sm" data-tone={result.tone}>{result.label} <span className="mono xs mu">({item.httpStatus})</span></td>
                    <td className="mono xs">
                      <div title="SHA-256 of the tool input as JSON">in {item.inputSha256.slice(0, 12)}…</div>
                      <div title="SHA-256 of the result text">out {item.resultSha256.slice(0, 12)}…</div>
                      <div className="mu">receipt {item.auditId}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
