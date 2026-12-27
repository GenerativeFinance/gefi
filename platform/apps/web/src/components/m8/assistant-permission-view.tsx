// S9-G1 (#1574): what the merged AI assistance gate allows, withholds and expects, on /admin. Server rendered from a
// committed view of the gate code (src/lib/m8/assistant-permissions.ts). Read only: it has no control of any kind,
// because nothing can switch assistance on. The limits are this page's own sentences.
import Link from "next/link";
import { ASSISTANT_CASE_COMMAND, ASSISTANT_LIMITS, ASSISTANT_SOURCE_NOTE, ASSISTANT_STATE, ASSISTANT_UNAVAILABLE, readAssistantPermissions, type AssistantCase } from "@/lib/m8/assistant-permissions";

const wrap = { whiteSpace: "normal" } as const;
const caption = { textAlign: "left", padding: "8px 10px" } as const;
const target = { minHeight: 44, display: "inline-flex", alignItems: "center" } as const;
const text = { maxWidth: "72ch" } as const;

function CaseTable({ title, label, rows }: { title: string; label: string; rows: AssistantCase[] }) {
  return (
    <div className="tw" tabIndex={0} role="region" aria-label={label} style={{ minWidth: 0 }}>
      <table className="tbl fit">
        <caption className="sm b" style={caption}>{title}</caption>
        <thead><tr><th scope="col">Case</th><th scope="col">Expected outcome</th><th scope="col">Expected reason code</th></tr></thead>
        <tbody>{rows.map((row) => (
          <tr key={row.id}><th scope="row" style={{ ...wrap, overflowWrap: "anywhere" }}>{row.id}</th><td style={wrap}>{row.expected}</td><td style={{ ...wrap, overflowWrap: "anywhere" }}>{row.reason ? <code>{row.reason}</code> : "None"}</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export function AssistantPermissionView() {
  const read = readAssistantPermissions();
  return (
    <section className="card col" aria-labelledby="assistant-gate-heading" id="assistant-gate" data-testid="assistant-gate">
      <h2 className="b" id="assistant-gate-heading" tabIndex={-1}>AI assistance · off · read only</h2>
      <p className="sm" style={text} data-testid="assistant-gate-state"><b>{ASSISTANT_STATE}</b></p>
      <p className="sm" style={text}>Calculations, their evidence and writing by hand do not depend on it. <Link href="/models/builder" style={target}>Calculate without AI</Link></p>
      {read.kind === "unavailable" ? (
        <p className="sm" style={text} role="status" data-testid="assistant-gate-unavailable"><b>The gate record is unavailable.</b> {read.reason}</p>
      ) : (() => {
        const { view } = read;
        return (
          <>
            <p className="sm" style={text} data-testid="assistant-gate-answer">
              A well-formed request is blocked today, because no approval is recorded. It stops before any evidence is read, and the work can still be done by hand. Approvals recorded in the code: <b>0</b>.
            </p>
            <div className="tw" tabIndex={0} role="region" aria-label="Operations the gate code defines" style={{ minWidth: 0 }}>
              <table className="tbl fit">
                <caption className="sm b" style={caption}>The {view.operations.length} operations the gate code defines. Each would return a draft for a person and write nothing. None can be requested today.</caption>
                <thead><tr><th scope="col">Operation</th><th scope="col">Kind</th><th scope="col">Permission it would need</th><th scope="col">What a request must name</th></tr></thead>
                <tbody>{view.operations.map((operation) => (
                  <tr key={operation.name}>
                    <th scope="row" style={wrap}>{operation.label}</th>
                    <td style={wrap}>{operation.purpose}</td><td style={wrap}>{operation.permissionLabel}</td><td style={wrap}>{operation.needs}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <h3 className="b sm" id="assistant-gate-never">What an assistant can never do</h3>
            <p className="sm" style={text}>The gate code names these actions so that a request for one is refused. The reasons are the code&rsquo;s own words.</p>
            <ul className="sm" aria-labelledby="assistant-gate-never" style={{ ...text, paddingLeft: 18 }} data-testid="assistant-gate-withheld">
              {view.withheld.map((action) => <li key={action.name}><b>{action.label}:</b> {action.reason}.</li>)}
            </ul>
            <p className="sm" style={text} data-testid="assistant-gate-data">
              <b>Data an approval could cover:</b> {view.dataClasses.map((row) => row.label).join(" and ")}. No other class of data can be named in an approval. Client data is not among them.
            </p>
            <h3 className="b sm">Registered cases: what each expects, not a result</h3>
            <p className="sm" style={text} data-testid="assistant-gate-cases">
              {view.claimCases.length} cases about whether a claim is supported by the evidence: {view.claimSummary}.{" "}
              {view.boundaryCases.length} cases about text inside a document trying to give orders: {view.boundarySummary}. No run of these cases is recorded.
            </p>
            <details>
              <summary className="sm" style={{ minHeight: 44, paddingBlock: 12, cursor: "pointer" }}>Show the {view.claimCases.length + view.boundaryCases.length} cases and the names used in the code</summary>
              <div className="col" style={{ gap: 12, marginTop: 8 }}>
                <p className="sm" style={{ ...text, overflowWrap: "anywhere" }} data-testid="assistant-gate-codes">
                  Answer to a well-formed request: <code>{view.gateAnswer.status}</code>, reason <code>{view.gateAnswer.reason}</code>, manual path <code>{view.gateAnswer.manualPath}</code>.{" "}
                  Answer to an action above that is never allowed: <code>{view.withheldAnswer.status}</code>, reason <code>{view.withheldAnswer.reason}</code>.{" "}
                  Operations: {view.operations.map((operation) => `${operation.label} (${operation.name}, needs ${operation.permission})`).join("; ")}.{" "}
                  Never allowed: {view.withheld.map((action) => `${action.label} (${action.name})`).join("; ")}.{" "}
                  Data: {view.dataClasses.map((row) => `${row.label} (${row.name})`).join("; ")}.
                </p>
                <CaseTable title={`Claim cases (${view.claimCases.length})`} label="Claim cases and their expected outcomes" rows={view.claimCases} />
                <CaseTable title={`Document boundary cases (${view.boundaryCases.length})`} label="Document boundary cases and their expected outcomes" rows={view.boundaryCases} />
                <p className="xs mu2" style={{ ...text, overflowWrap: "anywhere" }}>
                  Source: {view.pins.map((pin) => `platform/${pin.path} (sha256 ${pin.sha256.slice(0, 12)}…)`).join(" and ")}. {ASSISTANT_SOURCE_NOTE}: <code>{ASSISTANT_CASE_COMMAND}</code>
                </p>
              </div>
            </details>
            <h3 className="b sm" id="assistant-gate-limits">Limits of what is shown</h3>
            <ul className="sm" aria-labelledby="assistant-gate-limits" style={{ ...text, paddingLeft: 18 }}>
              {ASSISTANT_LIMITS.map((line) => <li key={line}>{line}</li>)}
            </ul>
          </>
        );
      })()}
      <h3 className="b sm" id="assistant-gate-unavailable-heading">Not available on this page</h3>
      <ul className="sm" aria-labelledby="assistant-gate-unavailable-heading" style={{ ...text, paddingLeft: 18 }} data-testid="assistant-gate-unavailable-list">
        {ASSISTANT_UNAVAILABLE.map((row) => <li key={row.control} style={{ overflowWrap: "anywhere" }}><b>{row.control}: unavailable.</b> {row.reason}</li>)}
      </ul>
    </section>
  );
}
