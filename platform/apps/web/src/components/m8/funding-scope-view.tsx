// The six kinds of funding and what the funding scope reference rule answers for each (#1566). Server-rendered, no
// controls: the rule is evaluated while the page is built and nothing on a server enforces it.
import { FUNDING_PLACEHOLDERS, FUNDING_SCOPE_UNAVAILABLE, PARTNER_REFERRAL_NEEDS, readFundingScope } from "@/lib/m8/funding-scope-view";
import styles from "./funding-programme.module.css";

const caption = { textAlign: "left", padding: "8px 10px" } as const;
const wrap = { whiteSpace: "normal" } as const;
const summary = { minHeight: 44, paddingBlock: 12 } as const;
const count = (n: number) => `${n} ${n === 1 ? "action" : "actions"}`;

export function FundingScopeView() {
  const read = readFundingScope();
  return (
    <section className="card col" aria-labelledby="funding-scope-title" data-testid="funding-scope" style={{ minWidth: 0, gap: 14 }}>
      <div className="col" style={{ gap: 6 }}>
        <h2 className="b" id="funding-scope-title" tabIndex={-1}>Six kinds of funding: what the reference rule answers</h2>
        <p className="sm" style={{ maxWidth: "72ch" }}>
          The funding scope rule on main treats grants, R&amp;D sponsorship, task bounties, licensing, loans and equity as six separate kinds.
          This page build runs that rule and shows its answers. <b>Nothing is allowed today</b>: the product stores no funding policy, so the rule blocks every kind and every action.
        </p>
        <p className="sm mu" style={{ maxWidth: "72ch" }}>
          No server enforces this rule, no audit record is written, and it does not look at who is signed in. It is a reference, not a control on this product.
          The instrument views on this page show one planned &ldquo;Investment product&rdquo;, still undefined. The rule counts loans and equity as two kinds, and blocks both.
        </p>
      </div>
      {read.kind === "unavailable" ? (
        <div className="st err" data-testid="funding-scope-unavailable">
          <h3 className="sm b">Funding scope answers unavailable</h3>
          <p className="sm mu">{read.message} No answer is shown.</p>
        </div>
      ) : (
        <>
          <div className="tw" tabIndex={0} role="region" aria-label="Reference rule answers by kind of funding" style={{ minWidth: 0 }}>
            <table className={`tbl fit ${styles.stack}`} data-testid="funding-scope-table">
              <caption className="sm b" style={caption}>Answers for {read.kinds} kinds and {read.actions} actions each, with no stored policy</caption>
              <thead><tr><th scope="col">Kind of funding</th>{read.contexts.map((context) => <th scope="col" key={context.id} style={wrap}>{context.label}</th>)}</tr></thead>
              <tbody>{read.contexts[0].rows.map((row, index) => (
                <tr key={row.kind} data-testid={`funding-scope-${row.kind}`}>
                  <th scope="row" style={wrap}>{row.label}</th>
                  {read.contexts.map((context) => (
                    <td key={context.id} data-label={context.label} style={wrap}>
                      <ul style={{ paddingLeft: 18, margin: 0 }}>
                        {context.rows[index].answers.map((answer) => (
                          <li key={answer.reason}><b>{answer.word}: {count(answer.actions.length)}.</b> {answer.text}{answer.actions.length === 1 ? ` (${answer.actions[0]})` : ""}</li>
                        ))}
                      </ul>
                    </td>
                  ))}
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="sm" style={{ maxWidth: "72ch" }}>
            The only thing the rule could ever permit is the review of an invented grant notice kept apart from real records, and only after a reviewed policy for exactly that case is supplied.
            None is stored, so that case is blocked too. Real financial records stay blocked whatever policy is supplied.
          </p>
          <details className="sm">
            <summary style={summary}>The {read.blocked.length} activities the rule refuses for every kind and every role</summary>
            <ul style={{ paddingLeft: 18, maxWidth: "72ch" }} data-testid="funding-scope-blocked">{read.blocked.map((label) => <li key={label}>{label}</li>)}</ul>
            <p className="mu" style={{ maxWidth: "72ch" }}>The other five (read, change, review, download and queue work) are not offered either. The one review case described above is blocked too, because no policy is stored.</p>
          </details>
          <details className="sm">
            <summary style={summary}>Values this page gave the rule</summary>
            <p style={{ maxWidth: "72ch" }}>
              The rule needs a tenant, seller, institution, territory, role and intended use before it answers. This page passes fixed placeholders
              (for example <code>{FUNDING_PLACEHOLDERS.tenantId}</code>), no fee, and the fixed date {read.evaluatedOn}. They are not stored records. The answers above do not depend on the placeholders or the date; charging a fee could only turn more answers into a refusal.
            </p>
          </details>
        </>
      )}
      <div className="col sm" style={{ gap: 6 }} data-testid="funding-scope-unavailable-actions">
        <h3 className="b">Not available here</h3>
        <ul style={{ paddingLeft: 18, maxWidth: "72ch" }}>
          {FUNDING_SCOPE_UNAVAILABLE.map((item) => <li key={item.name}><b>{item.name}.</b> {item.reason}</li>)}
        </ul>
        <p style={{ maxWidth: "72ch" }}>Before any partner referral could open, all of these would have to exist. None does:</p>
        <ol style={{ paddingLeft: 22, maxWidth: "72ch" }} data-testid="funding-scope-referral-needs">{PARTNER_REFERRAL_NEEDS.map((item) => <li key={item}>{item}</li>)}</ol>
        <p className="mu" style={{ maxWidth: "72ch" }} data-testid="funding-scope-owner-answer">
          Owner&rsquo;s answer of 25 December 2026, quoted as text only: a separate legal entity is not covered by an organisation&rsquo;s funding policy and needs its own approved policy.
          Legal counsel has not reviewed this answer, and nothing in the product applies it.
        </p>
      </div>
    </section>
  );
}
