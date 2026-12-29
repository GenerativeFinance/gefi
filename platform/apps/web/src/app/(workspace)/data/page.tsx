import { DataWorkbench } from "@/components/m8/data-workbench";
import { DatasetReadback } from "@/components/m8/dataset-readback";
import { StatePanel } from "@/components/m8/state-panel";
import { READBACK_DATASET_KEY, READBACK_LINKS, selectReadbackState } from "@/lib/m8/provider-sharing";
import { RegistrationLanding } from "@/components/m8/registration-landing";
export const metadata = {"title": "Dataset inputs \u2014 GeFi"};
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";
import Link from "next/link";

// Design source: M8 canvas · D06-Data
export default async function DataPage({searchParams}: {searchParams: Promise<Record<string,string|string[]|undefined>>}) {
 const params=await searchParams;const selected=typeof params.dataset === "string" ? params.dataset : undefined;const compare=typeof params.compare === "string" ? params.compare : undefined;
 // G03-S14: the provider's own Billing export version opens its readback instead of the catalogue workbench.
 const readback=selected===READBACK_DATASET_KEY ? selectReadbackState(params.readback) : null;
  return (
    <Shell project={readback ? "Atlas Runway Plan" : "SME Credit Pilot"} active="data" crumbs={["Northwind Analytics", "Data", "Datasets"]} role="Data custodian">
<div className="ph"><div><h1>Dataset inputs</h1><p>Choose the exact dataset version for a new analysis: its task, permitted output, when permission was evaluated, and what you can do next. Synthetic catalogue; labelled local demo.</p></div></div>
<nav className="acts" aria-label="Dataset review tools">
  <Link className="btn" href="/data/provider">Your provider profile</Link>
  <Link className="btn" href="/data/rights">Check dataset rights</Link>
  <Link className="btn wrap" style={{ minHeight: 44 }} href="/workspace/datasets" prefetch={false}>Read the current decision for a stored snapshot (signed-in, service-backed; needs project access, may be unavailable, and does not cover these demo rows)</Link>
  <Link className="btn" href="/data/setup" prefetch={false}>Set up a dataset</Link>
  <Link className="btn" href="/data/uploads" prefetch={false}>Send or review a file</Link>
  <Link className="btn" href="/data/cash-plan" prefetch={false}>Choose files for a cash model</Link>
  <Link className="btn" href="/data/sharing" prefetch={false}>Choose how a dataset may be shared</Link>
  <Link className="btn" href="/data/provider-proposals">Inspect provider proposal fixture</Link>
</nav>
<RegistrationLanding />
{readback?.kind==="unknown" ? (
  <StatePanel title="No such readback example" tone="warning" action={{ href: READBACK_LINKS.example("match"), label: "Show the readback" }}>
    <p>&quot;{readback.requested}&quot; is not one of the readback examples for {READBACK_DATASET_KEY}. Nothing was read.</p>
  </StatePanel>
) : readback ? (
  <DatasetReadback key={readback.kind==="state" ? readback.key : "match"} state={readback.kind==="state" ? readback.key : "match"}/>
) : (
<DataWorkbench key={(selected??"default")+"|"+(compare??"")} view="data" selected={selected} compare={compare}/>
)}
{/* Chrome opens a closed disclosure itself when the address fragment (#reg) is inside it, before hydration. */}
<details className="card col" suppressHydrationWarning><summary>Original static M8 reference example · no live service observation</summary><div className="ph">
<div><h2>Data</h2><p>Registered datasets, immutable versions, connections and the agreements that say where computation may run.</p></div>
<div className="acts"><span className="btn"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Connections 2</span><a className="btn p" href="#reg"><Icon name="plus" size={14} />Register dataset</a></div>
</div>
<div className="g4">
<div className="kpi"><div className="kl">Registered datasets</div><div className="kv">4</div><div className="ks">4 compute-only · none downloadable</div></div>
<div className="kpi"><div className="kl">Versions</div><div className="kv">11</div><div className="ks">across 4 datasets · immutable</div></div>
<div className="kpi"><div className="kl">Active access agreements</div><div className="kv">5</div><div className="ks">1 expiring Dec 6, 2026</div></div>
<div className="kpi"><div className="kl">Provider earnings</div><div className="kv">—</div><div className="ks">Payments not implemented · illustrative records below</div></div>
</div>

<div className="tw" role="region" tabIndex={0} aria-label="Datasets"><table className="tbl">
<thead><tr><th>Dataset</th><th>Custodian</th><th>Current version</th><th>Availability</th><th>Rights · purpose</th><th>Connection</th><th>Quality</th><th>Downstream</th></tr></thead>
<tbody>
<tr className="sel"><td><b>SME repayment ledger</b><div className="xs mono mu2">DS-0102</div></td><td className="sm">Harbor Credit Union (demo)<div className="xs mu2">Leila Haddad</div></td><td className="mono">v3 <span className="mu2 xs">Nov 18, 2026</span></td><td><span className="chip inf">Compute-only</span></td><td className="sm">Credit-risk research, model training<div className="xs mu2">LIC-D-0102 · CH residency</div></td><td><span className="chip ok"><Icon name="plug" size={11} />Local · healthy</span><div className="xs mu2">CN-04 · checked 22:10</div></td><td className="sm">14/14 checks</td><td className="sm">MDL-0012 · FR-118</td></tr>
<tr><td><b>Fjord SME loan book</b><div className="xs mono mu2">DS-0108</div></td><td className="sm">Fjord Savings Bank (demo)</td><td className="mono">v5</td><td><span className="chip inf">Compute-only</span></td><td className="sm">Credit-risk research</td><td><span className="chip wa">Stale · 52 h</span><div className="xs mu2">CN-07 hosted</div></td><td className="sm">13/14 · freshness</td><td className="sm">MDL-0012 · DEP-009</td></tr>
<tr><td><b>Lakeside co-op loans</b><div className="xs mono mu2">DS-0111</div></td><td className="sm">Lakeside Co-op (demo)</td><td className="mono">v2</td><td><span className="chip inf">Compute-only</span></td><td className="sm">Research · EUR amounts</td><td><span className="chip ok">Local · healthy</span></td><td className="sm">12/14 · currency</td><td className="sm">FR-118</td></tr>
<tr><td><b>Meridian SME ledger</b><div className="xs mono mu2">DS-0115</div></td><td className="sm">Meridian Lending (demo)</td><td className="mono">v1</td><td><span className="chip inf">Compute-only</span></td><td className="sm"><span className="chip bad">Consent record missing</span></td><td><span className="chip bad">Offline since Nov 30</span></td><td className="sm">—</td><td className="sm">Excluded · GOV-0019</td></tr>
</tbody></table></div>

<div className="split">
<section className="card wide" id="reg" aria-labelledby="h-reg">
<div className="ch"><h3 id="h-reg" tabIndex={-1}>Register a dataset · step 1 of 4: where does the data stay?</h3><ol className="steps" style={{listStyle: "none", margin: "0", padding: "0"}} aria-label="Registration steps"><li className="stp on" aria-current="step"><b>1</b>Location</li><li className="stp"><b>2</b>Schema</li><li className="stp"><b>3</b>Rights</li><li className="stp"><b>4</b>Approval</li></ol></div>
<div className="g2">
<label className="card" style={{background: "#181D33", borderColor: "#B3AAFF", cursor: "pointer"}}><div className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="radio" name="loc" defaultChecked /><b>Connect data in place</b><span className="chip">Not connected</span></div>
<p className="sm mu" style={{marginTop: "8px"}}>A local connector runs in your environment. Records stay there.</p>
<dl className="kvs xs" style={{marginTop: "8px"}}><dt>Leaves your site</dt><dd>Schema, row counts, quality summary, and — only during an approved run — model updates</dd><dt>Never leaves</dt><dd>Raw records (design intent only; not a runtime guarantee)</dd></dl></label>
<label className="card" style={{background: "#0B0E1A", cursor: "pointer"}}><div className="row"><input disabled aria-describedby="prototype-unavailable-note" title="Prototype input — not connected" type="radio" name="loc" /><b>Upload permitted data</b><span className="chip">Planned</span></div>
<p className="sm mu" style={{marginTop: "8px"}}>Copies records to GeFi storage. Not available until durable storage and residency controls exist.</p>
<dl className="kvs xs" style={{marginTop: "8px"}}><dt>Leaves your site</dt><dd>All uploaded records</dd></dl></label>
</div>
<div className="g2" style={{marginTop: "14px"}}>
<div><span className="sec">Connector CN-04</span><dl className="kvs sm" style={{marginTop: "8px"}}><dt>Version</dt><dd className="mono">gefi-node 0.9.2</dd><dt>Capabilities</dt><dd>schema preview · quality checks · FL client (simulated)</dd><dt>Auth</dt><dd><span className="chip ok">Configured</span></dd><dt>Last check</dt><dd>Nov 30, 2026 22:10 CET</dd></dl></div>
<div><span className="sec">Captured on later steps</span><p className="sm mu" style={{marginTop: "8px"}}>Owner · units · entity & time keys · event vs publication time · coverage · update frequency · revision policy · sensitive fields · consent basis · residency · retention · permitted purposes · federation compatibility.</p></div>
</div>
</section>

<section className="card nar" aria-labelledby="h-ver">
<div className="ch"><h3 id="h-ver">DS-0102 versions</h3><span className="sm"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Compare v2 ↔ v3</span></div>
<div className="tl sm">
<div><span className="d ok"></span><div><b className="mono">v3</b> · current · Nov 18, 2026<div className="xs mu">+8,420 rows · corrected 312 historical dates · used by MDL-0012 v0.5</div></div></div>
<div><span className="d"></span><div><b className="mono">v2</b> · superseded · Aug 4, 2026<div className="xs mu">used by MDL-0012 v0.4 · kept for reproducibility</div></div></div>
<div><span className="d"></span><div><b className="mono">v1</b> · superseded · Mar 2, 2026</div></div>
</div>
<div className="call wa" style={{marginTop: "10px"}}><Icon name="warn" size={14} /><span className="xs">Correcting history in v3 makes EVAL on v2 non-comparable. Restore creates v4; it never overwrites v2.</span></div>
</section>
</div>

<div className="split">
<section className="card wide" aria-labelledby="h-use">
<div className="ch"><h3 id="h-use">Provider usage · Harbor Credit Union (illustrative)</h3><span className="chip sim">Demo records · no payments processed</span></div>
<div className="tw" role="region" tabIndex={0} aria-labelledby="h-use" style={{border: "0"}}><table className="tbl sm"><thead><tr><th>Period</th><th>Type</th><th>Attributed to</th><th className="r">Gross</th><th className="r">Platform fee 20%</th><th className="r">Net</th><th>Status</th></tr></thead><tbody>
<tr><td>Nov 2026</td><td>Compute participation</td><td className="mono">FR-118 rounds 1–7</td><td className="r num">$1,400.00</td><td className="r num">−$280.00</td><td className="r num">$1,120.00</td><td><span className="chip">Pending · payouts planned</span></td></tr>
<tr><td>Nov 2026</td><td>Access licence</td><td className="mono">LIC-D-0102 · Northwind</td><td className="r num">$900.00</td><td className="r num">−$180.00</td><td className="r num">$720.00</td><td><span className="chip">Pending · payouts planned</span></td></tr>
<tr><td colSpan={3}><b>Total (2 records)</b></td><td className="r num b">$2,300.00</td><td className="r num">−$460.00</td><td className="r num b">$1,840.00</td><td className="xs mu2">Paid: $0.00</td></tr>
</tbody></table></div>
</section>
<section className="card nar" aria-labelledby="h-acc">
<div className="ch"><h3 id="h-acc">Access grants · DS-0102</h3></div>
<div className="ev"><span className="sm">SME Credit Pilot · compute-only</span><span className="sp"></span><span className="chip ok">Active</span></div>
<div className="ev"><span className="sm">Northwind · licence LIC-D-0102</span><span className="sp"></span><span className="chip ok">Active</span></div>
<div className="ev"><span className="sm">Atlas Runway Plan</span><span className="sp"></span><span className="chip">Not granted</span></div>
<button disabled aria-describedby="prototype-unavailable-note" title="Prototype only — this action is not connected" className="btn d s" type="button" style={{marginTop: "10px"}}>Revoke a grant…</button>
<p className="xs mu2" style={{marginTop: "6px"}}>Revocation review lists affected runs (FR-118) and deployments (DEP-009) first.</p>
</section>
</div>

<section aria-labelledby="h-ds" className="col" style={{gap: "12px"}}>
<h3 id="h-ds" style={{fontSize: "16px"}}>Data states</h3>
<div className="g4">
<div className="st"><span className="chip">Empty catalog</span><h4>No datasets registered</h4><p>Connect data in place, or browse public reference data.</p><a className="btn s p" href="#reg">Register dataset</a></div>
<div className="st"><span className="chip">No matches</span><h4>No datasets match “ESG”</h4><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Clear search</span></div>
<div className="st err"><span className="chip bad">Connection offline</span><h4>CN-11 (Meridian) unreachable</h4><p>Last success Nov 30, 09:12. Runs using DS-0115 are paused.</p></div>
<div className="st warn"><span className="chip wa">Credential expired</span><h4>CN-07 token expired</h4><p>Ask the custodian to re-authorise. Nothing is shown from cache.</p><Link className="btn s" href="/data/connector-recovery">Try the synthetic recovery fixture</Link></div>
<div className="st err"><span className="chip bad">Schema mismatch</span><h4>v3 dropped column <span className="mono">sector_code</span></h4><p>MDL-0012 needs it. Map or keep using v2.</p></div>
<div className="st warn"><span className="chip wa">Incomplete rights</span><h4>Permitted purpose missing</h4><p>Can&apos;t be selected for any run until set.</p></div>
<div className="st"><span className="chip wa">Pending approval</span><h4>DS-0119 awaiting custodian sign-off</h4></div>
<div className="st"><span className="chip ol">Unsupported</span><h4>Federation not supported for this source</h4><p>CSV exports can&apos;t join an FL run.</p></div>
</div>
</section>

</details>
    </Shell>
  );
}
