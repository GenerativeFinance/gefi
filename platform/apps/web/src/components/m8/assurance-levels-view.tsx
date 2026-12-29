// #1577: the three kinds of evidence and the fixed receipt refusals, on /evidence. Server-rendered from the committed
// record (lib/m8/assurance-levels.ts). Nothing is checked on this page: there is no upload, no check, no grade and no
// control. The reference code has no address in the service, no key list and no store, and the idea is outside the pilot.
import { ASSURANCE_NOT_AVAILABLE, readAssuranceLevels } from "@/lib/m8/assurance-levels";
import stack from "./dataset-versions.module.css";
import shared from "./sharing-methods.module.css";

const wrap = { whiteSpace: "normal", overflowWrap: "anywhere" } as const;
const caption = { textAlign: "left", padding: "8px 10px" } as const;
const measure = { maxWidth: "72ch" } as const;
const summary = { minHeight: 44, paddingBlock: 12, cursor: "pointer" } as const;

export function AssuranceLevelsView() {
  const view = readAssuranceLevels();
  return (
    <section id="assurance-levels" className="card col" aria-labelledby="assurance-levels-heading" data-testid="assurance-levels" style={{ gap: 12, minWidth: 0 }}>
      <div className="ch" style={{ flexWrap: "wrap", gap: 8 }}>
        <h2 id="assurance-levels-heading" className="b">Three kinds of evidence a result can rest on</h2>
        <span className="chip wa">Draft wording · outside the pilot</span>
      </div>
      {view.status === "unavailable" ? (
        <p className="sm" role="status" data-testid="assurance-levels-unavailable">{view.reason}</p>
      ) : (
        <>
          <p className="sm" style={measure} data-testid="assurance-levels-scope">
            This section is read from merged reference code and its decision record. <b>Nothing is checked on this page.</b> The checking code has no address in the
            service, no list of approved keys and no store. Its tests use invented receipts, signed with keys made for each test run.
            GeFi does not claim to verify the hardware a calculation ran on.
          </p>
          <p className="sm" style={measure} data-testid="assurance-levels-status"><b>Status, as the decision record states it:</b> {view.source.documentStatus.replace(/ \(Refs #\d+\)/, "")}</p>
          <div className="tw" tabIndex={0} role="region" aria-label="The three kinds of evidence" style={{ minWidth: 0 }}>
            <table className={`tbl sm ${stack.stack} ${shared.matrix}`}>
              <caption className="sm b" style={caption}>None of the three turns into another</caption>
              <thead><tr><th scope="col">Kind of evidence</th><th scope="col">What it rests on (from the code)</th><th scope="col">What it does not show (draft wording, not reviewed)</th></tr></thead>
              <tbody>{view.levels.map((level) => (
                <tr key={level.id} data-testid={`assurance-level-${level.id}`}>
                  <th scope="row" style={wrap}>{level.name}</th>
                  <td data-label="What it rests on (from the code)" style={wrap}>{level.restsOn}</td>
                  <td data-label="What it does not show (draft wording, not reviewed)" style={wrap}>{level.doesNotShow}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="sm" style={measure} data-testid="assurance-standing-gap">
            A receipt stays a receipt, also when every check passes: the code accepts it only as <b>{view.acceptedAs}</b>, never as hosted execution, and adds this sentence to every accepted receipt:
            &ldquo;{view.standingGap}&rdquo;
          </p>
          <p className="sm" style={measure} role="status" data-testid="assurance-route-status">
            <b>No route is supported.</b> {view.route.documentSentence} With no runs the comparison code answers &ldquo;{view.route.reason}&rdquo;. Results from another operator&rsquo;s systems are off and outside the pilot.
          </p>
          <details data-testid="assurance-refusals">
            <summary className="sm b" style={summary}>The {view.refusals.length} fixed reasons the code refuses a receipt</summary>
            <div className="col" style={{ gap: 8, paddingTop: 8 }}>
              <p className="sm" style={measure}>
                Listed by name, not in the order the check applies them. The test reaches each one once with an invented receipt; it does not show which comes first when a receipt has two faults.
                A code repeats nothing from the receipt. The plain wording was written for this page.
              </p>
              <ul className="sm" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
                {view.refusals.map((refusal) => <li key={refusal.code} style={wrap}><span className="mono">{refusal.code}</span><br />{refusal.wording}</li>)}
              </ul>
            </div>
          </details>
          <div className="col" style={{ gap: 6 }} data-testid="assurance-not-available">
            <h3 className="sm b">Not available here</h3>
            <dl className="sm" style={{ ...measure, display: "grid", gap: 8, margin: 0 }}>
              {ASSURANCE_NOT_AVAILABLE.map((item) => <div key={item.name}><dt className="b">{item.name}</dt><dd style={{ margin: 0 }}>{item.reason}</dd></div>)}
            </dl>
          </div>
          <details data-testid="assurance-source">
            <summary className="sm b" style={summary}>Technical details</summary>
            <p className="sm" style={{ ...wrap, paddingTop: 8 }}>
              Sources: <span className="mono">{view.source.module}</span> for what each kind rests on, the sentence on digests, the refusal codes and the route answer;
              {" "}<span className="mono">{view.source.document}</span> for the names and the third column. Status line as recorded: {view.source.documentStatus}
            </p>
          </details>
        </>
      )}
    </section>
  );
}
