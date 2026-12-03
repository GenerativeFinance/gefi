import { ModuleWorkbench } from "@/components/m8/module-workbench";
export const metadata = {"title": "SME default classifier \u00b7 paper scoring \u2014 GeFi"};
import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";

// Design source: M8 canvas · D10-Deploy
export default function DeploymentPage() {
  return (
    <Shell project="SME Credit Pilot" active="deploy" crumbs={["SME Credit Pilot", "Operations", "DEP-009"]} role="Model builder" axes={[{"icon": "db", "label": "Data", "value": "Connected (demo) · 1 stale"}, {"icon": "cpu", "label": "Compute", "value": "Simulated service"}, {"icon": "shield", "label": "Verification", "value": "Not required"}, {"icon": "flag", "label": "Environment", "value": "Paper"}]}>
<div className="ph"><div><h1>Deployment capability preview</h1><p>Inspect fixture objects and prepare unsubmitted local drafts. Real service actions remain unavailable.</p></div></div>
<p><Link className="btn" href="/deployments/jobs">Open job history preview</Link></p>
<ModuleWorkbench key="deployments" view="deployments"/>
<details className="card col"><summary>Original static M8 reference example · no live service action</summary><div className="ph">
<div><div className="row"><span className="tag">DEP-009</span><span className="chip pri">Deployed</span><span className="chip ok">Approved w/ conditions · REV-0058</span><span className="chip wa"><Icon name="warn" size={11} />Degraded</span><span className="chip">Proof: not required by policy</span><span className="chip inf">Paper</span></div>
<h2 style={{marginTop: "8px"}}>SME default classifier · paper scoring</h2><p>MDL-0012 v0.5 · sha256:7d1a…3c · region eu-central (simulated) · 2 consumers · budget $200 / month (demo)</p></div>
<div className="acts"><span className="btn"  aria-disabled="true" title="Prototype only — this interaction is not connected">Roll back…</span><a className="btn d" href="#pause">Pause…</a></div>
</div>
<div className="call sim"><Icon name="info" size={14} /><span className="sm"><b>Demo deployment — no live service.</b> Traffic, latency and receipts below are simulated telemetry. No endpoint exists.</span></div>

<ol className="steps" aria-label="Walkthrough" style={{listStyle: "none", margin: "0", padding: "0"}}><li className="stp done"><b>1</b>Paper release approved · Nov 30</li><li className="stp done"><b>2</b>Rolled out 100% · Nov 30</li><li className="stp done"><b>3</b>Freshness degraded · 07:48</li><li className="stp on" aria-current="step"><b>4</b>Investigate INC-0012</li><li className="stp"><b>5</b>Reviewed pause</li></ol>

<section className="card" aria-labelledby="h-slo">
<div className="ch"><h3 id="h-slo">Health · last 24 h · paper · simulated telemetry</h3><div className="seg" role="group" aria-label="Interval"><span  aria-disabled="true" title="Prototype only — this interaction is not connected">1 h</span><span className="on"  aria-disabled="true" title="Prototype only — this interaction is not connected">24 h</span><span  aria-disabled="true" title="Prototype only — this interaction is not connected">7 d</span></div></div>
<div className="g5">
<div className="kpi" style={{borderColor: "rgba(248,113,113,.5)"}}><div className="kl">Input freshness · DS-0108</div><div className="kv bad-t">52 h</div><div className="ks">SLO ≤ 24 h · breached 28 h</div></div>
<div className="kpi"><div className="kl">Scoring requests</div><div className="kv">3,412</div><div className="ks">2 consumers · simulated</div></div>
<div className="kpi"><div className="kl">Latency p50 / p95</div><div className="kv">38 / 112 ms</div><div className="ks">SLO p95 ≤ 250 ms</div></div>
<div className="kpi"><div className="kl">Error rate</div><div className="kv">0.21%</div><div className="ks">7 of 3,412 · SLO ≤ 1%</div></div>
<div className="kpi"><div className="kl">Input drift (PSI)</div><div className="kv">0.08</div><div className="ks">vs EVAL-0440 test · alert ≥ 0.20</div></div>
</div>
<div className="g3" style={{marginTop: "12px"}}>
<div className="kpi"><div className="kl">Delayed-label performance</div><div className="kv">—</div><div className="ks">Outcomes mature after 12 months · first read Dec 2027</div></div>
<div className="kpi"><div className="kl">Availability</div><div className="kv">99.4%</div><div className="ks">simulated service · not a model-quality score</div></div>
<div className="kpi"><div className="kl">Cost, month to date</div><div className="kv">$41.20</div><div className="ks">demo estimate of $200 budget</div></div>
</div>
</section>

<div className="split">
<section className="card wide" aria-labelledby="h-inc">
<div className="ch"><h3 id="h-inc">INC-0012 · stale input data</h3><div className="row"><span className="chip or">High</span><span className="chip wa">Investigating</span><span className="xs mu2">Owner Kenji Mori</span></div></div>
<div className="tl sm">
<div><span className="d bad"></span><div><b>07:48</b> Freshness SLO breached — DS-0108 last version Nov 29, 03:50</div></div>
<div><span className="d wa"></span><div><b>08:05</b> Connector CN-07 credential expired (Fjord Savings Bank)</div></div>
<div><span className="d"></span><div><b>08:20</b> 1,104 scores since breach used DS-0108 features older than 24 h</div></div>
<div><span className="d pri"></span><div><b>09:10</b> Fjord notified via simulated message (not sent)</div></div>
</div>
<div className="call" style={{marginTop: "12px"}}><Icon name="info" size={14} /><span className="sm"><b>Likely cause:</b> expired token on CN-07. Scores keep running on stale features. <Link href="/data">Open connection</Link></span></div>
</section>

<section className="card nar" id="pause" aria-labelledby="h-pa">
<div className="ch"><h3 id="h-pa">Review: pause DEP-009</h3></div>
<dl className="kvs xs"><dt>Stops</dt><dd>New paper scores for 2 consumers</dd><dt>Consumers</dt><dd>PRJ-011 credit-limit simulation · PRJ-011 loan-pricing notebook</dd><dt>Not affected</dt><dd>Open paper orders and positions — they are not closed</dd><dt>Licences</dt><dd>No marketplace entitlement attached</dd><dt>Resume</dt><dd>After DS-0108 freshness ≤ 24 h</dd></dl>
<label className="col xs" style={{marginTop: "10px"}}>Reason *<textarea disabled className="resize-none" title="Prototype input — not connected" rows={2} style={{padding: "8px", borderRadius: "8px", border: "1px solid #353D60", background: "#0B0E1A"}} defaultValue="INC-0012: inputs older than SLO." /></label>
<button disabled title="Prototype only — this action is not connected" className="btn d" type="button" style={{width: "100%", marginTop: "10px"}}>Pause (simulated receipt)</button>
<div className="st err" style={{marginTop: "10px"}}><span className="chip bad">Rollback blocked</span><p>v0.4 was rejected in REV-0058 (leakage). No eligible rollback target.</p></div>
</section>
</div>

<section className="card" aria-labelledby="h-rel">
<div className="ch"><h3 id="h-rel">Release gate · MDL-0012 v0.5 → paper</h3></div>
<div className="g4 sm">
<div className="ev"><Icon name="check" size={14} />Evaluation EVAL-0440 bound to digest</div>
<div className="ev"><Icon name="check" size={14} />Review: approved for research & paper</div>
<div className="ev"><Icon name="warn" size={14} />Condition: DS-0115 excluded (GOV-0019)</div>
<div className="ev"><Icon name="dash" size={14} />Proof check: not required, not supported</div>
<div className="ev"><Icon name="check" size={14} />Data licences valid (earliest ends Dec 31, 2026)</div>
<div className="ev"><Icon name="check" size={14} />Schema v5 matches inputs</div>
<div className="ev"><Icon name="info" size={14} />Credentials held by runtime, never shown</div>
<div className="ev"><Icon name="x" size={14} />Live environment: unavailable</div>
</div>
</section>

<section aria-labelledby="h-ds" className="col" style={{gap: "12px"}}>
<h3 id="h-ds" style={{fontSize: "16px"}}>Deployment states</h3>
<div className="g4">
<div className="st"><span className="chip">Not configured</span><h4>No runtime set up</h4><p>Choose research or paper runtime.</p></div>
<div className="st"><span className="chip ol">Planned runtime</span><h4>GPU batch runtime</h4><p>Not available yet.</p></div>
<div className="st err"><span className="chip bad">Missing release gate</span><h4>No approved review for v0.6</h4><Link className="btn s" href="/reviews">Request review</Link></div>
<div className="st warn"><span className="chip wa">Licence expiring</span><h4>LIC-D-0108 ends Dec 31, 2026</h4><p>Paper scoring pauses then unless renewed.</p></div>
<div className="st"><span className="chip inf">Rolling out</span><div className="bar"><i style={{width: "50%"}}></i></div><p>Queued → 50% of consumers</p></div>
<div className="st warn"><span className="chip wa">Stale telemetry</span><h4>No metrics for 18 min</h4><p>Values shown are from 10:22.</p></div>
<div className="st err"><span className="chip bad">Rollback failed</span><h4>Target v0.3 schema incompatible</h4></div>
<div className="st"><span className="chip ol">Retired</span><h4>DEP-004 retired Oct 2, 2026</h4><p>Read-only history.</p></div>
</div>
</section>

</details>
    </Shell>
  );
}
