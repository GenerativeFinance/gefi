import { ModuleWorkbench } from "@/components/m8/module-workbench";
export const metadata = {"title": "Administration \u2014 GeFi"};
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";
import Link from "next/link";
import { OnThisPage } from "@/components/m8/on-this-page";
import { WorkspaceAccessPanel } from "@/components/m8/workspace-access-panel";
import { AdminCasework } from "@/components/m8/admin-casework";
import { caseSelection } from "@/lib/m8/admin-casework";
import { ServiceReadinessReader } from "@/components/m8/service-readiness-reader";
import { AssistantPermissionView } from "@/components/m8/assistant-permission-view";
import { ADMIN_BUDGET_LINK, ADMIN_BUDGET_NOTE, ADMIN_BUDGET_RULES, ADMIN_BUDGET_RULES_INTRO, ADMIN_BUDGET_RULES_LIMIT, ADMIN_NO_SERVICE, ADMIN_SERVICE_ABILITIES,
  ADMIN_SERVICE_ABILITIES_NOTE } from "@/lib/m8/admin-service-notes";
import { SIGN_IN_OPTIONS } from "@/lib/m8/service-state-copy";

// Design source: M8 canvas · D18-Admin
export default async function AdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const selection = caseSelection(query.case);
  // "Read again" keeps the selected case in the address; `reading` only marks that the control was used.
  const kept = typeof query.case === "string" ? [["case", query.case] as const] : [];
  return (
    <Shell active="admin" crumbs={["Northwind Analytics", "Administration"]} role="Platform admin" axes={[
      { icon: "db", label: "Data", value: "Current grants and labelled samples" },
      { icon: "cpu", label: "Compute", value: "Read-only access checks" },
      { icon: "shield", label: "Verification", value: "No identity verification inferred" },
      { icon: "flag", label: "Environment", value: "Service boundary checked below" },
    ]}>
<div className="ph"><div><h1>Administration</h1><p>See who you are signed in as and which projects you can open now. The role changes further down are samples. This page changes no account, role, invitation or grant.</p></div></div>
<OnThisPage sections={[["current-admin-access", "Current authorized access"], ["service-readiness-heading", "What the service reports now"], ["assistant-gate-heading", "AI assistance"], ["ac-title", "Sample support and security cases"]]} />
<section className="card col" aria-labelledby="current-admin-access">
<h2 className="b" id="current-admin-access" tabIndex={-1}>Current authorized access · read only</h2>
<p className="sm">The panel below asks the service for your current access. It asks again when you select a project, retry or return to the tab. Private identity and project details are withheld while checking. The header is demo navigation; your current project choice appears in the panel. The demo page perspective does not sign you in or grant an admin role.</p>
<WorkspaceAccessPanel />
<p><Link className="btn" href={SIGN_IN_OPTIONS.href} style={{minHeight: 44}}>Open the access page (ways to sign in)</Link></p>
<p className="sm">Available administrative actions on this page: none. The sample selectors below cannot change effective access.</p>
<h3 className="b sm" id="admin-service-abilities">What the service can do today for an owner or admin</h3>
<p className="sm" style={{maxWidth: "72ch"}}>{ADMIN_SERVICE_ABILITIES_NOTE}</p>
<ul className="sm" aria-labelledby="admin-service-abilities" style={{maxWidth: "72ch", paddingLeft: 18}} data-testid="admin-service-abilities">
{ADMIN_SERVICE_ABILITIES.map((row) => <li key={row.action}><b>{row.action}.</b> {row.limit} <Link href={row.page.href} style={{minHeight: 44, display: "inline-flex", alignItems: "center"}}>{row.page.label}<span className="sr-only">: {row.action}</span></Link></li>)}
</ul>
<details className="sm" data-testid="admin-service-routes"><summary style={{ minHeight: 44, paddingBlock: 12 }}>Source records (for engineers)</summary>
<ul aria-label="Service routes for these actions" style={{maxWidth: "72ch", paddingLeft: 18}}>
{ADMIN_SERVICE_ABILITIES.map((row) => <li key={row.action} style={{overflowWrap: "anywhere"}}>{row.action}: <code>{row.routes.join(", ")}</code></li>)}
</ul>
</details>
<h3 className="b sm" id="admin-no-service">What has no service at all</h3>
<ul className="sm" aria-labelledby="admin-no-service" style={{maxWidth: "72ch", paddingLeft: 18}} data-testid="admin-no-service">
{ADMIN_NO_SERVICE.map((row) => <li key={row.action}><b>{row.action}: unavailable.</b> {row.reason}</li>)}
</ul>
<section className="col" aria-labelledby="admin-budget-heading" id="admin-budget" data-testid="admin-budget" style={{gap: 8}}>
<h3 className="b sm" id="admin-budget-heading">Budget and usage: unavailable</h3>
<p className="sm" style={{maxWidth: "72ch"}}>{ADMIN_BUDGET_NOTE.join(" ")} <Link href={ADMIN_BUDGET_LINK.href} style={{minHeight: 44, display: "inline-flex", alignItems: "center"}}>{ADMIN_BUDGET_LINK.label}</Link></p>
<p className="sm" style={{maxWidth: "72ch"}}>This is about compute. Monthly AI tokens have a page of their own, linked below.</p>
<p className="sm" style={{maxWidth: "72ch"}}>{ADMIN_BUDGET_RULES_INTRO}</p>
<ol className="sm" style={{maxWidth: "72ch", paddingLeft: 18}}>
{ADMIN_BUDGET_RULES.map((rule) => <li key={rule}>{rule}</li>)}
</ol>
<p className="sm" style={{maxWidth: "72ch"}}>{ADMIN_BUDGET_RULES_LIMIT}</p>
</section>
<nav className="row" aria-label="Administration next steps"><Link className="btn" href="/models/builder?model=MDL-0007&source=demo">Open the safe local sample</Link><Link className="btn" href="/admin/access" prefetch={false}>Change or review access</Link><Link className="btn" href="/admin/activity">Read organization activity</Link><Link className="btn" href="/admin/ai-tokens">Read AI token usage</Link><Link className="btn" href="/workspace/access/settings">Rename or archive a project</Link><Link className="btn" href="/governance/roles">Review roles and what each can do</Link><Link className="btn" href="/integration-review">Inspect release evidence and deployment limits</Link></nav>
</section>
<ServiceReadinessReader kept={kept} again={typeof query.reading === "string"} />
<AssistantPermissionView />
<AdminCasework selection={selection} />
<details className="card col"><summary>Sample account, identity and project-role proposals</summary><p className="sm">These independent fictional states are local design examples, not proposals submitted for the current service user or selected project. There is no approval, invitation or access-change receipt.</p><ModuleWorkbench key="admin" view="admin"/></details>
<details className="card col"><summary>Original static M8 reference example · no live service action</summary><div className="ph">
<div><h2>Administration</h2><p>Northwind Analytics (demo). These captured reference controls are not wired to current authorization or persistence. They change no account, grant or service state.</p></div>
<div className="acts"><span className="chip sim">Demo-only · all actions simulated</span></div>
</div>
<nav className="otabs" aria-label="Admin sections"><span className="on"  aria-current="page" role="link" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Users 7</span><a href="#mod">Moderation 2</a><a href="#sec">Security 1</a><a href="#sup">Support 4</a><a href="#set">Settings</a></nav>

<div className="split">
<section className="card wide" aria-labelledby="h-u">
<div className="ch"><h3 id="h-u">Users <span className="xs mu2" style={{fontWeight: "400"}}>· showing 4 of 7</span></h3><label className="srch" style={{maxWidth: "260px"}}><Icon name="search" size={13} /><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="search" placeholder="Search name or email" aria-label="Search users" /></label></div>
<div className="tw" role="region" tabIndex={0} aria-labelledby="h-u" style={{border: "0"}}><table className="tbl sm"><thead><tr><th>User</th><th>Access</th><th>Identity</th><th>Memberships · roles</th><th>Last active</th></tr></thead><tbody>
<tr><td><b>Ana Ribeiro</b><div className="xs mu2">ana@northwind.example</div></td><td><span className="chip ok">Active</span></td><td><span className="chip">Not verified · planned</span></td><td>PRJ-014 owner · PRJ-016 builder</td><td className="mono xs">Dec 1, 10:44</td></tr>
<tr><td><b>Tomás Weber</b></td><td><span className="chip ok">Active</span></td><td><span className="chip">Not verified · planned</span></td><td>Org risk reviewer</td><td className="mono xs">Dec 1, 09:58</td></tr>
<tr><td><b>Kenji Mori</b></td><td><span className="chip ok">Active</span></td><td><span className="chip">Not verified · planned</span></td><td>PRJ-011 owner · FED-03 operator</td><td className="mono xs">Dec 1, 10:40</td></tr>
<tr className="sel"><td><b>guest-7731</b><div className="xs mu2">external · invited by Kenji Mori</div></td><td><span className="chip wa">Under review</span></td><td><span className="chip">Not verified · planned</span></td><td>PRJ-011 viewer</td><td className="mono xs">Nov 30, 23:12</td></tr>
</tbody></table></div>
<p className="xs mu2" style={{marginTop: "6px"}}>Trade counts and revenue aren&apos;t shown per user — they don&apos;t apply to most roles.</p>
</section>

<aside className="card nar" aria-labelledby="h-act">
<div className="ch"><h3 id="h-act">Review: suspend guest-7731</h3></div>
<dl className="kvs xs"><dt>Reason *</dt><dd>Security case SEC-0004 — 41 failed export attempts</dd><dt>Affects</dt><dd>PRJ-011 viewer access; 0 running jobs; 1 open discussion</dd><dt>Duration</dt><dd>7 days, then review</dd><dt>Notice</dt><dd>In-app message (simulated); email not sent</dd><dt>Appeal</dt><dd>Via support ticket, reviewed by a different admin</dd></dl>
<button disabled aria-describedby="prototype-unavailable-note" title="Prototype only — this action is not connected" className="btn d" type="button" style={{width: "100%", marginTop: "12px"}}>Suspend (simulated receipt)</button>
<p className="xs mu2" style={{marginTop: "6px"}}>ADM-0193 is a fixed reference receipt. No audit record or access change is created by these disabled controls.</p>
</aside>
</div>

<div className="g3">
<section className="card" id="mod" aria-labelledby="h-m">
<div className="ch"><h3 id="h-m">Moderation</h3><span className="xs mu2">Public content only</span></div>
<div className="ev"><div><b className="sm">Community post claims “guaranteed 30% returns”</b><div className="xs mu">Reported by 2 users · automated flag: performance claim</div></div></div>
<div className="row" style={{marginTop: "8px"}}><button disabled aria-describedby="prototype-unavailable-note" title="Prototype only — this action is not connected" className="btn s" type="button">Hide with reason</button><button disabled aria-describedby="prototype-unavailable-note" title="Prototype only — this action is not connected" className="btn s" type="button">Dismiss</button></div>
<p className="xs mu2" style={{marginTop: "8px"}}>Model release approvals and dataset rights live in Governance, not here. Automated flags are suggestions.</p>
</section>
<section className="card" id="sec" aria-labelledby="h-s">
<div className="ch"><h3 id="h-s">SEC-0004</h3><span className="chip or">High</span></div>
<dl className="kvs xs"><dt>Source</dt><dd>Export rate rule (demo log)</dd><dt>Resources</dt><dd>RPT-0012, DS-0102 metadata</dd><dt>Timeline</dt><dd>Nov 30, 22:40–23:12 · 41 attempts · 0 succeeded</dd><dt>Assignee</dt><dd>Sam Okafor</dd><dt>Next</dt><dd>Contain (suspend) or mark false positive</dd></dl>
<p className="xs mu2" style={{marginTop: "6px"}}>Demo fixture — not a live threat. No geolocation shown for synthetic records.</p>
</section>
<section className="card" id="sup" aria-labelledby="h-sp">
<div className="ch"><h3 id="h-sp">Support</h3></div>
<div className="ev"><span className="chip">Access</span><span className="sm">Can&apos;t open FR-118</span><span className="sp"></span><span className="xs mu2">due Dec 2</span></div>
<div className="ev"><span className="chip">Licence</span><span className="sm">LIC-0005 renewal date</span><span className="sp"></span><span className="xs mu2">due Dec 4</span></div>
<div className="ev"><span className="chip wa">Claim dispute</span><span className="sm">LST-0029 AUC claim</span><span className="sp"></span><span className="xs mu2">due Dec 8</span></div>
<div className="ev"><span className="chip inf">Privacy request</span><span className="sm">Delete my profile data</span><span className="sp"></span><span className="xs mu2">due Dec 30 · identity check</span></div>
<p className="xs mu2" style={{marginTop: "6px"}}>A deletion request is handled as a privacy request, not escalated as litigation. Deletion itself is planned.</p>
</section>
</div>

<section className="card" id="set" aria-labelledby="h-set">
<div className="ch"><h3 id="h-set">Organization settings</h3><span className="xs mu2"><span className="chip">Fixed sample values</span> · not saved organization settings</span></div>
<div className="g3 sm">
<dl className="kvs"><dt>Name</dt><dd>Northwind Analytics (demo)</dd><dt>Time zone</dt><dd>Europe/Zurich</dd><dt>Base currency</dt><dd>USD</dd><dt>Date format</dt><dd>Dec 1, 2026</dd></dl>
<dl className="kvs"><dt>Notifications</dt><dd>In-app only · email planned</dd><dt>Budgets</dt><dd>Simulated compute $200 / month</dd><dt>Retention</dt><dd>Run logs 90 days (policy draft)</dd></dl>
<div className="col"><span className="sec">Integrations & credentials</span>
<div className="ev"><span>GitHub</span><span className="sp"></span><span className="chip">Connection example · not checked</span></div>
<div className="ev"><span>Narrative provider</span><span className="sp"></span><span className="chip">Not configured</span></div>
<div className="ev"><span>API key</span><span className="sp"></span><span className="chip">Not configured in this example</span></div>
<p className="xs mu2">No credential is created, stored or displayed by this reference.</p></div>
</div>
</section>

<section aria-labelledby="h-as" className="col" style={{gap: "12px"}}>
<h3 id="h-as" style={{fontSize: "16px"}}>Admin states</h3>
<div className="g4">
<div className="st err"><span className="chip bad">No permission</span><h4>Administration needs the admin role</h4></div>
<div className="st warn"><span className="chip wa">Action conflict</span><h4>Kenji Mori changed guest-7731 a minute ago</h4><p>Review the latest state before continuing.</p></div>
<div className="st"><span className="chip">Missing integration</span><h4>Email delivery not configured</h4><p>Notices stay in-app.</p></div>
<div className="st warn"><span className="chip wa">Partial failure</span><h4>Role change applied to 2 of 3 projects</h4><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Retry 1</span></div>
<div className="st"><span className="chip sim">Reference receipt only</span><h4 className="mono">ADM-0193</h4><p>No suspension was recorded in this session.</p></div>
<div className="st warn"><span className="chip wa">Stale record</span><h4>User list from 10:20</h4><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Refresh</span></div>
<div className="st"><span className="chip wa">Pending review</span><h4>Second admin must approve deletion</h4></div>
<div className="st err"><span className="chip bad">Service error</span><h4>Directory unavailable</h4></div>
</div>
</section>

</details>
    </Shell>
  );
}
