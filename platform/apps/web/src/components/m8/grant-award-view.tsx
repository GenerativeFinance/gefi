// Recorded restricted grant reconciliation on /funding (#1573). Server-rendered, no controls: invented records run
// through the reference code. Not a stored award, not a reviewed report, and no money moves.
import { AWARD_UNAVAILABLE, readGrantAward } from "@/lib/m8/grant-award";
import styles from "./funding-programme.module.css";

const caption = { textAlign: "left", padding: "8px 10px" } as const;
const wrap = { whiteSpace: "normal" } as const;
const summary = { minHeight: 44, paddingBlock: 12 } as const;
const address = { overflowWrap: "anywhere" } as const;

export function GrantAwardView() {
  const read = readGrantAward();
  const view = read.kind === "ready" ? read.value : null;
  return (
    <section className="card col" aria-labelledby="grant-award-title" data-testid="grant-award" style={{ minWidth: 0, gap: 14 }}>
      <div className="col" style={{ gap: 6 }}>
        <h2 className="b" id="grant-award-title" tabIndex={-1}>Restricted grant reference: what is outstanding, unspent and restricted?</h2>
        <p className="sm" style={{ maxWidth: "72ch" }} data-testid="grant-award-label">
          <b>These are invented records, not an award of this project.</b> They were run through reference code and the output was recorded. Nothing here is a stored award, and no money moves.
        </p>
        <p className="sm mu" style={{ maxWidth: "72ch" }} data-testid="grant-award-review">
          Review state given by the reference: <b>independent review required</b>. Nobody has reviewed these figures, and the reference names no reviewer.
        </p>
      </div>
      {!view ? (
        <div className="st err" data-testid="grant-award-unavailable">
          <h3 className="sm b">Grant reconciliation unavailable</h3>
          <p className="sm mu">{read.kind === "unavailable" ? read.message : ""} No figures are shown.</p>
        </div>
      ) : (
        <>
          <div className="col" style={{ gap: 8, minWidth: 0 }} data-testid="grant-award-worked">
            <h3 className="b">One award, up to {view.worked.through}</h3>
            <p className="sm" style={{ maxWidth: "72ch" }}>
              Of {view.worked.award.awarded} awarded, {view.worked.award.received} has been received, so <b>{view.worked.award.outstanding}</b> is still outstanding.
              Of the money received, {view.worked.award.spent} went on eligible costs, so <b>{view.worked.award.unspent}</b> is unspent. All of it stays restricted:
              the amount available for unrelated payroll is <b>{view.worked.award.payroll}</b>.
            </p>
            <dl className="kvs sm">
              <dt>Awarded (documented)</dt><dd className="num">{view.worked.award.awarded}</dd>
              <dt>Received and settled</dt><dd className="num">{view.worked.award.received}</dd>
              <dt>Outstanding</dt><dd className="num">{view.worked.award.outstanding}</dd>
              <dt>Spent on eligible costs</dt><dd className="num">{view.worked.award.spent}</dd>
              <dt>Received and not yet spent</dt><dd className="num">{view.worked.award.unspent}</dd>
              <dt>Available for unrelated payroll</dt><dd className="num">{view.worked.award.payroll}</dd>
              <dt>Approved budget</dt><dd className="num">{view.worked.award.budget}</dd>
              <dt>May pay for</dt><dd>{view.worked.award.categories}, dated {view.worked.award.period}</dd>
              <dt>Award terms</dt><dd>{view.worked.award.terms}</dd>
            </dl>
          </div>
          <div className="tw" tabIndex={0} role="region" aria-label="Recorded cases the reference reconciles" style={{ minWidth: 0 }}>
            <table className="tbl fit" data-testid="grant-award-computed">
              <caption className="sm b" style={caption}>Cases the reference reconciles, one row per award</caption>
              <thead><tr><th scope="col">Recorded case and award</th><th scope="col" className="r">Awarded</th><th scope="col" className="r">Received</th><th scope="col" className="r">Outstanding</th>
                <th scope="col" className="r">Eligible spend</th><th scope="col" className="r">Unspent</th><th scope="col" className="r">Spent ahead of receipts</th><th scope="col" className="r">For unrelated payroll</th></tr></thead>
              <tbody>{view.computed.flatMap((item) => item.awards.map((award) => (
                <tr key={`${item.id}-${award.awardId}`} data-testid={`grant-award-${item.id}-${award.awardId}`}>
                  <th scope="row" style={wrap}>{item.label}: {award.awardId}</th>
                  <td className="r num">{award.awarded}</td><td className="r num">{award.received}</td><td className="r num">{award.outstanding}</td><td className="r num">{award.spent}</td>
                  <td className="r num">{award.unspent}</td><td className="r num">{award.ahead}</td><td className="r num">{award.payroll}</td>
                </tr>
              )))}</tbody>
            </table>
          </div>
          <ul className="sm" style={{ paddingLeft: 18, maxWidth: "72ch" }}>
            {view.computed.map((item) => item.invoices.filter((invoice) => invoice.split).map((invoice) => (
              <li key={`${item.id}-${invoice.key}`}><b>Same invoice, two awards.</b> Invoice {invoice.name} has {invoice.eligible} of eligible cost, shared as {invoice.shares}. {invoice.left} is left to allocate, so it cannot be charged again.</li>
            )))}
            {view.computed.filter((item) => item.totals.length > 1).map((item) => (
              <li key={`${item.id}-totals`}><b>Currencies are kept apart.</b> {item.totals.map((total) => `${total.currency}: ${total.outstanding} outstanding of ${total.awarded} awarded`).join("; ")}. Nothing is converted or added across currencies.</li>
            ))}
            {view.corrected && (
              <li><b>A corrected invoice changes the record.</b> After invoice {view.corrected.invoices[0]?.name} was allocated again under report revision {view.corrected.reportRevision}, eligible spend is {view.corrected.awards[0].spent} and the
                reconciliation has a different fingerprint from the first one. Both fingerprints are shown as recorded under &ldquo;source and digests&rdquo;; this page does not recompute them.</li>
            )}
          </ul>
          <div className="tw" tabIndex={0} role="region" aria-label="Recorded cases the reference refuses" style={{ minWidth: 0 }}>
            <table className={`tbl fit ${styles.stack}`} data-testid="grant-award-refused">
              <caption className="sm b" style={caption}>Cases the reference refuses whole: no figure is produced</caption>
              <thead><tr><th scope="col">Recorded case</th><th scope="col">About</th><th scope="col">Why it is refused</th><th scope="col">Code</th></tr></thead>
              <tbody>{view.refused.map((item) => (
                <tr key={item.id} data-testid={`grant-award-${item.id}`}>
                  <th scope="row" style={wrap}>{item.label}</th><td data-label="About" style={wrap}>{item.groupLabel}</td><td data-label="Why it is refused" style={wrap}>{item.reason}</td><td data-label="Code" style={address}><code>{item.code}</code></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <details className="sm any">
            <summary style={summary}>Grant reconciliation source and digests</summary>
            <dl className="kvs">
              {view.producers.map((producer, index) => (
                <div key={producer.path} style={{ display: "contents" }}>
                  <dt>{index === 0 ? "Reference code" : "Code it imports"}</dt>
                  <dd style={address}>{producer.path} at revision <code>{producer.sourceRevision}</code> · <code>{producer.sha256}</code></dd>
                </div>
              ))}
              <dt>Case plan</dt><dd style={address}>{view.plan.path} · <code>{view.plan.sha256}</code></dd>
              {view.computed.map((item) => (
                <div key={item.id} style={{ display: "contents" }}>
                  <dt>Fingerprint as recorded: {item.label}</dt><dd style={address}><code>{item.reconciliationSha256}</code></dd>
                </div>
              ))}
            </dl>
          </details>
        </>
      )}
      <div className="col sm" style={{ gap: 6 }} data-testid="grant-award-unavailable-actions">
        <h3 className="b">Not calculated or available here</h3>
        <ul style={{ paddingLeft: 18, maxWidth: "72ch" }}>
          {AWARD_UNAVAILABLE.map((item) => <li key={item.name}><b>{item.name}.</b> {item.reason}</li>)}
        </ul>
      </div>
    </section>
  );
}
