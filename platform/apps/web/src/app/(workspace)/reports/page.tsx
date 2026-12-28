import Link from "next/link";
import { FinancialJourney } from "@/components/m8/financial-journey";
import { ReportContinuity } from "@/components/m8/report-continuity";
import { ReportReopen } from "@/components/m8/report-reopen";
import { ReportBuilder } from "@/components/m8/report-builder";
export const metadata = {"title": "Reports \u2014 GeFi"};
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";
import { G08Screen } from "@/components/m8/g08-screen";
import { g08Screen } from "@/lib/m8/g08-fixture";

// Design source: M8 canvas · D14-Reports
export default async function ReportsPage({searchParams}: {searchParams: Promise<Record<string,string|string[]|undefined>>}) {
  const params=await searchParams;
  const value=(key:string)=>typeof params[key] === "string" ? params[key] as string : undefined;
  return (
    <Shell project="Atlas Runway Plan" active="reports" crumbs={["Northwind Analytics", "Reports"]} role="Analyst">
<div className="ph">
<div><h1>Reports</h1><p>Every report states its sources, versions, period and audience before any chart is chosen. Delivery and scheduling are previews until a messaging service exists.</p></div>
<div className="acts"><Link className="btn p" style={{ minHeight: 44 }} href="#report-builder">Build a report</Link><Link className="btn" style={{ minHeight: 44 }} href="/reports/saved">Saved reports · demo data</Link><Link className="btn" style={{ minHeight: 44 }} href="/reports/cash-receipt">Inspect a local cash receipt</Link></div>
</div>

{value("run") === undefined && <ReportContinuity />}
<FinancialJourney view="reports" runId={value("run")} compareId={value("compare")} modelId={value("model")} source={value("source")} />
<p><Link className="btn" href="/reports/institutional">Open board, committee and risk reports</Link></p>
<p><Link className="btn" href="/reports/documents">Read source-bound documents</Link></p>
<p><Link className="btn" href="/reports/scenario-narratives">Inspect retained scenario narratives</Link></p>
<div id="report-reopen"><ReportReopen /></div>
<ReportBuilder runId={value("run")} compareId={value("compare")} />
{/* G08-S02: save, read-back and provider-adoption states of the builder above. The fields stay in ReportBuilder. */}
<G08Screen screenKey="builder" screen={g08Screen("builder")} initialState={value("build")} embedded={{ title: "Save a report version · states", id: "build-states" }} showForm={false} />
<G08Screen screenKey="reports" screen={g08Screen("reports")} initialState={value("state")} embedded={{ title: "Reports page · states", id: "reports-board" }} />
<p><Link href="/reports/disclosure-lineage">Inspect disclosure revision and delivery evidence · public synthetic reference</Link></p>
<p><Link href="/reports/trade-document-evidence">Inspect trade document discrepancies · public synthetic reference</Link></p>
<p><Link href="/models/fund-performance-engine">Inspect fund reconciliation checks · public synthetic reference, no fund report</Link></p>
<details className="card col"><summary>Original static M8 reference example · not the selected run</summary><p className="sm mu">Reference fixtures and design states only. Values below do not change with the selected local run above.</p>
<div className="tw" role="region" tabIndex={0} aria-label="Original static reference reports"><table className="tbl">
<thead><tr><th>Report</th><th>Template</th><th>Sources · versions</th><th>Period</th><th>State</th><th>Visibility</th><th>Next action</th></tr></thead>
<tbody>
<tr className="sel"><td><b>RPT-0012</b> MDL-0012 evidence summary<div className="xs mu2">Kenji Mori · Dec 1, 2026 09:40</div></td><td className="sm">Review evidence</td><td className="sm"><span className="tag">MDL-0012 v0.5</span> <span className="tag">EVAL-0440</span> <span className="tag">REV-0058</span></td><td className="sm">Jan–Jun 2025 test</td><td><span className="chip ok">Ready · preview</span></td><td className="sm">Named recipients (2)</td><td><a className="btn s" href="#prev">Open preview</a></td></tr>
<tr><td><b>RPT-0014</b> PF-01 scenario note<div className="xs mu2">Priya Nair · Dec 1, 2026 10:05</div></td><td className="sm">Portfolio research</td><td className="sm"><span className="tag">PF-01 @ Nov 30</span> <span className="tag">RB-0012</span></td><td className="sm">Jun 2 – Nov 30, 2026</td><td><span className="chip bad">Failed · missing source</span></td><td className="sm">Private</td><td><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Fix sources</span></td></tr>
<tr><td><b>RPT-0011</b> Atlas runway — board pack<div className="xs mu2">Ana Ribeiro · Nov 27, 2026</div></td><td className="sm">Scenario comparison</td><td className="sm"><span className="tag">ASM-0007 v3</span> <span className="tag">RUN-2270/71</span></td><td className="sm">Jan 2027 – Dec 2028</td><td><span className="chip wa">Stale · superseded inputs</span></td><td className="sm">Workspace</td><td><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Regenerate on v4</span></td></tr>
<tr><td><b>RPT-0013</b> Atlas runway — board pack v2<div className="xs mu2">Ana Ribeiro · Dec 1, 2026</div></td><td className="sm">Scenario comparison</td><td className="sm"><span className="tag">ASM-0007 v4</span> <span className="tag">RUN-2291/92</span> <span className="tag">EXP-0031</span></td><td className="sm">Jan 2027 – Dec 2028</td><td><span className="chip inf">Generating · simulated</span></td><td className="sm">Private until REV-0061</td><td><span className="xs mu2">Not downloadable yet</span></td></tr>
</tbody></table></div>

<div className="split">
<section className="card wide" id="prev" aria-labelledby="h-prev">
<div className="ch"><h3 id="h-prev">Export preview · RPT-0012</h3><div className="row"><span className="chip sim">Preview only — no file generated</span><button className="btn s" type="button" disabled>Download PDF</button></div></div>
<div style={{background: "#F1F3FC", color: "#111528", borderRadius: "10px", padding: "28px 32px", fontSize: "13px", lineHeight: "1.55"}}>
<div style={{display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", fontSize: "11px", color: "#4A5170"}}><span>GeFi · Northwind Analytics (demo) · INTERNAL</span><span>RPT-0012 · v1 · generated Dec 1, 2026 09:40 CET</span></div>
<h2 style={{fontSize: "20px", margin: "14px 0 4px"}}>SME 12-month default classifier — evidence summary</h2>
<p style={{color: "#4A5170", margin: "0 0 14px"}}>Model MDL-0012 v0.5 (sha256:7d1a…3c) · demo data · simulated compute</p>
<h3 style={{fontSize: "14px", margin: "0 0 6px"}}>Result</h3>
<p style={{margin: "0 0 10px"}}>On an out-of-time test set (Jan–Jun 2025, n = 12,480), the model reached AUC 0.781 (95% CI 0.769–0.793) against 0.742 for a logistic baseline <span style={{fontFamily: "'JetBrains Mono'", fontSize: "11px", background: "#E1E4F2", padding: "0 4px", borderRadius: "4px"}}>EVAL-0440</span>.</p>
<h3 style={{fontSize: "14px", margin: "0 0 6px"}}>Review status</h3>
<p style={{margin: "0 0 10px"}}>Round 2 of review is in progress; critical leakage finding F-1 was resolved in v0.5. Consent evidence for one dataset is under case GOV-0019 <span style={{fontFamily: "'JetBrains Mono'", fontSize: "11px", background: "#E1E4F2", padding: "0 4px", borderRadius: "4px"}}>REV-0058</span>.</p>
<h3 style={{fontSize: "14px", margin: "0 0 6px"}}>Limitations</h3>
<p style={{margin: "0"}}>Not evaluated for fairness. No cryptographic proof exists. Delayed-label performance unavailable until Dec 2027.</p>
<div style={{borderTop: "1px solid #C9CDE0", marginTop: "16px", paddingTop: "8px", fontSize: "10.5px", color: "#4A5170"}}>Sources: MDL-0012 v0.5, EVAL-0440, REV-0058 (round 2, open). Redacted: borrower-level data (none included). Synthetic or generated content: none.</div>
</div>
</section>

<aside className="nar">
<section className="card" aria-labelledby="h-b">
<div className="ch"><h3 id="h-b">Builder · RPT-0012</h3></div>
<dl className="kvs xs"><dt>Purpose</dt><dd>Brief the credit committee on model readiness</dd><dt>Audience</dt><dd>Named: Tomás Weber, Leila Haddad</dd><dt>Sources</dt><dd>3 objects, pinned versions</dd><dt>Narrative</dt><dd>3 claims, 3 linked sources</dd></dl>
<fieldset style={{border: "0", padding: "0", margin: "12px 0 0"}} className="col sm"><legend className="xs mu" style={{marginBottom: "4px"}}>Visibility</legend>
<label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="radio" name="v" /> Private</label><label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="radio" name="v" defaultChecked /> Named recipients</label><label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="radio" name="v" /> Workspace (all members of PRJ-011)</label><label className="row mu"><input type="radio" name="v" disabled /> Public — not supported</label></fieldset>
<div className="call" style={{marginTop: "10px"}}><Icon name="clock" size={14} /><span className="xs">Schedule “first Monday, 09:00 Europe/Zurich” saved as a draft. Delivery is planned — no emails will be sent.</span></div>
</section>
<section className="card" aria-labelledby="h-var">
<div className="ch"><h3 id="h-var">Risk view · PF-01</h3><span className="chip sim">Demo</span></div>
<div className="kpi" style={{background: "#0B0E1A"}}><div className="kl">1-day VaR, 95%, historical (250 days)</div><div className="kv">$1,742</div><div className="ks">USD · PF-01 @ Nov 30, 2026 · holdings only</div></div>
<p className="xs mu2" style={{marginTop: "8px"}}>Not summed with component or 10-day 99% figures — different horizons and confidence levels aren&apos;t additive.</p>
</section>
</aside>
</div>

<section aria-labelledby="h-rs" className="col" style={{gap: "12px"}}>
<h3 id="h-rs" style={{fontSize: "16px"}}>Report states</h3>
<div className="g4">
<div className="st err"><span className="chip bad">Missing source</span><h4>RPT-0014: RB-0012 not found</h4><p>Rebalance proposal was discarded with the demo session reset. Pick another source or remove the section.</p></div>
<div className="st warn"><span className="chip wa">Stale</span><h4>RPT-0011 uses ASM-0007 v3</h4><p>v4 changed A-03. Old figures stay readable, marked superseded.</p></div>
<div className="st"><span className="chip">Queued</span><h4>Waiting for RUN-2292</h4><p>Pending reports can&apos;t be downloaded.</p></div>
<div className="st warn"><span className="chip wa">Partial</span><h4>2 of 3 sections generated</h4><p>Narrative provider not configured.</p></div>
<div className="st"><span className="chip ol">Superseded</span><h4>RPT-0011 → RPT-0013</h4></div>
<div className="st err"><span className="chip bad">No permission</span><h4>Report shared with named recipients only</h4></div>
<div className="st warn"><span className="chip wa">Access expired</span><h4>Your access ended Nov 30</h4></div>
<div className="st"><span className="chip">Filter mismatch</span><h4>“Last 7 days” doesn&apos;t apply to Evaluation (test period fixed)</h4><p>Exceptions are labelled on the chart.</p></div>
</div>
</section>

</details>
    </Shell>
  );
}
