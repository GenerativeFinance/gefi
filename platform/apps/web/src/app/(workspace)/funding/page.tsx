import { FundingBrief } from "@/components/m8/funding-brief";
import { FundingProgramme } from "@/components/m8/funding-programme";
export const metadata = {"title": "Funding & bounties \u2014 GeFi"};
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";

// Design source: M8 canvas · D16-Funding
export default function FundingPage() {
  return (
    <Shell project="Atlas Runway Plan" active="funding" crumbs={["Northwind Analytics", "Funding & bounties"]}>
<div className="ph"><div><h1>Prepare a funding brief</h1><p>Write, review and retain a bounty or sponsorship brief for this project before asking anyone to fund it.</p></div></div>
<FundingBrief/>
<FundingProgramme/>
<details className="card col"><summary>Original static M8 reference example · no live service action</summary><div className="ph">
<div><h2>Funding & bounties</h2><p>Choose the instrument first. Sponsorship and bounties pay for work; they are not investments and promise no return.</p></div>
<div className="acts"><button disabled aria-describedby="prototype-unavailable-note" title="Prototype only — this action is not connected" className="btn p" type="button"><Icon name="plus" size={14} />Post a bounty</button></div>
</div>
<div className="call sim"><Icon name="info" size={14} /><span className="sm"><b>No money moves here.</b> Payments, escrow, awards, refunds and payouts aren&apos;t implemented. Pledges and agreements are demo drafts with simulated receipts. No wallets or blockchain transactions.</span></div>

<section className="card" aria-labelledby="h-ins">
<div className="ch"><h3 id="h-ins">Instruments</h3></div>
<div className="g4">
<div className="kpi"><span className="chip pri">Task bounty</span><p className="sm" style={{marginTop: "8px"}}>Fixed reward for defined deliverables that pass review.</p><p className="xs mu2" style={{marginTop: "6px"}}>2 open · demo</p></div>
<div className="kpi"><span className="chip inf">R&D sponsorship / grant</span><p className="sm" style={{marginTop: "8px"}}>Funds a project&apos;s milestones. No equity, no return.</p><p className="xs mu2" style={{marginTop: "6px"}}>1 active · demo</p></div>
<div className="kpi"><span className="chip">Licence revenue</span><p className="sm" style={{marginTop: "8px"}}>Earned from model/data licences — see Data › Provider usage.</p><p className="xs mu2" style={{marginTop: "6px"}}>Payouts planned</p></div>
<div className="kpi"><span className="chip ol">Investment product</span><p className="sm" style={{marginTop: "8px"}}><b>Planned — undefined.</b> Needs instrument type, legal framework, payment flow and backend before any design of contributions.</p></div>
</div>
</section>

<div className="split">
<section className="card wide" aria-labelledby="h-b">
<div className="ch"><h3 id="h-b">BNT-0007 · Receivables-lag module for the cash-flow template</h3><div className="row"><span className="chip wa">Submission in review</span><span className="tag">Exclusive claim</span></div></div>
<ol className="steps" aria-label="Bounty journey" style={{listStyle: "none", margin: "0 0 14px", padding: "0"}}><li className="stp done"><b>1</b>Sponsor posts · Nov 20</li><li className="stp done"><b>2</b>Contributor claims · Nov 21</li><li className="stp done"><b>3</b>Submission · Nov 29</li><li className="stp on" aria-current="step"><b>4</b>Review</li><li className="stp"><b>5</b>Reward state</li></ol>
<div className="g2">
<dl className="kvs sm"><dt>Sponsor</dt><dd>Northwind Analytics (demo)</dd><dt>Scope</dt><dd>Add days-sales-outstanding lag to node D-04 with unit tests</dd><dt>Deliverables</dt><dd>PR to gefi-models · formula spec · reconciliation test</dd><dt>Acceptance</dt><dd>Re-running RUN-2291 inputs reproduces lag-adjusted cash within $1; C-01 passes</dd><dt>Evaluation</dt><dd>Private test set held by sponsor</dd></dl>
<dl className="kvs sm"><dt>Budget</dt><dd className="mono">$4,000.00 demo pledge · not escrowed</dd><dt>Deadline</dt><dd>Dec 15, 2026, 23:59 CET</dd><dt>IP / licence</dt><dd>Contributor licences code under Apache-2.0</dd><dt>Disputes</dt><dd>Second reviewer within 5 business days</dd><dt>Contributor</dt><dd>Mateo Silva (demo) · claimed exclusively</dd></dl>
</div>
<div className="card" style={{background: "#0B0E1A", marginTop: "12px"}}><div className="row"><span className="sec">Submission S-1</span><span className="tag">PR #212 @ 5be0d14</span><span className="tag">MDL-0007 v1.4-draft</span><span className="tag">RUN-2296</span></div>
<div className="ev"><Icon name="check" size={14} /><span className="sm">Reconciliation C-01 passes on RUN-2296 (simulated)</span></div>
<div className="ev"><Icon name="x" size={14} /><span className="sm">Private test 3 of 4 passed — negative DSO accepted without validation</span></div>
<div className="row" style={{marginTop: "10px"}}><button disabled aria-describedby="prototype-unavailable-note" title="Prototype only — this action is not connected" className="btn" type="button">Request changes</button><button disabled aria-describedby="prototype-unavailable-note" title="Prototype only — this action is not connected" className="btn p" type="button">Accept submission</button><span className="xs mu2">Reviewer: Tomás Weber</span></div></div>
<p className="xs mu2" style={{marginTop: "8px"}}>Acceptance records a review outcome. The reward would then show “Payment integration unavailable” — never “Paid”.</p>
</section>

<aside className="nar">
<section className="card" aria-labelledby="h-f">
<div className="ch"><h3 id="h-f">FND-0003 · Open runway templates</h3><span className="chip inf">Sponsorship</span></div>
<p className="xs mu">Owner Ana Ribeiro · use of funds: 3 template families (DCF, three-statement, loan schedule)</p>
<dl className="kvs xs" style={{marginTop: "10px"}}><dt>Target</dt><dd className="mono">$30,000.00 — budget for 3 milestones</dd><dt>Pledged</dt><dd className="mono">$12,500.00 — 3 demo pledges, not collected</dd><dt>Available</dt><dd className="mono">$0.00 — nothing collected</dd><dt>Expected return</dt><dd>None. Sponsorship is not an investment.</dd><dt>Refunds</dt><dd>Rules not yet defined</dd></dl>
<div className="bar" style={{marginTop: "10px"}} aria-label="Pledged 42% of target"><i style={{width: "42%"}}></i></div>
<p className="xs mu2" style={{marginTop: "4px"}}>42% pledged (12,500 / 30,000)</p>
<div className="tl xs" style={{marginTop: "10px"}}><div><span className="d ok"></span><div>M1 DCF template · delivered Nov 18</div></div><div><span className="d pri"></span><div>M2 three-statement · in progress</div></div><div><span className="d"></span><div>M3 loan schedule · Feb 2027</div></div></div>
</section>
<section className="card" aria-labelledby="h-op">
<div className="ch"><h3 id="h-op">Open bounties</h3><span className="mono xs mu">2</span></div>
<div className="ev"><span className="sm">BNT-0007 receivables lag</span><span className="sp"></span><span className="chip wa">In review</span></div>
<div className="ev"><span className="sm">BNT-0009 EUR mapping for DS-0111</span><span className="sp"></span><span className="chip ok">Open</span></div>
</section>
</aside>
</div>

<section aria-labelledby="h-fs" className="col" style={{gap: "12px"}}>
<h3 id="h-fs" style={{fontSize: "16px"}}>Funding states</h3>
<div className="g4">
<div className="st"><span className="chip">No opportunities</span><h4>No open bounties match your skills</h4><p>14 bounties exist outside the filters.</p></div>
<div className="st err"><span className="chip bad">Ineligible</span><h4>Requires organisation membership</h4></div>
<div className="st"><span className="chip ol">Deadline passed</span><h4>BNT-0004 closed Nov 1</h4></div>
<div className="st"><span className="chip">Claimed</span><h4>Exclusive claim by another contributor</h4><p>Watch for release on Dec 15.</p></div>
<div className="st err"><span className="chip bad">Submission failed</span><h4>PR not reachable from GeFi</h4><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Re-link repository</span></div>
<div className="st warn"><span className="chip wa">Disputed</span><h4>Contributor disputes rejection</h4><p>Second reviewer assigned.</p></div>
<div className="st"><span className="chip ok">Accepted</span><h4>Review passed</h4><p>Reward: payment integration unavailable.</p></div>
<div className="st"><span className="chip">Withdrawn</span><h4>Sponsor withdrew BNT-0005</h4><p>Reason recorded; no funds involved.</p></div>
</div>
</section>

</details>
    </Shell>
  );
}
