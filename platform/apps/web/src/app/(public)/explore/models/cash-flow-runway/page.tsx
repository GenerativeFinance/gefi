import { RUNWAY_METHOD_HREF } from "@/lib/m8/learning-context";
import { PERSONAL_SIGN_IN_HREF } from "@/lib/site/public-entry";
import { publicPageMetadata } from "@/lib/site/public-metadata";
import { monthlyRows, plain, RUNS } from "@/lib/site/runway-example";
import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";
import { ExampleChecks, ExampleChecksBadge } from "@/components/site/example-checks";
import { SampleCashChart } from "@/components/site/sample-cash-chart";
import { RunwayTry } from "@/components/site/runway-try";
import { ModelEvidencePairs } from "@/components/site/model-evidence";
import { ModelParts } from "@/components/site/model-page/model-parts";
import { loadModelPage } from "@/lib/site/model-page-view";

export const metadata: Metadata = publicPageMetadata("/explore/models/cash-flow-runway", { title: "Cash-flow & runway model", description: "How many months will our cash last, and which assumption moves that most? Change the sample figures and calculate in your browser." });

// Design source: canvas "GeFi public website — results & privacy" · Model-Runway
export default async function CashFlowRunwayPage() {
  const page = await loadModelPage("startup-runway-tracker", "public");
  return (
    <>
<section className="sec" style={{paddingTop: "40px", paddingBottom: "40px"}}>
<div className="wrap">
<nav aria-label="Breadcrumb" className="sm"><Link href="/explore/models">Models</Link> <span className="mu">/</span> <Link href="/use-cases/forecast-cash-runway">Forecast cash</Link> <span className="mu">/</span> <span aria-current="page">Cash-flow &amp; runway</span></nav>
<div className="split" style={{marginTop: "18px", gap: "40px"}}>
<div className="a">
<h1 className="h1" style={{fontSize: "52px"}}>Cash-flow &amp; runway</h1>
<p className="lead" style={{marginTop: "12px", maxWidth: "640px"}}>How many months will our cash last, and which assumption moves that most?</p>
<div className="row" style={{gap: "8px", marginTop: "18px"}}><span className="st run"><SiteIcon name="check" size={14} />Available to run</span><span className="st out">Runs in your browser</span><ExampleChecksBadge /><span className="st out">Open to anyone</span></div>
</div>
<div className="b row" style={{alignSelf: "flex-end"}}><a className="btn p" href="#try">Change the sample figures</a><a className="btn" href="#method">Method</a><a className="btn" href="#catalogue-record">Evidence and limits of GF-M38</a></div>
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
<div className="card kpi"><p className="l">Difference, Dec 2028</p><p className="v">−$2,643,026</p><p className="s">downside minus baseline, from the two rounded amounts</p></div>
</div>
<div className="split" style={{marginTop: "24px"}}>
<figure className="a card" style={{padding: "20px"}} aria-labelledby="fc">
<p id="fc" className="b sm">Cash balance by month, three scenarios</p>
<SampleCashChart theme="light" label="Cash balance by month, Jan 2027 to Dec 2028, three demo scenarios." />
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
<div className="prov" style={{marginTop: "12px"}}><SiteIcon name="doc" size={16} /><span><b>Explanation, from the selected run:</b> With revenue growth at 2.0% instead of 6.0%, cash falls below zero in Aug 2028 <span style={{whiteSpace: "nowrap"}}>(−$258,662)</span>. Runway is 19 months. The baseline ends Dec 2028 at $1,196,313.</span></div>
</div>
</div>
<details className="dis card" id="table" style={{marginTop: "20px", padding: "6px 20px"}}><summary><SiteIcon name="table" size={16} /> Show the 24 months as a table</summary>
<div className="tw" tabIndex={0} role="region" aria-label="Monthly cash table, scrolls sideways" style={{margin: "4px 0 16px"}}><table className="tbl rc-t"><caption>Cash at month end, USD</caption><thead><tr><th scope="col">Month</th><th scope="col" className="r">Baseline 6%</th><th scope="col" className="r">Downside 2%</th><th scope="col" className="r">Upside 8%</th></tr></thead><tbody>
{monthlyRows().map((row) => <tr key={row.label}><th scope="row" style={{fontWeight: "500"}}>{row.label}</th>{RUNS.map((r) => <td key={r.key} className="r num">{plain(row.cash[r.key])}</td>)}</tr>)}
</tbody></table></div></details>
</div>
</section>

<section className="sec" id="try" aria-labelledby="tryh" tabIndex={-1}>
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
<tr><td>Runway</td><td className="sm">full months before month-end cash first goes below zero (“24+” if never)</td></tr>
</tbody></table></div>
<p className="sm mu" style={{marginTop: "10px"}}>Not modelled: tax, financing, working-capital timing, seasonality. <Link href={RUNWAY_METHOD_HREF}>Model guide for MDL-0007 v1.3</Link></p>
</div>
<div className="b">
<h2 className="h3" id="checks" tabIndex={-1}>Evaluation</h2>
<p className="sm mu" style={{marginTop: "8px"}}>A calculation is checked for internal consistency. There is no accuracy score because there is no history to test against.</p>
<ExampleChecks />
<ul className="sm" style={{listStyle: "none", padding: "0", marginTop: "8px"}}><li className="row" style={{flexWrap: "nowrap", gap: "8px", alignItems: "flex-start"}}><span style={{color: "#B45309"}}><SiteIcon name="dash" size={16} /></span>Not checked: whether your assumptions are realistic. That is your judgement</li></ul>
<details className="dis" style={{marginTop: "12px"}}><summary>Advanced details</summary><dl className="xs mono" style={{display: "grid", gridTemplateColumns: "auto 1fr", gap: "4px 12px", paddingBottom: "10px"}}><dt>Model</dt><dd style={{margin: "0"}}>MDL-0007 v1.3</dd><dt>Assumptions</dt><dd style={{margin: "0"}}>ASM-0007 v4</dd><dt>Runs</dt><dd style={{margin: "0"}}>RUN-2291 · RUN-2292 · DEMO-UPSIDE-08</dd></dl></details>
</div>
</div>
</section>

<section className="sec" aria-labelledby="next">
<div className="wrap card" style={{padding: "32px", display: "flex", flexWrap: "wrap", gap: "20px", justifyContent: "space-between", alignItems: "center"}}>
<div><h2 id="next" className="h3">Want to keep your work?</h2><p className="mu sm" style={{marginTop: "4px"}}>Where this site offers My workspace, sign in to save your runs and build reports from them. Only you can open them. Where it does not yet, access is by request. My workspace takes synthetic data only for now. Using your own company data is a separate, later step.</p></div>
<div className="row"><Link className="btn p" href={PERSONAL_SIGN_IN_HREF}>Sign in</Link><Link className="btn" href="/contact?topic=access">Request access</Link><Link className="btn" href="/use-cases/forecast-cash-runway">See the use case</Link></div>
</div>
</section>

<section className="sec alt" aria-labelledby="catalogue-record">
<div className="wrap stack" style={{gap: "20px"}}>
<div>
<h2 id="catalogue-record" className="h2" tabIndex={-1}>What is on record for GF-M38</h2>
<p style={{marginTop: "8px", maxWidth: "80ch"}}>The calculator above is MDL-0007 v1.3, a separate build from the catalogue model GF-M38 (Startup Runway Tracker), and the recorded tests of GF-M38 did not measure it.</p>
<p style={{marginTop: "8px", maxWidth: "80ch"}}><b>{page.answer.label}.</b> {page.answer.sentence} {page.answer.tests} <Link href={page.other.href}>{page.other.label}</Link></p>
{page.answer.passed && <p className="sm mu" style={{marginTop: "8px", maxWidth: "80ch"}}>{page.answer.passed}</p>}
</div>
<ModelParts page={page} charts={<ModelEvidencePairs evidence={page.evidence} />} />
</div>
</section>

    </>
  );
}
