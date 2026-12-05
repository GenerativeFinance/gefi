import { DataWorkbench } from "@/components/m8/data-workbench";
import { FederationReadiness } from "@/components/m8/federation-readiness";
export const metadata = {"title": "SME default \u2014 4-bank pilot \u2014 GeFi"};
import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";

// Design source: M8 canvas · D07-Federation
export default async function FederationRunPage({searchParams}: {searchParams: Promise<Record<string,string|string[]|undefined>>}) {
 const params=await searchParams;const selected=typeof params.dataset === "string" ? params.dataset : undefined;
  return (
    <Shell project="SME Credit Pilot" active="fed" crumbs={["SME Credit Pilot", "Experiments", "FED-03", "FR-118"]} role="Federation operator" axes={[{"icon": "db", "label": "Data", "value": "Demo metadata"}, {"icon": "cpu", "label": "Compute", "value": "Simulated"}, {"icon": "shield", "label": "Verification", "value": "Not integrated"}, {"icon": "flag", "label": "Environment", "value": "Research"}]}>
<div className="ph"><div><h1>Federation readiness</h1><p>Inspect exact version metadata and capability boundaries. This workspace is a labelled local demo.</p></div></div>
<FederationReadiness selected={selected}/>
<DataWorkbench key={selected??"default"} view="federations" selected={selected}/>
<details className="card col"><summary>Original static M8 reference example · no live service observation</summary><div className="ph">
<div><div className="row"><span className="tag">FED-03</span><span className="chip sim"><Icon name="cpu" size={12} />Simulated federation</span><span className="chip">Verification not integrated</span></div>
<h2 style={{marginTop: "8px"}}>SME default — 4-bank pilot</h2><p>Purpose: train MDL-0012 across four lenders without moving raw ledgers. Operator Kenji Mori · agreement AGR-FED-03 v2 · quorum 3 of 4.</p></div>
<div className="acts"><span className="btn"  aria-disabled="true" title="Prototype only — this interaction is not connected">Setup</span><span className="btn d"  aria-disabled="true" title="Prototype only — this interaction is not connected">Cancel run</span></div>
</div>
<nav className="otabs" aria-label="Federation sections"><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Overview</span><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Participants 4</span><span  className="on" aria-current="page" aria-disabled="true" title="Prototype only — this interaction is not connected">Run FR-118</span><span  aria-disabled="true" title="Prototype only — this interaction is not connected">History 3</span><span  aria-disabled="true" title="Prototype only — this interaction is not connected">Policy</span></nav>

<div className="call wa"><Icon name="warn" size={14} /><span className="sm"><b>Meridian Lending went offline in round 5.</b> Quorum (3 of 4) held, so rounds 5–7 aggregated from 3 participants. Decide how to continue before round 8 starts. <a href="#recover">See options</a></span></div>

<div className="split">
<div className="wide">
<section className="card" aria-labelledby="h-prog">
<div className="ch"><h3 id="h-prog">Run FR-118 · model MDL-0012 v0.5 config C-12</h3><span className="mono sm mu">Started Nov 30, 2026 08:00 · elapsed 26 h 40 m</span></div>
<div className="row" style={{gap: "4px"}} aria-label="Rounds: 7 of 10 complete">
<span className="stp done"><b>1</b></span><span className="stp done"><b>2</b></span><span className="stp done"><b>3</b></span><span className="stp done"><b>4</b></span><span className="stp done" style={{borderColor: "#FBBF24"}}><b>5</b>3/4</span><span className="stp done" style={{borderColor: "#FBBF24"}}><b>6</b>3/4</span><span className="stp done" style={{borderColor: "#FBBF24"}}><b>7</b>3/4</span><span className="stp on"><b>8</b>Waiting for decision</span><span className="stp"><b>9</b></span><span className="stp"><b>10</b></span>
</div>
<div className="g3" style={{marginTop: "14px"}}>
<div className="kpi"><div className="kl">Rounds complete</div><div className="kv">7 / 10</div><div className="ks">denominator: planned rounds</div></div>
<div className="kpi"><div className="kl">Estimated time remaining</div><div className="kv">—</div><div className="ks">Paused for decision · no estimate</div></div>
<div className="kpi"><div className="kl">Validation loss (coordinator holdout)</div><div className="kv">0.412</div><div className="ks">round 7 · round 4: 0.431</div></div>
</div>
</section>

<section className="card" aria-labelledby="h-parts">
<div className="ch"><h3 id="h-parts">Participants</h3><span className="xs mu2">Participants are organisations contributing compute on their own data — not team members</span></div>
<div className="tw" role="region" tabIndex={0} aria-labelledby="h-parts" style={{border: "0"}}><table className="tbl sm"><thead><tr><th>Participant</th><th>Dataset</th><th>Status</th><th className="r">Rounds contributed</th><th className="r">Local examples</th><th>Last heartbeat</th></tr></thead><tbody>
<tr><td><b>Harbor Credit Union</b> <span className="mu2 xs">(demo)</span></td><td className="mono">DS-0102 v3</td><td><span className="chip ok"><Icon name="check" size={11} />Contributing</span></td><td className="r num">7</td><td className="r num">41,200</td><td className="mono xs">10:38</td></tr>
<tr><td><b>Fjord Savings Bank</b></td><td className="mono">DS-0108 v5</td><td><span className="chip ok"><Icon name="check" size={11} />Contributing</span></td><td className="r num">7</td><td className="r num">28,750</td><td className="mono xs">10:39</td></tr>
<tr><td><b>Lakeside Co-op</b></td><td className="mono">DS-0111 v2</td><td><span className="chip wa"><Icon name="clock" size={11} />Late · round 7</span></td><td className="r num">7</td><td className="r num">12,960</td><td className="mono xs">10:21</td></tr>
<tr><td><b>Meridian Lending</b></td><td className="mono">DS-0115 v1</td><td><span className="chip bad"><Icon name="x" size={11} />Offline</span></td><td className="r num">4</td><td className="r num mu">—</td><td className="mono xs">Nov 30, 21:02</td></tr>
</tbody></table></div>
<p className="xs mu2" style={{marginTop: "8px"}}>Local example counts are self-reported metadata. Shared logs never include records or per-row values.</p>
</section>

<section className="card" aria-labelledby="h-lanes">
<div className="ch"><h3 id="h-lanes">Stage lanes · round 7</h3></div>
<div className="col sm">
<div className="row"><span style={{width: "150px"}} className="mu">Local training</span><span className="chip ok">3 of 3 reporting</span><span className="xs mu2">Meridian excluded</span></div>
<div className="row"><span style={{width: "150px"}} className="mu">Aggregation</span><span className="chip ok">Completed · FedAvg (simulated)</span><span className="xs mu2">Secure aggregation: not integrated</span></div>
<div className="row"><span style={{width: "150px"}} className="mu">Privacy mechanism</span><span className="chip">DP: not configured</span></div>
<div className="row"><span style={{width: "150px"}} className="mu">Verification</span><span className="chip">Not integrated</span><span className="xs mu2">FZKML-EX-01 cannot validate this run</span></div>
</div>
</section>
</div>

<div className="nar">
<section className="card" id="recover" aria-labelledby="h-rec">
<div className="ch"><h3 id="h-rec">Recovery options</h3></div>
<label className="card" style={{background: "#181D33", borderColor: "#B3AAFF", display: "block"}}><div className="row"><input disabled title="Prototype input — not connected" type="radio" name="r" defaultChecked /><b>Continue with 3 participants</b></div><p className="xs mu" style={{marginTop: "6px"}}>Same run FR-118. Rounds 8–10 use Harbor, Fjord, Lakeside. Result records that Meridian contributed rounds 1–4 only.</p></label>
<label className="card" style={{background: "#0B0E1A", display: "block", marginTop: "8px"}}><div className="row"><input disabled title="Prototype input — not connected" type="radio" name="r" /><b>Restart from round 5 without Meridian</b></div><p className="xs mu" style={{marginTop: "6px"}}>Creates <b>FR-119</b> from the round-4 checkpoint. FR-118 stays as an immutable, canceled record.</p></label>
<label className="card" style={{background: "#0B0E1A", display: "block", marginTop: "8px"}}><div className="row"><input disabled title="Prototype input — not connected" type="radio" name="r" /><b>Wait for Meridian (up to 24 h)</b></div><p className="xs mu" style={{marginTop: "6px"}}>Round 8 stays queued. DS-0115 has an open consent case (GOV-0019).</p></label>
<button disabled title="Prototype only — this action is not connected" className="btn p" type="button" style={{width: "100%", marginTop: "12px"}}>Apply option (simulated)</button>
</section>
<section className="card" aria-labelledby="h-ev">
<div className="ch"><h3 id="h-ev">Events</h3></div>
<div className="tl xs">
<div><span className="d wa"></span><div>Round 7 aggregated from 3/4 · 10:40</div></div>
<div><span className="d wa"></span><div>Lakeside late (timeout extended 10 min) · 10:31</div></div>
<div><span className="d bad"></span><div>Meridian heartbeat lost · Nov 30, 21:02</div></div>
<div><span className="d ok"></span><div>Round 4 aggregated from 4/4 · Nov 30, 20:10</div></div>
</div>
</section>
<section className="card" aria-labelledby="h-links">
<div className="ch"><h3 id="h-links">Linked records</h3></div>
<div className="row"><Link className="tag" href="/evaluation">EVAL-0440</Link><Link className="tag" href="/evidence">Evidence</Link><Link className="tag" href="/reviews">REV-0058</Link><Link className="tag" href="/governance">GOV-0019</Link></div>
</section>
</div>
</div>

<section aria-labelledby="h-fs" className="col" style={{gap: "12px"}}>
<h3 id="h-fs" style={{fontSize: "16px"}}>Setup checks & run states</h3>
<div className="g4">
<div className="st err"><span className="chip bad">Insufficient participants</span><h4>2 ready, quorum needs 3</h4><p>Invite or wait; the run can&apos;t start.</p></div>
<div className="st err"><span className="chip bad">Incompatible schema</span><h4>Lakeside amounts are EUR</h4><p>Apply the currency mapping in DS-0111 before joining.</p></div>
<div className="st"><span className="chip ol">Unsupported combination</span><h4>Generative model + secure aggregation</h4><p>Shown before start, not after a failed run.</p></div>
<div className="st err"><span className="chip bad">Quorum failure</span><h4>Round 8 had 2 of 4</h4><p>Round discarded; no partial aggregate saved.</p></div>
<div className="st warn"><span className="chip wa">Stalled</span><h4>No progress for 45 min</h4><p>Coordinator alive; participants silent.</p><span className="btn s"  aria-disabled="true" title="Prototype only — this interaction is not connected"><Icon name="retry" size={12} />Retry round</span></div>
<div className="st err"><span className="chip bad">Aggregation failed</span><h4>Update shapes differ</h4><p>Fjord sent config C-11. Retry creates a new run.</p></div>
<div className="st"><span className="chip ok">Completed</span><h4>FR-117 · 10/10 rounds</h4><p>Simulated · immutable record · <Link href="/evaluation">evaluate</Link></p></div>
<div className="st warn"><span className="chip wa">Disconnected</span><h4>Status may be outdated</h4><p>Last update 12 min ago.</p></div>
</div>
</section>

</details>
    </Shell>
  );
}
