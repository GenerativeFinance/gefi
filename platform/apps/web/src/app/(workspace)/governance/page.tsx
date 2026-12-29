import { GovernanceCaseWorkspace } from "@/components/m8/governance-case-workspace";
import Link from "next/link";
import { governanceEntry } from "@/lib/m8/governance-entry";
import { StatePanel } from "@/components/m8/state-panel";
import { FinancialJourney } from "@/components/m8/financial-journey";
export const metadata = {"title": "Governance \u2014 GeFi"};
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";
import { G06Screen } from "@/components/m8/g06-screen";
import { G06_SCREENS, selectState } from "@/lib/m8/g06-regulator";

// Design source: M8 canvas · D13-Governance
export default async function GovernancePage({searchParams}: {searchParams: Promise<Record<string,string|string[]|undefined>>}) {
 const query = await searchParams;
 const entry = governanceEntry(query);
 const g06State = selectState(G06_SCREENS.entry, query.state).key;
  return (
    <Shell project={entry.kind === "case" ? "SME Credit Pilot" : "All demo projects"} active="cases" crumbs={["Northwind Analytics", "Governance", entry.kind === "case" ? "GOV-0019" : "Selected result"]} role="Risk reviewer" axes={[{icon:"db",label:"Data",value:entry.kind === "case" ? "Simulated case" : "Selected result context"},{icon:"cpu",label:"Compute",value:entry.kind === "case" ? "Page-local simulation" : "No service execution"},{icon:"shield",label:"Verification",value:"No governance assurance inferred"},{icon:"flag",label:"Environment",value:entry.kind === "case" ? "Research-only example" : "Explicit result scope required"}]}>
<div className="ph">
<div><h1>Governance</h1><p>Inspect the intended use, result and next independent actor. Sample governance cases are separate from selected cash runs; reviewer perspectives do not grant service authorization.</p></div>
<div className="acts"><a className="btn" href="#std">Standards & policies</a><a className="btn" href="/reviews/record">Open submitted review</a><Link className="btn" href="/workspace/model-uses" prefetch={false}>Check models in use</Link><Link className="btn" href="/governance/controls" prefetch={false}>Open a project&apos;s control register</Link><Link className="btn" href="/governance/vendor-cases">Inspect vendor case triage</Link><Link className="btn" href="/governance/audits">Open the audit queue</Link></div>
</div>
<section className="card col" id="g06-review" aria-labelledby="g06-review-h"><h2 id="g06-review-h">Your review role and where to go next</h2><G06Screen key={g06State} screenKey="entry" initialState={g06State} embedded /></section>
{entry.kind === "case" ? <><GovernanceCaseWorkspace /><details className="card col"><summary>Inspect the separate cash-flow worked example</summary><FinancialJourney view="governance" /></details></> : entry.kind === "financial" ? <><section className="card col"><h2>No governance case linked to the selected financial result</h2><p>{entry.run.startsWith("LOCAL-RUN-") ? "The selected run" : entry.run} · {entry.model ?? "model identity shown in the selected snapshot below"}. The GOV-0019 dataset case concerns a different sample model and was not opened for this result.</p><Link className="btn" href="/governance">Open the separate GOV-0019 sample case</Link></section><FinancialJourney view="governance" runId={entry.run} compareId={entry.compare} source={entry.source} modelId={entry.model} /></> : <StatePanel title="Selected governance context unavailable" tone="warning" action={{href:"/reviews/record",label:"Read an authorized submitted review"}}>{entry.reason}</StatePanel>}
<details className="card col"><summary>Original static governance reference examples · no live decision</summary><nav className="otabs" aria-label="Governance sections"><span className="on"  aria-current="page" aria-disabled="true" title="Prototype only — this interaction is not connected">Queue 4</span><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Model audits</span><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Dataset audits</span><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Cases 1</span><a href="#std">Standards</a><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Correspondence</span></nav>

<div className="tw" role="region" tabIndex={0} aria-label="Original sample governance queue"><table className="tbl"><caption>Original static queue · no current authorization or live case status</caption>
<thead><tr><th>Item</th><th>Workflow</th><th>Outcome</th><th>Severity</th><th>Evidence</th><th>Blocks</th><th>Assignee · due</th></tr></thead>
<tbody>
<tr className="sel"><td><b>GOV-0019</b> · DS-0115 consent evidence<div className="xs mu2">Dataset audit · Meridian Lending</div></td><td><span className="chip wa">In review</span></td><td><span className="chip">Pending</span></td><td><span className="chip or">High</span></td><td className="sm">3 / 4</td><td className="sm">MDL-0012 release beyond paper</td><td className="sm">Leila Haddad<div className="xs mu2">Dec 4, 2026</div></td></tr>
<tr><td><b>REV-0058</b> · MDL-0012 v0.5<div className="xs mu2">Model audit</div></td><td><span className="chip wa">Round 2</span></td><td><span className="chip ok">Approved w/ conditions (round 2 draft)</span></td><td><span className="chip bad">Critical (resolved)</span></td><td className="sm">11 / 12</td><td className="sm">—</td><td className="sm">Tomás Weber<div className="xs mu2">Dec 2, 2026</div></td></tr>
<tr><td><b>REV-0061</b> · MDL-0007 v1.3<div className="xs mu2">Model audit</div></td><td><span className="chip">Assigned</span></td><td><span className="chip">Pending</span></td><td><span className="chip">—</span></td><td className="sm">9 / 9</td><td className="sm">Board report RPT-0013 sharing</td><td className="sm">Tomás Weber<div className="xs mu2">Dec 3, 2026</div></td></tr>
<tr><td><b>ISS-0021</b> · listing claim F-3<div className="xs mu2">Issue</div></td><td><span className="chip">Open</span></td><td><span className="chip">—</span></td><td><span className="chip wa">Medium</span></td><td className="sm">—</td><td className="sm">LST-0031 publishing</td><td className="sm">Kenji Mori<div className="xs mu2 bad-t">Overdue · Nov 30</div></td></tr>
</tbody></table></div>

<section className="card" aria-labelledby="h-case">
<div className="ch"><h3 id="h-case">GOV-0019 · Consent evidence for DS-0115</h3><div className="row"><span className="tag">POL-DATA-04 v2</span><span className="chip">Internal policy · draft example</span></div></div>
<ol className="steps" aria-label="Case progress" style={{listStyle: "none", margin: "0 0 14px", padding: "0"}}><li className="stp done"><b>1</b>Evidence missing found · Nov 27</li><li className="stp done"><b>2</b>Release blocked · Nov 28</li><li className="stp done"><b>3</b>Custodian supplied evidence · Nov 30</li><li className="stp on" aria-current="step"><b>4</b>Reviewer decision</li><li className="stp"><b>5</b>Release view updates</li></ol>
<div className="split">
<div className="wide">
<dl className="kvs sm"><dt>Subject</dt><dd><span className="tag">DS-0115 v1</span> used in <span className="tag">FR-118 r1–4</span> → <span className="tag">MDL-0012 v0.5</span></dd><dt>Intended use</dt><dd>SME default research and paper scoring</dd><dt>Jurisdiction · entity</dt><dd>Meridian Lending (demo), EU borrower data</dd><dt>Policy requirement</dt><dd>Documented lawful basis and consent scope covering model training (POL-DATA-04 §3.2)</dd><dt>Reviewer authority</dt><dd>Leila Haddad — data governance lead (demo role)</dd><dt>Conflicts</dt><dd>None declared</dd></dl>
<span className="sec" style={{display: "block", marginTop: "14px"}}>Evidence checklist</span>
<div className="ev"><Icon name="check" size={14} /><span className="sm">Data-sharing agreement AGR-MER-02, signed Mar 2026</span><span className="tag">doc v2</span></div>
<div className="ev"><Icon name="check" size={14} /><span className="sm">Borrower notice template v4 mentions analytics</span><span className="tag">doc v4</span></div>
<div className="ev"><Icon name="check" size={14} /><span className="sm">Consent record sample (50 borrowers), supplied Nov 30</span><span className="tag">EVD-0090</span></div>
<div className="ev"><Icon name="warn" size={14} /><span className="sm">Scope gap: notice covers “internal analytics”, not third-party model training</span><span className="chip wa">Finding G-1</span></div>
<div className="call inf" style={{marginTop: "10px"}}><Icon name="spark" size={14} /><span className="xs"><b>AI-assisted note (simulated):</b> notice v4 §2 wording may not cover federated training — see EVD-0090 p.3. Suggestion only; not a legal verdict.</span></div>
</div>
<div className="nar">
<div className="card" style={{background: "#0B0E1A"}}>
<span className="sec">Scoped decision</span>
<div className="col sm" style={{marginTop: "8px"}}><label className="row"><input disabled title="Prototype input — not connected" type="radio" name="d" /> Approve</label><label className="row"><input disabled title="Prototype input — not connected" type="radio" name="d" defaultChecked /> Approve with conditions</label><label className="row"><input disabled title="Prototype input — not connected" type="radio" name="d" /> Request changes</label><label className="row"><input disabled title="Prototype input — not connected" type="radio" name="d" /> Reject</label></div>
<label className="col xs" style={{marginTop: "8px"}}>Conditions<textarea disabled className="resize-none" title="Prototype input — not connected" rows={3} style={{padding: "8px", borderRadius: "8px", border: "1px solid #353D60", background: "#0B0E1A"}} defaultValue="DS-0115 may be used for research only. Excluded from paper scoring until notice v5 is issued." /></label>
<label className="col xs" style={{marginTop: "8px"}}>Expires<input disabled title="Prototype input — not connected" defaultValue="Mar 31, 2027" style={{height: "36px", padding: "0 10px", borderRadius: "8px", border: "1px solid #353D60", background: "#0B0E1A"}} /></label>
<button disabled title="Prototype only — this action is not connected" className="btn p" type="button" style={{width: "100%", marginTop: "10px"}}>Record decision (demo record)</button>
<p className="xs mu2" style={{marginTop: "6px"}}>These original static controls do not call the authorization or persistence services.</p>
</div>
<div className="card"><span className="sec">Release view after decision</span><div className="ev"><span className="sm">MDL-0012 v0.5 · paper</span><span className="sp"></span><span className="chip ok">Eligible · DS-0115 excluded</span></div><div className="ev"><span className="sm">MDL-0012 v0.5 · research</span><span className="sp"></span><span className="chip ok">Eligible</span></div></div>
</div>
</div>
</section>

<div className="split">
<section className="card wide" id="std" aria-labelledby="h-std">
<div className="ch"><h3 id="h-std">Standards & policy catalogue</h3><span className="chip">Content not legally validated · draft examples</span></div>
<div className="tw" role="region" tabIndex={0} aria-label="Draft standards and policy catalogue" style={{border: "0"}}><table className="tbl sm"><caption>Original draft references · applicability and source mapping are unvalidated</caption><thead><tr><th>Record</th><th>Type</th><th>Version · effective</th><th>Applies to</th><th>Required evidence</th><th>Status</th></tr></thead><tbody>
<tr><td><b>POL-DATA-04</b> Training-data lawful basis</td><td><span className="chip pri">Internal policy</span></td><td className="mono">v2 · Sep 1, 2026</td><td>All datasets used for training</td><td>Agreement, notice, consent sample</td><td><span className="chip ok">Active</span></td></tr>
<tr><td><b>EU GDPR</b> Reg. (EU) 2016/679, Art. 6</td><td><span className="chip inf">External regulation</span></td><td className="mono">2016 · May 25, 2018</td><td>EU personal data · applicability under review</td><td>Lawful-basis record</td><td><span className="chip wa">Mapping draft</span></td></tr>
<tr><td><b>AGR-FED-03</b> Federation agreement</td><td><span className="chip">Contractual</span></td><td className="mono">v2 · Nov 1, 2026</td><td>FED-03 participants</td><td>Signed copies (demo)</td><td><span className="chip ok">Active</span></td></tr>
<tr><td><b>POL-MODEL-02</b> Model release gates</td><td><span className="chip pri">Internal policy</span></td><td className="mono">v1 · superseded by v2 draft</td><td>All deployments</td><td>Evaluation, review decision</td><td><span className="chip">Superseded</span></td></tr>
</tbody></table></div>
<p className="xs mu2" style={{marginTop: "6px"}}>No certification or “compliant” badge is shown unless a certification record with issuer and scope exists. None does. No guidance record is connected either; its source, version and applicability are unavailable.</p>
<dl className="kvs sm"><dt>Source references</dt><dd>POL-DATA-04 §3.2; Regulation (EU) 2016/679 Art. 6; AGR-FED-03 v2; POL-MODEL-02 v1. These are the original draft illustration&apos;s identifiers. Source documents and external URLs are not connected.</dd><dt>Catalogue owners</dt><dd>Not recorded in the original illustration. A policy or data custodian must supply ownership and validated applicability before actual use.</dd><dt>Supersession</dt><dd>The original policy row mentions a v2 draft; that is not evidence that an operative policy was replaced. The active sample case above carries its own simulated policy version.</dd></dl>
</section>
<section className="nar" aria-labelledby="h-gs">
<h3 id="h-gs" style={{fontSize: "15px"}}>Case states</h3>
<div className="st err"><span className="chip bad">Missing evidence</span><h4>Consent record not supplied</h4><span className="btn s"  aria-disabled="true" title="Prototype only — this interaction is not connected">Request from custodian</span></div>
<div className="st warn"><span className="chip wa">Stale evidence</span><h4>Artifact changed after review</h4><p>Decision applies to v0.5 only.</p></div>
<div className="st"><span className="chip">Pending assignment</span><h4>No eligible reviewer</h4></div>
<div className="st err"><span className="chip bad">Conflicting artifacts</span><h4>Two notice versions both marked current</h4></div>
<div className="st"><span className="chip">Reopened</span><h4>GOV-0011 reopened</h4><p>New data version v4 arrived.</p></div>
<div className="st warn"><span className="chip wa">Decision expiring</span><h4>Expires Mar 31, 2027</h4></div>
<div className="st err"><span className="chip bad">Wrong organization</span><h4>Case belongs to Harbor CU</h4><span className="btn s"  aria-disabled="true" title="Prototype only — this interaction is not connected">Switch organization</span></div>
</section>
</div>

</details>
    </Shell>
  );
}
