"use client";
// PF-01 paper rebalance (#107): inputs → proposal (before/after, per-holding rounding, drift, reconciliation)
// → review of simulated orders → simulated order receipt. Paper mode only; nothing leaves this browser tab.
import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { PF_01, usd } from "@/lib/m8/fixtures";
import type { LocalDraftKind } from "@/lib/m8/module-workflows";
import {
  CURRENCY, DATA_CONDITIONS, PRICE_DATE_LABEL, holdingsFor, parseReserve, proposalId, proposeRebalance, shortfallMessage, simulateOrders,
  type Blocked, type DataCondition, type Proposal, type SimulatedReceipt,
} from "@/lib/m8/paper-rebalance";

type Stage = "edit" | "preview" | "review" | "receipt";
const pct = (n: number, digits = 2) => `${(n * 100).toFixed(digits)}%`;
const pp = (n: number) => {
  const text = Math.abs(n * 100).toFixed(2);
  return text === "0.00" ? "0.00 pp" : `${n > 0 ? "+" : "−"}${text} pp`;
};
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");

export function PortfolioRebalance({ keep, onSnapshotChange, initialCondition = "complete" }: {
  keep: (kind: LocalDraftKind, scope: string, payload: Record<string, string>) => void;
  onSnapshotChange?: (condition: DataCondition) => void;
  /** G04-S01 example opened from a link (?state=missingprice etc.); the user can change it as before. */
  initialCondition?: DataCondition;
}) {
  const [fee, setFee] = useState("10");
  const [reserve, setReserve] = useState("0");
  const [condition, setCondition] = useState<DataCondition>(initialCondition);
  const [result, setResult] = useState<Proposal | Blocked | null>(null);
  const [stage, setStage] = useState<Stage>("edit");
  const [receipt, setReceipt] = useState<SimulatedReceipt | null>(null);
  const [notice, setNotice] = useState("");
  const feeInput = useRef<HTMLInputElement>(null);
  const reserveInput = useRef<HTMLInputElement>(null);
  const blockedHeading = useRef<HTMLHeadingElement>(null);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const receiptHeading = useRef<HTMLHeadingElement>(null);
  const [focusTarget, setFocusTarget] = useState<"fee" | "reserve" | "blocked" | "preview" | "review" | "receipt" | null>(null);
  useEffect(() => {
    if (!focusTarget) return;
    ({ fee: feeInput, reserve: reserveInput, blocked: blockedHeading, preview: previewHeading, review: reviewHeading,
      receipt: receiptHeading })[focusTarget].current?.focus();
    setFocusTarget(null);
  }, [focusTarget]);

  const blocked = result && !result.ok ? result : null;
  const proposal = result?.ok ? result : null;
  const feeError = blocked?.fieldErrors.find(e => e.field === "fee")?.message;
  const reserveError = blocked?.fieldErrors.find(e => e.field === "reserve")?.message
    ?? (blocked?.cashShortfall ? shortfallMessage(blocked.cashShortfall) : undefined);

  /** Any input change discards the earlier proposal and review; an issued simulated receipt stays as a labelled record. */
  function invalidate() {
    if (result) setNotice(proposal ? "Inputs changed, so the earlier proposal and its review were discarded. Preview again to continue." : "");
    setResult(null);
    setStage("edit");
  }
  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = proposeRebalance({ fee, reserve, condition });
    setResult(next);
    setNotice("");
    setStage(next.ok ? "preview" : "edit");
    setFocusTarget(next.ok ? "preview" : next.fieldErrors.some(e => e.field === "fee") ? "fee"
      : next.fieldErrors.length || next.cashShortfall ? "reserve" : "blocked");
  }
  const reserveReading = parseReserve(reserve);
  const priceDate = condition === "complete" ? PRICE_DATE_LABEL : `${PRICE_DATE_LABEL} fixture (demo condition)`;

  return (
    <section className="card col pf" id="pf-rebalance" aria-labelledby="pf-title">
      <h2 className="b" id="pf-title" tabIndex={-1}>PF-01 · paper rebalance proposal</h2>
      <dl className="kvs sm">
        <dt>Account</dt><dd>PF-01 paper portfolio (fixture)</dd>
        <dt>Mode</dt><dd><b>Paper · simulated.</b> Live orders are unavailable: no broker or account is connected.</dd>
        <dt>Currency</dt><dd>{CURRENCY}</dd>
        <dt>Price date</dt><dd>{priceDate}. Frozen fixture prices, not live quotes.</dd>
      </dl>
      <ol className="steps" aria-label="Rebalance steps">
        {(["Proposal", "Review", "Simulated receipt"] as const).map((label, i) => {
          const current = stage === "receipt" ? 2 : stage === "review" ? 1 : 0;
          return <li key={label} className={`stp${i === current ? " on" : i < current ? " done" : ""}`}
            aria-current={i === current ? "step" : undefined}><b>{i + 1}</b>{label}</li>;
        })}
      </ol>
      <form className="col" noValidate onSubmit={preview} aria-label="Proposal inputs">
        <div className="col">
          <label className="sm" htmlFor="pf-fee">Illustrative transaction-fee assumption (basis points)</label>
          <input ref={feeInput} id="pf-fee" name="fee" className="btn" inputMode="decimal" value={fee}
            aria-invalid={!!feeError} aria-describedby="pf-fee-help"
            onChange={event => { setFee(event.target.value); invalidate(); }} />
          <p id="pf-fee-help" className={`xs ${feeError ? "bad-t" : "mu"}`}>
            {feeError ?? "0 to 100 basis points, applied to each order’s notional. 10 bps = 0.10%."}
          </p>
        </div>
        <div className="col">
          <label className="sm" htmlFor="pf-reserve">Cash to keep after the rebalance ({CURRENCY})</label>
          <input ref={reserveInput} id="pf-reserve" name="reserve" className="btn" inputMode="decimal" value={reserve}
            aria-invalid={!!reserveError} aria-describedby={`pf-reserve-help${reserveReading.ok ? " pf-reserve-reading" : ""}`}
            onChange={event => { setReserve(event.target.value); invalidate(); }} />
          <p id="pf-reserve-help" className={`xs ${reserveError ? "bad-t" : "mu"}`}>
            {blocked?.cashShortfall
              ? <>{reserveError} Buys {usd(blocked.cashShortfall.buys, 2)} − sells {usd(blocked.cashShortfall.sells, 2)} + fees {usd(blocked.cashShortfall.fees, 2)} would leave too little of the {usd(PF_01.cash, 2)} starting cash. Lower this amount to continue; the proposal does not shrink orders to fit.</>
              : reserveError ?? "Insufficient cash blocks the proposal instead of trimming orders. 0 means any non-negative ending cash. Use a period for decimals, and commas only to group digits in threes."}
          </p>
          {reserveReading.ok && <p id="pf-reserve-reading" className="xs">Read as {CURRENCY} {usd(reserveReading.usd, 2)}</p>}
        </div>
        <label className="col sm">
          Price and holdings snapshot
          <select className="btn" name="condition" value={condition}
            onChange={event => { const value = event.target.value as DataCondition; setCondition(value); onSnapshotChange?.(value); invalidate(); }}>
            {DATA_CONDITIONS.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <p className="xs mu">{DATA_CONDITIONS.find(c => c.id === condition)?.detail}</p>
        <button className="btn p" type="submit">Preview whole-share rebalance</button>
        {notice && <p role="status" className="sm">{notice}</p>}
      </form>

      {blocked && blocked.holdingBlockers.length > 0 && (
        <section className="st err" aria-labelledby="pf-blocked">
          <h3 className="sm b" id="pf-blocked" ref={blockedHeading} tabIndex={-1}>
            Proposal blocked by {blocked.holdingBlockers.map(b => b.symbol).join(", ")}
          </h3>
          <ul className="sm">{blocked.holdingBlockers.map(b => <li key={b.symbol}>{b.message}</li>)}</ul>
          <p className="sm mu">Your fee and cash inputs are kept. Choose a snapshot where every holding is priced and supported to continue.</p>
          <div className="tw" style={{ width: "100%", maxWidth: "100%", minWidth: 0 }} role="region" aria-label="Holdings in this snapshot" tabIndex={0}>
            <table className="tbl pf-tbl">
              <caption className="xs mu">Holdings in the selected snapshot; blocked rows are marked</caption>
              <thead><tr><th scope="col">Holding</th><th scope="col" className="r">Shares</th><th scope="col" className="r">Price {CURRENCY}</th><th scope="col">Status</th></tr></thead>
              <tbody>{holdingsFor(condition).map(h => {
                const block = blocked.holdingBlockers.find(b => b.symbol === h.symbol);
                return <tr key={h.symbol} className={block ? "sel" : undefined}>
                  <th scope="row">{h.symbol}</th><td className="r">{h.qty}</td>
                  <td className="r">{h.price === null ? "Unavailable" : usd(h.price, 2)}</td>
                  <td className={block ? "bad-t" : undefined}>{block ? `Blocks: ${block.reason.replaceAll("_", " ")}` : "Priced"}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>
        </section>
      )}

      {proposal && <ProposalView proposal={proposal} stage={stage} headingRef={previewHeading} reviewRef={reviewHeading}
        onReview={() => { setStage("review"); setFocusTarget("review"); }}
        onBack={() => { setStage("preview"); setFocusTarget("preview"); }}
        onKeep={() => keep("rebalance", "PF-01@2026-11-30", {
          proposal: proposalId(proposal), feeBps: String(proposal.feeBps), cashToKeep: `${CURRENCY} ${usd(proposal.reserve, 2)}`,
          snapshot: proposal.condition, orders: simulateOrders(proposal).orders.map(o => `${o.side} ${o.qty} ${o.symbol}`).join("; "),
          endingCash: `${CURRENCY} ${usd(proposal.endCash, 2)}`, fees: `${CURRENCY} ${usd(proposal.fees, 2)}`,
          state: "Unsubmitted paper proposal; no orders or fills" })}
        onSubmit={() => { setReceipt(simulateOrders(proposal)); setResult(null); setStage("receipt"); setNotice(""); setFocusTarget("receipt"); }} />}

      {receipt && <ReceiptView receipt={receipt} headingRef={receiptHeading} onRestart={() => { setStage("edit"); setFocusTarget("fee"); }} />}
    </section>
  );
}

function ProposalView({ proposal: p, stage, headingRef, reviewRef, onReview, onBack, onKeep, onSubmit }: {
  proposal: Proposal; stage: Stage; headingRef: RefObject<HTMLHeadingElement | null>;
  reviewRef: RefObject<HTMLHeadingElement | null>;
  onReview: () => void; onBack: () => void; onKeep: () => void; onSubmit: () => void;
}) {
  const id = proposalId(p);
  const orders = simulateOrders(p).orders;
  const r = p.reconciliation;
  return (
    <>
      <section className="col" aria-labelledby="pf-preview">
        <h3 className="b" id="pf-preview" ref={headingRef} tabIndex={-1}>Proposal {id} · before and after</h3>
        <p className="sm mu">{CURRENCY} · {PRICE_DATE_LABEL} fixture prices · fee {p.feeBps} bps · paper proposal, not orders.</p>
        <div className="tw" role="region" aria-label="Before and after summary" tabIndex={0}>
          <table className="tbl pf-tbl pf-sum">
            <caption className="xs mu">PF-01 before and after the proposal, {CURRENCY}</caption>
            <thead><tr><th scope="col">Measure</th><th scope="col" className="r">Before</th><th scope="col" className="r">After</th></tr></thead>
            <tbody>
              <tr><th scope="row">Cash</th><td className="r">{usd(p.startCash, 2)}</td><td className="r">{usd(p.endCash, 2)}</td></tr>
              <tr><th scope="row">Holdings value</th><td className="r">{usd(p.startHoldings, 2)}</td><td className="r">{usd(p.endHoldings, 2)}</td></tr>
              <tr><th scope="row">Total fees</th><td className="r">—</td><td className="r">{usd(p.fees, 2)}</td></tr>
              <tr><th scope="row">Portfolio value</th><td className="r">{usd(p.startTotal, 2)}</td><td className="r">{usd(p.endHoldings + p.endCash, 2)} (after fees)</td></tr>
              <tr><th scope="row">Cash weight (implied target {pct(p.cashTarget)})</th><td className="r">{pct(p.startCash / p.startTotal)}</td><td className="r">{pct(p.cashWeightAfter)}</td></tr>
              <tr><th scope="row">Largest residual drift</th><td className="r">—</td><td className="r">{(p.maxDrift * 100).toFixed(2)} pp</td></tr>
            </tbody>
          </table>
        </div>
        <p className="sm" role="note" aria-label="Reconciliation">
          <b>{r.reconciles ? "Reconciles" : "Does not reconcile"}:</b> ending cash {usd(r.endCash, 4)} + holdings {usd(r.endHoldings, 4)} + fees{" "}
          {usd(r.fees, 4)} = {usd(r.sum, 4)}; starting value {usd(r.startTotal, 4)}; difference {usd(Math.abs(r.difference), 4)} {CURRENCY},
          checked before display rounding.
        </p>
        <div className="tw" role="region" aria-label="Holdings before and after whole-share rounding" tabIndex={0}>
          <table className="tbl pf-tbl">
            <caption className="xs mu">Per holding: target change, whole-share change (rounded toward zero) and resulting weight. Drift is resulting weight minus target, in percentage points.</caption>
            <thead><tr>
              <th scope="col">Holding</th><th scope="col" className="r">Price</th><th scope="col" className="r">Shares before</th>
              <th scope="col" className="r">Exact change to target</th><th scope="col" className="r">Whole-share change</th>
              <th scope="col" className="r">Shares after</th><th scope="col" className="r">Weight before</th><th scope="col" className="r">Target</th>
              <th scope="col" className="r">Weight after</th><th scope="col" className="r">Residual drift</th><th scope="col" className="r">Fee</th>
            </tr></thead>
            <tbody>{p.rows.map(row => <tr key={row.symbol}>
              <th scope="row">{row.symbol}</th><td className="r">{usd(row.price, 2)}</td><td className="r">{row.qtyBefore}</td>
              <td className="r">{row.exactShares >= 0 ? "+" : "−"}{Math.abs(row.exactShares).toFixed(3)}</td>
              <td className="r">{signed(row.shares)}</td><td className="r">{row.qtyAfter}</td>
              <td className="r">{pct(row.weightBefore)}</td><td className="r">{pct(row.target)}</td><td className="r">{pct(row.weightAfter)}</td>
              <td className="r">{pp(row.drift)}</td><td className="r">{usd(row.fee, 2)}</td>
            </tr>)}
            <tr><th scope="row">Cash</th><td className="r">—</td><td className="r">{usd(p.startCash, 2)}</td><td className="r">—</td><td className="r">—</td>
              <td className="r">{usd(p.endCash, 2)}</td><td className="r">{pct(p.startCash / p.startTotal)}</td><td className="r">{pct(p.cashTarget)}</td>
              <td className="r">{pct(p.cashWeightAfter)}</td><td className="r">{pp(p.cashDrift)}</td><td className="r">{usd(p.fees, 2)} total</td></tr>
            </tbody>
          </table>
        </div>
        <p className="sm">
          <b>Why drift remains.</b> Orders are whole shares, so each change is rounded toward zero (AAPL’s +0.141 shares becomes no
          order). The targets sum to {pct(1 - p.cashTarget, 0)}, leaving an implied {pct(p.cashTarget, 0)} cash target; rounding leaves
          cash at {pct(p.cashWeightAfter)}. Residual drift totals {(p.totalAbsDrift * 100).toFixed(2)} pp across all lines.
        </p>
        <details className="sm">
          <summary>Whole-share rounding, holding by holding</summary>
          <ul>{p.rows.map(row => <li key={row.symbol}>
            <b>{row.symbol}</b>: target {pct(row.target, 0)} × {usd(p.startTotal, 2)} = {usd(row.targetValue, 2)}; now {row.qtyBefore} ×{" "}
            {usd(row.price, 2)} = {usd(row.valueBefore, 2)}; gap {usd(row.targetValue - row.valueBefore, 2)} ÷ {usd(row.price, 2)} ={" "}
            {row.exactShares.toFixed(3)} shares → {signed(row.shares)} whole shares; {row.qtyBefore} → {row.qtyAfter}.
          </li>)}</ul>
        </details>
        {stage === "preview" && <div className="pf-actions">
          <button className="btn p" type="button" onClick={onReview}>Review simulated orders</button>
          <button className="btn" type="button" onClick={onKeep}>Keep unsubmitted rebalance proposal</button>
          <button className="btn" type="button" disabled aria-describedby="pf-live-help">Live orders · unavailable</button>
        </div>}
        <p id="pf-live-help" className="xs mu">Keeping a proposal stores it in this browser session only (cleared on refresh). Live orders need a connected, authorized broker, which does not exist here.</p>
      </section>
      {stage === "review" && (
        <section className="card col" aria-labelledby="pf-review">
          <h3 className="b" id="pf-review" ref={reviewRef} tabIndex={-1}>Review simulated orders · {id}</h3>
          <p className="sm">Paper mode. Submitting creates a simulated receipt on this page only. No order is sent and no account or money is involved.</p>
          <OrdersTable orders={orders} label="Simulated orders to submit" outcome={false} />
          <p className="sm">No order for {p.rows.filter(row => row.side === "none").map(row => row.symbol).join(", ") || "none"} (rounds to zero shares). Ending cash {CURRENCY} {usd(p.endCash, 2)}; fees {CURRENCY} {usd(p.fees, 2)}.</p>
          <p className="xs mu">Assumptions: every order fills in full at the {PRICE_DATE_LABEL} fixture price. Market hours, spreads, market impact, partial fills, taxes and tax lots are not modelled.</p>
          <div className="pf-actions">
            <button className="btn p" type="button" onClick={onSubmit}>Submit simulated orders</button>
            <button className="btn" type="button" onClick={onBack}>Back to proposal</button>
          </div>
        </section>
      )}
    </>
  );
}

function OrdersTable({ orders, label, outcome }: { orders: SimulatedReceipt["orders"]; label: string; outcome: boolean }) {
  return (
    <div className="tw" role="region" aria-label={label} tabIndex={0}>
      <table className="tbl pf-tbl">
        <caption className="xs mu">{label}, sells first; {CURRENCY}</caption>
        <thead><tr><th scope="col">Holding</th><th scope="col">Side</th><th scope="col" className="r">Shares</th><th scope="col" className="r">Price</th>
          <th scope="col" className="r">Notional</th><th scope="col" className="r">Fee</th>{outcome && <th scope="col">Outcome</th>}</tr></thead>
        <tbody>{orders.map(o => <tr key={o.symbol}>
          <th scope="row">{o.symbol}</th><td>{o.side === "buy" ? "Buy" : "Sell"}</td><td className="r">{o.qty}</td><td className="r">{usd(o.price, 2)}</td>
          <td className="r">{usd(o.notional, 2)}</td><td className="r">{usd(o.fee, 2)}</td>{outcome && <td>Simulated fill</td>}
        </tr>)}</tbody>
      </table>
    </div>
  );
}

function ReceiptView({ receipt, headingRef, onRestart }: { receipt: SimulatedReceipt; headingRef: RefObject<HTMLHeadingElement | null>; onRestart: () => void }) {
  return (
    <section className="card col pf-receipt" aria-labelledby="pf-receipt">
      <h3 className="b" id="pf-receipt" ref={headingRef} tabIndex={-1}>Simulated order receipt {receipt.receiptId}</h3>
      <p className="sm"><b>SIMULATED · not a real order.</b> No order was sent to any broker; no account, cash or position changed. Proposal{" "}
        {receipt.proposalId}, fee {receipt.feeBps} bps, {PRICE_DATE_LABEL} fixture prices, {receipt.currency}.</p>
      <OrdersTable orders={receipt.orders} label="Simulated order outcomes" outcome />
      <dl className="kvs sm">
        <dt>Unchanged</dt><dd>{receipt.unchanged.join(", ") || "None"}</dd>
        <dt>Total fees</dt><dd>{receipt.currency} {usd(receipt.fees, 2)}</dd>
        <dt>Ending cash</dt><dd>{receipt.currency} {usd(receipt.endCash, 2)}</dd>
        <dt>Realized P&amp;L</dt><dd>Not calculated. Simulated fills change cash and positions; they are not investment profit or loss.</dd>
        <dt>Kept where</dt><dd>On this page only. It is not stored, and leaving or refreshing the page discards it.</dd>
      </dl>
      <button className="btn" type="button" onClick={onRestart}>Start another proposal</button>
    </section>
  );
}

