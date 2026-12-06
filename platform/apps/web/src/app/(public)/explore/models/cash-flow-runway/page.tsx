import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";
import { RunwayTry } from "@/components/site/runway-try";
import { publishedRunwayExample } from "@/lib/site/runway-example";

export const metadata: Metadata = { title: "Cash-flow & runway model", description: "How many months will our cash last, and which assumption moves that most? Try it with your own numbers in your browser." };

// Design source: canvas "GeFi public website — results & privacy" · Model-Runway
export default function CashFlowRunwayPage() {
  const example = publishedRunwayExample();
  return (
    <>
<section className="sec" style={{paddingTop: "40px", paddingBottom: "40px"}}>
<div className="wrap">
<nav aria-label="Breadcrumb" className="sm"><Link href="/explore/models">Models</Link> <span className="mu">/</span> <Link href="/use-cases/forecast-cash-runway">Forecast cash</Link> <span className="mu">/</span> <span aria-current="page">Cash-flow &amp; runway</span></nav>
<div className="split" style={{marginTop: "18px", gap: "40px"}}>
<div className="a">
<h1 className="h1" style={{fontSize: "52px"}}>Cash-flow &amp; runway</h1>
<p className="lead" style={{marginTop: "12px", maxWidth: "640px"}}>How many months will our cash last, and which assumption moves that most?</p>
<div className="row" style={{gap: "8px", marginTop: "18px"}}><span className="st run"><SiteIcon name="check" size={14} />Available to run</span><span className="st out">Runs in your browser</span><a className="st out" href="#example-check">{example.label}</a><span className="st out">Open to anyone</span></div>
</div>
<div className="b row" style={{alignSelf: "flex-end"}}><a className="btn p" href="#try">Try your own numbers</a><a className="btn" href="#method">Method</a></div>
</div>
</div>
</section>

<section className="sec alt" style={{paddingTop: "48px"}} aria-labelledby="ex">
<div className="wrap">
<div className="row" style={{justifyContent: "space-between"}}><h2 id="ex" className="h3">Worked example · Atlas Runway Plan</h2><span className="st out">Fictional sample data · USD · monthly · Jan 2027 – Dec 2028</span></div>
<div className="g4" style={{marginTop: "20px"}}>
<div className="card kpi"><p className="l">Runway · baseline (6%/mo)</p><p className="v">24+ mo</p><p className="s">positive through Dec 2028</p></div>
<div className="card kpi" style={{borderColor: "#B45309"}}><p className="l">Runway · downside (2%/mo)</p><p className="v" style={{color: "#B45309"}}>19 mo</p><p className="s">first month below zero: Aug 2028</p></div>
<div className="card kpi"><p className="l">Cash, Dec 2028 · baseline</p><p className="v">$1,196,313</p><p className="s">downside −$1,446,713</p></div>
<div className="card kpi"><p className="l">Difference, Dec 2028</p><p className="v">−$2,643,026</p><p className="s">downside minus baseline</p></div>
</div>
<div className="split" style={{marginTop: "24px"}}>
<figure className="a card" style={{padding: "20px"}} aria-labelledby="fc">
<p id="fc" className="b sm">Cash balance by month, three scenarios</p>
<div style={{marginTop: "10px"}}><svg viewBox="0 0 640 260" width="100%" role="img" aria-label="Cash balance by month, Jan 2027 to Dec 2028, three demo scenarios." style={{display: "block"}}><line x1="56" x2="624" y1="230.0" y2="230.0" stroke="#E2E5F0"/><text x="48" y="234.0" textAnchor="end" fontSize="11" fill="#5B6382" fontFamily="JetBrains Mono, ui-monospace, monospace">−$2M</text><line x1="56" x2="624" y1="176.0" y2="176.0" stroke="#7180AC"/><text x="48" y="180.0" textAnchor="end" fontSize="11" fill="#5B6382" fontFamily="JetBrains Mono, ui-monospace, monospace">$0M</text><line x1="56" x2="624" y1="122.0" y2="122.0" stroke="#E2E5F0"/><text x="48" y="126.0" textAnchor="end" fontSize="11" fill="#5B6382" fontFamily="JetBrains Mono, ui-monospace, monospace">$2M</text><line x1="56" x2="624" y1="68.0" y2="68.0" stroke="#E2E5F0"/><text x="48" y="72.0" textAnchor="end" fontSize="11" fill="#5B6382" fontFamily="JetBrains Mono, ui-monospace, monospace">$4M</text><line x1="56" x2="624" y1="14.0" y2="14.0" stroke="#E2E5F0"/><text x="48" y="18.0" textAnchor="end" fontSize="11" fill="#5B6382" fontFamily="JetBrains Mono, ui-monospace, monospace">$6M</text><text x="56.0" y="252" textAnchor="start" fontSize="11" fill="#5B6382" fontFamily="JetBrains Mono, ui-monospace, monospace">Jan 2027</text><text x="327.7" y="252" textAnchor="middle" fontSize="11" fill="#5B6382" fontFamily="JetBrains Mono, ui-monospace, monospace">Dec 2027</text><text x="624.0" y="252" textAnchor="end" fontSize="11" fill="#5B6382" fontFamily="JetBrains Mono, ui-monospace, monospace">Dec 2028</text><path d="M56.0,37.5 L80.7,44.7 L105.4,51.8 L130.1,58.7 L154.8,65.6 L179.5,72.2 L204.2,78.7 L228.9,85.1 L253.6,91.2 L278.3,97.1 L303.0,102.7 L327.7,108.1 L352.3,113.3 L377.0,118.1 L401.7,122.6 L426.4,126.8 L451.1,130.5 L475.8,133.9 L500.5,136.8 L525.2,139.3 L549.9,141.2 L574.6,142.7 L599.3,143.5 L624.0,143.7" fill="none" stroke="#4F3FE0" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="none"/><path d="M56.0,37.5 L80.7,44.8 L105.4,52.2 L130.1,59.6 L154.8,67.1 L179.5,74.6 L204.2,82.1 L228.9,89.7 L253.6,97.2 L278.3,104.9 L303.0,112.5 L327.7,120.2 L352.3,128.0 L377.0,135.7 L401.7,143.5 L426.4,151.4 L451.1,159.2 L475.8,167.1 L500.5,175.0 L525.2,183.0 L549.9,191.0 L574.6,199.0 L599.3,207.0 L624.0,215.1" fill="none" stroke="#B45309" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="6 4"/><path d="M56.0,37.5 L80.7,44.6 L105.4,51.6 L130.1,58.3 L154.8,64.8 L179.5,71.0 L204.2,76.9 L228.9,82.5 L253.6,87.7 L278.3,92.5 L303.0,96.9 L327.7,100.8 L352.3,104.1 L377.0,106.9 L401.7,109.0 L426.4,110.5 L451.1,111.1 L475.8,111.0 L500.5,109.9 L525.2,107.9 L549.9,104.7 L574.6,100.4 L599.3,94.9 L624.0,87.9" fill="none" stroke="#1D4ED8" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="2 4"/><circle cx="525.2" cy="183.0" r="4.5" fill="#B45309"/><text x="517.2" y="203.0" textAnchor="end" fontSize="12" fontWeight="600" fill="#0B0E1A" fontFamily="Inter, system-ui, sans-serif">Downside: cash below zero, Aug 2028</text></svg></div>
<div className="row xs" style={{gap: "16px"}}><span className="row" style={{gap: "6px"}}><svg width="22" height="6" aria-hidden="true"><line x1="0" y1="3" x2="22" y2="3" stroke="#4F3FE0" strokeWidth="3" /></svg>Baseline 6%</span><span className="row" style={{gap: "6px"}}><svg width="22" height="6" aria-hidden="true"><line x1="0" y1="3" x2="22" y2="3" stroke="#B45309" strokeWidth="3" strokeDasharray="5 3" /></svg>Downside 2%</span><span className="row" style={{gap: "6px"}}><svg width="22" height="6" aria-hidden="true"><line x1="0" y1="3" x2="22" y2="3" stroke="#1D4ED8" strokeWidth="3" strokeDasharray="2 3" /></svg>Upside 8%</span></div>
<figcaption className="sm" style={{marginTop: "12px"}}><b>In words:</b> all three start at $5.4M. At 2% monthly growth, cash falls steadily and drops below zero in Aug 2028. At 6% it bottoms out near $1.2M. At 8% it turns up after May 2028. These are calculated results, not forecasts, so there is no uncertainty band.</figcaption>
</figure>
<div className="b card" style={{padding: "20px"}}>
<h3 className="b" style={{fontSize: "17px"}}>What changed between scenarios</h3>
<div className="arow"><div><p className="b sm">Monthly revenue growth</p><p className="xs mu">Downside is user-defined</p></div><p className="num sm">6.0% → <b>2.0%</b></p></div>
<div className="arow"><div><p className="sm">Opening cash · Dec 31, 2026</p></div><p className="num sm mu">$5,400,000 =</p></div>
<div className="arow"><div><p className="sm">Revenue, Jan 2027</p></div><p className="num sm mu">$180,000 =</p></div>
<div className="arow"><div><p className="sm">Gross margin</p></div><p className="num sm mu">72.0% =</p></div>
<div className="arow"><div><p className="sm">Opex, Jan 2027 · growth</p></div><p className="num sm mu">$400,000 · 1.0% =</p></div>
<div className="prov" style={{marginTop: "12px"}}><SiteIcon name="doc" size={16} /><span><b>Explanation, from the selected run:</b> With revenue growth at 2.0% instead of 6.0%, cash falls below zero in Aug 2028 (−$258,662). Runway is 19 months. The baseline ends Dec 2028 at $1,196,313.</span></div>
</div>
</div>
<details className="dis card" id="table" style={{marginTop: "20px", padding: "6px 20px"}}><summary><SiteIcon name="table" size={16} /> Show the 24 months as a table</summary>
<div className="tw" tabIndex={0} role="region" aria-label="Monthly cash table, scrolls sideways" style={{margin: "4px 0 16px"}}><table className="tbl"><caption>Cash at month end, USD (selected months; full table has 24 rows)</caption><thead><tr><th scope="col">Month</th><th scope="col" className="r">Baseline 6%</th><th scope="col" className="r">Downside 2%</th><th scope="col" className="r">Upside 8%</th></tr></thead><tbody>
<tr><th scope="row" style={{fontWeight: "500"}}>Jan 2027</th><td className="r num">5,129,600</td><td className="r num">5,129,600</td><td className="r num">5,129,600</td></tr>
<tr><th scope="row" style={{fontWeight: "500"}}>Dec 2027</th><td className="r num">2,513,343</td><td className="r num">2,065,206</td><td className="r num">2,786,434</td></tr>
<tr><th scope="row" style={{fontWeight: "500"}}>Jul 2028</th><td className="r num">1,450,937</td><td className="r num">35,778</td><td className="r num">2,447,078</td></tr>
<tr><th scope="row" style={{fontWeight: "500"}}>Aug 2028</th><td className="r num">1,359,811</td><td className="r num">−258,662</td><td className="r num">2,523,149</td></tr>
<tr><th scope="row" style={{fontWeight: "500"}}>Dec 2028</th><td className="r num">1,196,313</td><td className="r num">−1,446,713</td><td className="r num">3,263,327</td></tr>
</tbody></table></div></details>
</div>
</section>

<section className="sec" id="try" aria-labelledby="tryh">
<RunwayTry />
</section>

<section className="sec alt" id="method" aria-labelledby="mh">
<div className="wrap split">
<div className="a">
<h2 id="mh" className="h3">Method and inputs</h2>
<p className="mu" style={{marginTop: "8px"}}>A deterministic monthly calculation: the same inputs always give the same result.</p>
<div className="tw" tabIndex={0} role="region" aria-label="Table, scrolls sideways on small screens" style={{marginTop: "14px"}}><table className="tbl"><thead><tr><th scope="col">Step</th><th scope="col">Formula (month t)</th></tr></thead><tbody>
<tr><td>Revenue</td><td className="mono sm">revenue₁ × (1 + growth)^(t−1)</td></tr>
<tr><td>Gross profit</td><td className="mono sm">revenue × gross margin</td></tr>
<tr><td>Operating expenses</td><td className="mono sm">opex₁ × (1 + opex growth)^(t−1)</td></tr>
<tr><td>Net cash flow</td><td className="mono sm">gross profit − opex</td></tr>
<tr><td>Cash</td><td className="mono sm">previous cash + net cash flow</td></tr>
<tr><td>Runway</td><td className="sm">last month with cash ≥ 0 (“24+” if never negative)</td></tr>
</tbody></table></div>
<p className="sm mu" style={{marginTop: "10px"}}>Not modelled: tax, financing, working-capital timing, seasonality. <Link href="/resources/methods/runway-calculation">Read the full method</Link></p>
</div>
<div className="b">
<h2 className="h3">Evaluation</h2>
<p id="example-check" className="sm" style={{marginTop: "8px"}}><b>{example.label}</b> · {example.model}. {example.detail}</p>
<p className="sm mu" style={{marginTop: "8px"}}>A calculation is checked for internal consistency. There is no accuracy score because there is no history to test against.</p>
<ul className="sm" style={{listStyle: "none", padding: "0", marginTop: "12px", display: "flex", flexDirection: "column", gap: "8px"}}>
<li className="row" style={{flexWrap: "nowrap", gap: "8px", alignItems: "flex-start"}}><span style={{color: "#047857"}}><SiteIcon name="check" size={16} /></span>Reconciles: Dec 2028 cash = $5,400,000 + Σ monthly net cash flow</li>
<li className="row" style={{flexWrap: "nowrap", gap: "8px", alignItems: "flex-start"}}><span style={{color: "#047857"}}><SiteIcon name="check" size={16} /></span>Units and signs consistent; no circular references</li>
<li className="row" style={{flexWrap: "nowrap", gap: "8px", alignItems: "flex-start"}}><span style={{color: "#B45309"}}><SiteIcon name="dash" size={16} /></span>Whether your assumptions are realistic is your judgement</li></ul>
<details className="dis" style={{marginTop: "12px"}}><summary>Advanced details</summary><dl className="xs mono" style={{display: "grid", gridTemplateColumns: "auto 1fr", gap: "4px 12px", paddingBottom: "10px"}}><dt>Model</dt><dd style={{margin: "0"}}>MDL-0007 v1.3</dd><dt>Assumptions</dt><dd style={{margin: "0"}}>ASM-0007 v4</dd><dt>Runs</dt><dd style={{margin: "0"}}>RUN-2291 · RUN-2292 · DEMO-UPSIDE-08</dd></dl></details>
</div>
</div>
</section>

<section className="sec" aria-labelledby="next">
<div className="wrap card" style={{padding: "32px", display: "flex", flexWrap: "wrap", gap: "20px", justifyContent: "space-between", alignItems: "center"}}>
<div><h2 id="next" className="h3">Want to keep your work or use your own data?</h2><p className="mu sm" style={{marginTop: "4px"}}>Saving and connected data need an account. Access is by request while sign-in is being built.</p></div>
<div className="row"><Link className="btn p" href="/contact">Request access</Link><Link className="btn" href="/use-cases/forecast-cash-runway">See the use case</Link></div>
</div>
</section>

    </>
  );
}
