import { ModuleWorkbench } from "@/components/m8/module-workbench";
export const metadata = {"title": "Atlas Runway Plan \u2014 GeFi"};
import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";

// Design source: M8 canvas · D15-Collab
export default function CollaborationPage() {
  return (
    <Shell project="Atlas Runway Plan" active="collab" crumbs={["Northwind Analytics", "Projects", "Atlas Runway Plan", "Members"]}>
<div className="ph"><div><h1>Source-linked collaboration drafts</h1><p>Inspect fixture objects and prepare unsubmitted local drafts. Real service actions remain unavailable.</p></div></div>
<ModuleWorkbench key="collaboration" view="collaboration"/>
<details className="card col"><summary>Original static M8 reference example · no live service action</summary><div className="ph">
<div><div className="row"><span className="tag">PRJ-014</span><span className="chip">Session-only changes</span></div><h2 style={{marginTop: "8px"}}>Atlas Runway Plan</h2><p>24-month cash and runway plan for board review, with a downside case. Owner Ana Ribeiro · Northwind Analytics (demo)</p></div>
<div className="acts"><button disabled title="Prototype only — this action is not connected" className="btn p" type="button"><Icon name="plus" size={14} />Invite member</button></div>
</div>
<nav className="otabs" aria-label="Project sections"><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Overview</span><span className="on"  aria-current="page" aria-disabled="true" title="Prototype only — this interaction is not connected">Members 4</span><a href="#disc">Discussions 3</a><a href="#res">Resources 6</a><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Tasks 2</span><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Activity</span></nav>

<div className="split">
<section className="card wide" aria-labelledby="h-mem">
<div className="ch"><h3 id="h-mem">Members & effective permissions</h3><span className="xs mu2">Team members collaborate; federation participants are listed under FED-03, not here</span></div>
<div className="tw" role="region" tabIndex={0} aria-labelledby="h-mem" style={{border: "0"}}><table className="tbl sm"><thead><tr><th>Member</th><th>Role</th><th>Can</th><th>Scope</th><th>Status</th></tr></thead><tbody>
<tr><td><span className="row"><span className="av">AR</span><b>Ana Ribeiro</b></span></td><td>Owner · builder</td><td className="mu">Edit models & assumptions, run, request review, invite</td><td>PRJ-014</td><td><span className="chip ok">Active</span></td></tr>
<tr><td><span className="row"><span className="av">PN</span><b>Priya Nair</b></span></td><td>Analyst</td><td className="mu">Edit assumptions, run, comment</td><td>PRJ-014</td><td><span className="chip ok">Active</span></td></tr>
<tr><td><span className="row"><span className="av">TW</span><b>Tomás Weber</b></span></td><td>Reviewer</td><td className="mu">Read frozen packets, record review decisions</td><td>MDL-0007 releases</td><td><span className="chip ok">Active</span></td></tr>
<tr><td><span className="row"><span className="av">JL</span><b>Jonas Lindqvist</b></span></td><td>Board observer</td><td className="mu">Read RPT-0013 when shared</td><td>Reports only</td><td><span className="chip wa">Invited · expires Dec 8</span></td></tr>
</tbody></table></div>
<p className="xs mu2" style={{marginTop: "6px"}}>Visual permissions only — access enforcement needs the auth backend.</p>
</section>

<aside className="card nar" aria-labelledby="h-inv">
<div className="ch"><h3 id="h-inv">Review invitation</h3></div>
<dl className="kvs xs"><dt>Invitee</dt><dd>jonas.lindqvist@example.com</dd><dt>Project</dt><dd>Atlas Runway Plan (PRJ-014)</dd><dt>Role</dt><dd>Board observer</dd><dt>Will see</dt><dd>Reports shared with him; no models, data or runs</dd><dt>Expires</dt><dd>Dec 8, 2026 (7 days)</dd></dl>
<button disabled title="Prototype only — this action is not connected" className="btn p" type="button" style={{width: "100%", marginTop: "12px"}}>Create invitation (simulated)</button>
<p className="xs mu2" style={{marginTop: "6px"}}>No email is sent. Copy the invitation link from the receipt.</p>
<div className="row" style={{marginTop: "10px"}}><span className="chip wa">Pending</span><span className="chip ok">Accepted</span><span className="chip">Declined</span><span className="chip bad">Expired</span><span className="chip ol">Revoked</span></div>
</aside>
</div>

<div className="split">
<section className="card wide" id="disc" aria-labelledby="h-d">
<div className="ch"><h3 id="h-d">Discussion on <span className="tag">MDL-0007 v1.3</span> · node D-04</h3><span className="chip pri">Linked to frozen version</span></div>
<div className="tl sm">
<div><span className="av" style={{width: "26px", height: "26px"}}>PN</span><div><b>Priya Nair</b> <span className="xs mu2">Dec 1, 09:20</span><p>Working capital (D-04) is % of revenue in v1.3. Our receivables actually lag ~45 days — runway may be too optimistic in the downside. @Ana Ribeiro</p></div></div>
<div><span className="av" style={{width: "26px", height: "26px"}}>AR</span><div><b>Ana Ribeiro</b> <span className="xs mu2">Dec 1, 09:31</span><p>Agree. Let&apos;s track it as a remediation for v1.4 and re-run both scenarios.</p></div></div>
</div>
<div className="card" style={{background: "#0B0E1A", marginTop: "12px"}}><div className="row"><span className="chip ok"><Icon name="check" size={11} />Task created</span><b className="sm">TSK-0042 · Model receivables lag in D-04</b><span className="sp"></span><span className="xs mu2">Owner Priya Nair · due Dec 5</span></div><p className="xs mu" style={{marginTop: "6px"}}>Linked: MDL-0007 v1.3 → v1.4-draft · REV-0061 (reviewer notified in-app)</p></div>
<p className="xs mu2" style={{marginTop: "8px"}}>Comments are editable. The task creation and links are audit events and can&apos;t be edited.</p>
</section>

<section className="card nar" id="res" aria-labelledby="h-r">
<div className="ch"><h3 id="h-r">Resources</h3></div>
<div className="ev"><span className="chip">Repo</span><span className="sm">gefi-models@a41c9e2</span><span className="sp"></span><span className="xs"  aria-disabled="true" title="Prototype only — this interaction is not connected">Open in GitHub</span></div>
<div className="ev"><span className="chip">Document</span><span className="sm">Board plan Nov 2026 v2</span><span className="sp"></span><span className="xs mu2">Team only</span></div>
<div className="ev"><span className="chip pri">Model</span><span className="sm">MDL-0007 v1.3</span><span className="sp"></span><span className="xs mu2">Run, review</span></div>
<div className="ev"><span className="chip inf">Dataset</span><span className="sm">DS-0102 v3</span><span className="sp"></span><span className="xs mu2">Compute-only · no download</span></div>
<div className="ev"><span className="chip">Report</span><span className="sm">RPT-0013</span><span className="sp"></span><span className="xs mu2">Private</span></div>
<div className="ev"><span className="chip">Compute</span><span className="sm">Simulated runtime</span><span className="sp"></span><span className="xs mu2">$0 · demo</span></div>
<p className="xs mu2" style={{marginTop: "6px"}}>Sharing a file never grants data-licence rights.</p>
</section>
</div>

<section aria-labelledby="h-cs" className="col" style={{gap: "12px"}}>
<h3 id="h-cs" style={{fontSize: "16px"}}>Collaboration states</h3>
<div className="g4">
<div className="st"><span className="chip">Empty project</span><h4>No models or data yet</h4><Link className="btn s p" href="/models">Choose a template</Link></div>
<div className="st"><span className="chip">No members</span><h4>Only you are here</h4><span className="btn s"  aria-disabled="true" title="Prototype only — this interaction is not connected">Invite a reviewer</span></div>
<div className="st err"><span className="chip bad">Invitation failed</span><h4>Address already a member of another org</h4></div>
<div className="st err"><span className="chip bad">Removed access</span><h4>You were removed from SME Credit Pilot</h4><p>Your comments stay in its history.</p></div>
<div className="st err"><span className="chip bad">Inaccessible artifact</span><h4>RUN-2188 is in a project you can&apos;t open</h4></div>
<div className="st"><span className="chip ol">Superseded</span><h4>Discussing v1.2 — v1.3 is current</h4><span className="btn s"  aria-disabled="true" title="Prototype only — this interaction is not connected">Open v1.3</span></div>
<div className="st warn"><span className="chip wa">Offline</span><h4>Message not delivered</h4><p>Will retry when you reconnect. <span  aria-disabled="true" title="Prototype only — this interaction is not connected">Retry now</span></p></div>
<div className="st err"><span className="chip bad">Upload failed</span><h4>board-plan.pdf (18 MB) exceeds 10 MB</h4></div>
</div>
</section>

</details>
    </Shell>
  );
}
