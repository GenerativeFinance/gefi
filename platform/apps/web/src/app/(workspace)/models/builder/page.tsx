import { FinancialJourney } from "@/components/m8/financial-journey";
import { ThreeStatementView } from "@/components/m8/three-statement-view";
import { DeveloperViewLinks } from "@/components/m8/developer-view-links";
import { demoResearchAvailability, MODELS } from "@/lib/m8/model-workspace";
export const metadata = {"title": "Atlas cash-flow & runway \u2014 GeFi"};
import Link from "next/link";
import { RunShell } from "@/components/m8/run-shell";
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";
import { resultAxes } from "@/lib/m8/result-kind";

// Design source: M8 canvas · D03-Builder
export default async function ModelBuilderPage({searchParams}: {searchParams: Promise<Record<string,string|string[]|undefined>>}) {
  const params=await searchParams;
  const value=(key:string)=>typeof params[key] === "string" ? params[key] as string : undefined;
  const modelId = value("model");
  const source = value("source");
  const selected = !source || source === "demo" ? MODELS.find(model => model.id === (modelId ?? "MDL-0007")) : undefined;
  if ((modelId && modelId !== "MDL-0007") || (source && source !== "demo")) {
    const project = selected?.project === "PRJ-011" ? "SME Credit Pilot"
      : selected?.project === "PRJ-016" ? "Synthetic Ledger Study"
      : selected?.project === "PRJ-014" ? "Atlas Runway Plan" : undefined;
    return (
      <Shell project={project} active="builder" crumbs={["Northwind Analytics", "Models", "Model selection"]} axes={resultAxes("No saved run opened", "None")}>
        <h1>Model selection</h1>
        {selected && <p className="sm">{demoResearchAvailability(selected.capability)}</p>}
        <FinancialJourney view="builder" modelId={modelId} source={source} />
      </Shell>
    );
  }
  return (
    <RunShell runId={value("run")} compareId={value("compare")} project="Atlas Runway Plan" active="builder" crumbs={["Atlas Runway Plan", "Models", "MDL-0007", "Build"]}>
<div className="ph">
<div><div className="row"><span className="chip inf"><Icon name="build" size={12} />Deterministic · Cash flow / runway</span><span className="tag">MDL-0007</span><span className="chip">v1.3 · fixed demo graph</span>{selected && <span className="chip">{demoResearchAvailability(selected.capability)}</span>}<span className="mu2 xs">review not recorded for local runs</span></div>
<h1 style={{marginTop: "8px"}}>Atlas cash-flow & runway</h1><p>Monthly USD plan, Jan 2027 – Dec 2028 (24 periods). Owner Ana Ribeiro · purpose: board runway review.</p></div>

</div>
<FinancialJourney view="builder" runId={value("run")} compareId={value("compare")} modelId={value("model")} source={value("source")} />
<ThreeStatementView params={params} />
<details className="card col"><summary>Original static M8 reference example · not the selected run</summary><p className="sm mu">Reference fixtures and design states only. Values below do not change with the selected local run above.</p>
<nav className="otabs" aria-label="Model sections"><span  role="link" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Overview</span><span  className="on" aria-current="page" role="link" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Build</span><span  role="link" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Runs 3</span><Link href="/scenarios">Scenarios 2</Link><Link href="/evidence">Evidence</Link><span  role="link" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Versions</span><span  role="link" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Releases</span></nav>
<ol className="steps" aria-label="Builder steps" style={{listStyle: "none", margin: "0", padding: "0"}}>
<li className="stp done"><b>1</b>Purpose & horizon</li><li className="stp done"><b>2</b>Assumptions</li><li className="stp on" aria-current="step"><b>3</b>Calculation graph</li><li className="stp"><b>4</b>Run</li><li className="stp"><b>5</b>Compare</li><li className="stp"><b>6</b>Explain</li><li className="stp"><b>7</b>Review</li>
</ol>

<div className="split">
<div className="wide">
<section className="card" aria-labelledby="h-graph">
<div className="ch"><h3 id="h-graph">Calculation graph</h3><div className="seg" role="group" aria-label="View"><span  className="on" role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Graph</span><span  role="button" tabIndex={0} aria-disabled="true" aria-describedby="prototype-unavailable-note" title="Prototype only — this interaction is not connected">Table</span></div></div>
<div className="g5" style={{alignItems: "stretch"}}>
<div className="col"><span className="sec">Inputs</span><div className="gnode in"><div className="xs mu">A-02 · A-03</div><div className="v">Revenue drivers</div></div><div className="gnode in"><div className="xs mu">A-04</div><div className="v">Gross margin</div></div><div className="gnode in"><div className="xs mu">A-05 · A-06</div><div className="v">Opex drivers</div></div><div className="gnode in"><div className="xs mu">A-01</div><div className="v">Opening cash</div></div></div>
<div className="col"><span className="sec">Derived</span><div className="gnode"><div className="xs mu">D-01 Revenue(t)</div><div className="v xs">A-02·(1+A-03)^(t−1)</div></div><div className="gnode"><div className="xs mu">D-02 Gross profit(t)</div><div className="v xs">D-01·A-04</div></div><div className="gnode"><div className="xs mu">D-03 Opex(t)</div><div className="v xs">A-05·(1+A-06)^(t−1)</div></div></div>
<div className="col"><span className="sec">Flow</span><div className="gnode" style={{borderColor: "#B3AAFF"}}><div className="xs mu">D-04 Net cash flow(t)</div><div className="v xs">D-02 − D-03</div></div><div className="gnode"><div className="xs mu">D-05 Cash(t)</div><div className="v xs">D-05(t−1) + D-04(t)</div></div></div>
<div className="col"><span className="sec">Outputs</span><div className="gnode out"><div className="xs mu">O-01 Closing cash, Dec 2028</div><div className="v">D-05(24)</div></div><div className="gnode out"><div className="xs mu">O-02 Runway (months)</div><div className="v xs">last t with D-05 ≥ 0</div></div></div>
<div className="col"><span className="sec">Checks</span><div className="gnode"><div className="xs mu">C-01 Reconciliation</div><div className="v xs">D-05(24) = A-01 + ΣD-04</div></div><div className="gnode"><div className="xs mu">C-02 Units</div><div className="v xs">USD/month only</div></div></div>
</div>
<div className="card" style={{background: "#0B0E1A", marginTop: "14px"}} aria-label="Formula inspector">
<div className="row"><span className="sec">Inspector</span><span className="tag">D-04 Net cash flow</span><span className="sp"></span><span className="xs mu2">Sign: inflow +, outflow −</span></div>
<div className="row" style={{marginTop: "8px", gap: "14px"}}><span className="mono sm">D-04(Jan 2027) = D-02 129,600 − D-03 400,000 = <b className="bad-t">−270,400</b> USD</span><span className="xs mu">Depends on A-02, A-03, A-04, A-05, A-06 · used by D-05, O-01, O-02</span></div>
</div>
</section>
</div>

</div>

<section className="card" aria-labelledby="h-ml">
<div className="ch"><h3 id="h-ml">Eligible ML branch (other templates)</h3><span className="mu sm">Shown for predictive tasks only — not on deterministic models</span></div>
<div className="steps"><span className="stp done"><b>1</b>Task: binary default</span><span className="stp done"><b>2</b>Schema & permitted use</span><span className="stp done"><b>3</b>DS-0102 v3 (compute-only)</span><span className="stp on"><b>4</b>Model & configuration</span><span className="stp"><b>5</b>Compatibility</span><span className="stp"><b>6</b>Run</span></div>
<div className="row" style={{marginTop: "12px"}}><span className="sm">Gradient-boosted trees · </span><button disabled aria-describedby="prototype-unavailable-note" title="Prototype only — this action is not connected" className="btn s" type="button" aria-expanded={false}>Advanced hyperparameters <Icon name="chev" size={12} /></button><span className="call wa sm" style={{padding: "6px 10px"}}><Icon name="warn" size={13} />DS-0111 v2: currency EUR vs USD expected — map or exclude before running</span></div>
</section>

</details>
      <DeveloperViewLinks screens={["build"]} />
    </RunShell>
  );
}
