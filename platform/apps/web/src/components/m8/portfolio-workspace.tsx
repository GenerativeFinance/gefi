"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PF_01, portfolioValue, usd } from "@/lib/m8/fixtures";
import type { LocalDraftKind } from "@/lib/m8/module-workflows";
import { CURRENCY, PRICE_DATE_LABEL, holdingsFor, type DataCondition } from "@/lib/m8/paper-rebalance";
import { PAPER_ORDER_POLICY, paperAmount, paperOrderExample, type PaperOrderState } from "@/lib/m8/paper-order-lifecycle";
import { PortfolioAllocationTransition } from "./portfolio-allocation-transition";
import { PortfolioRebalance } from "./portfolio-rebalance";
import { PortfolioEntryCards } from "./portfolio-entry-cards";
import { StatePanel } from "./state-panel";
import { hrefFor } from "@/lib/m8/paper-portfolio-board";
import { PF01_JOURNAL, performance } from "@/lib/m8/paper-portfolio-history";
import { formatPp } from "@/lib/m8/paper-portfolio-tools";

type AccountExample = "available" | "no_account" | "no_holdings" | "permission_denied" | "disconnected" | "switched";
const SR = { position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" } as const;
const FUNDING_ENTRIES = PF01_JOURNAL.filter(e => e.type === "Paper funding entry").length;
const INCOME_ENTRIES = PF01_JOURNAL.filter(e => e.type === "Income").length;
type Keep = (kind: LocalDraftKind, scope: string, payload: Record<string, string>) => void;

/** G04-S01 state ids (?state=) → the account example and the price snapshot they open with. */
const G04_STATES: Record<string, [AccountExample, DataCondition]> = {
  available: ["available", "complete"], missingprice: ["available", "price_unavailable"], loading: ["available", "prices_loading"],
  stale: ["available", "stale_price"], unsupported: ["available", "unsupported_asset"], cashonly: ["no_holdings", "complete"],
  noaccount: ["no_account", "complete"], denied: ["permission_denied", "complete"], disconnected: ["disconnected", "complete"], switched: ["switched", "complete"],
};
/** G04-S01 price states: the design's title and message for each labelled snapshot condition. */
const PRICE_STATES: Partial<Record<DataCondition, [string, string]>> = {
  price_unavailable: ["NVDA has no price in this snapshot", "NVDA has no price at the Nov 30, 2026 close, so its value is unavailable and every weight and drift reads “Not calculated”. Holdings value, total valuation and unrealised gain are withheld until every holding has a price; a missing price is never counted as zero."],
  prices_loading: ["NVDA price is loading", "Five holdings are priced and the NVDA price is still loading. Totals, weights and drift are calculated once it arrives; until then nothing is shown as zero. If no price arrives, NVDA changes to “No price in this snapshot”."],
  stale_price: ["NVDA quote is marked stale", "The NVDA quote is marked stale. It is not used, so totals are withheld and no rebalance proposal can be made until a current price is available."],
  unsupported_asset: ["Imported BTC position is not supported", "An imported position of 0.25 BTC is listed as unsupported. Crypto is not supported by the paper equity/ETF simulator, and fractional units cannot be rounded to whole shares. Totals and the rebalance proposal are withheld rather than calculated without it."],
};
const ACCOUNT_TITLES: Record<AccountExample, string> = {
  available: "PF-01 · frozen paper portfolio", no_account: "No paper account in this example", no_holdings: "No holdings in this cash-only example",
  permission_denied: "Permission denied", disconnected: "Portfolio service disconnected", switched: "This link was saved for a different paper account",
};

export function PortfolioWorkspace({ keep, initialExample }: { keep: Keep; initialExample?: string }) {
  const [initialAccount, initialPrices] = G04_STATES[initialExample ?? ""] ?? G04_STATES.available;
  const [account, setAccount] = useState<AccountExample>(initialAccount);
  const [prices, setPrices] = useState<DataCondition>(initialPrices);
  // Remounts the rebalance (and its snapshot selector) when "Show the priced snapshot" resets the condition.
  const [snapshotReset, setSnapshotReset] = useState(0);
  function showPricedSnapshot() { setPrices("complete"); setSnapshotReset(n => n + 1); setAnnounce(ACCOUNT_TITLES.available); }
  const [announce, setAnnounce] = useState("");
  const [alertText, setAlertText] = useState("");
  const accountPicker = useRef<HTMLSelectElement>(null);
  const titleFocus = useRef(false);
  useEffect(() => {
    if (titleFocus.current) { titleFocus.current = false; document.querySelector<HTMLElement>("main h1")?.focus(); }
  }, [account]);
  function chooseAccount(next: AccountExample) {
    setAccount(next); setPrices("complete");
    const failure = next === "permission_denied" || next === "disconnected";
    setAlertText(failure ? ACCOUNT_TITLES[next] : ""); setAnnounce(failure ? "" : ACCOUNT_TITLES[next]);
  }
  function returnToDemo() { titleFocus.current = true; chooseAccount("available"); }
  const snapshot = portfolioValue();
  const holdings = holdingsFor(prices);
  const complete = prices === "complete";
  const advisoryCoverage = PF_01.holdings.filter(h => ["MSFT", "AAPL", "NVDA", "GOOGL"].includes(h.symbol)).reduce((sum, h) => sum + h.target, 0);
  const unavailable = account === "no_account" ? "No paper account in this example"
    : account === "no_holdings" ? "No holdings in this cash-only example"
    : account === "switched" ? "This link was saved for a different paper account"
    : account === "permission_denied" ? "Permission denied · example state" : "Portfolio service disconnected · example state";
  return <div className="col pf">
    <PortfolioAllocationTransition />
    <section className="card col" aria-labelledby="portfolio-scope-heading">
      <h2 className="b" id="portfolio-scope-heading">Holdings, strategies, licenses and bots</h2>
      <p className="sm"><b>Paper / research examples.</b> PF-01 is a frozen fixture, not a connected brokerage account. Live execution is unavailable; no control on this page sends an order or moves money.</p>
      <label className="col sm">Explore account availability (labelled examples)<select ref={accountPicker} className="btn" value={account} onChange={e => chooseAccount(e.target.value as AccountExample)}>
        <option value="available">PF-01 · frozen paper portfolio</option><option value="no_account">Example · no account</option><option value="no_holdings">Example · cash only, no holdings</option><option value="permission_denied">Example · permission denied</option><option value="disconnected">Example · service disconnected</option><option value="switched">Example · link saved for a different account</option>
      </select></label>
      <p className="xs mu">Changing this example discards its open proposal. These options are not server responses, permission changes or account-creation actions.</p>
      <p className="sr-only" role="status" aria-live="polite" style={SR}>{announce}</p>
      <p className="sr-only" role="alert" style={SR}>{alertText}</p>
    </section>
    <section className="card col" id="pf-overview-holdings" aria-labelledby="portfolio-holdings-heading">
      <h2 className="b" id="portfolio-holdings-heading">Holdings and asset exposure</h2>
      {account !== "available" ? <StatePanel title={unavailable} tone={account === "permission_denied" || account === "disconnected" ? "error" : "warning"}>
        {account === "no_holdings" ? "Independent cash-only sample: 12,750.00 USD cash, zero holdings. No return history or realized P&L is supplied. Rebalancing requires supported holdings and targets. Zero holdings is a real zero; performance reads “Insufficient history”, not 0%."
          : account === "no_account" ? <>No balances or orders are shown. Account creation is not connected; ask the project owner for the supported account interface. The watchlist stays usable because it does not need an account. <Link className="btn p" href="/portfolio/watchlist">Open watchlist</Link></>
          : account === "switched" ? "The link you followed names a project or paper account other than the one open now: PF-01 in Northwind Analytics (demo). No balances from either account are shown until you choose, so figures from one account are never read under the name of another."
          : account === "permission_denied" ? "Your role in this project cannot read paper account PF-01. No balances are shown or inferred, and no orders are submitted. Transactions, orders, performance and allocations for PF-01 need the same access; none of them is shown here as empty."
          : "The portfolio service did not answer. No balance is shown as if it had just been read, and an earlier snapshot is not presented as current. This is a labelled failure example."}
      </StatePanel> : <>
        <dl className="kvs sm"><dt>Account / currency</dt><dd>PF-01 fixture · {CURRENCY}</dd><dt>Valuation</dt><dd>{PRICE_DATE_LABEL}, frozen sample prices, not current quotes. No live buying-power check.</dd><dt>Transaction fees</dt><dd>Enter the explicit basis-point assumption in the proposal below. License/subscription costs and taxes are not silently assumed to be zero.</dd></dl>
        <div className="g4">
          <div className="kpi"><div className="kl">Cash</div><div className="kv">USD {usd(PF_01.cash, 2)}</div></div>
          <div className="kpi"><div className="kl">Holdings value</div><div className="kv">{complete ? `USD ${usd(snapshot.holdings, 2)}` : "Unavailable"}</div></div>
          <div className="kpi"><div className="kl">Total valuation</div><div className="kv">{complete ? `USD ${usd(snapshot.total, 2)}` : "Unavailable"}</div></div>
          <div className="kpi"><div className="kl">Unrealised vs fixture cost</div><div className="kv">{complete ? `USD ${usd(snapshot.unrealised, 2)}` : "Unavailable"}</div></div>
        </div>
        {!complete && <section className="st warn" aria-labelledby="pf-price-state-h" data-testid="pf-price-state">
          <h3 className="sm b" id="pf-price-state-h">{PRICE_STATES[prices]?.[0] ?? "A price in this snapshot cannot be used"}</h3>
          <p className="sm">{PRICE_STATES[prices]?.[1]}</p>
          <p className="sm mu" role="status">The selected proposal snapshot has a missing price or unsupported holding. Whole-portfolio values and weights are withheld; no partial total is presented as complete.</p>
          <button type="button" className="btn s" onClick={showPricedSnapshot}>Show the priced snapshot</button>
        </section>}
        <div className="tw" role="region" aria-label="PF-01 holdings and exposure" tabIndex={0}><table className="tbl pf-tbl" style={{ tableLayout: "fixed", minWidth: 1000 }}><caption>PF-01 · shares, {CURRENCY} and portfolio weights at the frozen price date, with drift from target</caption><colgroup><col style={{ width: 180 }} />{Array.from({ length: 6 }, (_, index) => <col key={index} style={{ width: 110 }} />)}<col style={{ width: 160 }} /></colgroup><thead><tr><th scope="col">Holding</th><th scope="col" className="r">Shares</th><th scope="col" className="r">Price USD</th><th scope="col" className="r">Value USD</th><th scope="col" className="r">Weight</th><th scope="col" className="r">Target</th><th scope="col" className="r">Drift (pp)</th><th scope="col">Dated entries</th></tr></thead>
          <tbody>{holdings.map(h => <tr key={h.symbol}><th scope="row" style={{ whiteSpace: "normal" }}>{h.symbol} · {h.name}{!h.supported ? " · unsupported" : ""}</th><td className="num r">{h.qty}</td><td className="num r">{h.price === null ? (prices === "prices_loading" ? "Loading" : "Unavailable") : `${usd(h.price, 2)}${prices === "stale_price" && h.symbol === "NVDA" ? " (marked stale)" : ""}`}</td><td className="num r">{h.price === null ? (prices === "prices_loading" ? "Loading" : "Unavailable") : prices === "stale_price" && h.symbol === "NVDA" ? "Not used · stale quote" : usd(h.qty * h.price, 2)}</td><td className="num r">{complete && h.price !== null ? `${(h.qty * h.price / snapshot.total * 100).toFixed(2)}%` : "Not calculated"}</td><td className="num r">{(h.target * 100).toFixed(0)}%</td><td className="num r">{complete && h.price !== null ? formatPp(h.qty * h.price / snapshot.total - h.target) : "Not calculated"}</td>
            <td>{h.supported ? <Link className="btn s" style={{ minHeight: 44 }} href={hrefFor("journal", undefined, `showing ${h.symbol} entries`)}>Transactions for {h.symbol}</Link> : "No journal for unsupported holdings"}</td></tr>)}
            <tr><th scope="row">Cash</th><td className="num r">—</td><td className="num r">—</td><td className="num r">{usd(PF_01.cash, 2)}</td><td className="num r">{complete ? `${(PF_01.cash / snapshot.total * 100).toFixed(2)}%` : "Not calculated"}</td><td className="num r">{((1 - PF_01.holdings.reduce((sum, h) => sum + h.target, 0)) * 100).toFixed(0)}%</td><td className="num r">{complete ? formatPp(PF_01.cash / snapshot.total - (1 - PF_01.holdings.reduce((sum, h) => sum + h.target, 0))) : "Not calculated"}</td><td>—</td></tr>
          </tbody><tfoot><tr><th scope="row">Total</th><td className="num r">—</td><td className="num r">—</td><td className="num r">{complete ? usd(snapshot.total, 2) : "Unavailable"}</td><td className="num r">{complete ? "100%" : "Not calculated"}</td><td className="num r">100%</td><td className="num r">{complete ? "0.00" : "Not calculated"}</td><td>—</td></tr></tfoot></table></div>
        <p className="sm mu">The dated demo journal has {FUNDING_ENTRIES} funding entries (net deposits USD {usd(PF_01.netDeposits, 2)}) and {INCOME_ENTRIES} income entry (USD {usd(PF_01.income, 2)}). It records no sale, so there is no realised result. The unrealised cost difference is not a period return. <Link href={hrefFor("journal")}>See the dated entries</Link></p>
      </>}
    </section>
    {account === "available" && <PortfolioEntryCards />}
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
        <DemoHistory priced={complete} /></div>
      <PortfolioRebalance key={snapshotReset} keep={keep} onSnapshotChange={setPrices} initialCondition={snapshotReset ? "complete" : initialPrices} />
      {complete && <PaperLifecycle />}
    </>}
    {account !== "available" && <section id="pf-rebalance" className="card col"><h2 className="b">Rebalance unavailable in this example</h2><p className="sm">{unavailable}. Choose the frozen PF-01 account to recover the paper proposal. No Live action is enabled. Transactions, performance and allocations are hidden here, not shown as empty.</p><button className="btn" type="button" onClick={returnToDemo}>{account === "switched" ? "Stay in PF-01" : "Return to the PF-01 demo portfolio"}</button><Link href="/workspace/access">Check current service identity and project access separately</Link></section>}
  </div>;
}

/** The same demo figures as /portfolio/performance. The PF-01 returns use the 30 Nov prices, so an unusable price
 * withholds them. BM-01 needs only VTI and BND prices; it is withheld because nothing is left to compare it with. */
function DemoHistory({ priced }: { priced: boolean }) {
  const history = performance();
  const percent = (value: number | null) => priced && value !== null ? `${formatPp(value)}%` : "Withheld";
  return <section className="card col" aria-labelledby="pf-history-h" data-testid="pf-demo-history">
    <h2 className="b" id="pf-history-h">Demo month-end history</h2>
    <p className="sm">No recorded history exists. A demo history with {history.months.length} month ends, 1 Jul to 30 Nov 2026, is available. It uses demo prices and is not an investment result.</p>
    <dl className="kvs sm"><dt>Time-weighted return</dt><dd>{percent(history.linked)}</dd><dt>Benchmark BM-01</dt><dd>{percent(history.benchLinked)}</dd><dt>Money-weighted return</dt><dd>{percent(history.mwr)}</dd></dl>
    {!priced && <p className="sm">Withheld because this snapshot has a price or holding that cannot be used, and the last month of the PF-01 returns needs every 30 Nov 2026 price. BM-01 is withheld with them because there is no PF-01 return to compare it with.</p>}
    <p className="sm mu">Fills and deposits are not investment profit.</p>
    <div className="pf-actions"><Link className="btn s" style={{ minHeight: 44 }} href={hrefFor("performance")}>See monthly performance</Link><Link className="btn s" style={{ minHeight: 44 }} href={hrefFor("journal")}>See dated transactions</Link></div>
  </section>;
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
