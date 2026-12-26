// Recorded grant notice replay on /funding (#1567). Server-rendered, no controls: invented notices run through the
// reference code. No issuer is contacted, nothing is stored, and held functions appear as text with a reason.
import { NOTICE_UNAVAILABLE_ACTIONS, readGrantNotices } from "@/lib/m8/grant-notice-view";
import styles from "./funding-programme.module.css";

const caption = { textAlign: "left", padding: "8px 10px" } as const;
const wrap = { whiteSpace: "normal" } as const;
const summary = { minHeight: 44, paddingBlock: 12 } as const;
const address = { overflowWrap: "anywhere" } as const;

export function GrantNoticeView() {
  const read = readGrantNotices();
  const view = read.kind === "ready" ? read.value : null;
  return (
    <section className="card col" aria-labelledby="grant-notice-title" data-testid="grant-notice" style={{ minWidth: 0, gap: 14 }}>
      <div className="col" style={{ gap: 6 }}>
        <h2 className="b" id="grant-notice-title" tabIndex={-1}>Grant notice reference: deadlines, revisions and freshness on invented notices</h2>
        <p className="sm" style={{ maxWidth: "72ch" }} data-testid="grant-notice-label">
          <b>These are invented notices, not real calls.</b> Two made-up rows, shaped like listings from two public sources, were run through reference code and the output was recorded.
          Nothing was fetched from either source, and nothing here belongs to this project.
        </p>
        <p className="sm mu" style={{ maxWidth: "72ch" }}>
          No live source is connected. That work has not started: no first market is chosen, and neither source&rsquo;s terms, retention, attribution or reuse rules have been checked.
        </p>
      </div>
      {!view ? (
        <div className="st err" data-testid="grant-notice-unavailable">
          <h3 className="sm b">Notice replay unavailable</h3>
          <p className="sm mu">{read.kind === "unavailable" ? read.message : ""} No notice is shown.</p>
        </div>
      ) : (
        <>
          <p className="sm" style={{ maxWidth: "72ch" }} data-testid="grant-notice-settings">
            <b>Replay settings.</b> Each step asks about the notices at a fixed time, and a notice counts as checked recently for {view.maximumAge} after a complete refresh.
            Both are settings of this replay. The product has no decided freshness limit.
          </p>
          {view.notices.map((notice) => (
            <div className="col" key={notice.key} style={{ gap: 8, minWidth: 0 }} data-testid={`grant-notice-${notice.noticeId}`}>
              <h3 className="b">{notice.noticeId}: {notice.word.toLowerCase()} at the end of the replay</h3>
              <p className="sm" style={{ maxWidth: "72ch" }}>{notice.text}</p>
              <dl className="kvs sm">
                <dt>Issuer named in the notice</dt><dd>{notice.latest.sponsor}</dd>
                <dt>Original ID and revision</dt><dd>{notice.noticeId}, revision {notice.latest.revision}</dd>
                <dt>Shape</dt><dd>{notice.source}, invented</dd>
                <dt>Kind</dt><dd>{notice.latest.kind}</dd>
                <dt>Opens</dt><dd>{notice.latest.opens.written}<br />{notice.latest.opens.moment}</dd>
                <dt>Closes</dt><dd>{notice.latest.closes.written}<br />{notice.latest.closes.moment}</dd>
                <dt>Where applicants may be</dt><dd>{notice.latest.geography} (the notice&rsquo;s own term, not a list of countries)</dd>
                <dt>Who may apply</dt><dd>{notice.latest.applicantTypes}</dd>
                <dt>Matching funds</dt><dd>{notice.latest.matching}</dd>
                <dt>Award size</dt><dd>{notice.latest.award}</dd>
                <dt>Last seen in a complete refresh</dt><dd>{notice.lastChecked}</dd>
                <dt>Address in the notice</dt><dd style={address}>{notice.latest.address} (invented, so not a link)</dd>
              </dl>
              <div className="tw" tabIndex={0} role="region" aria-label={`Revisions of ${notice.noticeId}`} style={{ minWidth: 0 }}>
                <table className={`tbl fit ${styles.stack}`}>
                  <caption className="sm b" style={caption}>Every revision kept for {notice.noticeId}, oldest first</caption>
                  <thead><tr><th scope="col">Revision</th><th scope="col">Revised</th><th scope="col">Issuer status</th><th scope="col">Closing, as written</th><th scope="col">Closing moment</th></tr></thead>
                  <tbody>{notice.revisions.map((revision) => (
                    <tr key={revision.revision}>
                      <th scope="row">{revision.revision}</th><td data-label="Revised" style={wrap}>{revision.revised}</td><td data-label="Issuer status">{revision.status}</td>
                      <td data-label="Closing, as written" style={wrap}>{revision.closes.written}</td><td data-label="Closing moment" style={wrap}>{revision.closes.known ? <b>{revision.closes.moment}</b> : revision.closes.moment}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </div>
          ))}
          <div className="tw" tabIndex={0} role="region" aria-label="Steps of the notice replay" style={{ minWidth: 0 }}>
            <table className={`tbl fit ${styles.stack}`} data-testid="grant-notice-steps">
              <caption className="sm b" style={caption}>The replay, step by step: what arrived and what each notice then counted as</caption>
              <thead><tr><th scope="col">Step</th><th scope="col">What arrived</th><th scope="col">Result</th><th scope="col">Each notice, asked at the time shown</th></tr></thead>
              <tbody>{view.steps.map((step, index) => (
                <tr key={step.id} data-testid={`grant-notice-step-${step.id}`}>
                  <th scope="row" style={wrap}>{index + 1}. {step.label}</th>
                  <td data-label="What arrived" style={wrap}>{step.arrived}</td>
                  <td data-label="Result" style={wrap}>{step.refused ? <b>{step.result}</b> : step.result}</td>
                  <td data-label="Each notice, asked at the time shown" style={wrap}>
                    <ul style={{ paddingLeft: 18, margin: 0 }}>
                      {step.notices.map((notice) => <li key={notice.key}>{notice.noticeId}: <b>{notice.word}</b>, {notice.revisions} {notice.revisions === 1 ? "revision" : "revisions"} kept</li>)}
                    </ul>
                    <span className="mu">Asked at {step.askedAt}</span>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="sm mu" style={{ maxWidth: "72ch" }}>
            A notice missing from a refresh is not treated as withdrawn: only the issuer&rsquo;s own withdrawal does that. A refresh that is refused or incomplete does not count as a check.
          </p>
          <details className="sm">
            <summary style={summary}>How a written date becomes a moment, or does not</summary>
            <div className="tw" tabIndex={0} role="region" aria-label="How written dates are read" style={{ minWidth: 0 }}>
              <table className={`tbl fit ${styles.stack}`} data-testid="grant-notice-dates">
                <caption className="sm b" style={caption}>The issuer&rsquo;s text is kept as written. A moment is given only when there is exactly one.</caption>
                <thead><tr><th scope="col">Case</th><th scope="col">As written</th><th scope="col">Moment</th></tr></thead>
                <tbody>{view.dates.map((row) => (
                  <tr key={row.id}><th scope="row" style={wrap}>{row.label}</th><td data-label="As written" style={wrap}>{row.written}</td><td data-label="Moment" style={wrap}>{row.moment}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </details>
          <details className="sm any">
            <summary style={summary}>Notice replay source and digests</summary>
            <dl className="kvs">
              {view.producers.map((producer) => (
                <div key={producer.path} style={{ display: "contents" }}>
                  <dt>Reference code</dt>
                  <dd style={address}>{producer.path} at revision <code>{producer.sourceRevision}</code> · <code>{producer.sha256}</code></dd>
                </div>
              ))}
              {view.fixtures.map((file) => (
                <div key={file.path} style={{ display: "contents" }}>
                  <dt>Invented notice file</dt><dd style={address}>{file.path} · <code>{file.sha256}</code></dd>
                </div>
              ))}
              <dt>Step plan</dt><dd style={address}>{view.plan.path} · <code>{view.plan.sha256}</code></dd>
            </dl>
          </details>
        </>
      )}
      <div className="col sm" style={{ gap: 6 }} data-testid="grant-notice-unavailable-actions">
        <h3 className="b">Not available here</h3>
        <ul style={{ paddingLeft: 18, maxWidth: "72ch" }}>
          {NOTICE_UNAVAILABLE_ACTIONS.map((item) => <li key={item.name}><b>{item.name}.</b> {item.reason}</li>)}
        </ul>
      </div>
    </section>
  );
}
