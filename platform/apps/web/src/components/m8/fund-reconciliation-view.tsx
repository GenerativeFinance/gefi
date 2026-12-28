// Recorded fund reconciliation checks on /models/fund-performance-engine (#1563). Server-rendered; a GET form picks the
// recorded check. Held functions (drafts, sharing, distributions) appear as text with a reason and never as controls.
import { FieldsFollowPage } from "@/components/fields-follow-page";
import Form from "next/form";
import Link from "next/link";
import { FocusOnMount } from "@/components/m8/focus-on-mount";
import { FUND_CHECKS, FUND_MODEL_SLUG, FUND_UNAVAILABLE_ACTIONS, catalogueValues, readFundReconciliation, type FundReconciliationView as View } from "@/lib/m8/fund-reconciliation-view";

const RESULT = "fund-reconciliation-result";
const caption = { textAlign: "left", padding: "8px 10px" } as const;
const wrap = { whiteSpace: "normal" } as const;
const target = { minHeight: 44, display: "inline-flex", alignItems: "center" } as const;
type Of<K extends View["check"]> = Extract<View, { check: K }>;

function ValueResult({ view }: { view: Of<"value"> }) {
  const { lead, blocked, contrast } = view;
  return (
    <>
      <p className="sm" style={{ maxWidth: "72ch" }} data-testid="fund-value-summary">
        The fund&rsquo;s assets were valued at {lead.marked} on {lead.markDate}, against {lead.paidIn} paid in. On {lead.payoutDate} it paid out {lead.paidOut} from those assets.
        The value left must be <b>{lead.expected}</b>, and the investors&rsquo; total value stays at <b>{lead.multiple}</b> what they paid in: the payout moved value, it did not create any.
      </p>
      <div className="tw" tabIndex={0} role="region" aria-label="Value left after the payout" style={{ minWidth: 0 }}>
        <table className="tbl fit">
          <caption className="sm b" style={caption}>Value left on {lead.asOf}, after the payout</caption>
          <thead><tr><th scope="col">Recorded case</th><th scope="col" className="r">Value left, reported</th><th scope="col" className="r">Value left, expected</th><th scope="col" className="r">Not explained</th><th scope="col">Total value over paid in</th></tr></thead>
          <tbody>{view.rows.map((row) => (
            <tr key={row.id} data-testid={`fund-value-${row.id}`}>
              <th scope="row" style={wrap}>{row.label}</th>
              <td className="r num">{row.reported}</td><td className="r num">{row.expected}</td><td className="r num">{row.unexplained}</td>
              <td style={wrap}>{row.multiple ? <b>{row.multiple}</b> : `Blocked: ${row.unexplained} of the reported value is not explained, so no multiple is shown`}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="sm" style={{ maxWidth: "72ch" }} data-testid="fund-value-contrast">
        <b>What the existing fund performance code does with the unchanged {blocked.reported}:</b> it returns <b>{contrast.multiple}</b>
        {contrast.markAccepted ? " and treats the valuation as recent enough, because it only checks the valuation's age." : "."} This check would block that figure. The existing code is not changed here.
      </p>
    </>
  );
}

function OrderResult({ view }: { view: Of<"order"> }) {
  const first = view.rows[0];
  return (
    <>
      <p className="sm" style={{ maxWidth: "72ch" }}>
        On {view.date} two things happened to the same shares: {first.events.join(" and ")}. Holder {first.holders.map((holder) => `${holder.holder} started with ${holder.before}`).join(", holder ")}.
        Which came first changes who holds what. If the order was not recorded, the holdings are withheld instead of guessed.
      </p>
      <div className="tw" tabIndex={0} role="region" aria-label="Holdings by event order" style={{ minWidth: 0 }}>
        <table className="tbl fit">
          <caption className="sm b" style={caption}>Holdings after both events</caption>
          <thead><tr><th scope="col">Recorded case</th><th scope="col">Order stated</th>{first.holders.map((holder) => <th scope="col" key={holder.holder}>Holder {holder.holder}</th>)}</tr></thead>
          <tbody>{view.rows.map((row) => (
            <tr key={row.id} data-testid={`fund-order-${row.id}`}>
              <th scope="row" style={wrap}>{row.label}</th><td>{row.stated}</td>
              {row.holders.map((holder) => <td key={holder.holder} style={wrap}>{holder.after ?? `Withheld: depends on the order (${row.ordersTried} possible orders give different answers)`}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
      {view.renamed && (
        <details className="sm">
          <summary style={{ minHeight: 44, paddingBlock: 12 }}>Do event names or list order change the answer?</summary>
          <p style={{ maxWidth: "72ch" }}>
            No. With the events renamed and listed as {view.renamed.listed}, and the order stated as &ldquo;{view.renamed.stated.toLowerCase()}&rdquo;,
            the holdings are again {view.renamed.holders.map((holder) => `${holder.after ?? "withheld"} for ${holder.holder}`).join(" and ")}.
          </p>
        </details>
      )}
    </>
  );
}

function ConversionResult({ view }: { view: Of<"conversion"> }) {
  const first = view.rows[0];
  return (
    <>
      <p className="sm" style={{ maxWidth: "72ch" }}>
        A note of {first.principal} converts at {first.price} a share, so it gives <b>{first.entitlement}</b> shares in total. The same shares cannot be given twice.
        A request is accepted or refused whole, and sending a request again changes nothing.
      </p>
      <div className="tw" tabIndex={0} role="region" aria-label="Note conversion cases" style={{ minWidth: 0 }}>
        <table className="tbl fit">
          <caption className="sm b" style={caption}>What each set of requests leaves</caption>
          <thead><tr><th scope="col">Recorded case</th><th scope="col" className="r">Note amount</th><th scope="col">Requests, in order</th><th scope="col" className="r">Shares issued</th><th scope="col">Note</th><th scope="col">Amount too small for a share</th></tr></thead>
          <tbody>{view.rows.map((row) => (
            <tr key={row.id} data-testid={`fund-conversion-${row.id}`}>
              <th scope="row" style={wrap}>{row.label}</th>
              <td className="r num">{row.principal}</td>
              <td style={wrap}><ol style={{ paddingLeft: 18, margin: 0 }}>{row.requests.map((request) => <li key={request.key}>Request {request.name} for {request.shares} shares. {request.result}.</li>)}</ol></td>
              <td className="r num">{row.issued} of {row.entitlement}</td>
              <td style={wrap}>{row.converted ? "Fully converted" : `Still open: ${row.remaining} shares not issued`}</td>
              <td style={wrap}>{row.leftoverResult}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}

function InstallmentsResult({ view }: { view: Of<"installments"> }) {
  return (
    <>
      <p className="sm" style={{ maxWidth: "72ch" }}>
        When proceeds arrive in parts, each part is paid as the change in what every class is owed on the running total. Payouts are whole units, so each class shows three figures:
        the exact amount owed, the amount displayed, and the adjustment between them.
      </p>
      {view.cases.map((item) => (
        <div className="col" key={item.id} style={{ gap: 6, minWidth: 0 }} data-testid={`fund-installments-${item.id}`}>
          <div className="tw" tabIndex={0} role="region" aria-label={`Installments: ${item.label}`} style={{ minWidth: 0 }}>
            <table className="tbl fit">
              <caption className="sm b" style={caption}>{item.label}: {item.reconciled ? `every installment can be paid, ${item.total} in total` : "one installment is withheld"}</caption>
              <thead><tr><th scope="col">Installment and class</th><th scope="col" className="r">Received so far</th><th scope="col" className="r">Owed so far, exact</th><th scope="col" className="r">Owed so far, displayed</th>
                <th scope="col" className="r">Adjustment</th><th scope="col" className="r">Paid in this installment</th><th scope="col">Result</th></tr></thead>
              <tbody>{item.rows.map((row) => (
                <tr key={row.key}>
                  <th scope="row">{row.installment} ({row.proceeds} received), class {row.classId}</th>
                  <td className="r num">{row.cumulative}</td><td className="r num">{row.exact}</td><td className="r num">{row.displayed}</td><td className="r num">{row.adjustment}</td>
                  <td className="r num">{row.falls ? <b>{row.change}</b> : row.change}</td><td style={wrap}>{row.status}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {!item.reconciled && (
            <p className="sm" style={{ maxWidth: "72ch" }} data-testid="fund-installment-withheld">
              The last installment would take a unit back from one class, although no exact amount owed falls. On 22 December 2026 the owner kept the rounding rule that causes this.
              How to pay an installment when a displayed payout falls has not been decided, so the installment is withheld and nothing is adjusted.
            </p>
          )}
        </div>
      ))}
      <p className="sm">
        <Link href="/evaluation/growth-equity-reference" style={target}>The growth-equity reference</Link> already shows exact, displayed and adjusted payouts for a single exit. This section adds payouts made in installments.
      </p>
    </>
  );
}

function RatesResult({ view }: { view: Of<"rates"> }) {
  const { facility } = view;
  return (
    <>
      <p className="sm" style={{ maxWidth: "72ch" }}>
        An annual rate says how fast money grew, not how much was gained, so both are shown together. A reported rate is checked against its own cash flows.
        When no single rate exists, the page says so and never prints 0%.
      </p>
      <div className="tw" tabIndex={0} role="region" aria-label="Capital call timing: cash gain and annual rate" style={{ minWidth: 0 }}>
        <table className="tbl fit" data-testid="fund-facility">
          <caption className="sm b" style={caption}>A credit facility that delays the capital call: the rate rises while the gain falls by {facility.gainChange.replace("−", "")}</caption>
          <thead><tr><th scope="col">Case</th><th scope="col">Investor pays</th><th scope="col" className="r">Investor receives</th><th scope="col" className="r">Cash gain</th><th scope="col">Annual rate</th></tr></thead>
          <tbody>
            {facility.sides.map((row) => (
              <tr key={row.name}><th scope="row" style={wrap}>{row.name}</th><td>{row.paid} on {row.paidOn}</td><td className="r num">{row.received}</td><td className="r num"><b>{row.gain}</b></td>
                <td style={wrap}>{row.rate ?? row.result}</td></tr>
            ))}
            <tr><th scope="row">Change in cash gain</th><td colSpan={2}>{facility.comparable ? "Both rates agree with their cash flows" : "The two rates cannot be compared"}</td><td className="r num"><b>{facility.gainChange}</b></td><td>See both rows above</td></tr>
          </tbody>
        </table>
      </div>
      <div className="tw" tabIndex={0} role="region" aria-label="Reported rate checked against its cash flows" style={{ minWidth: 0 }}>
        <table className="tbl fit">
          <caption className="sm b" style={caption}>Is the reported rate the rate of these cash flows?</caption>
          <thead><tr><th scope="col">Recorded case</th><th scope="col">Cash flows</th><th scope="col" className="r">Cash gain</th><th scope="col">Rate reported</th><th scope="col">Check</th><th scope="col">Rate shown</th></tr></thead>
          <tbody>{view.rows.map((row) => (
            <tr key={row.id} data-testid={`fund-rate-${row.id}`}>
              <th scope="row" style={wrap}>{row.label}</th><td style={wrap}>{row.flows}</td><td className="r num">{row.gain}</td>
              <td>{row.reported ?? "None"}</td><td style={wrap}>{row.result}{row.leftover !== null && row.verified ? ` (left over ${row.leftover}, allowed ${row.tolerance})` : row.leftover !== null ? ` (allowed ${row.tolerance})` : ""}</td>
              <td>{row.rate ?? "Unavailable"}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}

export function FundReconciliationView({ params }: { params: Record<string, string | string[] | undefined> }) {
  const selection = params.fund;
  const read = readFundReconciliation(selection);
  const view = read.kind === "ready" ? read.value : null;
  return (
    <section className="card col" aria-labelledby="fund-reconciliation" data-testid="fund-reconciliation" style={{ minWidth: 0, gap: 14 }}>
      <div className="col" style={{ gap: 6 }}>
        <h2 className="b" id="fund-reconciliation">Fund reconciliation checks: do ownership, payouts and value agree?</h2>
        <p className="sm" style={{ maxWidth: "72ch" }}>
          These are checks on invented figures, recorded from reference code. They are not a registered model and not a result of this model, and nobody has approved them.
          Nothing here pays, converts, exports or stores anything. Amounts are in the smallest currency unit, with no currency attached.
        </p>
      </div>
      <Form action={`/models/${FUND_MODEL_SLUG}`} scroll={false} className="row" style={{ alignItems: "flex-end" }}>
        {catalogueValues(params).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <label className="col sm b" style={{ gap: 4, minWidth: 0, maxWidth: "100%" }}>
          Recorded fund check
          <select className="btn" name="fund" defaultValue={view?.check ?? ""} required style={{ minHeight: 44, maxWidth: "100%" }}>
            {!view && <option value="" disabled>Choose a recorded check</option>}
            {FUND_CHECKS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <button className="btn p" style={{ minHeight: 44 }}>Show this check</button>
        <FieldsFollowPage values={{ fund: view?.check ?? "" }} />
      </Form>
      {selection !== undefined && <FocusOnMount key={`focus-${view?.check ?? "unavailable"}`} id={RESULT} />}
      {read.kind === "unavailable" || !view ? (
        <section className="st err" aria-labelledby={RESULT}>
          <h3 className="sm b" id={RESULT} tabIndex={-1}>Fund check unavailable</h3>
          <p className="sm mu">{read.kind === "unavailable" ? read.message : ""} No figures are shown. Choose a recorded check above.</p>
        </section>
      ) : (
        <>
          <h3 className="b" id={RESULT} tabIndex={-1}>{view.label}</h3>
          {view.check === "value" ? <ValueResult view={view} /> : view.check === "order" ? <OrderResult view={view} /> : view.check === "conversion" ? <ConversionResult view={view} />
            : view.check === "installments" ? <InstallmentsResult view={view} /> : <RatesResult view={view} />}
          <details className="sm">
            <summary style={{ minHeight: 44, paddingBlock: 12 }}>Before and after fees: does gross equal fees, carry and net?</summary>
            <div className="tw" tabIndex={0} role="region" aria-label="Gross payout against fees, carry and net payout" style={{ minWidth: 0 }}>
              <table className="tbl fit">
                <caption className="sm b" style={caption}>Gross payout must equal fees plus carry plus net payout, exactly</caption>
                <thead><tr><th scope="col">Recorded case</th><th scope="col" className="r">Gross</th><th scope="col" className="r">Fees</th><th scope="col" className="r">Carry</th><th scope="col" className="r">Net</th><th scope="col">Result</th></tr></thead>
                <tbody>{view.bridge.map((row) => (
                  <tr key={row.id}><th scope="row" style={wrap}>{row.label}</th><td className="r num">{row.gross}</td><td className="r num">{row.fees}</td><td className="r num">{row.carry}</td><td className="r num">{row.net}</td><td style={wrap}>{row.result}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </details>
          <details className="sm any">
            <summary style={{ minHeight: 44, paddingBlock: 12 }}>Fund check source and digests</summary>
            <dl className="kvs">
              {view.producers.map((producer, index) => (
                <div key={producer.path} style={{ display: "contents" }}>
                  <dt>{index === 0 ? "Reference checks" : "Code they run or import"}</dt>
                  <dd><a href={`https://github.com/GenerativeFinance/gefi/blob/${producer.sourceRevision}/platform/${producer.path}`}>{producer.path}</a> · <code>{producer.sha256}</code></dd>
                </div>
              ))}
              <dt>Case plan</dt><dd>{view.plan.path} · <code>{view.plan.sha256}</code></dd>
            </dl>
          </details>
        </>
      )}
      <div className="col sm" style={{ gap: 6 }} data-testid="fund-unavailable-actions">
        <h3 className="b">Not available here</h3>
        <ul style={{ paddingLeft: 18, maxWidth: "72ch" }}>
          {FUND_UNAVAILABLE_ACTIONS.map((item) => <li key={item.name}><b>{item.name}.</b> {item.reason}</li>)}
        </ul>
        <p className="mu" style={{ maxWidth: "72ch" }}>You cannot enter your own ownership events, agreements or valuations here. The fund reporting workflow is not confirmed, and this page has no service that runs this code.</p>
      </div>
    </section>
  );
}
