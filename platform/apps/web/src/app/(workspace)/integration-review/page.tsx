import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";

// Design source: M8 canvas · D18-Integration
export default function IntegrationReviewPage() {
  return (
    <Shell active="" crumbs={["Northwind Analytics", "Programme map", "Integration review"]}>
<div className="ph">
<div><div className="sec">DESIGN-18 · Integration review</div><h1 style={{marginTop: "6px"}}>Cross-module integration review</h1><p>Both journeys traced end to end across the 19 modules, with the checks actually done and the dependencies still open. Review date Dec 1, 2026.</p></div>
<div className="acts"><span className="chip wa">Not production-ready: auth, persistence, proofs and execution are absent</span></div>
</div>

<section className="card" aria-labelledby="h-j1">
<div className="ch"><h3 id="h-j1">Journey 1 · financial calculation</h3><span className="chip ok">Identities consistent</span></div>
<div className="tw" style={{border: "0"}}><table className="tbl sm"><thead><tr><th>Step</th><th>Screen</th><th>Objects</th><th>Value carried</th><th>Check</th></tr></thead><tbody>
<tr><td>Template</td><td><Link href="/models">03 Registry</Link></td><td className="mono">cash-flow/runway@2</td><td>Family: 15 specs</td><td><Icon name="check" size={13} /></td></tr>
<tr><td>Sourced, versioned assumptions</td><td><Link href="/models/builder">03 Builder</Link></td><td className="mono">ASM-0007 v4</td><td>A-03 6.0% / 2.0%</td><td><Icon name="check" size={13} /></td></tr>
<tr><td>Calculation graph</td><td><Link href="/models/builder">03 Builder</Link></td><td className="mono">D-01…D-05, O-01/02, C-01/02</td><td>D-04 Jan 2027 = −270,400</td><td><Icon name="check" size={13} /></td></tr>
<tr><td>Deterministic run</td><td><Link href="/models/builder">03 Builder</Link></td><td className="mono">RUN-2291 · RUN-2292</td><td>Dec 2028 $1,196,313 · cash-out Aug 2028</td><td><Icon name="check" size={13} /></td></tr>
<tr><td>Scenario compare</td><td><Link href="/scenarios">05 Studio</Link> · <Link href="/evaluation">09 Eval</Link></td><td className="mono">same runs</td><td>Runway 24+ vs 19 · sensitivity row matches</td><td><Icon name="check" size={13} /></td></tr>
<tr><td>Cited explanation</td><td><Link href="/scenarios">05</Link> · <Link href="/models/builder">03</Link></td><td className="mono">EXP-0031</td><td>Cites A-03, RUN-2291/2292</td><td><Icon name="check" size={13} /></td></tr>
<tr><td>AI-assisted / human review</td><td><Link href="/governance">13 Queue</Link></td><td className="mono">REV-0061</td><td>Assigned to Tomás Weber, due Dec 3</td><td><Icon name="warn" size={13} /> review screen shown for REV-0058; REV-0061 uses the same layout</td></tr>
<tr><td>Report & collaboration</td><td><Link href="/reports">14</Link> · <Link href="/collaboration">15</Link></td><td className="mono">RPT-0013 · TSK-0042</td><td>Private until REV-0061</td><td><Icon name="check" size={13} /></td></tr>
</tbody></table></div>
</section>

<section className="card" aria-labelledby="h-j2">
<div className="ch"><h3 id="h-j2">Journey 2 · eligible ML / federated branch</h3><span className="chip ok">Identities consistent</span></div>
<div className="steps">
<Link className="stp done" href="/data"><b>1</b>DS-0102 v3 registered</Link><Link className="stp done" href="/federations"><b>2</b>FR-118 simulated · dropout</Link><Link className="stp done" href="/evaluation"><b>3</b>EVAL-0440 AUC 0.781</Link><Link className="stp done" href="/evidence"><b>4</b>Scoped evidence</Link><Link className="stp done" href="/reviews"><b>5</b>REV-0058 decision</Link><Link className="stp done" href="/governance"><b>6</b>GOV-0019 condition</Link><Link className="stp done" href="/deployments"><b>7</b>DEP-009 paper</Link><Link className="stp on" href="/deployments"><b>8</b>INC-0012 monitoring</Link>
</div>
<p className="sm mu" style={{marginTop: "10px"}}>FZKML-EX-01 appears only as a standalone example in 00, 04, 07, 08 and 17 — never as proof for MDL-0007 or MDL-0012.</p>
</section>

<div className="split">
<section className="card wide" aria-labelledby="h-id">
<div className="ch"><h3 id="h-id">Metric identities checked against the fixture script</h3></div>
<div className="tw" style={{border: "0"}}><table className="tbl sm"><thead><tr><th>Value</th><th>Appears in</th><th>Result</th></tr></thead><tbody>
<tr><td className="mono">Dec 2028 cash $1,196,313</td><td>02 03 05 09 · EXP-0031</td><td><span className="chip ok">Match</span></td></tr>
<tr><td className="mono">Downside runway 19 months</td><td>03 05 09 17</td><td><span className="chip ok">Match</span></td></tr>
<tr><td className="mono">Σ NCF downside −6,846,713</td><td>03 reconciliation</td><td><span className="chip ok">= −1,446,713 − 5,400,000</span></td></tr>
<tr><td className="mono">AUC 0.781 (0.769–0.793), n 12,480</td><td>04 09 11 14</td><td><span className="chip ok">Match</span></td></tr>
<tr><td className="mono">PF-01 $108,204.00</td><td>12 (holdings sum 95,454 + cash 12,750)</td><td><span className="chip ok">Match</span></td></tr>
<tr><td className="mono">Provider net $1,840.00</td><td>06 (2,300 − 20% fee)</td><td><span className="chip ok">Match</span></td></tr>
<tr><td className="mono">Nav counts (reviews 2, cases 1, datasets 4)</td><td>shell vs 01 06 13</td><td><span className="chip ok">Match</span></td></tr>
<tr><td className="mono">Marketplace facet counts</td><td>11</td><td><span className="chip wa">Fixed during review</span></td></tr>
</tbody></table></div>
</section>
<section className="card nar" aria-labelledby="h-done">
<div className="ch"><h3 id="h-done">What was actually checked</h3></div>
<ul className="sm" style={{margin: "0", paddingLeft: "18px", display: "flex", flexDirection: "column", gap: "6px"}}>
<li>Fixture arithmetic re-run in a script</li>
<li>Labels: every Verified / paid / live / sent claim searched — none unscoped</li>
<li>Semantic controls in markup (buttons, links, labels, fieldsets)</li>
<li>Token contrast pairs computed for text on surfaces</li>
</ul>
<span className="sec" style={{display: "block", marginTop: "12px"}}>Not yet tested</span>
<ul className="sm mu" style={{margin: "6px 0 0", paddingLeft: "18px", display: "flex", flexDirection: "column", gap: "6px"}}>
<li>Keyboard walk-through in a browser</li>
<li>200% zoom and screen-reader pass</li>
<li>Any click behaviour — these are static comps</li>
</ul>
</section>
</div>

<section className="card" aria-labelledby="h-dep">
<div className="ch"><h3 id="h-dep">Backend contracts still needed (for platform/apps/web)</h3></div>
<div className="g3 sm">
<div className="col"><b>Identity & access</b><span className="mu">Sessions, orgs, roles, RBAC enforcement — role selector stays a demo view until then.</span></div>
<div className="col"><b>Persistence</b><span className="mu">Projects, assumption sets, runs, reviews, decisions as immutable records.</span></div>
<div className="col"><b>Calculation engine</b><span className="mu">Deterministic graph executor with run IDs and reconciliation output.</span></div>
<div className="col"><b>Narrative provider</b><span className="mu">Grounded explanation API that only cites supplied run values.</span></div>
<div className="col"><b>FL coordinator & connectors</b><span className="mu">Real participant status, rounds, quorum; secure aggregation later.</span></div>
<div className="col"><b>Proof integration</b><span className="mu">Named statements, verifier version, artifact digests — none today.</span></div>
<div className="col"><b>Messaging</b><span className="mu">Invites, report delivery, notices — currently previews.</span></div>
<div className="col"><b>Payments & payouts</b><span className="mu">Licences, pledges, provider earnings — demo records only.</span></div>
<div className="col"><b>Paper execution engine</b><span className="mu">Order lifecycle and fills; live stays unavailable.</span></div>
</div>
</section>

    </Shell>
  );
}
