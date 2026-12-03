import { WorkspaceOverview } from "@/components/m8/workspace-overview";
export const metadata = {"title": "Home \u2014 GeFi"};
import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";

// Design source: M8 canvas · D01-Home
export default function HomePage() {
  return (
    <Shell active="home" crumbs={["Northwind Analytics", "Home"]}>
<div className="ph"><div><h1>Home</h1><p>Northwind Analytics demo · shared fixture and browser-session records. No authenticated membership or live activity is implied.</p></div></div><WorkspaceOverview/><details className="card col"><summary>Original static activity reference examples</summary><div className="ph">
<div><h2>Home</h2><p>Northwind Analytics (demo) · 3 projects you belong to · last visit Nov 30, 2026, 18:42 CET</p></div>
<div className="acts"><Link className="btn" href="/data"><Icon name="plug" size={14} />Connect data</Link><Link className="btn p" href="/onboarding"><Icon name="plus" size={14} />New project</Link></div>
</div>

<div className="g4">
<div className="kpi"><div className="kl">Runs needing action</div><div className="kv">2</div><div className="ks">FR-118 participant dropout · RUN-2295 failed</div></div>
<div className="kpi"><div className="kl">Reviews assigned or waiting</div><div className="kv">2</div><div className="ks">REV-0061 waiting on you · REV-0058 changes requested</div></div>
<div className="kpi"><div className="kl">Access expiring ≤ 7 days</div><div className="kv">1</div><div className="ks">DS-0115 grant ends Dec 6, 2026</div></div>
<div className="kpi"><div className="kl">Open incidents</div><div className="kv">1</div><div className="ks">INC-0012 · data freshness · DEP-009 (demo)</div></div>
</div>

<div className="split">
<div className="wide">
<section className="card" aria-labelledby="h-attn">
<div className="ch"><h3 id="h-attn">Needs your attention</h3><span className="seg" role="group" aria-label="Filter"><span className="on"  aria-disabled="true" title="Prototype only — this interaction is not connected">All 5</span><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Runs</span><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Reviews</span><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Access</span></span></div>
<div className="ev"><span className="chip bad"><Icon name="x" size={12} />Failed</span><span><Link href="/models/builder" className="b">RUN-2295</Link> · MDL-0007 v1.4-draft · cyclic reference between A-07 and D-02</span><span className="sp"></span><span className="mu2 xs">12 min ago</span><Link className="btn s" href="/models/builder">Fix formula</Link></div>
<div className="ev"><span className="chip wa"><Icon name="warn" size={12} />Degraded</span><span><Link href="/federations" className="b">FR-118</Link> · FED-03 round 7/10 · Meridian Lending offline, quorum 3 of 4 held</span><span className="sp"></span><span className="mu2 xs">1 h ago</span><Link className="btn s" href="/federations">Review recovery</Link></div>
<div className="ev"><span className="chip pri"><Icon name="eye" size={12} />Review</span><span><Link href="/reviews" className="b">REV-0061</Link> · Atlas cash-flow & runway v1.3 · requested by Ana Ribeiro</span><span className="sp"></span><span className="mu2 xs">Due Dec 3, 2026</span><Link className="btn s" href="/reviews">Open packet</Link></div>
<div className="ev"><span className="chip wa"><Icon name="clock" size={12} />Expiring</span><span><Link href="/data" className="b">DS-0115</Link> · Meridian SME ledger · compute-only grant</span><span className="sp"></span><span className="mu2 xs">Ends Dec 6, 2026</span><Link className="btn s" href="/data">Request renewal</Link></div>
<div className="ev"><span className="chip or"><Icon name="pulse" size={12} />Incident</span><span><Link href="/deployments" className="b">INC-0012</Link> · DEP-009 input DS-0108 is 52 h old (target ≤ 24 h)</span><span className="sp"></span><span className="mu2 xs">3 h ago</span><Link className="btn s" href="/deployments">Investigate</Link></div>
</section>

<section className="card" aria-labelledby="h-proj">
<div className="ch"><h3 id="h-proj">Your projects</h3><Link href="/collaboration" className="sm">All projects</Link></div>
<div className="g3">
<Link className="kpi" href="/models/builder" style={{color: "inherit", textDecoration: "none"}}><div className="row"><span className="chip inf">Deterministic</span><span className="chip pri">Current</span></div><h4 style={{marginTop: "10px"}}>Atlas Runway Plan</h4><p className="xs mu2 mono" style={{marginTop: "2px"}}>PRJ-014 · 4 members</p><p className="sm mu" style={{marginTop: "8px"}}>Next: complete review REV-0061 of MDL-0007 v1.3</p></Link>
<Link className="kpi" href="/federations" style={{color: "inherit", textDecoration: "none"}}><div className="row"><span className="chip or">Predictive</span><span className="chip sim">Simulated federation</span></div><h4 style={{marginTop: "10px"}}>SME Credit Pilot</h4><p className="xs mu2 mono" style={{marginTop: "2px"}}>PRJ-011 · 6 members · 4 participants</p><p className="sm mu" style={{marginTop: "8px"}}>Next: confirm dropout recovery for FR-118</p></Link>
<Link className="kpi" href="/scenarios" style={{color: "inherit", textDecoration: "none"}}><div className="row"><span className="chip pri">Generative</span></div><h4 style={{marginTop: "10px"}}>Synthetic Ledger Study</h4><p className="xs mu2 mono" style={{marginTop: "2px"}}>PRJ-016 · 2 members</p><p className="sm mu" style={{marginTop: "8px"}}>Next: compare SCN-0077 vs SCN-0078</p></Link>
</div>
</section>
</div>

<div className="nar">
<section className="card" aria-labelledby="h-recent">
<div className="ch"><h3 id="h-recent">Recent artifacts</h3></div>
<div className="tl sm">
<div><span className="d pri"></span><div><Link href="/scenarios" className="b">EXP-0031</Link> explanation · cites RUN-2291, RUN-2292<div className="xs mu2">Today 09:14</div></div></div>
<div><span className="d ok"></span><div><Link href="/models/builder" className="b">RUN-2292</Link> downside · simulated · completed<div className="xs mu2">Today 09:02</div></div></div>
<div><span className="d"></span><div><Link href="/models/builder" className="b">ASM-0007 v4</Link> assumption set · A-03 changed<div className="xs mu2">Today 08:55</div></div></div>
<div><span className="d ok"></span><div><Link href="/evaluation" className="b">EVAL-0440</Link> MDL-0012 v0.5 · AUC 0.781<div className="xs mu2">Nov 29, 2026</div></div></div>
</div>
</section>

<section className="card" aria-labelledby="h-paths">
<div className="ch"><h3 id="h-paths">One model version, two permitted views</h3></div>
<p className="sm mu">MDL-0007 v1.3 opens differently by demo view. Neither view grants access — enforcement is a backend dependency.</p>
<div className="col" style={{marginTop: "10px"}}>
<Link className="btn" href="/models/builder" style={{justifyContent: "flex-start"}}><Icon name="build" size={14} />As builder → editable draft v1.4</Link>
<Link className="btn" href="/reviews" style={{justifyContent: "flex-start"}}><Icon name="eye" size={14} />As reviewer → frozen packet v1.3</Link>
</div>
</section>

<section className="card" aria-labelledby="h-switch">
<div className="ch"><h3 id="h-switch">What changes when you switch</h3></div>
<dl className="kvs"><dt>Project</dt><dd>Models, runs, datasets, members, breadcrumbs</dd><dt>Demo view</dt><dd>Navigation emphasis and default tabs only</dd><dt>Kept</dt><dd>Organization, environment (Paper), search scope</dd></dl>
</section>

<section className="card flat" aria-labelledby="h-explore">
<h3 id="h-explore" style={{fontSize: "14px"}}>Explore without setup</h3>
<p className="sm mu" style={{marginTop: "4px"}}>Browse templates and guides without completing personalisation.</p>
<div className="row" style={{marginTop: "10px"}}><Link className="btn s" href="/marketplace">Marketplace</Link><Link className="btn s" href="/learn">Guides</Link></div>
</section>
</div>
</div>

</details>
    </Shell>
  );
}
