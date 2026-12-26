// Recorded grant eligibility replay on /funding (#1569). Server-rendered, no controls: a fixture profile checked against
// invented notices by the reference code. Not a shortlist, not a stored project, and no chance of an award is worked out.
import { ELIGIBILITY_UNAVAILABLE_ACTIONS, readGrantEligibility } from "@/lib/m8/grant-eligibility-view";
import styles from "./funding-programme.module.css";

const caption = { textAlign: "left", padding: "8px 10px" } as const;
const wrap = { whiteSpace: "normal" } as const;
const summary = { minHeight: 44, paddingBlock: 12 } as const;
const address = { overflowWrap: "anywhere" } as const;

export function GrantEligibilityView() {
  const read = readGrantEligibility();
  const view = read.kind === "ready" ? read.value : null;
  return (
    <section className="card col" aria-labelledby="grant-eligibility-title" data-testid="grant-eligibility" style={{ minWidth: 0, gap: 14 }}>
      <div className="col" style={{ gap: 6 }}>
        <h2 className="b" id="grant-eligibility-title" tabIndex={-1}>Grant eligibility reference: met, not met or unknown, condition by condition</h2>
        <p className="sm" style={{ maxWidth: "72ch" }} data-testid="grant-eligibility-label">
          <b>This is a reference replay, not a shortlist.</b> A fixture profile, made up for this replay, is checked against the invented notices above by reference code, and the output was recorded.
          The profile is not this project and not any stored project.
        </p>
        <p className="sm mu" style={{ maxWidth: "72ch" }}>
          Meeting the listed conditions is not an award and not permission to apply. No chance of an award is worked out, and nothing is scored.
          &ldquo;Unknown&rdquo; means a fact is missing; it is not a refusal.
        </p>
      </div>
      {!view ? (
        <div className="st err" data-testid="grant-eligibility-unavailable">
          <h3 className="sm b">Eligibility replay unavailable</h3>
          <p className="sm mu">{read.kind === "unavailable" ? read.message : ""} No answer is shown.</p>
        </div>
      ) : (
        <>
          <div className="tw" tabIndex={0} role="region" aria-label="Eligibility answers by recorded case" style={{ minWidth: 0 }}>
            <table className={`tbl fit ${styles.stack}`} data-testid="grant-eligibility-cases">
              <caption className="sm b" style={caption}>The answer for each recorded case, with the exact notice and profile revisions checked</caption>
              <thead><tr><th scope="col">Recorded case</th><th scope="col">Notice checked</th><th scope="col">Fixture profile</th><th scope="col">Answer</th></tr></thead>
              <tbody>{view.cases.map((item) => (
                <tr key={item.id} data-testid={`grant-eligibility-${item.id}`}>
                  <th scope="row" style={wrap}>{item.label}</th><td data-label="Notice checked" style={wrap}>{item.notice}</td><td data-label="Fixture profile" style={wrap}>{item.profile}</td>
                  <td data-label="Answer" style={wrap}><b>{item.answer}</b>{item.assessed ? "" : `. ${item.state.text}`}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {view.cases.filter((item) => item.assessed).map((item) => (
            <details className="sm" key={item.id}>
              <summary style={summary}>{item.label}: {item.answer.toLowerCase()}</summary>
              <div className="col" style={{ gap: 8, minWidth: 0 }}>
                <p style={{ maxWidth: "72ch" }}>
                  Fixture profile {item.profile}: {item.facts.map((fact) => `${fact.label.toLowerCase()} ${fact.value}`).join("; ")}. Checked against {item.notice}, as it stood at {item.askedAt}.
                </p>
                <div className="tw" tabIndex={0} role="region" aria-label={`Conditions: ${item.label}`} style={{ minWidth: 0 }}>
                  <table className={`tbl fit ${styles.stack}`}>
                    <caption className="sm b" style={caption}>Each notice condition beside the profile fact it was checked against</caption>
                    <thead><tr><th scope="col">Notice condition</th><th scope="col">Profile facts used</th><th scope="col">Answer</th><th scope="col">Reason given by the reference</th></tr></thead>
                    <tbody>{item.conditions.map((row) => (
                      <tr key={row.key}>
                        <th scope="row" style={wrap}>{row.field} <span className="mu">({row.noticeField})</span></th><td data-label="Profile facts used" style={wrap}>{row.profileFields}</td>
                        <td data-label="Answer" style={wrap}><b>{row.word}</b>{row.exclusion ? " (explicit exclusion)" : ""}</td><td data-label="Reason given by the reference" style={wrap}>{row.reason}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </div>
            </details>
          ))}
          {view.discovery.map((found) => (
            <div className="col" key={found.id} style={{ gap: 6, minWidth: 0 }}>
              <div className="tw" tabIndex={0} role="region" aria-label="Order in which notices are listed" style={{ minWidth: 0 }}>
                <table className={`tbl fit ${styles.stack}`} data-testid="grant-eligibility-order">
                  <caption className="sm b" style={caption}>Listing order: {found.label.toLowerCase()}, asked at {found.askedAt}</caption>
                  <thead><tr><th scope="col">Position and notice</th><th scope="col">Closing moment</th><th scope="col">Counted as</th></tr></thead>
                  <tbody>{found.rows.map((row) => (
                    <tr key={row.key}><th scope="row" style={wrap}>{row.position}. {row.noticeId}, revision {row.revision}</th><td data-label="Closing moment" style={wrap}>{row.closes}</td><td data-label="Counted as" style={wrap}>{row.state}</td></tr>
                  ))}</tbody>
                </table>
              </div>
              <p className="sm mu" style={{ maxWidth: "72ch" }}>
                Notices are ordered by closing moment (<code>closes.instant</code>), then source, then notice ID. A notice with no closing moment comes last.
                The sponsor&rsquo;s name plays no part, and no sponsor can be placed higher.
              </p>
            </div>
          ))}
          <p className="sm mu" style={{ maxWidth: "72ch" }}>
            A notice counts as checked recently for {view.maximumAge} after a complete refresh. That is a setting of this replay; the product has no decided freshness limit.
          </p>
          <details className="sm any">
            <summary style={summary}>Eligibility replay source and digests</summary>
            <dl className="kvs">
              {view.producers.map((producer) => (
                <div key={producer.path} style={{ display: "contents" }}>
                  <dt>Reference code</dt>
                  <dd style={address}>{producer.path} at revision <code>{producer.sourceRevision}</code> · <code>{producer.sha256}</code></dd>
                </div>
              ))}
              <dt>Case plan</dt><dd style={address}>{view.plan.path} · <code>{view.plan.sha256}</code></dd>
              <dt>Notice step plan</dt><dd style={address}>{view.noticePlan.path} · <code>{view.noticePlan.sha256}</code></dd>
            </dl>
          </details>
        </>
      )}
      <div className="col sm" style={{ gap: 6 }} data-testid="grant-eligibility-unavailable-actions">
        <h3 className="b">Not available here</h3>
        <ul style={{ paddingLeft: 18, maxWidth: "72ch" }}>
          {ELIGIBILITY_UNAVAILABLE_ACTIONS.map((item) => <li key={item.name}><b>{item.name}.</b> {item.reason}</li>)}
        </ul>
      </div>
    </section>
  );
}
