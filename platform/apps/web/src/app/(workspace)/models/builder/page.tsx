export const metadata = {"title": "Atlas cash-flow & runway \u2014 GeFi"};
import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";
import { BASELINE, DOWNSIDE, runwayMonths, usd, HORIZON_MONTHS, type Period } from "@/lib/m8/fixtures";

// Run values are computed from the shared fixture graph (ASM-0007 v4), not typed in.
const RUN_ROWS = [1, 12, 19, 20, 24];
const runwayLabel = (p: Period[]) => runwayMonths(p)?.toString() ?? `${HORIZON_MONTHS}+`;

// Design source: M8 canvas · D03-Builder
export default function ModelBuilderPage() {
  return (
    <Shell active="builder" crumbs={["Atlas Runway Plan", "Models", "MDL-0007", "Build"]} mobileActions={[{"label": "Compare", "primary": false, "href": "/scenarios"}, {"label": "Run calculation", "primary": true, "href": null}]}>
<div className="ph">
<div><div className="row"><span className="chip inf"><Icon name="build" size={12} />Deterministic · Cash flow / runway</span><span className="tag">MDL-0007</span><span className="chip">v1.4 draft</span><span className="mu2 xs">based on v1.3 (in review)</span></div>
<h1 style={{marginTop: "8px"}}>Atlas cash-flow & runway</h1><p>Monthly USD plan, Jan 2027 – Dec 2028 (24 periods). Owner Ana Ribeiro · purpose: board runway review.</p></div>
<div className="acts"><Link className="btn" href="/scenarios">Compare scenarios</Link><Link className="btn" href="/reviews">Request review</Link><button disabled title="Prototype only — this action is not connected" className="btn p" type="button">Run calculation</button></div>
</div>
<nav className="otabs" aria-label="Model sections"><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Overview</span><span  className="on" aria-current="page" aria-disabled="true" title="Prototype only — this interaction is not connected">Build</span><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Runs 3</span><Link href="/scenarios">Scenarios 2</Link><Link href="/evidence">Evidence</Link><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Versions</span><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Releases</span></nav>
<ol className="steps" aria-label="Builder steps" style={{listStyle: "none", margin: "0", padding: "0"}}>
<li className="stp done"><b>1</b>Purpose & horizon</li><li className="stp done"><b>2</b>Assumptions</li><li className="stp on" aria-current="step"><b>3</b>Calculation graph</li><li className="stp"><b>4</b>Run</li><li className="stp"><b>5</b>Compare</li><li className="stp"><b>6</b>Explain</li><li className="stp"><b>7</b>Review</li>
</ol>

<div className="split">
<div className="wide">
<section className="card" aria-labelledby="h-asm">
<div className="ch"><h3 id="h-asm">Assumptions · ASM-0007 v4</h3><div className="row"><span className="chip wa">A-03 changed in Downside</span><span className="btn s"  aria-disabled="true" title="Prototype only — this interaction is not connected"><Icon name="plus" size={12} />Add assumption</span></div></div>
<div className="tw" style={{border: "0"}}><table className="tbl">
<thead><tr><th>ID</th><th>Assumption</th><th className="r">Baseline</th><th className="r">Downside</th><th>Unit · period</th><th>Source · owner</th></tr></thead>
<tbody>
<tr><td className="mono">A-01</td><td>Opening cash</td><td className="r num">5,400,000</td><td className="r num mu">same</td><td className="sm">USD · at Dec 31, 2026</td><td className="sm">Bank statement Nov 2026<div className="xs mu2">Priya Nair</div></td></tr>
<tr><td className="mono">A-02</td><td>Revenue, first month</td><td className="r num">180,000</td><td className="r num mu">same</td><td className="sm">USD / month · Jan 2027</td><td className="sm">Billing export Nov 2026<div className="xs mu2">Priya Nair</div></td></tr>
<tr className="sel"><td className="mono">A-03</td><td>Revenue growth</td><td className="r num">6.0%</td><td className="r num wa-t">2.0%</td><td className="sm">% month-on-month</td><td className="sm">Board plan Nov 2026 · downside user-defined<div className="xs mu2">Ana Ribeiro</div></td></tr>
<tr><td className="mono">A-04</td><td>Gross margin</td><td className="r num">72.0%</td><td className="r num mu">same</td><td className="sm">% of revenue</td><td className="sm">FY2026 management accounts<div className="xs mu2">Priya Nair</div></td></tr>
<tr><td className="mono">A-05</td><td>Operating expenses, first month</td><td className="r num">400,000</td><td className="r num mu">same</td><td className="sm">USD / month · Jan 2027</td><td className="sm">Budget v3<div className="xs mu2">Ana Ribeiro</div></td></tr>
<tr><td className="mono">A-06</td><td>Opex growth</td><td className="r num">1.0%</td><td className="r num mu">same</td><td className="sm">% month-on-month</td><td className="sm">Hiring plan<div className="xs mu2">Ana Ribeiro</div></td></tr>
</tbody></table></div>
<div className="call inf" style={{marginTop: "10px"}}><Icon name="info" size={14} /><span className="sm">Editing a value creates <b>ASM-0007 v5</b>. Editing a formula creates model <b>v1.4</b>. Past runs keep the versions they used.</span></div>
</section>

<section className="card" aria-labelledby="h-graph">
<div className="ch"><h3 id="h-graph">Calculation graph</h3><div className="seg" role="group" aria-label="View"><span  className="on" aria-disabled="true" title="Prototype only — this interaction is not connected">Graph</span><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Table</span></div></div>
<div className="g5" style={{alignItems: "stretch"}}>
<div className="col"><span className="sec">Inputs</span><div className="gnode in"><div className="xs mu">A-02 · A-03</div><div className="v">Revenue drivers</div></div><div className="gnode in"><div className="xs mu">A-04</div><div className="v">Gross margin</div></div><div className="gnode in"><div className="xs mu">A-05 · A-06</div><div className="v">Opex drivers</div></div><div className="gnode in"><div className="xs mu">A-01</div><div className="v">Opening cash</div></div></div>
<div className="col"><span className="sec">Derived</span><div className="gnode"><div className="xs mu">D-01 Revenue(t)</div><div className="v xs">A-02·(1+A-03)^(t−1)</div></div><div className="gnode"><div className="xs mu">D-02 Gross profit(t)</div><div className="v xs">D-01·A-04</div></div><div className="gnode"><div className="xs mu">D-03 Opex(t)</div><div className="v xs">A-05·(1+A-06)^(t−1)</div></div></div>
<div className="col"><span className="sec">Flow</span><div className="gnode" style={{borderColor: "#B3AAFF"}}><div className="xs mu">D-04 Net cash flow(t)</div><div className="v xs">D-02 − D-03</div></div><div className="gnode"><div className="xs mu">D-05 Cash(t)</div><div className="v xs">D-05(t−1) + D-04(t)</div></div></div>
<div className="col"><span className="sec">Outputs</span><div className="gnode out"><div className="xs mu">O-01 Closing cash, Dec 2028</div><div className="v">D-05(24)</div></div><div className="gnode out"><div className="xs mu">O-02 Runway (months)</div><div className="v xs">last t with D-05 ≥ 0</div></div></div>
<div className="col"><span className="sec">Checks</span><div className="gnode"><div className="xs mu">C-01 Reconciliation</div><div className="v xs">D-05(24) = A-01 + ΣD-04</div></div><div className="gnode"><div className="xs mu">C-02 Units</div><div className="v xs">USD/month only</div></div></div>
</div>
<div className="card" style={{background: "#0B0E1A", marginTop: "14px"}} aria-label="Formula inspector">
<div className="row"><span className="sec">Inspector</span><span className="tag">D-04 Net cash flow</span><span className="sp"></span><span className="xs mu2">Sign: inflow +, outflow −</span></div>
<div className="row" style={{marginTop: "8px", gap: "14px"}}><span className="mono sm">D-04(Jan 2027) = D-02 129,600 − D-03 400,000 = <b className="bad-t">−270,400</b> USD</span><span className="xs mu">Depends on A-02, A-03, A-04, A-05, A-06 · used by D-05, O-01, O-02</span></div>
</div>
</section>
</div>

<div className="nar">
<section className="card" aria-labelledby="h-run">
<div className="ch"><h3 id="h-run">Latest runs</h3><span className="chip sim"><Icon name="cpu" size={12} />Simulated engine</span></div>
<div className="tw" style={{border: "0"}}><table className="tbl sm"><thead><tr><th>Month</th><th className="r">Baseline cash</th><th className="r">Downside cash</th></tr></thead><tbody>
{RUN_ROWS.map((m) => (
<tr key={m}><td className="nw">{BASELINE[m - 1].label}</td><td className="r num">{usd(BASELINE[m - 1].cash)}</td><td className={`r num${DOWNSIDE[m - 1].cash < 0 ? " bad-t" : ""}`}>{DOWNSIDE[m - 1].cash < 0 ? "−" + usd(-DOWNSIDE[m - 1].cash) : usd(DOWNSIDE[m - 1].cash)}</td></tr>
))}
</tbody></table></div>
<dl className="kvs sm" style={{marginTop: "10px"}}><dt>Runway</dt><dd><span className="mono">{runwayLabel(BASELINE)}</span> baseline · <span className="mono wa-t">{runwayLabel(DOWNSIDE)}</span> downside (months)</dd><dt>Runs</dt><dd><span className="tag">RUN-2291</span> <span className="tag">RUN-2292</span></dd><dt>Inputs</dt><dd><span className="tag">ASM-0007 v4</span> <span className="tag">v1.3</span></dd></dl>
</section>
<section className="card" aria-labelledby="h-chk">
<div className="ch"><h3 id="h-chk">Checks · RUN-2292</h3><span className="chip ok">6 / 6 passed</span></div>
<div className="ev"><Icon name="check" size={14} /><span className="sm">C-01 closing = 5,400,000 + (−6,846,713)</span></div>
<div className="ev"><Icon name="check" size={14} /><span className="sm">C-02 all flows USD / month</span></div>
<div className="ev"><Icon name="check" size={14} /><span className="sm">No missing inputs · no cycles</span></div>
<p className="xs mu2" style={{marginTop: "6px"}}>Checks prove internal consistency, not that assumptions are right.</p>
</section>
<section className="card" aria-labelledby="h-exp">
<div className="ch"><h3 id="h-exp">Explanation · EXP-0031</h3><span className="chip sim">Simulated narrative</span></div>
<p className="sm">With revenue growth at 2.0% instead of 6.0% <span className="tag">A-03</span>, cash turns negative in Aug 2028 at <span className="mono">−$258,662</span> <span className="tag">RUN-2292</span>, giving 19 months of runway. The baseline ends Dec 2028 at <span className="mono">$1,196,313</span> <span className="tag">RUN-2291</span>.</p>
<p className="xs mu2" style={{marginTop: "8px"}}>Every figure links to a run value. The narrative never computes numbers.</p>
</section>
<div className="st err"><span className="chip bad">RUN-2295 failed</span><h4>Cyclic reference: D-02 ↔ A-07</h4><p>v1.4 draft makes gross margin depend on cash, which depends on gross margin. No run was created.</p><span className="btn s"  aria-disabled="true" title="Prototype only — this interaction is not connected">Show cycle in graph</span></div>
</div>
</div>

<section className="card" aria-labelledby="h-ml">
<div className="ch"><h3 id="h-ml">Eligible ML branch (other templates)</h3><span className="mu sm">Shown for predictive tasks only — not on deterministic models</span></div>
<div className="steps"><span className="stp done"><b>1</b>Task: binary default</span><span className="stp done"><b>2</b>Schema & permitted use</span><span className="stp done"><b>3</b>DS-0102 v3 (compute-only)</span><span className="stp on"><b>4</b>Model & configuration</span><span className="stp"><b>5</b>Compatibility</span><span className="stp"><b>6</b>Run</span></div>
<div className="row" style={{marginTop: "12px"}}><span className="sm">Gradient-boosted trees · </span><button disabled title="Prototype only — this action is not connected" className="btn s" type="button" aria-expanded={false}>Advanced hyperparameters <Icon name="chev" size={12} /></button><span className="call wa sm" style={{padding: "6px 10px"}}><Icon name="warn" size={13} />DS-0111 v2: currency EUR vs USD expected — map or exclude before running</span></div>
</section>

    </Shell>
  );
}
