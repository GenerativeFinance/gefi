// The repository's committed source-terms register (#1252) on /data/rights. Server-rendered from a build-time record;
// no service is asked. It lists what each registered source's entry says and offers no control: nothing here buys,
// requests, grants or reviews anything.
import { REGISTER_UNAVAILABLE_ACTIONS, readDataSourceRegister, type DataSourceRegisterRow } from "@/lib/m8/data-source-register-view";
import styles from "./data-source-register.module.css";

const HEADING = "source-register-heading";
const prose = { maxWidth: "72ch" } as const;

function Terms({ row }: { row: DataSourceRegisterRow }) {
  const { terms } = row;
  return (
    <>
      {terms.url && (
        <a className={styles.link} href={terms.url} rel="noopener noreferrer" data-testid={`source-register-terms-${row.id}`}>
          Terms page for {row.id} on {terms.host} (external site)
        </a>
      )}
      {terms.reference && <span className={styles.wrap}>{terms.reference}</span>}
      <span className={"mu " + styles.line + " " + styles.wrap}>Version {terms.version}. Register date for the terms (when they were read or the agreement was dated): {terms.date}</span>
    </>
  );
}

function Permits({ row }: { row: DataSourceRegisterRow }) {
  const { permits } = row;
  return (
    <>
      <b>{permits.headline}</b>
      <span className={styles.line}>{permits.basis}</span>
      {permits.uses.length > 0 && <span className={styles.line}>Uses: {permits.uses.join(", ")}</span>}
      {permits.outputs.length > 0 && <span className={styles.line}>Outputs: {permits.outputs.join(", ")}</span>}
      <span className={"mu " + styles.line}>{row.redistribution}</span>
    </>
  );
}

export function DataSourceRegisterView() {
  const read = readDataSourceRegister();
  return (
    <section className="card col" aria-labelledby={HEADING} data-testid="source-register">
      <div className="col" style={{ gap: 8 }}>
        <h2 id={HEADING}>Registered sources and what their terms permit</h2>
        <p className="sm">
          <span className="chip ol">Repository&rsquo;s committed register · not a licence or a current permission</span>
        </p>
      </div>
      {read.kind === "unavailable" ? (
        <div data-testid="source-register-unavailable">
          <h3 className="sm b">Register unavailable</h3>
          <p className="sm mu">{read.message}</p>
        </div>
      ) : (
        <>
          <p className="sm" style={prose}>
            This is separate from the preview above. It lists the {read.view.summary.total} data sources recorded in this repository&rsquo;s register and what
            each entry says may be done with data from that source. It is the repository&rsquo;s own record. It is not a licence, an agreement or a
            certification, and it does not say what any stored dataset may be used for today.
          </p>
          <p className="sm" style={prose} data-testid="source-register-summary">
            {read.view.summary.notReviewed === read.view.summary.total
              ? "No legal review has taken place for any source."
              : `${read.view.summary.notReviewed} of ${read.view.summary.total} sources have no legal review recorded.`}{" "}
            {read.view.summary.permitNothing} of {read.view.summary.total} entries permit nothing. A public source permits nothing until a legal review is
            recorded as approved.
          </p>
          <div className="tw" tabIndex={0} role="region" aria-label="Registered sources" style={{ minWidth: 0 }}>
            <table className={"tbl fit " + styles.register} data-source-register="">
              <caption className="sm b" style={{ textAlign: "left", padding: "8px 10px" }}>
                What each register entry records
              </caption>
              <thead>
                <tr>
                  <th scope="col">Source</th>
                  <th scope="col">Terms</th>
                  <th scope="col">What the entry permits</th>
                  <th scope="col">Legal review</th>
                  <th scope="col">Owner decision and withdrawal</th>
                </tr>
              </thead>
              <tbody>
                {read.view.rows.map((row) => (
                  <tr key={row.id} id={row.anchor} data-testid={`source-register-row-${row.id}`}>
                    <th scope="row">
                      <span>{row.name}</span>
                      <span className={"mono mu " + styles.line + " " + styles.wrap} style={{ whiteSpace: "normal" }}>{row.id}</span>
                      <span className={"mu " + styles.line}>{row.kindLabel}</span>
                    </th>
                    <td data-label="Terms"><Terms row={row} /></td>
                    <td data-label="What the entry permits"><Permits row={row} /></td>
                    <td data-label="Legal review">{row.review}</td>
                    <td data-label="Owner decision and withdrawal">
                      <span>{row.decision}</span>
                      <span className={"mu " + styles.line}>{row.withdrawal}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details className="sm">
            <summary className={styles.summary}>Register files this table was built from</summary>
            <p className="mu" style={prose}>
              Each row was read from one file in the repository and checked with the register&rsquo;s own rules ({read.view.schema.path}). A test rebuilds
              this table from the files and fails if they differ. The terms themselves are not copied here.
            </p>
            <ul className={styles.files}>
              {read.view.rows.map((row) => (
                <li key={row.id} data-testid={`source-register-file-${row.id}`}>
                  <span className={"mono " + styles.wrap} style={{ whiteSpace: "normal" }}>{row.file.path}</span>
                  <span className={"mono mu " + styles.line + " " + styles.wrap} style={{ whiteSpace: "normal" }}>SHA-256 {row.file.sha256}</span>
                  <span className={styles.line + " " + styles.wrap}>
                    {row.terms.textDigest
                      ? <>Digest of the terms text: <span className="mono" style={{ whiteSpace: "normal" }}>{row.terms.textDigest}</span></>
                      : <>No digest of the terms text is recorded. Recorded reason: {row.terms.textDigestMissing}</>}
                  </span>
                  {row.terms.recordedReference && <span className={styles.line + " " + styles.wrap}>Recorded reference for the terms: {row.terms.recordedReference}</span>}
                  <span className={styles.line + " " + styles.wrap}>Recorded note on owner decision #{row.decisionIssue}: {row.decisionNote}</span>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
      <div className="col sm" style={{ gap: 6 }} data-testid="source-register-unavailable-actions">
        <h3 className="sm b">Not available on this page</h3>
        <ul className={styles.files}>
          {REGISTER_UNAVAILABLE_ACTIONS.map((item) => (
            <li key={item.action}><b>{item.action}.</b> {item.reason}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
