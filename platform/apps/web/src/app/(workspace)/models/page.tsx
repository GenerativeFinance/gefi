export const metadata = {"title": "Model registry \u2014 GeFi"};
import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";

// Design source: M8 canvas · D03-Registry
export default function RegistryPage() {
  return (
    <Shell active="registry" crumbs={["Northwind Analytics", "Models", "Registry"]}>
<div className="ph">
<div><h1>Model registry</h1><p>6 models in Atlas Runway Plan, SME Credit Pilot and Synthetic Ledger Study. Templates preserve the repository&apos;s 92 financial specifications as reusable families.</p></div>
<div className="acts"><span className="btn"  aria-disabled="true" title="Prototype only — this interaction is not connected">Compare versions</span><Link className="btn p" href="/models/builder"><Icon name="plus" size={14} />New model from template</Link></div>
</div>

<section className="card" aria-labelledby="h-fam">
<div className="ch"><h3 id="h-fam">Template families · 92 specifications mapped</h3><span className="chip ol">Draft mapping by spec category · availability shown per template</span></div>
<div className="g4">
<div className="kpi"><div className="row"><span className="chip inf">Deterministic</span><span className="sp"></span><span className="mono b">37</span></div>
<ul className="sm" style={{margin: "10px 0 0", paddingLeft: "16px", display: "flex", flexDirection: "column", gap: "4px"}}>
<li>Cash flow, runway & venture <span className="mono mu2">15</span> <span className="chip ok" style={{height: "18px"}}>Available in demo</span></li>
<li>Valuation, DCF & M&A <span className="mono mu2">10</span> <span className="chip" style={{height: "18px"}}>Planned</span></li>
<li>Project finance & sector <span className="mono mu2">7</span> <span className="chip" style={{height: "18px"}}>Planned</span></li>
<li>Lending, credit & banking schedules <span className="mono mu2">5</span> <span className="chip" style={{height: "18px"}}>Planned</span></li></ul></div>
<div className="kpi"><div className="row"><span className="chip or">Predictive</span><span className="sp"></span><span className="mono b">48</span></div>
<ul className="sm" style={{margin: "10px 0 0", paddingLeft: "16px", display: "flex", flexDirection: "column", gap: "4px"}}>
<li>Strategies & signals <span className="mono mu2">25</span> <span className="chip" style={{height: "18px"}}>Backtest only</span></li>
<li>Risk, credit, fraud & compliance <span className="mono mu2">15</span> <span className="chip ok" style={{height: "18px"}}>1 eligible ML task</span></li>
<li>Forecasting & investing <span className="mono mu2">8</span> <span className="chip" style={{height: "18px"}}>Planned</span></li></ul></div>
<div className="kpi"><div className="row"><span className="chip pri">Generative</span><span className="sp"></span><span className="mono b">2</span></div>
<ul className="sm" style={{margin: "10px 0 0", paddingLeft: "16px"}}><li>Scenario & simulation <span className="mono mu2">2</span></li></ul>
<p className="xs mu2" style={{marginTop: "8px"}}>Plus conditional revenue paths and synthetic ledgers as model tasks (MDL-0015).</p></div>
<div className="kpi"><div className="row"><span className="chip ok">Grounded narrative</span><span className="sp"></span><span className="mono b">5</span></div>
<ul className="sm" style={{margin: "10px 0 0", paddingLeft: "16px"}}><li>Reports, memos & copilot <span className="mono mu2">5</span></li></ul>
<p className="xs mu2" style={{marginTop: "8px"}}>Narrative provider not configured — outputs are labelled simulated.</p></div>
</div>
<p className="xs mu2" style={{marginTop: "10px"}}>A credit <b>repayment schedule</b> (deterministic) and a credit <b>default prediction</b> (predictive) are different templates even when they share data.</p>
</section>

<div className="row" style={{justifyContent: "space-between"}}>
<div className="row"><label className="srch" style={{maxWidth: "320px"}}><Icon name="search" size={13} /><input disabled title="Prototype input — not connected" type="search" placeholder="Search name, ID, owner, task" aria-label="Search models" /></label>
<select disabled title="Prototype filter — not connected" className="btn s" aria-label="Class"><option>All classes</option></select><select disabled title="Prototype filter — not connected" className="btn s" aria-label="Lifecycle"><option>All lifecycle</option></select><select disabled title="Prototype filter — not connected" className="btn s" aria-label="Review"><option>All review states</option></select></div>
<select disabled title="Prototype filter — not connected" className="btn s" aria-label="Sort"><option>Sort: last activity</option></select>
</div>

<div className="tw"><table className="tbl">
<thead><tr><th>Model</th><th>Class / task</th><th>Current version</th><th>Lifecycle</th><th>Review</th><th>Runtime</th><th>Latest evaluation</th><th>Next action</th></tr></thead>
<tbody>
<tr className="sel"><td><Link href="/models/builder" className="b">Atlas cash-flow & runway</Link><div className="xs mono mu2">MDL-0007 · Ana Ribeiro</div></td><td><span className="chip inf">Deterministic</span><div className="xs mu">Cash flow / runway</div></td><td className="mono">v1.3 <span className="mu2">· v1.4 draft</span></td><td><span className="chip inf">Validated</span></td><td><span className="chip wa">In review · REV-0061</span></td><td><span className="chip sim">Simulated engine</span></td><td className="sm">Reconciliation 6/6 passed<div className="xs mu2">RUN-2291 · Dec 1, 2026</div></td><td><Link className="btn s" href="/reviews">Open review</Link></td></tr>
<tr><td><b>Atlas DCF valuation</b><div className="xs mono mu2">MDL-0009 · Priya Nair</div></td><td><span className="chip inf">Deterministic</span><div className="xs mu">Valuation / DCF</div></td><td className="mono">v0.2</td><td><span className="chip">Draft</span></td><td><span className="chip">Not requested</span></td><td><span className="chip">Template planned</span></td><td className="mono mu">—<div className="xs mu2" style={{fontFamily: "Inter"}}>No run yet</div></td><td><span className="btn s"  aria-disabled="true" title="Prototype only — this interaction is not connected">Enter WACC inputs</span></td></tr>
<tr><td><b>SME loan amortisation</b><div className="xs mono mu2">MDL-0010 · Ana Ribeiro</div></td><td><span className="chip inf">Deterministic</span><div className="xs mu">Lending schedule</div></td><td className="mono">v1.0</td><td><span className="chip ok">Approved · research</span></td><td><span className="chip ok">Approved</span></td><td><span className="chip sim">Simulated engine</span></td><td className="sm">Schedule ties to principal<div className="xs mu2">RUN-2240 · Nov 21, 2026</div></td><td><span className="btn s"  aria-disabled="true" title="Prototype only — this interaction is not connected">Use in project</span></td></tr>
<tr><td><Link href="/evaluation" className="b">SME 12-month default classifier</Link><div className="xs mono mu2">MDL-0012 · Kenji Mori</div></td><td><span className="chip or">Predictive</span><div className="xs mu">Binary classification</div></td><td className="mono">v0.5</td><td><span className="chip pri">Deployed · paper</span></td><td><span className="chip ok">Approved w/ conditions</span></td><td><span className="chip wa">Degraded · INC-0012</span></td><td className="sm">AUC <span className="mono">0.781</span> (0.769–0.793)<div className="xs mu2">EVAL-0440 · out-of-time</div></td><td><Link className="btn s" href="/deployments">Investigate</Link></td></tr>
<tr><td><Link href="/scenarios" className="b">Conditional revenue path generator</Link><div className="xs mono mu2">MDL-0015 · Priya Nair</div></td><td><span className="chip pri">Generative</span><div className="xs mu">Conditional time series</div></td><td className="mono">v0.2</td><td><span className="chip inf">Validated</span></td><td><span className="chip">Not requested</span></td><td><span className="chip sim">Simulated</span></td><td className="sm">90% band coverage <span className="mono">86.4%</span><div className="xs mu2">EVAL-0452 · 500 backcasts</div></td><td><Link className="btn s" href="/scenarios">Compare scenarios</Link></td></tr>
<tr><td><b>Runway narrative explainer</b><div className="xs mono mu2">MDL-0018 · Ana Ribeiro</div></td><td><span className="chip ok">Narrative</span><div className="xs mu">Cited explanation</div></td><td className="mono">v0.1</td><td><span className="chip">Draft</span></td><td><span className="chip">Not requested</span></td><td><span className="chip ol">Provider not configured</span></td><td className="mono mu">—</td><td><span className="btn s"  aria-disabled="true" title="Prototype only — this interaction is not connected">Configure provider</span></td></tr>
</tbody></table></div>

<div className="split">
<section className="card wide" aria-labelledby="h-lin">
<div className="ch"><h3 id="h-lin">Lineage · MDL-0007</h3><span className="sm"  aria-disabled="true" title="Prototype only — this interaction is not connected">Compare v1.2 ↔ v1.3</span></div>
<div className="row" style={{gap: "6px", alignItems: "stretch"}}>
<div className="gnode in"><div className="xs mu">Template</div><div className="v">cash-flow/runway@2</div></div><span className="arrow">→</span>
<div className="gnode in"><div className="xs mu">Assumptions</div><div className="v">ASM-0007 v4</div></div><span className="arrow">→</span>
<div className="gnode"><div className="xs mu">Model version</div><div className="v">v1.3 · sha256:9f2c…e1</div></div><span className="arrow">→</span>
<div className="gnode"><div className="xs mu">Runs</div><div className="v">RUN-2291 · 2292</div></div><span className="arrow">→</span>
<div className="gnode out"><div className="xs mu">Explanation · review</div><div className="v">EXP-0031 · REV-0061</div></div>
</div>
<p className="xs mu2" style={{marginTop: "10px"}}>Runs and releases are immutable snapshots. Editing the v1.4 draft never rewrites RUN-2291 evidence.</p>
</section>
<section className="card nar" aria-labelledby="h-v">
<div className="ch"><h3 id="h-v">v1.2 → v1.3 diff</h3></div>
<dl className="kvs sm"><dt>Formula</dt><dd>D-04 working capital: days-based → % of revenue</dd><dt>Assumptions</dt><dd>A-03 growth 5.0% → 6.0% (sourced: board plan Nov 2026)</dd><dt>Effect</dt><dd>Dec 2028 cash <span className="mono">+$412,880</span></dd></dl>
</section>
</div>

<section aria-labelledby="h-rs" className="col" style={{gap: "12px"}}>
<h3 id="h-rs" style={{fontSize: "16px"}}>Registry states</h3>
<div className="g4">
<div className="st"><span className="chip">Empty registry</span><h4>No models in this project</h4><p>Pick a template family to start. Nothing is pre-filled.</p><Link className="btn s p" href="/models/builder">Choose template</Link></div>
<div className="st err"><span className="chip bad">Incompatible schema</span><h4>DS-0111 v2 can&apos;t feed MDL-0012</h4><p>Missing column <span className="mono">loan_status_12m</span>; <span className="mono">amount</span> is EUR, model expects USD.</p><span className="btn s"  aria-disabled="true" title="Prototype only — this interaction is not connected">Map columns</span></div>
<div className="st"><span className="chip ol">Unsupported runtime</span><h4>LBO template isn&apos;t runnable yet</h4><p>Spec exists (M&A family); engine support is planned.</p><span className="btn s"  aria-disabled="true" title="Prototype only — this interaction is not connected">Notify me</span></div>
<div className="st err"><span className="chip bad">Save failed</span><h4>Draft v1.4 not saved</h4><p>Backend unavailable. Your edits stay in this session only.</p><span className="btn s"  aria-disabled="true" title="Prototype only — this interaction is not connected"><Icon name="retry" size={12} />Retry</span></div>
<div className="st"><span className="chip ol">Archived</span><h4>MDL-0004 withdrawn Oct 2, 2026</h4><p>Read-only. Past runs and reviews stay linked.</p></div>
<div className="st warn"><span className="chip wa">Session reset</span><h4>Demo session was reset</h4><p>Fixtures reloaded. Changes made before 08:00 are gone — no durable storage yet.</p></div>
<div className="st err"><span className="chip bad">No permission</span><h4>Can&apos;t create models in SME Credit Pilot</h4><span className="btn s"  aria-disabled="true" title="Prototype only — this interaction is not connected">Request builder access</span></div>
</div>
</section>

    </Shell>
  );
}
