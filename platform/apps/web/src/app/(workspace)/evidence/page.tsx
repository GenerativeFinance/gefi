import { StatementInspector } from "@/components/m8/statement-inspector";
import { PublicStatementSchema } from "@gefi/schemas";
import golden from "../../../../../../contracts/v1/golden.json";
import { DataWorkbench } from "@/components/m8/data-workbench";
export const metadata = {"title": "Evidence & privacy \u2014 GeFi"};
import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { runReturnContext } from "@/lib/m8/evidence-return";
import { AssuranceLevelsView } from "@/components/m8/assurance-levels-view";

/** G01-S11: the evidence pages under this address, with the sentence each page leads with. */
const EVIDENCE_PAGES = [
  { name: "Proof capability", href: "/evidence/proof-profile", shows: "The recorded proof capability and what it covers", openedFrom: "\u201cOpen recorded proof capability\u201d on this page" },
  { name: "Experiment evidence inspection", href: "/evidence/experiment", shows: "Experiment receipts for a named evaluation", openedFrom: "\u201cInspect experiment evidence\u201d on this page" },
  { name: "Paper execution evidence", href: "/evidence/execution", shows: "Parent order, fills, open remainder, time horizon and frozen policy in one retained record", openedFrom: "\u201cInspect retained paper execution quantities\u201d on Experiment evidence" },
  { name: "Selected operation evidence", href: "/evidence/operation", shows: "Evidence for the selected example, without an inferred financial result", openedFrom: "Its address or a shared link" },
] as const;

/** Demo project labels by fixture id, the same map the Shell context bar uses. */
const RUN_PROJECT_LABELS: Record<string, "Atlas Runway Plan" | "SME Credit Pilot" | "Synthetic Ledger Study"> = {
  "PRJ-014": "Atlas Runway Plan",
  "PRJ-011": "SME Credit Pilot",
  "PRJ-016": "Synthetic Ledger Study",
};

// Design source: M8 canvas · D08-Evidence
export default async function EvidencePage({searchParams}: {searchParams: Promise<Record<string,string|string[]|undefined>>}) {
 const params=await searchParams;const selected=typeof params.dataset === "string" ? params.dataset : undefined;
 // Opened from a selected run: the address keeps project, model version and run so the person can return to it.
 // With a run context the context bar keeps the run's project: a known fixture id maps to its label,
 // any other id shows "All demo projects" so the bar never names a different project than the run.
 const fromRun=runReturnContext(params);
 const project=fromRun?(RUN_PROJECT_LABELS[fromRun.projectId]??"All demo projects"):"SME Credit Pilot";
  return (
    <Shell project={project} active="evidence" crumbs={[project, "Governance", "Evidence & privacy"]} role="Risk reviewer">
<div className="ph"><div><h1>Scoped evidence inspection</h1><p>Inspect exact version metadata and capability boundaries. This workspace is a labelled local demo.</p></div></div>
{fromRun && <section className="col" aria-label="Selected run" style={{gap: "8px"}}>
<p><Link className="btn p wrap" style={{minHeight: "44px"}} href={fromRun.href}>Back to the selected run</Link></p>
<p className="sm" style={{overflowWrap: "anywhere"}}>Opened from run <span className="mono">{fromRun.runId}</span> · model version <span className="mono">{fromRun.versionId}</span> · project <span className="mono">{fromRun.projectId}</span>. Returning checks project access again.</p>
</section>}
<DataWorkbench key={selected??"default"} view="evidence" selected={selected}/>
<p><Link className="btn" href="/evidence/proof-profile">Open recorded proof capability</Link></p>
<p><Link className="btn" href="/evidence/experiment">Inspect experiment evidence</Link></p>
<div className="col" style={{gap: "8px"}}>
<h2 id="h-evp">Evidence pages</h2>
<div className="tw" role="region" tabIndex={0} aria-label="Evidence pages"><table className="tbl">
<thead><tr><th scope="col">Evidence page</th><th scope="col">Address</th><th scope="col">What it shows</th><th scope="col">Opened from</th></tr></thead>
<tbody>{EVIDENCE_PAGES.map(item => <tr key={item.href}><td><Link href={item.href}>{item.name}</Link></td><td><span className="mono">{item.href}</span></td><td className="sm">{item.shows}</td><td className="sm">{item.openedFrom}</td></tr>)}</tbody>
</table></div>
</div>
<AssuranceLevelsView/>
<StatementInspector sample={PublicStatementSchema.parse(golden.statements[0].statement)} expected={golden.statements[0].sha256} />
<details className="card col"><summary>Original static M8 reference example · no live service observation</summary><div className="ph">
<div><h2>Evidence & privacy</h2><p>What has actually been checked, for which exact artifacts — and what hasn&apos;t. Selected: <span className="tag">MDL-0012 v0.5</span> <span className="tag">FR-118</span> <span className="tag">DEP-009</span></p></div>
<div className="acts"><select disabled aria-describedby="prototype-unavailable-note" title="Prototype filter — not connected" className="btn" aria-label="Select object"><option>MDL-0012 v0.5 · SME default classifier</option></select></div>
</div>

<section className="card" aria-labelledby="h-sum">
<div className="ch"><h3 id="h-sum">In one line</h3></div>
<p style={{fontSize: "16px"}}>This model&apos;s <b>training ran simulated across 3–4 data holders</b> without moving raw ledgers, its <b>accuracy was evaluated</b> on a named holdout, and <b>no cryptographic proof exists</b> for any of it.</p>
</section>

<section className="card" aria-labelledby="h-mx">
<div className="ch"><h3 id="h-mx">Capability matrix · this model, run and runtime</h3><span className="xs mu2">Each mechanism is independent — one does not imply another</span></div>
<div className="tw" role="region" tabIndex={0} aria-labelledby="h-mx" style={{border: "0"}}><table className="tbl">
<thead><tr><th>Mechanism</th><th>Status here</th><th>Plain meaning</th><th>Evidence</th></tr></thead>
<tbody>
<tr><td><b>Federated participation</b></td><td><span className="chip sim">Simulated</span></td><td className="sm mu">Each lender trains on its own data; only model updates are combined. Here it&apos;s a demo simulation, not a deployed federation.</td><td><Link className="tag" href="/federations">FR-118</Link></td></tr>
<tr><td><b>Raw-data location</b></td><td><span className="chip inf">Stays with custodian</span></td><td className="sm mu">Connectors expose schema and summaries only. Applies to DS-0102, 0108, 0111.</td><td><span className="tag">CN-04 policy</span></td></tr>
<tr><td><b>Transport / storage encryption</b></td><td><span className="chip">Unknown</span></td><td className="sm mu">Not documented for the demo connectors. We don&apos;t claim it.</td><td className="mono mu">—</td></tr>
<tr><td><b>Secure aggregation</b></td><td><span className="chip">Not integrated</span></td><td className="sm mu">Would hide individual updates from the coordinator. Planned (Flower / Bonawitz).</td><td className="mono mu">—</td></tr>
<tr><td><b>Differential privacy</b></td><td><span className="chip">Not configured</span></td><td className="sm mu">Would bound what the model reveals about any one borrower. No ε reported.</td><td className="mono mu">—</td></tr>
<tr><td><b>Zero-knowledge computation proof</b></td><td><span className="chip">Not integrated</span></td><td className="sm mu">Would prove a named computation ran on committed inputs. Not available in GeFi runs.</td><td className="mono mu">—</td></tr>
<tr><td><b>Statistical evaluation</b></td><td><span className="chip ok">Completed</span></td><td className="sm mu">Out-of-time AUC on a named split. Says nothing about privacy or proof.</td><td><Link className="tag" href="/evaluation">EVAL-0440</Link></td></tr>
</tbody></table></div>
</section>

<div className="split">
<section className="card wide" aria-labelledby="h-insp">
<div className="ch"><h3 id="h-insp">Evidence record · EVR-0217</h3><div className="row"><span className="chip sim">Simulated pass</span><span className="xs mu2">demo fixture</span></div></div>
<dl className="kvs sm"><dt>Statement</dt><dd>“Aggregate for FR-118 round 7 was computed from updates of participants P-01, P-02, P-03 under config C-12.”</dd><dt>Artifacts</dt><dd><span className="tag">MDL-0012 v0.5 · sha256:7d1a…3c</span> <span className="tag">C-12</span> <span className="tag">FR-118 r7</span></dd><dt>Data refs</dt><dd>DS-0102 v3 · DS-0108 v5 · DS-0111 v2 (commitments: not supported)</dd><dt>Checker</dt><dd>UI simulation · no verifier version</dd><dt>Time</dt><dd className="mono">Dec 1, 2026 10:40 CET</dd></dl>
<div className="g2" style={{marginTop: "14px"}}>
<div className="card" style={{background: "#0B0E1A"}}><span className="sec">Would establish (if real)</span><p className="sm" style={{marginTop: "6px"}}>Which updates were combined, under which configuration.</p></div>
<div className="card" style={{background: "#0B0E1A"}}><span className="sec">Does not establish</span><p className="sm" style={{marginTop: "6px"}}>Profitability · statistical accuracy · fairness · legal compliance · confidentiality of any borrower.</p></div>
</div>
<div className="row" style={{marginTop: "12px"}}><button className="btn s" type="button" disabled>Download evidence JSON</button><span className="xs mu2">No real artifact exists. <span  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">View illustrative structure</span></span></div>
</section>

<section className="card nar" aria-labelledby="h-fz">
<div className="ch"><h3 id="h-fz">FZKML-EX-01</h3><span className="chip inf">Standalone example</span></div>
<p className="sm"><b>Not integrated with this GeFi run.</b> A small fixed-scope proof exists separately in engineering.</p>
<dl className="kvs xs" style={{marginTop: "10px"}}><dt>Statement</dt><dd>Relation fzknum-1.0.0, a research candidate: one fixed SGD step over three public client values</dd><dt>Model / inputs</dt><dd>Fixed example only</dd><dt>Covers</dt><dd>That example, nothing else</dd><dt>Does not cover</dt><dd>MDL-0012, cash-flow, runway, three-statement, DCF, lending or project-finance graphs, or any arbitrary model</dd></dl>
</section>
</div>

<div className="split">
<section className="card wide" aria-labelledby="h-cmp">
<div className="ch"><h3 id="h-cmp">Why evidence doesn&apos;t carry forward</h3><span className="mono xs mu">C-11 → C-12</span></div>
<div className="tw" role="region" tabIndex={0} aria-labelledby="h-cmp" style={{border: "0"}}><table className="tbl sm"><thead><tr><th>Item</th><th>v0.4 · C-11</th><th>v0.5 · C-12</th><th>Effect</th></tr></thead><tbody>
<tr><td>Model digest</td><td className="mono">sha256:52e0…a9</td><td className="mono">sha256:7d1a…3c</td><td><span className="chip wa">Old evidence stale</span></td></tr>
<tr><td>Feature set</td><td>incl. dpd_at_close</td><td>dpd_max_prior_6m</td><td><span className="chip wa">Re-evaluate</span></td></tr>
<tr><td>Participants</td><td>4</td><td>3 (rounds 5–7)</td><td><span className="chip wa">Statement changes</span></td></tr>
</tbody></table></div>
<p className="xs mu2" style={{marginTop: "8px"}}>Evidence binds to exact digests. A new version starts with no evidence until checks re-run.</p>
</section>
<section className="card nar" aria-labelledby="h-priv">
<div className="ch"><h3 id="h-priv">Privacy detail · DS-0102</h3></div>
<dl className="kvs xs"><dt>Data stays</dt><dd>Harbor CU, Zurich region</dd><dt>Leaves</dt><dd>Schema, counts, quality summary, model updates during approved runs</dd><dt>Recipients</dt><dd>FED-03 coordinator (Northwind)</dd><dt>Purpose</dt><dd>Credit-risk research & training</dd><dt>Retention</dt><dd>Updates: deleted after run + 30 days (policy, not yet enforced)</dd><dt>On revocation</dt><dd>Excluded from new rounds; trained versions keep a lineage flag</dd></dl>
</section>
</div>

<section aria-labelledby="h-vs" className="col" style={{gap: "12px"}}>
<h3 id="h-vs" style={{fontSize: "16px"}}>Verification states</h3>
<div className="g5">
<div className="st"><span className="chip">Not requested</span><p>No check asked for.</p></div>
<div className="st"><span className="chip">Unsupported</span><p>No proof system for this model class.</p></div>
<div className="st"><span className="chip">Not integrated</span><p>Possible in future; not wired into GeFi.</p></div>
<div className="st"><span className="chip wa">Pending</span><p>Waiting on verifier.</p></div>
<div className="st err"><span className="chip bad">Missing artifact</span><p>Proof file not found.</p></div>
<div className="st err"><span className="chip bad">Malformed</span><p>Can&apos;t parse proof.</p></div>
<div className="st err"><span className="chip bad">Mismatch</span><p>Digest differs from v0.5.</p></div>
<div className="st err"><span className="chip bad">Failed</span><p>Verifier rejected the proof.</p></div>
<div className="st warn"><span className="chip wa">Stale / revoked</span><p>Data grant revoked since.</p></div>
<div className="st"><span className="chip wa">Verified state unavailable</span><p>Only with a real result for a named statement.</p></div>
</div>
</section>

</details>
    </Shell>
  );
}
