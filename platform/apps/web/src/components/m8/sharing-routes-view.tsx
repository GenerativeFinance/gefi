// #1578: the method-neutral comparison of three ways to share a result between institutions, on /federations.
// Server-rendered from the committed record (lib/m8/sharing-routes.ts), which is the merged document cell for cell.
// It is a comparison for a decision, not a decision: no route can be chosen, nothing starts, and there is no control here.
import { SHARING_NOT_AVAILABLE, SMALLEST_GROUP_NOTE, readSharingRoutes } from "@/lib/m8/sharing-routes";
import stack from "./dataset-versions.module.css";
import shared from "./sharing-methods.module.css";

const wrap = { whiteSpace: "normal", overflowWrap: "anywhere" } as const;
const caption = { textAlign: "left", padding: "8px 10px" } as const;
const measure = { maxWidth: "72ch" } as const;
const summary = { minHeight: 44, paddingBlock: 12, cursor: "pointer" } as const;
/** The document's words without its issue numbers. "Technical details" keeps each of these lines as recorded. */
const plain = (text: string) => text.replace(/ \(#\d+\)|; compared in #\d+$| in #\d+/g, "");

export function SharingRoutesView() {
  const view = readSharingRoutes();
  return (
    <section id="sharing-routes" className="card col" aria-labelledby="sharing-routes-heading" data-testid="sharing-routes" style={{ gap: 12, minWidth: 0 }}>
      <div className="ch" style={{ flexWrap: "wrap", gap: 8 }}>
        <h2 id="sharing-routes-heading" className="b">Three ways to share a result between institutions</h2>
        <span className="chip wa">On hold · comparison only</span>
      </div>
      {view.status === "unavailable" ? (
        <p className="sm" role="status" data-testid="sharing-routes-unavailable">{view.reason}</p>
      ) : (
        <>
          <p className="sm" style={measure} data-testid="sharing-routes-status"><b>Status, as the document states it:</b> {plain(view.documentStatus)}</p>
          <p className="sm" style={measure}>
            Start with the simplest route that answers the question. Is one agreed figure from each institution enough? If it is, a federated round is not needed.
            Nothing can be chosen or started from this table.
          </p>
          <div className="tw" tabIndex={0} role="region" aria-label="Comparison of the three routes" style={{ minWidth: 0 }}>
            <table className={`tbl sm ${stack.stack} ${shared.matrix}`}>
              <caption className="sm b" style={caption}>What each institution would give and learn, by route</caption>
              <thead><tr><th scope="col">Question</th>{view.routes.map((route) => <th scope="col" key={route}>{route}</th>)}</tr></thead>
              <tbody>{view.rows.map((row) => (
                <tr key={row.label} data-testid={`sharing-row-${row.label.toLowerCase().replaceAll(" ", "-")}`}>
                  <th scope="row" style={wrap}>{row.label}</th>
                  {row.cells.map((cell, index) => <td key={view.routes[index]} data-label={view.routes[index]} style={wrap}>{plain(cell)}</td>)}
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="col" style={{ gap: 6 }} data-testid="sharing-smallest-group">
            <h3 className="sm b">Smallest group: the document and the owner&rsquo;s decision differ</h3>
            <p className="sm" style={measure}>The row above is printed as the document has it: two for a minimal aggregate, with its warning; one; and three. Separately:</p>
            <ul className="sm" style={{ ...measure, paddingLeft: 18, listStyle: "disc" }}>{SMALLEST_GROUP_NOTE.map((line) => <li key={line}>{line}</li>)}</ul>
          </div>
          {view.afterTable.map((line) => <p className="sm" style={measure} key={line}>{line}</p>)}
          <div className="col" style={{ gap: 6 }}>
            <h3 className="sm b">What the person proposing a use case has to supply</h3>
            <ul className="sm" style={{ ...measure, paddingLeft: 18, listStyle: "disc" }}>{view.supply.map((line) => <li key={line}>{line}</li>)}</ul>
            <p className="sm" style={measure}>Whether a route is lawful and allowed by contract is for each institution&rsquo;s own counsel. GeFi does not decide it and this page does not record it.</p>
            <p className="sm" style={measure} data-testid="sharing-payment">{view.payment}</p>
          </div>
          <div className="col" style={{ gap: 6 }} data-testid="sharing-not-available">
            <h3 className="sm b">Not available here</h3>
            <dl className="sm" style={{ ...measure, display: "grid", gap: 8, margin: 0 }}>
              {SHARING_NOT_AVAILABLE.map((item) => <div key={item.name}><dt className="b">{item.name}</dt><dd style={{ margin: 0 }}>{item.reason}</dd></div>)}
            </dl>
          </div>
          <details data-testid="sharing-enforced">
            <summary className="sm b" style={summary}>What the federated code refuses in its own tests ({view.enforced.rows.length} cases)</summary>
            <div className="col" style={{ gap: 8, paddingTop: 8 }}>
              <p className="sm" style={measure}>{view.enforced.intro} These are tests of code with invented data. They are not behaviour of the product between institutions.</p>
              <div className="tw" tabIndex={0} role="region" aria-label="Cases the federated code refuses in its tests" style={{ minWidth: 0 }}>
                <table className={`tbl sm ${stack.stack} ${shared.matrix}`}>
                  <caption className="sm b" style={caption}>Case, behaviour and the test that shows it</caption>
                  <thead><tr><th scope="col">Case</th><th scope="col">Behaviour</th><th scope="col">Test in packages/db/tests</th></tr></thead>
                  <tbody>{view.enforced.rows.map((row) => (
                    <tr key={row.id}><th scope="row" style={wrap}>{row.case}</th><td data-label="Behaviour" style={wrap}>{row.behaviour}</td><td data-label="Test" style={wrap}>{row.test}</td></tr>
                  ))}</tbody>
                </table>
              </div>
              {view.enforced.retention.map((line) => <p className="sm" style={measure} key={line}>{line}</p>)}
              <h4 className="sm b">What these tests do not show</h4>
              <ul className="sm" style={{ ...measure, paddingLeft: 18, listStyle: "disc" }}>{view.enforced.notShown.map((line) => <li key={line} style={wrap}>{line}</li>)}</ul>
            </div>
          </details>
          <details data-testid="sharing-source">
            <summary className="sm b" style={summary}>Technical details</summary>
            <div className="col sm" style={{ gap: 8, paddingTop: 8 }}>
              <p style={wrap}>Source: <span className="mono">{view.document}</span>, copied without changes to its words. Document digest <span className="mono">sha256:{view.documentSha256}</span>.</p>
              <p style={wrap}>Lines whose issue numbers are left out above, as recorded:</p>
              <ul style={{ ...measure, paddingLeft: 18, listStyle: "disc" }}>
                {[view.documentStatus, ...view.rows.flatMap((row) => row.cells)].filter((line) => plain(line) !== line).map((line) => <li key={line} style={wrap}>{line}</li>)}
              </ul>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
