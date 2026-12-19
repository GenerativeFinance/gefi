import { StateGallery } from "@/components/m8/state-gallery";
import { ConnectedMetrics } from "@/components/m8/connected-metrics";
import Link from "next/link";
import { Icon } from "@/components/m8/icon";
import { G10Page, g10State } from "@/components/m8/g10-reference";
import { SearchTable } from "@/components/m8/g10-search-table";

export const metadata = {"title": "Components and states \u2014 GeFi"};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// Design source: M8 canvas · D02-System, extended by the G10 board (G10-S01, #96 #112): a searchable list of the
// shared parts, each opening a working example in every state. The DESIGN-02 reference follows unchanged.
export default async function DesignSystemPage({ searchParams }: Props) {
  const value = (await searchParams).state;
  const requested = typeof value === "string" ? value : undefined;
  const { screen, state } = g10State("index", requested);
  return <G10Page screenKey="index" requested={requested} crumbs={["Northwind Analytics", "Design system"]} slots={{
    rows: <SearchTable key={state.key} label={screen.tableLabel!} search={screen.search!} unit={screen.unit!} cols={screen.cols!}
      rows={screen.rows!} allRows={screen.rows!} initialQuery={state.key === "nomatch" ? "payroll" : ""} noMatchTitle="No components match your search" />,
    footer: <DesignReference />,
  }} />;
}

function DesignReference() {
  return <section aria-labelledby="h-design-02" className="col" style={{ gap: "20px" }}>
<div className="ph">
<div><div className="sec">DESIGN-02</div><h2 id="h-design-02" style={{marginTop: "6px", fontSize: "20px"}}>Tokens, components, states & fixture graph</h2><p>One reusable system for <span className="mono">platform/apps/web</span>. Every later module uses these primitives and the same fixture IDs.</p></div>
<div className="acts"><span className="chip ol">Declared token pairs checked; full accessibility review outstanding</span><Link className="btn s" href="/issue-designs" data-testid="issue-designs-link">Issue designs (#1513)</Link></div>
</div>
<StateGallery/>


<section className="card" aria-labelledby="h-tok">
<div className="ch"><h3 id="h-tok">Colour tokens</h3><span className="mu sm">Token contrast checks are scoped evidence; every control still needs rendered accessibility review</span></div>
<div className="g5">
<div className="col"><div style={{height: "44px", borderRadius: "8px", background: "#0B0E1A", border: "1px solid #353D60"}}></div><span className="sm b">bg</span><span className="xs mono mu">#0B0E1A</span></div>
<div className="col"><div style={{height: "44px", borderRadius: "8px", background: "#121628", border: "1px solid #353D60"}}></div><span className="sm b">surface-1</span><span className="xs mono mu">#121628</span></div>
<div className="col"><div style={{height: "44px", borderRadius: "8px", background: "#181D33", border: "1px solid #353D60"}}></div><span className="sm b">surface-2 / hover</span><span className="xs mono mu">#181D33</span></div>
<div className="col"><div style={{height: "44px", borderRadius: "8px", background: "#262C45"}}></div><span className="sm b">border</span><span className="xs mono mu">#262C45 · strong #353D60</span></div>
<div className="col"><div style={{height: "44px", borderRadius: "8px", background: "#6D5BFF"}}></div><span className="sm b">primary action</span><span className="xs mono mu">#6D5BFF · text #B3AAFF</span></div>
<div className="col"><div style={{height: "44px", borderRadius: "8px", background: "#4ADE80"}}></div><span className="sm b">ok / passed</span><span className="xs mono mu">#4ADE80</span></div>
<div className="col"><div style={{height: "44px", borderRadius: "8px", background: "#FBBF24"}}></div><span className="sm b">warning / pending</span><span className="xs mono mu">#FBBF24</span></div>
<div className="col"><div style={{height: "44px", borderRadius: "8px", background: "#F87171"}}></div><span className="sm b">failed / blocked</span><span className="xs mono mu">#F87171</span></div>
<div className="col"><div style={{height: "44px", borderRadius: "8px", background: "#7CB4FF"}}></div><span className="sm b">info / connected</span><span className="xs mono mu">#7CB4FF</span></div>
<div className="col"><div style={{height: "44px", borderRadius: "8px", background: "#5EE3F5"}}></div><span className="sm b">simulated</span><span className="xs mono mu">#5EE3F5</span></div>
</div>
<div className="row" style={{marginTop: "14px", gap: "20px"}}><span><span style={{fontSize: "24px", fontWeight: "700"}}>Inter 24/700</span> <span className="mu sm">page title</span></span><span><span style={{fontSize: "15px", fontWeight: "600"}}>Inter 15/600</span> <span className="mu sm">card title</span></span><span><span className="mono" style={{fontSize: "22px", fontWeight: "600"}}>$5,400,000</span> <span className="mu sm">JetBrains Mono, tabular</span></span><span className="sec">Mono 11 label</span></div>
</section>

<div className="split">
<section className="card wide" aria-labelledby="h-status">
<div className="ch"><h3 id="h-status">Status dimensions are separate badges (and separate TS types)</h3></div>
<div className="tw" role="region" tabIndex={0} aria-labelledby="h-status"><table className="tbl"><thead><tr><th>Type</th><th>Values</th></tr></thead><tbody>
<tr><td className="mono sm">LifecycleStatus</td><td><div className="row"><span className="chip">Draft</span><span className="chip inf">Validated</span><span className="chip ok">Approved</span><span className="chip pri">Deployed</span><span className="chip wa">Paused</span><span className="chip ol">Retired</span></div></td></tr>
<tr><td className="mono sm">ReviewStatus</td><td><div className="row"><span className="chip">Not requested</span><span className="chip wa">In review</span><span className="chip or">Changes requested</span><span className="chip ok">Approved with conditions</span><span className="chip bad">Rejected</span></div></td></tr>
<tr><td className="mono sm">RuntimeStatus</td><td><div className="row"><span className="chip">Queued</span><span className="chip inf">Running</span><span className="chip wa">Stalled</span><span className="chip wa">Retrying</span><span className="chip">Canceled</span><span className="chip bad">Failed</span><span className="chip ok">Completed</span></div></td></tr>
<tr><td className="mono sm">VerificationStatus</td><td><div className="row"><span className="chip">Unsupported</span><span className="chip">Not integrated</span><span className="chip sim">Simulated pass</span><span className="chip bad">Invalid proof</span><span className="chip ok"><Icon name="shield" size={12} />Verified · STMT-x</span></div></td></tr>
</tbody></table></div>
<pre className="mono xs" style={{margin: "12px 0 0", padding: "12px", borderRadius: "8px", background: "#0B0E1A", border: "1px solid #262C45", overflowX: "auto", color: "#A3AAC2"}}>type Verification =
  | {"{"} kind: &quot;unsupported&quot; | &quot;not_integrated&quot; | &quot;not_requested&quot; {"}"}
  | {"{"} kind: &quot;simulated_pass&quot;; fixtureId: string {"}"}
  | {"{"} kind: &quot;verified&quot;; statementId: string; artifactRefs: string[]; verifierVersion: string; at: string {"}"}</pre>
</section>

<section className="card nar" aria-labelledby="h-metric">
<div className="ch"><h3 id="h-metric">Scoped metric card</h3></div>
<div className="kpi" style={{background: "#0B0E1A"}}><div className="kl">Cash at end of horizon · baseline</div><div className="kv">$1,196,313</div><div className="ks">USD · Dec 2028 · RUN-2291 · simulated</div></div>
<div className="kpi" style={{background: "#0B0E1A"}}><div className="kl">Holdout AUC · MDL-0012 v0.5</div><div className="kv">—</div><div className="ks">Unavailable: EVAL-0441 queued. A queued run has no measured score.</div></div>
<dl className="kvs xs"><dt>Required</dt><dd>unit, period, denominator, source run/dataset, freshness</dd><dt>Unknown</dt><dd>em dash + reason; never 0, NaN or a bare unit</dd></dl>
</section>
</div>

<ConnectedMetrics/>

<section className="card" aria-labelledby="h-comp">
<div className="ch"><h3 id="h-comp">Core components</h3></div>
<div className="g3">
<div className="col"><span className="sec">Buttons</span><div className="row"><button disabled aria-describedby="prototype-unavailable-note" title="Prototype only — this action is not connected" className="btn p" type="button">Run calculation</button><button disabled aria-describedby="prototype-unavailable-note" title="Prototype only — this action is not connected" className="btn" type="button">Compare</button><button disabled aria-describedby="prototype-unavailable-note" title="Prototype only — this action is not connected" className="btn d" type="button">Pause</button><button className="btn" type="button" disabled>Deploy live</button></div><span className="xs mu2">One filled primary per view. Disabled controls carry a reason nearby.</span></div>
<div className="col"><span className="sec">Artifact reference</span><div className="row"><span className="tag">MDL-0007 v1.3</span><span className="tag">ASM-0007 v4</span><span className="tag">RUN-2292</span><span className="tag">sha256:9f2c…e1</span></div><span className="xs mu2">Immutable refs link to the exact version, never “latest”.</span></div>
<div className="col"><span className="sec">Evidence row</span><div className="ev" style={{padding: "6px 0"}}><span className="chip ok"><Icon name="check" size={12} />Passed</span><span className="sm">Reconciliation: closing = opening + Σ net cash flow</span><span className="tag">RUN-2291</span></div></div>
<div className="col"><span className="sec">Permission explanation</span><div className="call"><Icon name="lockoff" size={14} /><span className="sm">Only approvers can record a release decision. Your demo view: Model builder. <span  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Who can approve?</span></span></div></div>
<div className="col"><span className="sec">Confirmation / review panel</span><div className="call wa"><Icon name="warn" size={14} /><span className="sm"><b>Pause DEP-009?</b> Stops paper scoring for 2 consumers. Outstanding paper orders are not cancelled. Simulated — no live service.</span></div></div>
<div className="col"><span className="sec">Job timeline</span><div className="steps"><span className="stp done"><b>1</b>Queued</span><span className="stp done"><b>2</b>Preparing</span><span className="stp on"><b>3</b>Running</span><span className="stp"><b>4</b>Done</span></div></div>
</div>
</section>

<section aria-labelledby="h-states" className="col" style={{gap: "12px"}}>
<h3 id="h-states" style={{fontSize: "16px"}}>State gallery</h3>
<div className="g4">
<div className="st"><span className="chip">Loading</span><div className="sk" style={{width: "80%"}}></div><div className="sk" style={{width: "60%"}}></div><div className="sk" style={{width: "70%"}}></div></div>
<div className="st"><span className="chip">Empty</span><h4>No models yet</h4><p>Start from a template; nothing here is pre-filled.</p><Link className="btn s p" href="/models">Choose template</Link></div>
<div className="st"><span className="chip">Filtered empty</span><h4>No runs match “failed · last 7 days”</h4><p>14 runs exist outside these filters.</p><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Clear filters</span></div>
<div className="st warn"><span className="chip wa">Partial</span><h4>3 of 4 participants reported</h4><p>Aggregate shown for reported participants only.</p></div>
<div className="st warn"><span className="chip wa">Stale</span><h4>Based on ASM-0007 v3</h4><p>Assumptions changed to v4 after this run. Re-run to update.</p><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Re-run</span></div>
<div className="st"><span className="chip">Unavailable metric</span><h4 className="mono">—</h4><p>Sharpe not applicable to a classification model.</p></div>
<div className="st err"><span className="chip bad">No access</span><h4>Restricted to SME Credit Pilot members</h4><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Request access</span></div>
<div className="st err"><span className="chip bad">Validation error</span><h4>A-05 opex growth must be a % per month</h4><p>“1” is ambiguous — enter 1.0 %.</p></div>
<div className="st err"><span className="chip bad">Service error</span><h4>Calculation service unreachable</h4><p>Inputs kept. No run was created.</p><span className="btn s"  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected"><Icon name="retry" size={12} />Retry</span></div>
<div className="st"><span className="chip ok"><Icon name="check" size={12} />Success</span><h4>RUN-2292 completed</h4><p>Simulated run · 24 periods · 0 warnings</p></div>
<div className="st"><span className="chip sim">Simulated pass</span><h4>Demo verification lane</h4><p>Fixture result only. No proof was generated or checked.</p></div>
<div className="st err"><span className="chip bad">Invalid proof</span><h4>Proof doesn&apos;t match artifact digest</h4><p>Expected sha256:9f2c…e1, got sha256:41ab…07.</p></div>
<div className="st"><span className="chip">Unsupported proof</span><h4>Proofs aren&apos;t available for cash-flow graphs</h4><p>Use reconciliation evidence instead.</p></div>
<div className="st"><span className="chip ol">Planned</span><h4>Scheduled delivery</h4><p>Needs a notification service. <span  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Track DESIGN-14 contract</span></p></div>
</div>
</section>

<section className="card" aria-labelledby="h-fx">
<div className="ch"><h3 id="h-fx">Shared fixture graph (demo · totals derived from records)</h3><span className="chip ol">Separate fixture: empty-workspace</span></div>
<div className="tw" role="region" tabIndex={0} aria-labelledby="h-fx"><table className="tbl"><thead><tr><th>ID</th><th>Object</th><th>Key facts</th><th>Used by</th></tr></thead><tbody>
<tr><td className="mono">PRJ-014</td><td>Atlas Runway Plan</td><td className="mu">Northwind Analytics (demo) · owner Ana Ribeiro</td><td className="mu">01 03 04 05 14 15</td></tr>
<tr><td className="mono">ASM-0007 v4</td><td>Assumption set</td><td className="mu">Opening cash $5,400,000 · revenue $180,000/mo · growth 6.0% (downside 2.0%) · GM 72% · opex $400,000/mo +1.0%</td><td className="mu">03 04 05 09</td></tr>
<tr><td className="mono">RUN-2291 / 2292</td><td>Baseline / downside runs</td><td className="mu">Dec 2028 cash $1,196,313 / cash-out Aug 2028 (−$258,662) · runway 24+ / 19 months</td><td className="mu">03 05 09 14</td></tr>
<tr><td className="mono">EXP-0031</td><td>Grounded explanation</td><td className="mu">Cites A-03, RUN-2291, RUN-2292 values</td><td className="mu">04 05 14</td></tr>
<tr><td className="mono">DS-0102 v3</td><td>SME repayment ledger</td><td className="mu">Harbor Credit Union (demo) · compute-only · local connector CN-04</td><td className="mu">06 07 09</td></tr>
<tr><td className="mono">MDL-0012 v0.5</td><td>SME 12-month default classifier</td><td className="mu">Predictive · EVAL-0440 AUC 0.781 · REV-0058 · DEP-009 paper</td><td className="mu">07–11 13</td></tr>
<tr><td className="mono">MDL-0015 v0.2</td><td>Conditional revenue path generator</td><td className="mu">Generative · SCN-0077 / 0078 · 1,000 paths, seed 42</td><td className="mu">05 09</td></tr>
<tr><td className="mono">FED-03 / FR-118</td><td>4-bank pilot federation / run</td><td className="mu">Simulated · quorum 3 of 4 · Meridian dropout round 5</td><td className="mu">07 08</td></tr>
<tr><td className="mono">GOV-0019 · LIC-0005 · INC-0012</td><td>Case · licence · incident</td><td className="mu">Consent evidence missing DS-0115 · demo research licence · freshness incident</td><td className="mu">10 11 13</td></tr>
</tbody></table></div>
</section>

  </section>;
}
