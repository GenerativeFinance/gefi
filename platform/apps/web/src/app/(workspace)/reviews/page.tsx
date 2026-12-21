import { FinancialJourney } from "@/components/m8/financial-journey";
import { DeveloperViewLinks } from "@/components/m8/developer-view-links";
export const metadata = {"title": "Financial review packet \u2014 GeFi"};
import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";

// Design source: M8 canvas · D04-Review
export default async function ReviewPage({searchParams}: {searchParams: Promise<Record<string,string|string[]|undefined>>}) {
  const params=await searchParams;
  const value=(key:string)=>typeof params[key] === "string" ? params[key] as string : undefined;
  return (
    <Shell project="Atlas Runway Plan" active="review" crumbs={["Atlas Runway Plan", "Reviews", "Decision draft"]} role="Risk reviewer">
<div className="ph"><div><h1>Financial review packet</h1><p>Inspect the exact selected MDL-0007 v1.3 run and prepare an unsubmitted decision draft. No reviewer identity or approval is recorded.</p></div></div>
<FinancialJourney view="reviews" runId={value("run")} compareId={value("compare")} modelId={value("model")} source={value("source")} />
{/* Other review records sit after the packet so a phone reaches the outcome and open decision first (#98). */}
<nav className="card col" aria-label="Other review records">
<p><Link className="btn" href="/reports/cash-receipt">Inspect a local cash receipt</Link></p>
<p><Link className="btn" href="/reviews/record">Read a submitted review</Link></p>
<p><Link className="btn" href="/reviews/cash">Review and export an authorized cash result</Link></p>
</nav>
<details className="card col"><summary>M8 review prototype · separate fixture</summary><p className="sm mu">All people, findings, test labels and decisions in this example are prototype fixtures. They apply only to this example.</p>
<div className="ph">
<div><div className="row"><span className="chip or">Predictive</span><span className="tag">REV-0058</span><span className="chip wa">In review · round 2</span></div>
<h2 style={{marginTop: "8px"}}>Review · SME 12-month default classifier</h2><p>Packet for <span className="tag">MDL-0012 v0.5</span> (was v0.4). Author Kenji Mori · reviewer Tomás Weber · approver Leila Haddad (data) + Tomás Weber (risk).</p></div>
<div className="acts"><Link className="btn" href="/evidence">Evidence inspector</Link><a className="btn" href="#decision">Inspect sample decision form</a></div>
</div>
<div className="call sim"><Icon name="info" size={14} /><span className="sm"><b>AI-assisted review is simulated.</b> No review provider is configured, so findings marked “AI suggestion” are sample fixtures. They are not evidence and cannot approve anything.</span></div>

<div className="split">
<aside className="nar" style={{flexBasis: "260px"}} aria-labelledby="h-pk">
<section className="card" aria-labelledby="h-pk">
<div className="ch"><h3 id="h-pk">Packet contents</h3><span className="mono xs mu">11 / 12</span></div>
<div className="col sm">
<span className="row"><Icon name="check" size={13} />Purpose & intended use</span><span className="row"><Icon name="check" size={13} />Input / output schema</span><span className="row"><Icon name="check" size={13} />Code ref <span className="mono xs mu2">gefi-ml@a41c9e2</span></span><span className="row"><Icon name="check" size={13} />Config · seed 7</span><span className="row"><Icon name="check" size={13} />Datasets DS-0102 v3, 0108 v5, 0111 v2</span><span className="row"><Icon name="check" size={13} />Lineage & rights</span><span className="row"><Icon name="check" size={13} />EVAL-0440 results</span><span className="row"><Icon name="check" size={13} />Limitations</span><span className="row"><Icon name="check" size={13} />Privacy / proof compatibility</span><span className="row"><Icon name="check" size={13} />Deployment constraints</span><span className="row"><Icon name="check" size={13} />Prior review round 1</span>
<span className="row bad-t"><Icon name="x" size={13} />DS-0115 consent record — missing</span>
</div>
<p className="xs mu2" style={{marginTop: "10px"}}>Uploaded text and code comments are review content, not instructions to the assistant.</p>
</section>
</aside>

<div className="wide">
<section className="card" aria-labelledby="h-fd">
<div className="ch"><h3 id="h-fd">Findings</h3><div className="seg" role="group" aria-label="Filter findings"><span className="on"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">All 5</span><span  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Open 3</span><span  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Resolved 2</span></div></div>
<div className="tw" role="region" tabIndex={0} aria-labelledby="h-fd" style={{border: "0"}}><table className="tbl">
<thead><tr><th>#</th><th>Finding</th><th>Source</th><th>Severity</th><th>Ref</th><th>Owner · status</th></tr></thead>
<tbody>
<tr><td className="mono">F-1</td><td><b>Target leakage</b><div className="sm mu">Feature <span className="mono">dpd_at_close</span> is recorded after the outcome window.</div></td><td><span className="chip pri"><Icon name="spark" size={11} />AI suggestion</span><div className="xs mu2" style={{marginTop: "4px"}}>Sample test reference T-14</div></td><td><span className="chip bad">Critical</span></td><td><span className="tag">features.py:88</span></td><td className="sm">Kenji Mori<div><span className="chip ok">Resolved in v0.5</span></div></td></tr>
<tr><td className="mono">F-2</td><td><b>Consent evidence missing for DS-0115</b><div className="sm mu">Meridian Lending ledger used in round 1–4 training.</div></td><td><span className="chip inf">Deterministic check</span></td><td><span className="chip or">High</span></td><td><span className="tag">GOV-0019</span></td><td className="sm">Leila Haddad<div><span className="chip wa">Open · blocks release</span></div></td></tr>
<tr><td className="mono">F-3</td><td><b>Unsupported claim in listing draft</b><div className="sm mu">“Outperforms bank scorecards” — no comparison run exists.</div></td><td><span className="chip">Human comment</span></td><td><span className="chip wa">Medium</span></td><td><span className="tag">LST-0031</span></td><td className="sm">Kenji Mori<div><span className="chip wa">Open</span></div></td></tr>
<tr><td className="mono">F-4</td><td><b>Out-of-time AUC 0.781 on Jan–Jun 2025</b><div className="sm mu">95% CI 0.769–0.793, n = 12,480, baseline logistic 0.742.</div></td><td><span className="chip ok">Test result</span></td><td><span className="chip">Info</span></td><td><span className="tag">EVAL-0440</span></td><td className="sm">—<div><span className="chip ok">Accepted</span></div></td></tr>
<tr><td className="mono">F-5</td><td><b>No ZK proof for this model</b><div className="sm mu">Integrated proofs aren&apos;t available; FZKML-EX-01 doesn&apos;t cover this model.</div></td><td><span className="chip inf">Deterministic check</span></td><td><span className="chip">Info</span></td><td><span className="tag">Capability matrix</span></td><td className="sm">—<div><span className="chip">Not applicable</span></div></td></tr>
</tbody></table></div>
</section>

<section className="card" aria-labelledby="h-diff">
<div className="ch"><h3 id="h-diff">Evidence difference · v0.4 → v0.5</h3><span className="mono xs mu">features.py</span></div>
<pre className="mono xs" style={{margin: "0", padding: "12px", borderRadius: "8px", background: "#0B0E1A", border: "1px solid #262C45", overflowX: "auto", lineHeight: "1.7"}}><span className="mu2">86</span>  FEATURES = [
<span className="mu2">87</span>      &quot;utilisation_6m&quot;, &quot;tenor_months&quot;, &quot;sector_code&quot;,
<span className="bad-t">88 −    &quot;dpd_at_close&quot;,</span>
<span className="ok-t">88 +    &quot;dpd_max_prior_6m&quot;,   # observed before origination cut-off</span></pre>
<div className="g3" style={{marginTop: "12px"}}>
<div className="kpi"><div className="kl">Holdout AUC</div><div className="kv">0.781</div><div className="ks">v0.4: 0.912 (inflated by F-1)</div></div>
<div className="kpi"><div className="kl">Brier score</div><div className="kv">0.091</div><div className="ks">v0.4: 0.044</div></div>
<div className="kpi"><div className="kl">Leakage test T-14</div><div className="kv ok-t" style={{fontSize: "16px"}}>Passed</div><div className="ks">v0.4: failed</div></div>
</div>
</section>

<section className="card" aria-labelledby="h-th">
<div className="ch"><h3 id="h-th">Discussion</h3><span className="xs mu2">Editable thread · decisions are logged separately</span></div>
<div className="tl sm">
<div><span className="av" style={{width: "26px", height: "26px"}}>TW</span><div><b>Tomás Weber</b> <span className="xs mu2">Nov 28, 14:10</span><p>Sample comment on T-14 and F-1. Please drop the feature and re-run EVAL on the same split.</p></div></div>
<div><span className="av" style={{width: "26px", height: "26px"}}>KM</span><div><b>Kenji Mori</b> <span className="xs mu2">Nov 29, 10:02</span><p>Done in v0.5, EVAL-0440 attached. AUC dropped as expected.</p></div></div>
<div><span className="av" style={{width: "26px", height: "26px"}}>LH</span><div><b>Leila Haddad</b> <span className="xs mu2">Nov 30, 16:45</span><p>I disagree with releasing before DS-0115 consent is resolved — see GOV-0019.</p></div></div>
</div>
<label className="col sm" style={{marginTop: "10px"}}>Reply<textarea disabled aria-describedby="prototype-unavailable-note" className="resize-none" title="Prototype input — not connected" rows={2} style={{padding: "10px", borderRadius: "8px", border: "1px solid #353D60", background: "#0B0E1A"}} placeholder="Reference a finding with F-#" /></label>
</section>
</div>

<aside className="nar" id="decision" aria-labelledby="h-dec">
<section className="card" aria-labelledby="h-dec">
<div className="ch"><h3 id="h-dec">Decision · risk reviewer</h3></div>
<fieldset style={{border: "0", padding: "0", margin: "0"}} className="col sm"><legend className="sm mu" style={{marginBottom: "6px"}}>Outcome</legend>
<label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="radio" name="o" /> Approve</label>
<label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="radio" name="o" /> Approve with conditions</label>
<label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="radio" name="o" /> Request changes</label>
<label className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="radio" name="o" /> Reject</label></fieldset>
<label className="col sm" style={{marginTop: "10px"}}>Scope<select disabled aria-describedby="prototype-unavailable-note" title="Prototype filter — not connected" style={{height: "38px", borderRadius: "8px", border: "1px solid #353D60", background: "#0B0E1A", padding: "0 8px"}}><option>Research & paper use only</option></select></label>
<label className="col sm" style={{marginTop: "10px"}}>Conditions<textarea disabled aria-describedby="prototype-unavailable-note" className="resize-none" title="Prototype input — not connected" rows={3} style={{padding: "10px", borderRadius: "8px", border: "1px solid #353D60", background: "#0B0E1A"}} defaultValue="Exclude DS-0115 until GOV-0019 closes. Remove claim F-3 before listing." /></label>
<div className="call wa" style={{marginTop: "10px"}}><Icon name="warn" size={14} /><span className="xs">Sample F-2 illustrates a release blocker. No approval was recorded in this prototype.</span></div>
<button disabled aria-describedby="prototype-unavailable-note" title="Prototype only — this action is not connected" className="btn p" type="button" style={{width: "100%", marginTop: "12px"}}>Recording unavailable in prototype</button>
<p className="xs mu2" style={{marginTop: "8px"}}>The author can&apos;t approve their own model. An AI response can&apos;t record a decision.</p>
</section>
<section className="card" aria-labelledby="h-sum">
<div className="ch"><h3 id="h-sum">Example round 1 decision</h3></div>
<dl className="kvs xs"><dt>Outcome</dt><dd><span className="chip or">Changes requested</span></dd><dt>By</dt><dd>Tomás Weber · Nov 28, 2026</dd><dt>Version</dt><dd className="mono">MDL-0012 v0.4</dd><dt>Reason</dt><dd>F-1 critical leakage</dd></dl>
</section>
</aside>
</div>

<section aria-labelledby="h-rs" className="col" style={{gap: "12px"}}>
<h3 id="h-rs" style={{fontSize: "16px"}}>Review states</h3>
<div className="g4">
<div className="st"><span className="chip ol">Provider not configured</span><h4>AI assistance unavailable</h4><p>Deterministic checks and human review still work.</p></div>
<div className="st"><span className="chip inf">Generating</span><div className="sk" style={{width: "90%"}}></div><div className="sk" style={{width: "70%"}}></div><p>Streaming is shown only if the provider supports it.</p></div>
<div className="st err"><span className="chip bad">Provider failed</span><h4>Review request timed out</h4><p>No findings were added. <span  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Retry</span></p></div>
<div className="st warn"><span className="chip wa">Rate limited</span><h4>Try again after 14:30 CET</h4><p>Your packet is kept.</p></div>
<div className="st warn"><span className="chip wa">Stale review</span><h4>Artifact changed after review</h4><p>v0.5 digest differs from the reviewed v0.4. Findings need re-confirmation.</p></div>
<div className="st err"><span className="chip bad">Unresolved critical</span><h4>Approval blocked</h4><p>A blocking finding requires a recorded resolution before approval.</p></div>
<div className="st"><span className="chip">Reviewer conflict</span><h4>Kenji Mori authored v0.5</h4><p>Assign a different reviewer.</p><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Reassign</span></div>
<div className="st err"><span className="chip bad">No access</span><h4>Packet restricted</h4><p>Only assigned reviewers and the author can view DS-0102 lineage.</p></div>
</div>
</section>

</details>
      <DeveloperViewLinks screens={["approve"]} />
    </Shell>
  );
}
