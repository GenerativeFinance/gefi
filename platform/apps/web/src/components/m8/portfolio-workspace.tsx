"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PF_01, portfolioValue, usd } from "@/lib/m8/fixtures";
import type { LocalDraftKind } from "@/lib/m8/module-workflows";
import { CURRENCY, PRICE_DATE_LABEL, holdingsFor, type DataCondition } from "@/lib/m8/paper-rebalance";
import { PAPER_ORDER_POLICY, paperAmount, paperOrderExample, type PaperOrderState } from "@/lib/m8/paper-order-lifecycle";
import { PortfolioAllocationTransition } from "./portfolio-allocation-transition";
import { PortfolioRebalance } from "./portfolio-rebalance";
import { StatePanel } from "./state-panel";

type AccountExample = "available" | "no_account" | "no_holdings" | "permission_denied" | "disconnected";
type Keep = (kind: LocalDraftKind, scope: string, payload: Record<string, string>) => void;

export function PortfolioWorkspace({ keep }: { keep: Keep }) {
  const [account, setAccount] = useState<AccountExample>("available");
  const [prices, setPrices] = useState<DataCondition>("complete");
  const accountPicker = useRef<HTMLSelectElement>(null);
  const snapshot = portfolioValue();
  const holdings = holdingsFor(prices);
  const complete = prices === "complete";
  const advisoryCoverage = PF_01.holdings.filter(h => ["MSFT", "AAPL", "NVDA", "GOOGL"].includes(h.symbol)).reduce((sum, h) => sum + h.target, 0);
  const unavailable = account === "no_account" ? "No paper account in this example"
    : account === "no_holdings" ? "No holdings in this cash-only example"
    : account === "permission_denied" ? "Permission denied · example state" : "Portfolio service disconnected · example state";
  return <div className="col pf">
    <PortfolioAllocationTransition />
    <section className="card col" aria-labelledby="portfolio-scope-heading">
      <h2 className="b" id="portfolio-scope-heading">Holdings, strategies, licenses and bots</h2>
      <p className="sm"><b>Paper / research examples.</b> PF-01 is a frozen fixture, not a connected brokerage account. Live execution is unavailable; no control on this page sends an order or moves money.</p>
      <label className="col sm">Explore account availability (labelled examples)<select ref={accountPicker} className="btn" value={account} onChange={e => { setAccount(e.target.value as AccountExample); setPrices("complete"); }}>
        <option value="available">PF-01 · frozen paper portfolio</option><option value="no_account">Example · no account</option><option value="no_holdings">Example · cash only, no holdings</option><option value="permission_denied">Example · permission denied</option><option value="disconnected">Example · service disconnected</option>
      </select></label>
      <p className="xs mu">Changing this example discards its open proposal. These options are not server responses, permission changes or account-creation actions.</p>
    </section>
    <section className="card col" id="pf-overview-holdings" aria-labelledby="portfolio-holdings-heading">
      <h2 className="b" id="portfolio-holdings-heading">Holdings and asset exposure</h2>
      {account !== "available" ? <StatePanel title={unavailable} tone={account === "permission_denied" || account === "disconnected" ? "error" : "warning"}>
        {account === "no_holdings" ? "Independent cash-only sample: 12,750.00 USD cash, zero holdings. No return history or realized P&L is supplied. Rebalancing requires supported holdings and targets."
          : account === "no_account" ? "No balances or orders are shown. Account creation is not connected; ask the project owner for the supported account interface."
          : "This is a labelled failure example. No protected balances are inferred and no orders are submitted. Recheck current access or reconnect the supported service before using real account data."}
      </StatePanel> : <>
        <dl className="kvs sm"><dt>Account / currency</dt><dd>PF-01 fixture · {CURRENCY}</dd><dt>Valuation</dt><dd>{PRICE_DATE_LABEL}, frozen sample prices, not current quotes. No live buying-power check.</dd><dt>Transaction fees</dt><dd>Enter the explicit basis-point assumption in the proposal below. License/subscription costs and taxes are not silently assumed to be zero.</dd></dl>
        <div className="g4">
          <div className="kpi"><div className="kl">Cash</div><div className="kv">USD {usd(PF_01.cash, 2)}</div></div>
          <div className="kpi"><div className="kl">Holdings value</div><div className="kv">{complete ? `USD ${usd(snapshot.holdings, 2)}` : "Unavailable"}</div></div>
          <div className="kpi"><div className="kl">Total valuation</div><div className="kv">{complete ? `USD ${usd(snapshot.total, 2)}` : "Unavailable"}</div></div>
          <div className="kpi"><div className="kl">Unrealised vs fixture cost</div><div className="kv">{complete ? `USD ${usd(snapshot.unrealised, 2)}` : "Unavailable"}</div></div>
        </div>
        {!complete && <p className="st warn sm" role="status">The selected proposal snapshot has a missing price or unsupported holding. Whole-portfolio values and weights are withheld; no partial total is presented as complete.</p>}
        <div className="tw" role="region" aria-label="PF-01 holdings and exposure" tabIndex={0}><table className="tbl pf-tbl" style={{ tableLayout: "fixed", minWidth: 780 }}><caption>PF-01 · shares, {CURRENCY} and portfolio weights at the frozen price date</caption><colgroup><col style={{ width: 180 }} />{Array.from({ length: 5 }, (_, index) => <col key={index} style={{ width: 120 }} />)}</colgroup><thead><tr><th scope="col">Holding</th><th scope="col" className="r">Shares</th><th scope="col" className="r">Price USD</th><th scope="col" className="r">Value USD</th><th scope="col" className="r">Weight</th><th scope="col" className="r">Target</th></tr></thead>
          <tbody>{holdings.map(h => <tr key={h.symbol}><th scope="row" style={{ whiteSpace: "normal" }}>{h.symbol} · {h.name}{!h.supported ? " · unsupported" : ""}</th><td className="num r">{h.qty}</td><td className="num r">{h.price === null ? "Unavailable" : usd(h.price, 2)}</td><td className="num r">{h.price === null ? "Unavailable" : usd(h.qty * h.price, 2)}</td><td className="num r">{complete && h.price !== null ? `${(h.qty * h.price / snapshot.total * 100).toFixed(2)}%` : "Not calculated"}</td><td className="num r">{(h.target * 100).toFixed(0)}%</td></tr>)}
            <tr><th scope="row">Cash</th><td className="num r">—</td><td className="num r">—</td><td className="num r">{usd(PF_01.cash, 2)}</td><td className="num r">{complete ? `${(PF_01.cash / snapshot.total * 100).toFixed(2)}%` : "Not calculated"}</td><td className="num r">{((1 - PF_01.holdings.reduce((sum, h) => sum + h.target, 0)) * 100).toFixed(0)}%</td></tr>
          </tbody><tfoot><tr><th scope="row">Total</th><td className="num r">—</td><td className="num r">—</td><td className="num r">{complete ? usd(snapshot.total, 2) : "Unavailable"}</td><td className="num r">{complete ? "100%" : "Not calculated"}</td><td className="num r">100%</td></tr></tfoot></table></div>
        <p className="sm mu">Fixture net deposits USD {usd(PF_01.netDeposits, 2)} and reported income USD {usd(PF_01.income, 2)} are not a dated cash-flow history. Realised P&amp;L is not supplied. The unrealised cost difference is not a period return.</p>
      </>}
    </section>
    {account === "available" && <>
      <div className="g2">
        <section className="card col" aria-labelledby="portfolio-strategy-heading"><h2 id="portfolio-strategy-heading" className="b">Strategy allocation · advisory sample</h2>
          <p className="sm">STR-04 momentum sleeve references MSFT, AAPL, NVDA and GOOGL targets. Its advisory coverage is {(advisoryCoverage * 100).toFixed(0)}% of portfolio target weights; {(100 - advisoryCoverage * 100).toFixed(0)}% remains in VTI, BND and cash targets.</p>
          <p className="sm mu">This defines target-weight coverage, not capital paid to a model or an active execution mandate. Runtime: research example. Review: not recorded. No generated recommendation, calibrated confidence or investment outcome is claimed.</p>
        </section>
        <section className="card col" aria-labelledby="portfolio-license-heading"><h2 id="portfolio-license-heading" className="b">Model license · separate from capital</h2>
          <p className="sm">Historical sample reference LIC-0005 / BT-0031 · demo research. Current entitlement, commercial terms and version rights have not been checked.</p><p className="sm mu">A license never allocates portfolio capital, gives dataset access or places an order. No purchase or billing receipt is implied.</p><Link href="/marketplace">Inspect model and license disclosures</Link>
        </section>
      </div>
      <div className="g2"><section className="card col"><h2 className="b">Bots · none executing</h2><p className="sm">0 executing bots in PF-01. No measured ROI is available; there is no bot performance population to divide by.</p><p className="sm mu">Pausing future automation would not automatically cancel outstanding orders or liquidate positions. There is no connected bot or pause action here.</p></section>
        <section className="card col"><h2 className="b">No historical performance series</h2><p className="sm">One frozen valuation is available. Return period, TWR/MWR, benchmark comparison and drawdown are unavailable without dated flows and valuation history. Fills and deposits are not investment profit.</p></section></div>
      <PortfolioRebalance keep={keep} onSnapshotChange={setPrices} />
      {complete && <PaperLifecycle />}
    </>}
    {account !== "available" && <section id="pf-rebalance" className="card col"><h2 className="b">Rebalance unavailable in this example</h2><p className="sm">{unavailable}. Choose the frozen PF-01 account to recover the paper proposal. No Live action is enabled.</p><button className="btn" type="button" onClick={() => { setAccount("available"); accountPicker.current?.focus(); }}>Return to PF-01 paper fixture</button><Link href="/workspace/access">Check current service identity and project access separately</Link></section>}
  </div>;
}

function PaperLifecycle() {
  const [quantity, setQuantity] = useState("136");
  const [record, setRecord] = useState<ReturnType<typeof paperOrderExample> | null>(null);
  const heading = useRef<HTMLHeadingElement>(null), input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (record) (record.ok ? heading : input).current?.focus(); }, [record]);
  function show(state: PaperOrderState, afterPartial = false) { setRecord(paperOrderExample(quantity, state, afterPartial)); }
  function review(event: FormEvent<HTMLFormElement>) { event.preventDefault(); show("pending"); }
  return <details className="card col"><summary>Explore a separate paper order lifecycle</summary>
    <p className="sm">Independent teaching example, starting from the frozen PF-01 snapshot before any rebalance: buy BND at {PAPER_ORDER_POLICY.price}, {PRICE_DATE_LABEL}, 10 bps charged only on filled notional. It does not alter PF-01, the rebalance proposal or its receipt. Fees in this pinned example are exact to four USD decimals. Market hours, price impact, cash reservations and taxes are not modelled; ledger cash is not live buying power.</p>
    <form className="col" onSubmit={review} noValidate><label className="col sm">BND whole-share example size<input ref={input} className="btn" value={quantity} inputMode="numeric" aria-invalid={record !== null && !record.ok} aria-describedby={record && !record.ok ? "paper-order-help paper-order-error" : "paper-order-help"} onChange={e => { setQuantity(e.target.value); setRecord(null); }} /></label><p id="paper-order-help" className="xs mu">1 to 9999 whole shares, subject to the fixture cash constraint. Reviewing starts a fresh independent example; changing the size discards its earlier state.</p><button className="btn" type="submit">Review illustrative paper order</button></form>
    {record && !record.ok && <p id="paper-order-error" className="st err sm" role="alert">{record.error}</p>}
    {record?.ok && <section className="col" aria-labelledby="paper-order-state-heading"><h3 ref={heading} tabIndex={-1} id="paper-order-state-heading" className="b">{record.state} · simulated lifecycle example</h3>
      <p className="xs mu">Example {record.id}. Not an order, fill acknowledgement or broker confirmation. No order was sent or stored.</p>
      <dl className="kvs sm"><dt>Starting cash / holdings</dt><dd>{paperAmount(record.startCash)} / {paperAmount(record.startHoldings)}</dd><dt>Requested / filled</dt><dd>{record.requested} / {record.filled} BND shares</dd><dt>Open / cancelled / rejected</dt><dd>{record.remaining} / {record.cancelled} / {record.rejected} shares</dd><dt>Filled notional / fees</dt><dd>{paperAmount(record.notional)} / {paperAmount(record.fees)}</dd><dt>Example ending cash</dt><dd>{paperAmount(record.endCash)}</dd><dt>Example holdings at frozen prices</dt><dd>{paperAmount(record.endHoldings)}</dd><dt>Reconciliation</dt><dd>Cash + holdings + fees = {paperAmount(record.sum)} = starting value {paperAmount(record.startTotal)}.</dd><dt>Realised investment P&amp;L</dt><dd>Not calculated. A fill exchanges cash and holdings; it is not a profit event.</dd></dl>
      {record.state === "rejected" && <p className="sm">Illustrative rejection: no fill, no fee, no cash movement. This is not an actual service denial or current permission check.</p>}
      {record.state === "cancelled" && <p className="sm">Only unfilled shares were cancelled. Earlier sample fills and their fees remain; cancelling does not close the position.</p>}
      {(record.state === "pending" || record.state === "partial") && <div className="pf-actions">{record.state === "pending" && <button className="btn" type="button" onClick={() => show("partial")}>Show partial sample fill</button>}<button className="btn" type="button" onClick={() => show("filled")}>Show full sample fill</button>{record.state === "pending" && <button className="btn" type="button" onClick={() => show("rejected")}>Show rejected sample</button>}<button className="btn" type="button" onClick={() => show("cancelled", record.state === "partial")}>Cancel sample remainder</button></div>}
    </section>}
  </details>;
}
