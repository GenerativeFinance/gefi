// Recorded cash-order and group-cash reference on /scenarios/observed (#1550). Server-rendered; a GET form picks the
// recorded case. Information only: nothing here pays, transfers, funds or approves anything.
import { FieldsFollowPage } from "@/components/fields-follow-page";
import Form from "next/form";
import Link from "next/link";
import { FocusOnMount } from "@/components/m8/focus-on-mount";
import { NEED_CASES, comparisonValues, dayName, readCashNeed, type CashNeedParams, type CashNeedView as View } from "@/lib/m8/cash-need";

const RESULT = "cash-need-result";
const SOURCE = "https://github.com/GenerativeFinance/gefi/blob";
const caption = { textAlign: "left", padding: "8px 10px" } as const;
const wrap = { whiteSpace: "normal" } as const;
type Body = View["body"];
type CompanyRow = Extract<Body, { kind: "company" }>["row"];

function CompanyTable({ rows, group }: { rows: CompanyRow[]; group: boolean }) {
  const title = group ? "Each company in its own currency" : "Spendable cash, the minimum and the lowest balance";
  return (
    <div className="tw" tabIndex={0} role="region" aria-label={title} style={{ minWidth: 0 }}>
      <table className="tbl fit">
        <caption className="sm b" style={caption}>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Company</th><th scope="col" className="r">Cash in the books</th><th scope="col" className="r">Restricted, cannot be spent</th>
            <th scope="col" className="r">Spendable at the start</th><th scope="col" className="r">Minimum to keep</th>
            <th scope="col" className="r">Lowest balance</th><th scope="col" className="r">Close at the end</th><th scope="col" className="r">{group ? "Short of the minimum by" : "Short of the minimum by, before any funding"}</th>
          </tr>
        </thead>
        <tbody>{rows.map((row) => (
          <tr key={row.entityId}>
            <th scope="row" style={wrap}>{row.entityId}</th>
            <td className="r num">{row.bookCash}</td><td className="r num">{row.restricted}</td><td className="r num">{row.spendable}</td>
            <td className="r num">{row.minimum}</td><td className="r num">{row.lowest}</td><td className="r num">{row.close}</td>
            <td className="r num" style={wrap}>{row.shortOn ? <b>{row.short} on {row.shortOn}</b> : row.short}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function GroupDays({ body }: { body: Extract<Body, { kind: "group"; status: "computed" }> }) {
  const title = `Group total by day, in ${body.reportingCurrency}`;
  return (
    <div className="tw" tabIndex={0} role="region" aria-label={title} style={{ minWidth: 0 }}>
      <table className="tbl fit">
        <caption className="sm b" style={caption}>{title}. Each company’s close is in its own currency, with the translated value beside it.</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            {body.entityHeads.map((head) => <th scope="col" className="r" key={head.entityId}>{head.entityId} close</th>)}
            <th scope="col" className="r">On its way between companies</th><th scope="col" className="r">Exchange result on transfers so far</th>
            <th scope="col" className="r">Rounding</th><th scope="col" className="r">Group total</th>
          </tr>
        </thead>
        <tbody>{body.days.map((day) => (
          <tr key={day.date}>
            <th scope="row" style={wrap}>{dayName(day.date)}</th>
            {day.entities.map((cell) => (
              <td className="r num" key={cell.entityId}>{cell.own}{cell.translated && <><br /><span className="mu">{cell.translated}</span></>}</td>
            ))}
            <td className="r num">{day.inTransit}{day.inTransitIds.length > 0 && <><br /><span className="mu">{day.inTransitIds.join(", ")}</span></>}</td>
            <td className="r num">{day.conversion}</td><td className="r num">{day.rounding}</td><td className="r num"><b>{day.group}</b></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function InvoiceBlock({ invoice }: { invoice: View["invoice"] }) {
  return (
    <details className="sm" data-testid="cash-need-invoice">
      <summary style={{ minHeight: 44, paddingBlock: 12 }}>One invoice and one payment, as known on each date</summary>
      <div className="col" style={{ gap: 14 }}>
        <p style={{ maxWidth: "72ch" }}>
          A separate small synthetic record: invoice {invoice.invoiceId} for {invoice.face} units, with no currency. Each row uses only what was
          known by that date. A promise counts once, a later change to a promise stays out of earlier rows, and a write-off lowers what is owed without bringing in cash.
        </p>
        <div className="tw" tabIndex={0} role="region" aria-label="One invoice as known on each date" style={{ minWidth: 0 }}>
          <table className="tbl fit">
            <caption className="sm b" style={caption}>Invoice {invoice.invoiceId}, in synthetic units. The four amounts after the date add up to {invoice.face} in every row.</caption>
            <thead>
              <tr>
                <th scope="col">Known by</th><th scope="col" className="r">Cash seen at the bank</th><th scope="col">Promise in force</th>
                <th scope="col" className="r">Written off</th><th scope="col" className="r">Nothing promised yet</th><th scope="col" className="r">Still owed</th>
              </tr>
            </thead>
            <tbody>{invoice.rows.map((row) => (
              <tr key={row.date}>
                <th scope="row">{row.date}</th><td className="r num">{row.received}</td><td style={wrap}>{row.promise}</td>
                <td className="r num">{row.writtenOff}</td><td className="r num">{row.unresolved}</td><td className="r num">{row.owed}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <p className="mu" style={{ maxWidth: "72ch" }}>“Still owed” is the invoice less cash seen and write-offs. It is the promise still to come plus the part with no promise.</p>
        <div className="tw" tabIndex={0} role="region" aria-label="One payment as known on each date" style={{ minWidth: 0 }}>
          <table className="tbl fit">
            <caption className="sm b" style={caption}>One outgoing payment: approval and settlement are separate records</caption>
            <thead><tr><th scope="col">Known by</th><th scope="col">Status</th></tr></thead>
            <tbody>{invoice.payment.map((row) => <tr key={row.date}><th scope="row">{row.date}</th><td style={wrap}>{row.status}</td></tr>)}</tbody>
          </table>
        </div>
        <p data-testid="cash-need-accuracy" style={{ maxWidth: "72ch" }}>
          {invoice.accuracy} The one registered forecast study failed; see <Link href="/evaluation/evidence">the evidence page</Link>.
        </p>
        <p className="mu">Input digest <code>{invoice.inputSha256}</code> · Outcome digest <code>{invoice.outcomeSha256}</code></p>
      </div>
    </details>
  );
}

export function CashNeedView({ params, action }: { params: CashNeedParams; action: string }) {
  const selection = params.need;
  const read = readCashNeed(selection);
  const view = read.kind === "ready" ? read.value : null;
  const body = view?.body;
  return (
    <section className="card col" aria-labelledby="cash-need-reference" data-testid="cash-need-reference" style={{ minWidth: 0, gap: 14 }}>
      <div className="col" style={{ gap: 6 }}>
        <h2 className="b" id="cash-need-reference">Who is short, on which day, and by how much?</h2>
        <p className="sm" style={{ maxWidth: "72ch" }}>
          This is a separate synthetic reference. It is not the comparison above, not a cash review and not your company. The group cases use made-up companies; no group view of real companies exists here.
          It shows the recorded output of reference code. It is not a treasury plan or a registered model, and nobody has approved it.
        </p>
      </div>
      <Form action={action} scroll={false} className="row" style={{ alignItems: "flex-end" }}>
        {comparisonValues(params).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <label className="col sm b" style={{ gap: 4, minWidth: 0 }}>
          Recorded cash need case
          <select className="btn" name="need" defaultValue={view?.id ?? ""} required style={{ minHeight: 44, maxWidth: "100%" }}>
            {!view && <option value="" disabled>Choose a recorded case</option>}
            {NEED_CASES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <button className="btn p" style={{ minHeight: 44 }}>Show this case</button>
        <FieldsFollowPage values={{ need: view?.id ?? "" }} />
      </Form>
      {selection !== undefined && <FocusOnMount key={`focus-${view?.id ?? "unavailable"}`} id={RESULT} />}
      {!view || !body ? (
        <section className="st err" aria-labelledby={RESULT}>
          <h3 className="sm b" id={RESULT} tabIndex={-1}>Cash need case unavailable</h3>
          <p className="sm mu">{read.kind === "unavailable" ? read.message : ""} No figures are shown. Choose a recorded case above.</p>
        </section>
      ) : (
        <>
          <div className="col" style={{ gap: 6 }}>
            <h3 className="b" id={RESULT} tabIndex={-1}>{view.label}</h3>
            <p data-testid="cash-need-lead" style={{ maxWidth: "72ch" }}><b>{body.lead}</b></p>
            {body.status === "refused" && <p className="sm" data-testid="cash-need-refusal">{body.reason}</p>}
            {body.kind === "group" && body.status === "computed" && <p className="sm" data-testid="cash-need-group-note" style={{ maxWidth: "72ch" }}>{body.groupNote}</p>}
            {body.kind === "company" && body.funding && (
              <p className="sm" data-testid="cash-need-funding" style={{ maxWidth: "72ch" }}>
                Funding of {body.funding.inPlace} is recorded as in place before the first item. {body.funding.uncovered}
              </p>
            )}
            <p className="sm mu">Period {body.period}. Weekends are known; bank holidays are not.</p>
          </div>
          {body.kind === "company" && (
            <>
              <CompanyTable rows={[body.row]} group={false} />
              <div className="col sm" style={{ gap: 4 }}>
                <h4 className="b">Recorded money in and out</h4>
                <ul style={{ paddingLeft: 18 }}>{body.events.map((event) => <li key={event.id}>{event.id}: {event.text}. {event.order}.</li>)}</ul>
              </div>
            </>
          )}
          {body.kind === "group" && (
            <div className="col sm" style={{ gap: 4 }}>
              <h4 className="b">Recorded transfers between companies</h4>
              <ul style={{ paddingLeft: 18 }}>{body.transfers.map((transfer) => <li key={transfer.id}>{transfer.id} ({transfer.kind}): {transfer.text}</li>)}</ul>
              <p className="mu" style={{ maxWidth: "72ch" }}>
                Exchange rates come from “{body.rateSources.join(", ")}”, a made-up source for this reference, not a market rate: {body.rates.join("; ")}.
              </p>
            </div>
          )}
          {body.kind === "group" && body.status === "computed" && (
            <>
              <CompanyTable rows={body.rows} group />
              <GroupDays body={body} />
              <p className="sm mu" style={{ maxWidth: "72ch" }}>
                Money that has left one company and not reached the other is counted once, as “on its way”. In every row the company values in {body.reportingCurrency}, the
                money on its way and the rounding add up to the group total.
              </p>
            </>
          )}
          <details className="sm any">
            <summary style={{ minHeight: 44, paddingBlock: 12 }}>Cash need source and digests</summary>
            <dl className="kvs">
              {view.producers.map((producer) => (
                <div key={producer.path} style={{ display: "contents" }}>
                  <dt>Reference code</dt>
                  <dd><a href={`${SOURCE}/${producer.sourceRevision}/platform/${producer.path}`}>{producer.version}</a> · <code>{producer.sha256}</code></dd>
                </div>
              ))}
              <dt>Case plan</dt><dd>{view.plan.path} · <code>{view.plan.sha256}</code></dd>
              <dt>Input digest</dt><dd><code>{view.inputSha256}</code></dd>
              <dt>Outcome digest</dt><dd><code>{view.outcomeSha256}</code></dd>
            </dl>
          </details>
          <InvoiceBlock invoice={view.invoice} />
        </>
      )}
      <p className="sm mu" style={{ maxWidth: "72ch" }} data-testid="cash-need-unavailable-actions">
        You cannot make a payment, send a transfer or arrange funding here, and you cannot enter your own figures. This page has no service that accepts
        dated receipts by company or that moves money.
      </p>
    </section>
  );
}
