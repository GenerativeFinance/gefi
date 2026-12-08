"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { makingReceiptView, makingExact, makingSource, type MakingRead } from "@/lib/m8/market-making-receipt";

const words=(s:string)=>s.replaceAll("_"," ");
export function MarketMakingReceipt({read,initialId}:{read:MakingRead;initialId?:string}){
  const a=read.state==="available"?read.archive:null;
  const [selected,setSelected]=useState(initialId??"one-sided-saturation/touch");
  const [shown,setShown]=useState({id:selected,revision:0});
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{if(shown.revision)heading.current?.focus();},[shown]);
  const v=a?makingReceiptView(a,shown.id):null;
  const r=v && v.state!=="unavailable"?v.record:null;
  function submit(e:FormEvent){e.preventDefault();setShown({id:selected,revision:shown.revision+1});}
  return <div className="col" style={{gap:16,minWidth:0}}>
    <header className="ph"><div><h1>Paper quoting · inventory and refusals</h1><p>Inspect the limit, units and event time behind each quote decision. A refused configuration, a refused quote and a trade without a fill are separate outcomes.</p></div></header>
    <Link href="/evaluation">Return to evaluation</Link>
    {!a?<section className="card"><h2>Quote evidence unavailable</h2><p role="status">{read.state==="unavailable"?read.reason:""} Reload to retry the shipped archive.</p></section>:<>
      <p>Public authored synthetic evidence · {a.producerVersion}. #817 mechanics: <strong>{a.study.status}</strong>; empirical GF-M65: <strong>{a.study.empiricalStatus}</strong>.
        Retained readback only; authorized activation and shared run/artifact admission are unavailable here. No order is transmitted.</p>
      <form className="card col" style={{gap:12}} aria-label="Paper quote receipt selection" onSubmit={submit}>
        <label className="col">Retained receipt<select className="btn" value={selected} onChange={e=>setSelected(e.target.value)}>
          {!a.records.some(r=>r.id===selected)&&<option value={selected}>Unavailable receipt · choose a retained case</option>}
          {a.records.map(r=><option key={r.id} value={r.id}>{r.kind==="archive"?"#817":"Independent control"} · {r.caseId} · {r.variant}</option>)}
        </select></label>
        <button className="btn p" type="submit">Inspect receipt</button>
        {selected!==shown.id&&<p role="status">Selection changed. The displayed receipt remains identified until you submit.</p>}
      </form>
      {v?.state==="unavailable"?<section className="card col" role="status"><h2 tabIndex={-1} ref={heading}>Receipt unavailable</h2><p>{v.reason}</p><p>Select a retained case and inspect it to recover. Missing evidence is not an empty fill ledger.</p></section>:r&&v&&<section className="card col" style={{gap:16,minWidth:0}} aria-label="Displayed paper quote receipt">
        <h2 tabIndex={-1} ref={heading}>{r.id}</h2>
        <p>{r.kind==="archive"?"Original #817 paired-fill study record, unchanged.":"Separate four-event synthetic numerical control; not a #817 study attempt or profitability evaluation."}</p>
        <dl className="kvs"><dt>Instrument / configured limit</dt><dd>{r.input.instrumentId} · {r.input.inventoryLimit===undefined?"Unavailable · required inventoryLimit is missing":`${r.input.inventoryLimit} instrument units (absolute cap)`}</dd>
          <dt>Initial position / quote size</dt><dd>{r.input.initialInventory} / {r.input.quoteSize} instrument units</dd>
          <dt>Clock / prices / cash</dt><dd>Seconds from the supplied tape origin (no wall-clock origin supplied); prices in synthetic currency per instrument unit; cash/P&amp;L in synthetic currency units. No ISO currency is asserted.</dd>
          <dt>Fill / cancellation assumptions</dt><dd>{r.variant}; {r.input.variants.find(x=>x.id===r.variant)?.cancelLatencySeconds} seconds cancellation delay</dd>
        </dl>
        {v.state==="configuration_refused"?<section role="status"><h3>Configuration refused · no simulation</h3>
          <p><code>{v.refusal.code}</code> at <code>{v.refusal.field}</code>. Phase: before event replay.</p>
          <p>Refusal event time unavailable: validation stopped before a market event. No posted quote, attempted fill, fill-rate denominator or financial result is supplied.</p></section>:v.state==="simulated"&&<>
          <section aria-label="Retained fill and financial outcome" className="col" style={{gap:8}}>
            <h3>Retained simulated outcome</h3>
            <p>{r.observed!.fills.length} recorded fills; final position {r.observed!.finalInventory} instrument units; exact cash {makingExact(r.observed!.finalCash.exact)} synthetic currency units.</p>
            <p>Original total mark-to-mid P&amp;L {makingExact(r.observed!.pnl.total.exact)} = spread capture {makingExact(r.observed!.pnl.spreadCapture.exact)} + inventory P&amp;L {makingExact(r.observed!.pnl.inventory.exact)} synthetic currency units.
              Exchange fees, calibrated execution and empirical profitability are unmeasured.</p>
            <p>Fill rate {r.observed!.fillRate?makingExact(r.observed!.fillRate.exact):"Unavailable · no posted-quote denominator"}; {v.policyRefusalCount} quote-policy refusals; {v.noFillCount} trade events with no fill.</p>
            <p>Covered adverse-selection cost {r.observed!.fills.length?makingExact(r.observed!.pnl.adverseSelectionCost.exact):"No fills"}; unavailable markouts {r.observed!.pnl.markoutsUnavailable}. This diagnostic is separate from total P&amp;L.</p>
          </section>
          <section className="col" style={{gap:10}} aria-label="Quote decision timeline"><h3>Quote decisions and policy-triggered refreshes</h3>
            <p>Every row carries the original configuration cap and exact clock. “Inventory-event refresh” means a fill preceded the quote proposal at that event; time, inventory and mid effects are not separately attributed. Refused proposals were never posted.</p>
            {v.quotes.map(q=><details key={q.id} style={{overflowWrap:"anywhere"}}><summary>{q.id} · {q.side} · {words(q.state)} · t={makingExact(q.decisionTime)} seconds</summary>
              <dl className="kvs"><dt>Decision identity</dt><dd>Event {q.eventSeq}; t={makingExact(q.decisionTime)} seconds; {words(q.classification)}</dd>
                <dt>Inventory cap / position</dt><dd>{q.inventoryLimit} / {q.inventoryAtDecision} instrument units at decision</dd>
                <dt>Quote / remaining size</dt><dd>{q.size} / {q.unfilled} instrument units (remaining at terminal record)</dd>
                <dt>Proposed price</dt><dd>{makingExact(q.price.exact)} synthetic currency per instrument unit</dd>
                <dt>Policy refusal time</dt><dd>{q.classification==="quote_policy_refusal"?q.refusalTime?`${makingExact(q.refusalTime)} seconds` :"Unavailable · no refusal clock":"Not a quote-policy refusal"}</dd>
                <dt>Refresh trigger</dt><dd>{words(q.trigger)}; {q.previousProposal?`previous ${q.previousProposal.id} at ${makingExact(q.previousProposal.price)}`:"first proposal on this side"}; {q.changedPrice?"price changed":"no prior price change established"}</dd>
                <dt>Recorded reservation / spread</dt><dd>{q.reservationPrice} / {q.optimalSpread} synthetic price units (recorded floating diagnostics)</dd>
                <dt>Terminal time</dt><dd>{q.endedAt?`${makingExact(q.endedAt.exact)} seconds` :"Unavailable · quote remains unfilled at tape end"}</dd>
              </dl></details>)}
          </section>
          <section className="col" style={{gap:10}} aria-label="Trade fill outcomes"><h3>Trade outcomes · separate from configuration and quote refusals</h3>
            {v.trades.map(t=><div key={t.eventSeq}><h4>Event {t.eventSeq} · t={makingExact(t.time)} seconds · {words(t.classification)}</h4>
              <p>Received {t.received}, filled {t.filled}, remaining {t.unfilled} instrument units. {words(t.reason)}.</p>
              <p className="xs">Reason source: {words(t.reasonSource)}. {t.quotesExpiredBeforeTrade?.length?`Expired before trade: ${t.quotesExpiredBeforeTrade.join(", ")}.`:""}</p></div>)}
            <p>Native control outputs contain the complete fill ledger but no per-trade reason field. Their absence of fills is observable; a missing reason remains unavailable rather than inferred from a configuration refusal.</p>
          </section>
        </>}
        <details style={{overflowWrap:"anywhere"}}><summary>Receipt identity and frozen evidence</summary><p>Producer {a.producerVersion}; configuration SHA-256 <code>{r.configurationSha256}</code>.</p>
          <p><a href={makingSource(a,r.sourceKind)}>Frozen result</a> · JSON pointer <code>{r.sourcePointer}</code>. <a href={makingSource(a,"protocol")}>#817 registered input/units/limit</a>.</p>
          <p>The raw study report is not an authorized shared manifest/result/artifact bundle. This model-specific projection grants no admission or execution capability.</p>
        </details>
      </section>}
      <section className="card col" style={{gap:10,minWidth:0}} aria-label="Independent inventory-limit comparison"><h2>Two limits · independent four-event controls</h2>
        <p>The cap alone changes from 1 to 2 instrument units. Both controls use the same events, quote size, risk assumptions and zero cancellation latency. Expected values were committed before execution; no #817 rescore or fitted performance comparison.</p>
        {(["limit-one","limit-two"] as const).map(id=>{const r=a.records.find(r=>r.caseId===id)!;return <div key={id}><h3>{id} · cap {r.input.inventoryLimit} instrument units</h3>
          <p>Cash {makingExact(r.observed!.finalCash.exact)}; final position {r.observed!.finalInventory}; mark-to-mid P&amp;L {makingExact(r.observed!.pnl.total.exact)} synthetic currency units.</p>
          <p>{String(a.fixture.cases.find(c=>c.id===id)!.expected.reference)}</p></div>;})}
      </section>
      <details style={{overflowWrap:"anywhere"}}><summary>Study scope and source digests</summary><p>{a.study.studyId}, attempt {a.study.attemptId}, registration <code>{a.study.registrationCommit}</code>.
        Original mechanics status {a.study.status}; {a.study.measured.pairedRuns} paired runs, not participants or historical samples. Full empirical status {a.study.empiricalStatus}. No authenticated wall-clock origin, ISO currency, current rights or authorized runtime is supplied.</p>
        {Object.entries(a.sources).map(([key,s])=><p key={key}><a href={makingSource(a,key as keyof typeof a.sources)}>Pinned {key}</a> · SHA-256 <code>{s.sha256}</code></p>)}
      </details>
    </>}
  </div>;
}
