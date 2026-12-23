import { StatePanel } from "@/components/m8/state-panel";
export const metadata = {"title": "Set up your first project \u2014 GeFi"};
import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";
import { OfflineReferenceNotice } from "@/components/m8/offline-reference-notice";
import { ACCESS_STATES, availabilityNote, type AccessStateRow } from "@/lib/m8/access-states";
import { workspaceProjectHref } from "@/lib/m8/workspace-project-link";

/** A row's action opens the page where the state appears; rows waiting on a service are plain text. */
function RowAction({ row }: { row: AccessStateRow }) {
  const note = availabilityNote(row.availability);
  return <>
    {row.link && <Link className="btn s acs-open" href={row.link.href} aria-label={row.link.label}>Open</Link>}
    {note && <span className="xs mu2">{note}</span>}
  </>;
}

// Design source: M8 canvas · D01-Onboarding
export default function OnboardingPage() {
  return (
    <Shell active="projects" crumbs={["Northwind Analytics", "Projects", "New project"]}>
<h1>Workspace setup</h1>
<p>Every way access can be missing, what it means and what to do next.</p>
<OfflineReferenceNotice />
<StatePanel title="Each access problem has its own message and next step" action={{href:"/workspace/access",label:"Organization entry"}}>Thirteen situations, each with its own message and next step. &ldquo;No organization&rdquo; appears once organization sign-in is available. &ldquo;Invitation expired&rdquo; and &ldquo;Missing profile&rdquo; are shown as &ldquo;No membership&rdquo; until the access service reports them.</StatePanel>
<div className="col" style={{gap: "12px"}}>
<h2 id="h-acs">Access states and their recoveries</h2>
<div className="tw acs-table" role="region" tabIndex={0} aria-label="Access states and their recoveries"><table className="tbl">
<thead><tr><th scope="col">State</th><th scope="col">What the user is told</th><th scope="col">Caused by</th><th scope="col">Appears on</th><th scope="col">Next step</th></tr></thead>
<tbody>{ACCESS_STATES.map(row => <tr key={row.state}>
<th scope="row">{row.state}</th><td>{row.message}</td><td className="sm mu">{row.causedBy}</td><td className="sm">{row.appearsOn}</td>
<td><div className="col" style={{gap: "6px", alignItems: "flex-start"}}><span className="sm">{row.nextStep}</span><RowAction row={row} /></div></td>
</tr>)}</tbody>
</table></div>
<ul className="g4 acs-tiles" aria-label="Access states and their recoveries" style={{listStyle: "none", padding: 0, margin: 0}}>{ACCESS_STATES.map(row => <li key={row.state} className={`st${row.availability === "current" ? "" : " warn"}`}>
<h3 className="sm b">{row.state}</h3><p>{row.message}</p>
<p><span className="mu2">Caused by:</span> {row.causedBy}</p><p><span className="mu2">Appears on:</span> {row.appearsOn}</p><p><span className="mu2">Next step:</span> {row.nextStep}</p>
<RowAction row={row} />
</li>)}</ul>
</div>
<StatePanel tone="warning" title="Persisted project creation unavailable" action={{href:"/home",label:"Open the demo workspace"}}>Creating an organization or project is not available yet. Opening the Atlas demo does not create a real project or grant access.</StatePanel>
<StatePanel tone="warning" title="The service does not say why" action={{href:"/workspace/access",label:"See the no-membership message"}}>For now the access answer cannot tell &ldquo;missing profile&rdquo; or &ldquo;invitation expired&rdquo; from &ldquo;no membership&rdquo;. Until it can, the page shows the no-membership message and does not guess a cause.</StatePanel>
<StatePanel title="After sign-in: back to Atlas Runway Plan — Authorized models" action={{href:workspaceProjectHref("/workspace/models","PRJ-014"),label:"Open authorized models"}}>Once organization sign-in is connected, you are returned after sign-in to the address you asked for, for example project PRJ-014, model version MDL-0007 v1.3, and access is checked again before anything is shown. Organization sign-in is not connected yet, so no sign-in or return has happened here.</StatePanel><details className="card col"><summary>Original static onboarding reference</summary><div className="ph">
<div><h2>Set up your first project</h2><p>About 3 minutes. You can skip personalisation and browse templates or guides at any time.</p></div>
<div className="acts"><Link className="btn" href="/marketplace">Skip — browse marketplace</Link></div>
</div>
<ol className="steps" aria-label="Setup progress" style={{listStyle: "none", padding: "0", margin: "0"}}>
<li className="stp done"><b>1</b>Demo organization</li><li className="stp done"><b>2</b>Your goals</li><li className="stp on" aria-current="step"><b>3</b>Create project</li><li className="stp"><b>4</b>Template or data</li><li className="stp"><b>5</b>Checklist</li>
</ol>

<div className="split">
<section className="card wide" aria-labelledby="h-form">
<div className="ch"><h3 id="h-form">3 · Create project</h3><span className="chip sim">Session-only — not saved after reset</span></div>
<div className="g2">
<label className="col sm">Project name *<input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" defaultValue="Atlas Runway Plan" style={{height: "40px", padding: "0 12px", borderRadius: "8px", border: "1px solid #353D60", background: "#0B0E1A"}} /></label>
<label className="col sm">Organization<select disabled aria-describedby="prototype-unavailable-note" title="Prototype filter — not connected" style={{height: "40px", padding: "0 10px", borderRadius: "8px", border: "1px solid #353D60", background: "#0B0E1A"}}><option>Northwind Analytics (demo)</option></select></label>
</div>
<label className="col sm" style={{marginTop: "12px"}}>Purpose<textarea disabled aria-describedby="prototype-unavailable-note" className="resize-none" title="Prototype input — not connected" rows={2} style={{padding: "10px 12px", borderRadius: "8px", border: "1px solid #353D60", background: "#0B0E1A", resize: "vertical"}} defaultValue="24-month cash and runway plan for board review, with a downside case." /></label>
<fieldset style={{border: "0", padding: "0", margin: "14px 0 0"}}><legend className="sm" style={{marginBottom: "8px"}}>Goals selected in step 2</legend>
<div className="row"><span className="chip pri"><Icon name="check" size={12} />Build a financial model</span><span className="chip pri"><Icon name="check" size={12} />Compare scenarios</span><span className="chip ol">Govern & review</span><span className="chip ol">Provide data</span></div></fieldset>
<div className="call inf" style={{marginTop: "14px"}}><Icon name="info" size={14} /><span>Your demo view is <b>Model builder</b>. It only changes layout emphasis; it does not sign you in or grant permissions.</span></div>
<div className="row" style={{marginTop: "16px", justifyContent: "space-between"}}><span className="btn"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Back</span><Link className="btn p" href="/models">Continue to templates <Icon name="right" size={13} /></Link></div>
</section>

<aside className="card nar" aria-labelledby="h-ck">
<div className="ch"><h3 id="h-ck">After setup: your checklist</h3></div>
<div className="tl sm">
<div><span className="d ok"></span><div>Create project <span className="mono mu2">PRJ-014</span></div></div>
<div><span className="d pri"></span><div><Link href="/models">Choose cash-flow / runway template</Link></div></div>
<div><span className="d"></span><div><Link href="/models/builder">Enter and source assumptions</Link></div></div>
<div><span className="d"></span><div><Link href="/models/builder">Run baseline and downside</Link></div></div>
<div><span className="d"></span><div><Link href="/reviews">Request a review</Link></div></div>
</div>
<p className="xs mu2" style={{marginTop: "10px"}}>No revenue, user counts or rankings are shown until real records exist.</p>
</aside>
</div>

<section aria-labelledby="h-ctx" className="col" style={{gap: "12px"}}>
<div className="ch" style={{margin: "0"}}><h3 id="h-ctx" style={{fontSize: "16px"}}>Context and access states — each has its own recovery</h3><span className="mu sm">Replaces the generic “Regulator Not Found”</span></div>
<div className="g4">
<div className="st warn"><span className="chip wa"><Icon name="users" size={12} />Missing profile</span><h4>Finish your profile to continue</h4><p>Display name and time zone are needed before you can be assigned reviews.</p><span className="btn s p"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Complete profile</span></div>
<div className="st"><span className="chip"><Icon name="folder" size={12} />No organization</span><h4>You aren&apos;t in an organization yet</h4><p>Create a demo organization, or ask an admin to invite you.</p><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Create demo organization</span></div>
<div className="st"><span className="chip"><Icon name="search" size={12} />Project not found</span><h4>PRJ-019 doesn&apos;t exist in Northwind Analytics</h4><p>It may be in another organization or have been archived.</p><div className="row"><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Switch organization</span><Link className="btn s" href="/home">Go to Home</Link></div></div>
<div className="st err"><span className="chip bad"><Icon name="lockoff" size={12} />No access</span><h4>You can&apos;t open MDL-0012 v0.5</h4><p>Owner: SME Credit Pilot. Your demo view “Analyst” has no access to this project.</p><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Request access from Kenji Mori</span></div>
<div className="st warn"><span className="chip wa"><Icon name="clock" size={12} />Invitation expired</span><h4>Invitation to SME Credit Pilot expired</h4><p>Created Nov 16, 2026 by Kenji Mori (simulated invitation); valid 14 days. No access was granted.</p><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Ask for a new invitation</span></div>
<div className="st err"><span className="chip bad"><Icon name="warn" size={12} />Service unavailable</span><h4>Workspace service didn&apos;t respond</h4><p>Your project context is kept. Nothing was changed.</p><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected"><Icon name="retry" size={12} />Retry</span></div>
<div className="st"><span className="chip ok"><Icon name="check" size={12} />Context restored</span><h4>Back to Atlas Runway Plan › Model Builder</h4><p>Restored after sign-in redirect: project, model, open tab and environment (Paper).</p></div>
<div className="st"><span className="chip ol">Planned</span><h4>Sign in / account screens</h4><p>Authentication isn&apos;t implemented. The demo opens with a fixed session; no credentials are collected.</p></div>
</div>
</section>

</details>
    </Shell>
  );
}
