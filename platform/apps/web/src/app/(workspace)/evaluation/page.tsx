import { FinancialJourney } from "@/components/m8/financial-journey";
import { DeveloperViewLinks } from "@/components/m8/developer-view-links";
export const metadata = {"title": "Evaluation \u2014 GeFi"};
import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { Icon } from "@/components/m8/icon";
import { ResultKindLabel } from "@/components/m8/result-kind-label";
import { SAMPLE_SLUG } from "@/lib/m8/model-results";

// Design source: M8 canvas · D09-Evaluation
export default async function EvaluationPage({searchParams}: {searchParams: Promise<Record<string,string|string[]|undefined>>}) {
  const params=await searchParams;
  const value=(key:string)=>typeof params[key] === "string" ? params[key] as string : undefined;
  return (
    <Shell project="Atlas Runway Plan" active="eval" crumbs={["Northwind Analytics", "Experiments", "Evaluation"]}>
<div className="ph">
<div><h1>Evaluation</h1><p>What was checked for this result and what was not. A calculation is checked for internal consistency; there is no accuracy score because there is no history to test it against.</p></div>
<div className="acts"><Link className="btn p" href="/evaluation/owner-reference">Open recorded financial validation</Link><Link className="btn" href="/evaluation/liquidity-stress">Inspect exact liquidity decisions</Link></div>
</div>

<FinancialJourney view="evaluation" runId={value("run")} compareId={value("compare")} modelId={value("model")} source={value("source")} />
<section className="card col" id="sample-evaluation" aria-labelledby="h-sample-evaluation">
<div className="row"><h2 className="b" id="h-sample-evaluation">EVAL-0440 · MDL-0012 v0.5 · binary default within 12 months</h2><ResultKindLabel kind="demo_fixture" /><span className="chip ol">Synthetic sample</span></div>
<p className="sm">EVAL-0440 is a sample evaluation on synthetic data for Credit Oracle, a different model type. It has its own test period and metric definitions, it is a demo fixture on a synthetic split, and it is not a validated result. None of its figures are part of the runway checks above.</p>
<div className="row"><Link className="btn" href={`/models/${SAMPLE_SLUG}/results`}>Back to model results</Link></div>
</section>
<nav aria-labelledby="h-eval-references" className="col">
<h2 className="b" id="h-eval-references" style={{fontSize: "16px"}}>Recorded evaluation references</h2>
<p><Link className="btn p" href="/evaluation/model-classes">Find recorded studies by model class</Link></p>
<p><Link className="btn" href={`/evaluation/evidence${value("run") ? `?run=${encodeURIComponent(value("run")!)}` : ""}`}>Evidence and checks for the selected run</Link></p>
<p><Link className="btn" href="/evaluation/debt-maturities">Inspect recorded debt maturities</Link></p>
<p><Link className="btn" href="/workspace/backtests">Configure and run project backtests</Link></p>
<p><Link className="btn" href="/evaluation/ranking-backtest">Read the retained ranking backtest</Link></p>
<p><Link className="btn" href="/evaluation/runway-reference">Inspect recorded GF-M38 numerical cases</Link></p>
<p><Link className="btn" href="/evaluation/project-finance-reference">Inspect retained project timing and covenant inputs</Link></p>
<p><Link className="btn" href="/evaluation/calendar-reference">Inspect calendar contracts and exit limits</Link></p>
<p><Link className="btn" href="/evaluation/growth-equity-reference">Inspect growth equity financing and exits</Link></p>
<p><Link className="btn" href="/evaluation/allowance-bridge">Inspect versioned allowance bridges</Link></p>
<p><Link className="btn" href="/scenarios/observed">Compare recorded cash scenarios</Link></p>
<p><Link className="btn" href="/evaluation/startup-funding">Compare recorded startup funding scenarios</Link></p>
<p><Link className="btn" href="/evaluation/infrastructure-reference">Inspect infrastructure maintenance and handback</Link></p>
<p><Link className="btn" href="/evaluation/recapitalization-reference">Compare recorded recapitalization structures</Link></p>
</nav>
<p id="momentum-evidence"><Link className="btn" href="/evaluation/momentum-reference">Inspect momentum adjustment evidence</Link><br /><span className="xs mu">Retained #796 synthetic records; separate from this local run and BT-0031.</span></p>
<details className="card col"><summary>Original static M8 reference example · not the selected run</summary>
<nav className="seg" aria-label="Evaluation reference examples"><a href="#fin">Financial validation</a><a href="#pred">Predictive</a><a href="#bt">Strategy backtest</a><a href="#gen">Generative</a></nav>
<p className="sm mu">Reference fixtures and design states only. Values below do not change with the selected local run above.</p>
<section className="card" id="fin" aria-labelledby="h-fin">
<div className="ch"><h3 id="h-fin">Financial validation · MDL-0007 v1.3 · RUN-2291 / RUN-2292</h3><div className="row"><span className="chip inf">Deterministic</span><span className="chip sim">Simulated engine</span><span className="xs mu2">No accuracy score or train/test split applies</span></div></div>
<div className="split">
<div className="nar" style={{flexBasis: "300px"}}>
<div className="ev"><Icon name="check" size={14} /><span className="sm">Assumptions complete: 6/6 sourced, owned</span></div>
<div className="ev"><Icon name="check" size={14} /><span className="sm">Units, period & sign consistent</span></div>
<div className="ev"><Icon name="check" size={14} /><span className="sm">Formula graph: acyclic, no orphan nodes</span></div>
<div className="ev"><Icon name="check" size={14} /><span className="sm">Reconciliation C-01 holds for both runs</span></div>
<div className="ev"><Icon name="info" size={14} /><span className="sm">Assumption reasonableness — <b>user-asserted</b>, not platform-checked</span></div>
</div>
<div className="wide">
<span className="sec">Sensitivity · runway months (horizon 24) by A-03 growth × A-04 gross margin</span>
<div className="tw" style={{marginTop: "8px"}}><table className="tbl sm"><thead><tr><th>Growth ↓ / GM →</th><th className="r">68%</th><th className="r">72% (base)</th><th className="r">76%</th></tr></thead><tbody>
<tr><td>2.0% (downside)</td><td className="r num bad-t">18</td><td className="r num bad-t b">19</td><td className="r num bad-t">19</td></tr>
<tr><td>3.0%</td><td className="r num bad-t">19</td><td className="r num bad-t">20</td><td className="r num wa-t">21</td></tr>
<tr><td>4.0%</td><td className="r num wa-t">21</td><td className="r num wa-t">22</td><td className="r num wa-t">23</td></tr>
<tr><td>5.0%</td><td className="r num">24+</td><td className="r num">24+</td><td className="r num">24+</td></tr>
<tr><td>6.0% (baseline)</td><td className="r num">24+</td><td className="r num b">24+</td><td className="r num">24+</td></tr>
</tbody></table></div>
<p className="xs mu2" style={{marginTop: "6px"}}>15 simulated runs (RUN-2301…2315) · all other assumptions at ASM-0007 v4 · “24+” = positive through Dec 2028.</p>
</div>
</div>
</section>

<section className="card" id="pred" aria-labelledby="h-pred">
<div className="ch"><h3 id="h-pred">EVAL-0440 · MDL-0012 v0.5 · binary default within 12 months</h3><div className="row"><span className="chip or">Predictive</span><span className="chip ok">Completed</span><span className="chip sim">Simulated compute</span></div></div>
<div className="split">
<div className="nar" style={{flexBasis: "300px"}}>
<dl className="kvs xs"><dt>Train</dt><dd>Jan 2021 – Dec 2024 · point-in-time</dd><dt>Test</dt><dd>Jan – Jun 2025 · out-of-time · n = 12,480</dd><dt>Data</dt><dd>DS-0102 v3 · DS-0108 v5 · DS-0111 v2</dd><dt>Baseline</dt><dd>Logistic regression, same features</dd><dt>Tuning</dt><dd>14 trials on validation only (log attached)</dd><dt>Platform-checked</dt><dd>split dates, no row overlap, leakage test T-14</dd><dt>User-asserted</dt><dd>label definition, no survivorship in source</dd></dl>
</div>
<div className="wide">
<div className="g4">
<div className="kpi"><div className="kl">AUC</div><div className="kv">0.781</div><div className="ks">95% CI 0.769–0.793 · baseline 0.742</div></div>
<div className="kpi"><div className="kl">Brier score</div><div className="kv">0.091</div><div className="ks">lower is better · baseline 0.098</div></div>
<div className="kpi"><div className="kl">Default rate (test)</div><div className="kv">10.6%</div><div className="ks">1,323 of 12,480 loans</div></div>
<div className="kpi"><div className="kl">Sharpe / win rate</div><div className="kv">—</div><div className="ks">Not applicable to a classifier</div></div>
</div>
<span className="sec" style={{display: "block", marginTop: "14px"}}>Calibration by predicted-risk decile (selected)</span>
<div className="tw" style={{marginTop: "8px"}}><table className="tbl sm"><thead><tr><th>Decile</th><th className="r">Loans</th><th className="r">Mean predicted</th><th className="r">Observed</th></tr></thead><tbody>
<tr><td>1 (lowest)</td><td className="r num">1,248</td><td className="r num">1.9%</td><td className="r num">2.2%</td></tr>
<tr><td>5</td><td className="r num">1,248</td><td className="r num">7.4%</td><td className="r num">6.9%</td></tr>
<tr><td>10 (highest)</td><td className="r num">1,248</td><td className="r num">34.8%</td><td className="r num">31.6%</td></tr>
</tbody></table></div>
</div>
</div>
</section>

<div className="split">
<section className="card wide" id="bt" aria-labelledby="h-bt">
<div className="ch"><h3 id="h-bt">BT-0031 · momentum factor screener · historical simulation</h3><div className="row"><span className="chip or">Strategy</span><span className="chip sim">Demo fixture results</span></div></div>
<dl className="kvs xs"><dt>Capital · currency</dt><dd>$1,000,000 · USD</dd><dt>Universe</dt><dd>US large caps, point-in-time membership (incl. delisted)</dd><dt>Period</dt><dd>Jan 2015 – Dec 2024 · walk-forward, 3-yr train / 1-yr test</dd><dt>Benchmark</dt><dd>Equal-weight universe</dd><dt>Costs</dt><dd>5 bps fees + 10 bps slippage · monthly rebalance · next-open fills</dd></dl>
<div className="tw" style={{marginTop: "12px"}}><table className="tbl sm"><thead><tr><th>Out-of-sample 2018–2024</th><th className="r">Strategy (net)</th><th className="r">Benchmark</th></tr></thead><tbody>
<tr><td>Annualised return</td><td className="r num">9.8%</td><td className="r num">8.9%</td></tr>
<tr><td>Max drawdown</td><td className="r num bad-t">−31.4%</td><td className="r num bad-t">−33.9%</td></tr>
<tr><td>Annual turnover</td><td className="r num">286%</td><td className="r num">—</td></tr>
<tr><td>Costs paid (cumulative)</td><td className="r num">$84,120</td><td className="r num">—</td></tr>
</tbody></table></div>
<p className="xs mu2" style={{marginTop: "8px"}}>Evidence about one defined historical simulation — not a forecast and not proof of real execution.</p>
</section>
<section className="card nar" id="gen" aria-labelledby="h-gen">
<div className="ch"><h3 id="h-gen">EVAL-0452 · MDL-0015 v0.2</h3><span className="chip pri">Generative</span></div>
<dl className="kvs xs"><dt>Protocol</dt><dd>500 held-out revenue series, 12-month backcasts</dd><dt>90% band coverage</dt><dd className="mono">86.4% (target 90%)</dd><dt>50% band coverage</dt><dd className="mono">47.8%</dd><dt>Tail (p95) breach</dt><dd className="mono">7.1%</dd><dt>Constraint validity</dt><dd className="mono">99.7% paths</dd><dt>Privacy tests</dt><dd>Unsupported — not run</dd></dl>
<div className="call wa" style={{marginTop: "10px"}}><Icon name="warn" size={14} /><span className="xs">Bands are slightly too narrow. Note this limitation in any report.</span></div>
</section>
</div>

<section className="card" aria-labelledby="h-gate">
<div className="ch"><h3 id="h-gate">Next step for EVAL-0440</h3></div>
<div className="row"><Link className="btn p" href="/reviews">Request review</Link><Link className="btn" href="/deployments">Use in research / paper</Link><button className="btn" type="button" disabled>Deploy live</button><span className="xs mu2">Live deployment isn&apos;t implemented or authorised.</span></div>
</section>

<section aria-labelledby="h-es" className="col" style={{gap: "12px"}}>
<h3 id="h-es" style={{fontSize: "16px"}}>Evaluation states</h3>
<div className="g4">
<div className="st"><span className="chip">First run</span><h4>No evaluations yet</h4><p>Choose a model version and a protocol for its class.</p></div>
<div className="st err"><span className="chip bad">Invalid period</span><h4>Test period overlaps training</h4><p>Jan 2024 appears in both. Move the test start to Jan 2025.</p></div>
<div className="st"><span className="chip ol">Unsupported task</span><h4>No protocol for ranking models yet</h4></div>
<div className="st warn"><span className="chip wa">Incomplete data</span><h4>DS-0108 missing Mar 2025</h4><p>Results will exclude 1 month; labelled partial.</p></div>
<div className="st"><span className="chip inf">Running</span><div className="bar"><i style={{width: "60%"}}></i></div><p>Fold 3 of 5 · simulated</p></div>
<div className="st warn"><span className="chip wa">Stale</span><h4>Model changed to v0.6-draft</h4><p>EVAL-0440 still describes v0.5 only.</p></div>
<div className="st"><span className="chip">Missing benchmark</span><h4>No benchmark series selected</h4><p>Relative metrics shown as —.</p></div>
<div className="st err"><span className="chip bad">Failed</span><h4>Out of memory in fold 2</h4><p>No metrics recorded. <span  aria-disabled="true" title="Prototype only — this interaction is not connected">Retry</span></p></div>
</div>
</section>

</details>
      <p><Link href="/evaluation/quoting-reference">Inspect paper quote limits and refusals</Link></p>
      <DeveloperViewLinks screens={["coverage", "bench"]} />
    </Shell>
  );
}
