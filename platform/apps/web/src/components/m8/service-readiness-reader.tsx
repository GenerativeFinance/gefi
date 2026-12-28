// S8-G3: what the service reports about itself, from its own GET /health, read on the server each time /admin is
// rendered. Read only: the one control asks for a new reading. It is not the #1527 service report, a history or an alert.
import { Suspense } from "react";
import Form from "next/form";
import { FocusOnMount } from "@/components/m8/focus-on-mount";
import { forwardControlRequest } from "@/lib/control-proxy";
import { runtimeBindings } from "@/lib/runtime-bindings";
import { MODE_MEANING, PROOF_MEANING, READING_LIMIT, STORAGE_MEANING, readinessView, readingTime, type ReadinessView } from "@/lib/m8/service-readiness";

const RESULT = "service-readiness-result";
const wrap = { whiteSpace: "normal" } as const;
const caption = { textAlign: "left", padding: "8px 10px" } as const;

async function read(): Promise<{ view: ReadinessView; at: Date }> {
  try {
    // The relay sends no session for this path: the service answers it for anyone.
    const response = await forwardControlRequest(new Request("http://gefi-web.internal/health", { headers: { accept: "application/json" } }), ["health"], runtimeBindings());
    return { view: readinessView(response.status, await response.json().catch(() => null)), at: new Date() };
  } catch {
    return { view: readinessView(0, null), at: new Date() };
  }
}

function tone(view: ReadinessView) {
  return view.state === "reported_ready" ? "chip ok" : view.state === "reported_not_ready" || view.state === "invalid" ? "chip bad" : "chip wa";
}
const CHIP: Record<ReadinessView["state"], string> = {
  reported_ready: "Reported: nothing missing",
  reported_not_ready: "Reported: not ready",
  dependencies_not_reported: "Dependencies not reported",
  relay_not_configured: "Not connected",
  unreachable: "No answer",
  cancelled: "Cancelled",
  invalid: "Answer not readable",
};

async function Reading({ kept, again }: { kept: readonly (readonly [string, string])[]; again: boolean }) {
  const { view, at } = await read();
  const stamp = String(at.getTime());
  return (
    <>
      <div id={RESULT} tabIndex={-1} className="col" style={{ gap: 6 }} data-testid="service-readiness-result" data-state={view.state}>
        <p className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}><span className={tone(view)}>{CHIP[view.state]}</span><b>{view.title}</b></p>
        <p className="sm" style={{ maxWidth: "72ch" }}>{view.detail}</p>
        <p className="sm" data-testid="service-readiness-time">Read at <time dateTime={at.toISOString()}>{readingTime(at)}</time>.</p>
        {view.state === "invalid" && <details className="sm"><summary style={{ minHeight: 44, paddingBlock: 12 }}>Details</summary><p>{view.answer}</p></details>}
      </div>
      {(view.state === "reported_ready" || view.state === "reported_not_ready") && (
        <>
          <div className="tw" tabIndex={0} role="region" aria-label="What the service reported about itself" style={{ minWidth: 0 }}>
            <table className="tbl fit">
              <caption className="sm b" style={caption}>What the service reported about itself</caption>
              <thead><tr><th scope="col">Item</th><th scope="col">Reported word</th><th scope="col">What it means</th></tr></thead>
              <tbody>
                <tr><th scope="row" style={wrap}>Mode</th><td><code>{view.reported.mode}</code></td><td style={wrap}>{MODE_MEANING[view.reported.mode]}</td></tr>
                <tr><th scope="row" style={wrap}>Storage</th><td><code>{view.reported.storage}</code></td><td style={wrap}>{STORAGE_MEANING[view.reported.storage]}</td></tr>
                <tr><th scope="row" style={wrap}>Proof verification</th><td><code>{view.reported.proofVerification}</code></td><td style={wrap}>{PROOF_MEANING[view.reported.proofVerification]}</td></tr>
                <tr data-testid="service-readiness-production"><th scope="row" style={wrap}>Production ready</th><td><code>{String(view.reported.productionReady)}</code></td><td style={wrap}>Not production ready. The service reports this in every mode.</td></tr>
              </tbody>
            </table>
          </div>
          <div className="tw" tabIndex={0} role="region" aria-label="Dependencies the service checked" style={{ minWidth: 0 }}>
            <table className="tbl fit">
              <caption className="sm b" style={caption}>Dependencies the service checked in this reading</caption>
              <thead><tr><th scope="col">Dependency</th><th scope="col">Reported word</th><th scope="col">What it means</th></tr></thead>
              <tbody>{view.dependencies.map((row) => (
                <tr key={row.name} data-testid={`service-readiness-${row.name}`}>
                  <th scope="row" style={wrap}>{row.label} <span className="xs mu2">({row.name})</span></th>
                  <td><code>{row.reported}</code></td>
                  <td style={wrap}>{row.blocking ? <b>Missing. </b> : null}{row.meaning}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="sm" style={{ maxWidth: "72ch" }} data-testid="service-readiness-claim"><b>Privacy statement reported by the service:</b> {view.reported.privacyClaim}</p>
        </>
      )}
      {view.state === "dependencies_not_reported" && (
        <p className="sm" style={{ maxWidth: "72ch" }} data-testid="service-readiness-claim"><b>Privacy statement reported by the service:</b> {view.privacyClaim}</p>
      )}
      <Form action="/admin" scroll={false} className="row">
        {kept.map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        {/* The value only makes each request a new address, so the page is rendered and the service read again. */}
        <input type="hidden" name="reading" value={stamp} />
        <button className="btn" type="submit" style={{ minHeight: 44 }}>Read again</button>
      </Form>
      {again && <FocusOnMount key={stamp} id={RESULT} />}
    </>
  );
}

/** `kept` carries the page's own query (the selected case) through "Read again"; `again` is true after that control was used. */
export function ServiceReadinessReader({ kept = [], again = false }: { kept?: readonly (readonly [string, string])[]; again?: boolean }) {
  return (
    <section className="card col" aria-labelledby="service-readiness-heading" id="service-readiness">
      <h2 className="b" id="service-readiness-heading" tabIndex={-1}>What the service reports about itself now · read only</h2>
      <p className="sm" style={{ maxWidth: "72ch" }}>{READING_LIMIT}</p>
      <Suspense fallback={<p className="sm" role="status">Reading the service. This can take up to 5 seconds.</p>}>
        <Reading kept={kept} again={again} />
      </Suspense>
    </section>
  );
}
