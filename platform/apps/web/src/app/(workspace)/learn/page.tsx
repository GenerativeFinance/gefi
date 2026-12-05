import { ModuleWorkbench } from "@/components/m8/module-workbench";
import { parseLearningOrigin } from "@/lib/m8/learning-context";
export const metadata = {"title": "Learning & docs \u2014 GeFi"};
import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";

// Design source: M8 canvas · D17-Learning
export default async function LearningPage({searchParams}: {searchParams: Promise<Record<string,string|string[]|undefined>>}) {
 const params=await searchParams;const guide=typeof params.guide === "string" ? params.guide : undefined;
  return (
    <Shell active="learn" crumbs={["Northwind Analytics", "Learning & docs"]}>
<div className="ph"><div><h1>Task guides and supported demos</h1><p>Inspect fixture objects and prepare unsubmitted local drafts. Real service actions remain unavailable.</p></div></div>
<ModuleWorkbench key="learn" view="learn" guide={guide} origin={parseLearningOrigin(params)}/>
<details className="card col"><summary>Original static M8 reference example · no live service action</summary><div className="ph">
<div><h2>Learning & docs</h2><p>Short guides for real jobs in GeFi, with honest notes on what is supported today. Docs for platform version 0.8 (demo).</p></div>
<div className="acts"><label className="srch" style={{maxWidth: "320px"}}><Icon name="search" size={13} /><input disabled title="Prototype input — not connected" type="search" placeholder="Search guides and reference" aria-label="Search docs" /></label></div>
</div>

<section className="card" aria-labelledby="h-paths">
<div className="ch"><h3 id="h-paths">Paths by task</h3><div className="seg" role="group" aria-label="Role"><span className="on"  aria-disabled="true" title="Prototype only — this interaction is not connected">Model builder</span><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Data custodian</span><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Reviewer</span><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Analyst</span></div></div>
<div className="g3">
<div className="kpi"><div className="row"><span className="chip inf">Deterministic</span><span className="sp"></span><span className="xs mu2">25 min · 5 steps</span></div><h4 style={{marginTop: "10px"}}>Build your first runway model</h4><p className="sm mu" style={{marginTop: "4px"}}>Template → sourced assumptions → run → downside → cited explanation.</p><p className="xs mu2" style={{marginTop: "8px"}}>Prereq: none · Progress not saved (no persistence)</p><a className="btn s p" href="#guide" style={{marginTop: "10px"}}>Start</a></div>
<div className="kpi"><div className="row"><span className="chip pri">Generative</span><span className="sp"></span><span className="xs mu2">15 min · 3 steps</span></div><h4 style={{marginTop: "10px"}}>Read a generated scenario fan</h4><p className="sm mu" style={{marginTop: "4px"}}>Bands vs paths vs forecasts, and why 86% coverage matters.</p><p className="xs mu2" style={{marginTop: "8px"}}>Prereq: runway model</p><Link className="btn s" href="/scenarios" style={{marginTop: "10px"}}>Start</Link></div>
<div className="kpi"><div className="row"><span className="chip or">Predictive</span><span className="sp"></span><span className="xs mu2">30 min · 6 steps</span></div><h4 style={{marginTop: "10px"}}>Evaluate a credit model honestly</h4><p className="sm mu" style={{marginTop: "4px"}}>Out-of-time splits, leakage tests, calibration, baselines.</p><p className="xs mu2" style={{marginTop: "8px"}}>Uses demo data only</p><Link className="btn s" href="/evaluation" style={{marginTop: "10px"}}>Start</Link></div>
<div className="kpi"><div className="row"><span className="chip sim">Simulated</span><span className="sp"></span><span className="xs mu2">20 min</span></div><h4 style={{marginTop: "10px"}}>Configure a federation (simulated)</h4><p className="sm mu" style={{marginTop: "4px"}}>Quorum, dropout and what the coordinator receives.</p><Link className="btn s" href="/federations" style={{marginTop: "10px"}}>Start</Link></div>
<div className="kpi"><div className="row"><span className="chip">Evidence</span><span className="sp"></span><span className="xs mu2">10 min</span></div><h4 style={{marginTop: "10px"}}>Read proof and privacy scope</h4><p className="sm mu" style={{marginTop: "4px"}}>What each mechanism does and doesn&apos;t establish.</p><Link className="btn s" href="/evidence" style={{marginTop: "10px"}}>Start</Link></div>
<div className="kpi"><div className="row"><span className="chip">Release</span><span className="sp"></span><span className="xs mu2">15 min</span></div><h4 style={{marginTop: "10px"}}>Prepare a release review</h4><p className="sm mu" style={{marginTop: "4px"}}>Packet contents, findings and scoped decisions.</p><Link className="btn s" href="/reviews" style={{marginTop: "10px"}}>Start</Link></div>
</div>
</section>

<div className="split">
<section className="card wide" id="guide" aria-labelledby="h-g">
<div className="ch"><h3 id="h-g">Guide · Build your first runway model — step 3 of 5</h3><span className="chip">Applies to cash-flow/runway template @2</span></div>
<h4 style={{fontSize: "15px"}}>Add a downside by changing one assumption</h4>
<p className="sm" style={{marginTop: "8px"}}>A downside case is a <b>changed-assumption calculation</b>, not a forecast. Change only A-03 revenue growth so the comparison isolates its effect.</p>
<ol className="sm" style={{margin: "10px 0 0", paddingLeft: "20px", display: "flex", flexDirection: "column", gap: "6px"}}><li>Open <span className="tag">MDL-0007</span> › Build › Assumptions.</li><li>Choose <b>Add scenario</b> › name it “Downside”.</li><li>Set A-03 to <span className="mono">2.0%</span>, add a source note (“user-defined stress”).</li><li>Run. Expect a new run ID and cash-out in Aug 2028 with the demo inputs.</li></ol>
<pre className="mono xs" style={{margin: "12px 0 0", padding: "12px", borderRadius: "8px", background: "#0B0E1A", border: "1px solid #262C45", overflowX: "auto", color: "#A3AAC2"}}>POST /v1/models/MDL-0007/runs   # planned contract — not live
{"{"} &quot;assumptionSet&quot;: &quot;ASM-0007@4&quot;, &quot;scenario&quot;: &quot;downside&quot;, &quot;overrides&quot;: {"{"} &quot;A-03&quot;: 0.02 {"}"} {"}"}</pre>
<div className="row" style={{marginTop: "14px"}}><Link className="btn p" href="/models/builder">Open demo template</Link><span className="btn"  aria-disabled="true" title="Prototype only — this interaction is not connected">Next: explain the result</span><span className="xs mu2">You&apos;ll return here after the run.</span></div>
</section>

<aside className="nar">
<section className="card" aria-labelledby="h-fz">
<div className="ch"><h3 id="h-fz">Reference · FZKML-EX-01</h3><span className="chip inf">Engineering fact</span></div>
<p className="sm">A standalone, fixed-scope proof example. <b>Not integrated with GeFi runs.</b> It does not prove cash-flow, DCF or arbitrary models.</p>
<p className="xs mu2" style={{marginTop: "6px"}}>Exact statement: awaiting engineering definition.</p>
</section>
<section className="card" aria-labelledby="h-web">
<div className="ch"><h3 id="h-web">Webinars</h3><span className="xs mu2">Times in Europe/Zurich</span></div>
<div className="ev"><div><b className="sm">Evaluating credit models out-of-time</b><div className="xs mu">Dec 10, 2026 · 16:00 CET · speaker TBC</div></div><span className="sp"></span><span className="chip ok">Upcoming</span></div>
<div className="ev"><div><b className="sm">Scenario fans for finance teams</b><div className="xs mu">Nov 19, 2026 · recording pending</div></div><span className="sp"></span><span className="chip">Ended</span></div>
<div className="ev"><div><b className="sm">GeFi platform tour</b><div className="xs mu">Jun 12, 2025</div></div><span className="sp"></span><span className="chip ol">Recording</span></div>
</section>
<section className="card" aria-labelledby="h-com">
<div className="ch"><h3 id="h-com">Community</h3></div>
<div className="ev"><div><b className="sm">Is 6-month out-of-time enough for SME PD?</b><div className="xs mu">References <span className="tag">EVAL-0440</span> · author discloses: works at Northwind</div></div></div>
<p className="xs mu2" style={{marginTop: "6px"}}>Votes are opinions, not validation. Joining a group grants no data access.</p>
</section>
</aside>
</div>

<section aria-labelledby="h-ls" className="col" style={{gap: "12px"}}>
<h3 id="h-ls" style={{fontSize: "16px"}}>Learning states</h3>
<div className="g4">
<div className="st"><span className="chip">Empty search</span><h4>No guides for “IFRS 17”</h4><p>Insurance templates are specified but not yet runnable.</p></div>
<div className="st"><span className="chip ol">Unsupported version</span><h4>Guide written for template @1</h4><p>Step 2 differs in @2.</p></div>
<div className="st warn"><span className="chip wa">Progress not saved</span><h4>Completion lives in this session only</h4></div>
<div className="st"><span className="chip">Image unavailable</span><div style={{height: "60px", borderRadius: "8px", background: "#1F2540", display: "flex", alignItems: "center", justifyContent: "center"}} className="xs mu">Diagram: runway graph (text alt below)</div></div>
<div className="st warn"><span className="chip wa">Offline</span><h4>Lesson cached</h4><p>Links to live objects disabled.</p></div>
<div className="st"><span className="chip ol">Expired event</span><h4>Registration closed</h4></div>
<div className="st err"><span className="chip bad">No access</span><h4>Internal docs for reviewers</h4></div>
<div className="st"><span className="chip">Draft content</span><h4>Example — not official guidance</h4></div>
</div>
</section>

</details>
    </Shell>
  );
}
