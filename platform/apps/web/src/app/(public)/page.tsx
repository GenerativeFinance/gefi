import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";
import { filterInventory } from "@/lib/site/inventory";
import { ExampleChecks } from "@/components/site/example-checks";
import { PublicEntry } from "@/components/site/public-entry";
import { PERSONAL_SIGN_IN_HREF } from "@/lib/site/public-entry";
import { findResourceGuide } from "@/lib/site/resource-guides";
import { EXAMPLE_NAME, money, monthlyRows, pct, plain, runFor, runwayText, RUNS } from "@/lib/site/runway-example";

// The job cards link to the catalogue filtered to the same job, and their counts come from it.
const valuationSpecs = filterInventory({ job: "valuations" }).results;
const portfolioSpecs = filterInventory({ job: "portfolio" }).results;
// Hero figures come from the same fixtures as the runway example (lib/site/runway-example).
const baseline = runFor("baseline");
const downside = runFor("downside");
const upside = runFor("upside");
// Published guides linked from "Learn to read the results"; titles and reading times come from the guide data.
const homeGuides = ["scenario-comparisons", "calculated-forecast-generated"].map((slug) => {
  const guide = findResourceGuide(slug);
  if (!guide) throw new Error(`Missing resource guide: ${slug}`);
  return guide;
});
const millions = (n: number) => "$" + (n / 1e6).toFixed(2) + "M";

export const metadata: Metadata = publicPageMetadata("/", { title: "GeFi \u2014 financial models you can run, check and keep private", description: "Run a financial model in your browser, change its figures, see how each result was produced, and know exactly where your data goes." });

// Design source: canvas "GeFi public website — results & privacy" · Home
export default function HomePage() {
  return (
    <>
<section className="sec hero-sec" aria-labelledby="hero">
{/* #328: the result is the principal visual. Desktop pairs it with the headline; below 960 px the
    order is headline, result, the one assumption that changes it, then the action to try it. */}
<div className="wrap hero">
<div className="hero-head">
<p className="eyebrow">Financial models you can inspect</p>
<h1 id="hero" className="h1" style={{marginTop: "14px"}}>See the financial outcome. And what drives it.</h1>
</div>
<figure className="hero-result card dark" style={{background: "#0B0E1A"}} aria-labelledby="pv-cap" data-testid="hero-result">
<div className="row" style={{justifyContent: "space-between"}}><p id="pv-cap" className="b" style={{fontSize: "15px"}}>{EXAMPLE_NAME} · cash balance, USD</p><span className="st out">Sample data</span></div>
<div className="g3" style={{marginTop: "14px", gap: "12px", gridTemplateColumns: "repeat(3,minmax(0,1fr))"}}>
<div className="kpi"><p className="l">Baseline<span className="hero-kpi-sep"> · </span>{pct(baseline.growth)} growth</p><p className="v" style={{fontSize: "22px"}}>{runwayText(baseline.runway)}</p><p className="s">{money(baseline.closing.cash)} left {baseline.closing.label}</p></div>
<div className="kpi"><p className="l">Downside<span className="hero-kpi-sep"> · </span>{pct(downside.growth)} growth</p><p className="v" style={{fontSize: "22px", color: "#E8A33D"}}>{runwayText(downside.runway)}</p><p className="s">below zero {downside.firstNegative?.label}</p></div>
<div className="kpi"><p className="l">Upside<span className="hero-kpi-sep"> · </span>{pct(upside.growth)} growth</p><p className="v" style={{fontSize: "22px"}}>{runwayText(upside.runway)}</p><p className="s">low point {millions(upside.low.cash)}, {upside.low.label}</p></div>
</div>
<div style={{marginTop: "12px"}}><svg viewBox="0 0 520 230" width="100%" role="img" aria-label="Cash balance by month, Jan 2027 to Dec 2028, three sample scenarios. The same values are in the table below." aria-describedby="pv-cap" style={{display: "block"}}><line x1="56" x2="504" y1="200.0" y2="200.0" stroke="#262C45"/><text x="48" y="204.0" textAnchor="end" fontSize="11" fill="#A3AAC2" fontFamily="JetBrains Mono, ui-monospace, monospace">−$2M</text><line x1="56" x2="504" y1="153.5" y2="153.5" stroke="#4A5170"/><text x="48" y="157.5" textAnchor="end" fontSize="11" fill="#A3AAC2" fontFamily="JetBrains Mono, ui-monospace, monospace">$0M</text><line x1="56" x2="504" y1="107.0" y2="107.0" stroke="#262C45"/><text x="48" y="111.0" textAnchor="end" fontSize="11" fill="#A3AAC2" fontFamily="JetBrains Mono, ui-monospace, monospace">$2M</text><line x1="56" x2="504" y1="60.5" y2="60.5" stroke="#262C45"/><text x="48" y="64.5" textAnchor="end" fontSize="11" fill="#A3AAC2" fontFamily="JetBrains Mono, ui-monospace, monospace">$4M</text><line x1="56" x2="504" y1="14.0" y2="14.0" stroke="#262C45"/><text x="48" y="18.0" textAnchor="end" fontSize="11" fill="#A3AAC2" fontFamily="JetBrains Mono, ui-monospace, monospace">$6M</text><text x="56.0" y="222" textAnchor="start" fontSize="11" fill="#A3AAC2" fontFamily="JetBrains Mono, ui-monospace, monospace">Jan 2027</text><text x="270.3" y="222" textAnchor="middle" fontSize="11" fill="#A3AAC2" fontFamily="JetBrains Mono, ui-monospace, monospace">Dec 2027</text><text x="504.0" y="222" textAnchor="end" fontSize="11" fill="#A3AAC2" fontFamily="JetBrains Mono, ui-monospace, monospace">Dec 2028</text><path d="M56.0,34.2 L75.5,40.4 L95.0,46.5 L114.4,52.5 L133.9,58.4 L153.4,64.1 L172.9,69.7 L192.3,75.2 L211.8,80.5 L231.3,85.5 L250.8,90.4 L270.3,95.1 L289.7,99.5 L309.2,103.6 L328.7,107.5 L348.2,111.1 L367.7,114.3 L387.1,117.2 L406.6,119.8 L426.1,121.9 L445.6,123.6 L465.0,124.8 L484.5,125.5 L504.0,125.7" fill="none" stroke="#B3AAFF" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="none"/><path d="M56.0,34.2 L75.5,40.6 L95.0,46.9 L114.4,53.3 L133.9,59.7 L153.4,66.2 L172.9,72.6 L192.3,79.1 L211.8,85.7 L231.3,92.3 L250.8,98.9 L270.3,105.5 L289.7,112.1 L309.2,118.8 L328.7,125.5 L348.2,132.3 L367.7,139.1 L387.1,145.8 L406.6,152.7 L426.1,159.5 L445.6,166.4 L465.0,173.3 L484.5,180.2 L504.0,187.1" fill="none" stroke="#E8A33D" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="6 4"/><path d="M56.0,34.2 L75.5,40.4 L95.0,46.3 L114.4,52.1 L133.9,57.7 L153.4,63.1 L172.9,68.1 L192.3,73.0 L211.8,77.4 L231.3,81.6 L250.8,85.4 L270.3,88.7 L289.7,91.6 L309.2,94.0 L328.7,95.8 L348.2,97.1 L367.7,97.7 L387.1,97.5 L406.6,96.6 L426.1,94.8 L445.6,92.1 L465.0,88.4 L484.5,83.6 L504.0,77.6" fill="none" stroke="#7CB4FF" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="2 4"/><circle cx="426.1" cy="159.5" r="4.5" fill="#E8A33D"/><text x="418.1" y="179.5" textAnchor="end" fontSize="12" fontWeight="600" fill="#F1F3FC" fontFamily="Inter, system-ui, sans-serif">Downside: cash below zero, {downside.firstNegative?.label}</text></svg></div>
<div className="row xs" style={{gap: "14px", color: "#A3AAC2"}}><span className="row" style={{gap: "6px"}}><svg width="22" height="6" aria-hidden="true"><line x1="0" y1="3" x2="22" y2="3" stroke="#B3AAFF" strokeWidth="3" /></svg>Baseline</span><span className="row" style={{gap: "6px"}}><svg width="22" height="6" aria-hidden="true"><line x1="0" y1="3" x2="22" y2="3" stroke="#E8A33D" strokeWidth="3" strokeDasharray="5 3" /></svg>Downside</span><span className="row" style={{gap: "6px"}}><svg width="22" height="6" aria-hidden="true"><line x1="0" y1="3" x2="22" y2="3" stroke="#7CB4FF" strokeWidth="3" strokeDasharray="2 3" /></svg>Upside</span></div>
<details className="dis" id="hero-table" style={{marginTop: "8px", color: "#F1F3FC"}}><summary style={{color: "#B3AAFF"}}><SiteIcon name="table" size={16} /> Show the 24 months as a table</summary>
<div className="tw" tabIndex={0} role="region" aria-label="Monthly cash table, scrolls sideways on small screens" style={{margin: "4px 0 8px"}}><table className="tbl" style={{fontSize: "14px"}}><caption>Cash at month end, USD</caption><thead><tr><th scope="col">Month</th>{RUNS.map((r) => <th key={r.key} scope="col" className="r">{r.label} {pct(r.growth)}</th>)}</tr></thead><tbody>
{monthlyRows().map((row) => <tr key={row.label}><th scope="row" style={{fontWeight: 500}}>{row.label}</th>{RUNS.map((r) => <td key={r.key} className="r num">{plain(row.cash[r.key])}</td>)}</tr>)}
</tbody></table></div></details>
<figcaption className="xs" style={{color: "#A3AAC2", marginTop: "12px", borderTop: "1px solid #181D33", paddingTop: "10px"}}>Only monthly revenue growth changes between scenarios. Deterministic calculation, so there are no confidence bands. This isn&apos;t a forecast of any real company.</figcaption>
</figure>
<div className="hero-change">
<p className="lead" style={{maxWidth: "560px"}}>Run a cash-flow and runway model on sample data, change an assumption and compare the results side by side. Every number shows its inputs, method and limits.</p>
<p className="hero-assumption" data-testid="hero-assumption"><span className="xs mu">The one assumption that changes it</span><br /><b>Monthly revenue growth:</b> at {pct(baseline.growth)} cash lasts {runwayText(baseline.runway).replace(" mo", " months")}; at {pct(downside.growth)} it falls below zero in {downside.firstNegative?.label}.</p>
</div>
<div className="hero-act">
<div className="row" style={{gap: "16px"}}><Link className="btn p" href="/explore/models/cash-flow-runway#try">Try the runway example <SiteIcon name="arrow" size={16} /></Link><Link href="/explore/models">Browse all models</Link></div>
<p className="xs mu" style={{marginTop: "14px"}}>No account needed. Runs in your browser on fictional sample data.</p>
</div>
</div>
</section>

<PublicEntry />

<section className="sec alt" aria-labelledby="jobs">
<div className="wrap">
<h2 id="jobs" className="h2">What can you answer here?</h2>
<p className="lead" style={{marginTop: "8px", maxWidth: "720px"}}>Start from the financial question. Each job shows what you can actually use today.</p>
<div className="g3" style={{marginTop: "32px"}}>
<Link className="card link" href="/use-cases/forecast-cash-runway"><span className="st run"><SiteIcon name="check" size={14} />Available to run</span><h3 className="h3" style={{marginTop: "14px"}}>How long will our cash last?</h3><p className="mu" style={{marginTop: "8px"}}>Monthly cash, burn and runway over 24 months, with baseline, downside and upside cases.</p><p className="sm b" style={{marginTop: "14px", color: "#4F3FE0"}}>Forecast cash &amp; runway <SiteIcon name="arrow" size={14} /></p></Link>
<Link className="card link" href="/explore/models?job=valuations" data-testid="job-valuations"><span className="st spec"><SiteIcon name="doc" size={14} />Research specification</span><h3 className="h3" style={{marginTop: "14px"}}>What is this company worth?</h3><p className="mu" style={{marginTop: "8px"}}>{valuationSpecs.map((e) => e.name).join(" and ")} methods, written up as research specifications. No DCF or comparable-transactions specification yet. Not runnable yet.</p><p className="sm b" style={{marginTop: "14px", color: "#4F3FE0"}}>See the {valuationSpecs.length} valuation specifications <SiteIcon name="arrow" size={14} /></p></Link>
<Link className="card link" href="/explore/models?job=portfolio" data-testid="job-portfolio"><span className="st spec"><SiteIcon name="doc" size={14} />Research specification</span><h3 className="h3" style={{marginTop: "14px"}}>Where is our portfolio exposed?</h3><p className="mu" style={{marginTop: "8px"}}>Factor, allocation and signal methods, written up as research specifications. Not runnable yet.</p><p className="sm b" style={{marginTop: "14px", color: "#4F3FE0"}}>See the {portfolioSpecs.length} portfolio specifications <SiteIcon name="arrow" size={14} /></p></Link>
</div>
</div>
</section>

<section className="sec" aria-labelledby="flow">
<div className="wrap">
<p className="eyebrow">Sample workflow · Atlas Runway Plan (fictional)</p>
<h2 id="flow" className="h2" style={{marginTop: "8px"}}>From a question to a result you can explain</h2>
<ol className="g4" style={{listStyle: "none", padding: "0", marginTop: "32px"}}>
<li className="card"><p className="mono xs mu">1 · Choose a model</p><h3 className="h3" style={{marginTop: "8px", fontSize: "19px"}}>Cash-flow &amp; runway</h3><p className="sm mu" style={{marginTop: "6px"}}>Monthly, USD, Jan 2027 – Dec 2028. Six inputs.</p><div className="prov" style={{marginTop: "12px"}}><span className="st run" style={{background: "#fff"}}><SiteIcon name="check" size={12} />Available to run</span></div></li>
<li className="card"><p className="mono xs mu">2 · Inspect assumptions</p><h3 className="h3" style={{marginTop: "8px", fontSize: "19px"}}>Six sourced inputs</h3><div className="arow" style={{padding: "8px 0"}}><span className="sm">Opening cash</span><span className="num sm">$5,400,000</span></div><div className="arow" style={{padding: "8px 0"}}><span className="sm">Revenue growth</span><span className="num sm">6.0% / mo</span></div><div className="arow" style={{padding: "8px 0"}}><span className="sm">Opex, Jan 2027</span><span className="num sm">$400,000</span></div></li>
<li className="card"><p className="mono xs mu">3 · Compare outcomes</p><h3 className="h3" style={{marginTop: "8px", fontSize: "19px"}}>Change one thing</h3><div className="tw" tabIndex={0} role="region" aria-label="Table, scrolls sideways on small screens" style={{marginTop: "10px"}}><table className="tbl" style={{fontSize: "14px"}}><thead><tr><th scope="col">Growth</th><th scope="col" className="r">Runway</th></tr></thead><tbody><tr><td>6% base</td><td className="r num">24+ mo</td></tr><tr><td><b>2% down</b></td><td className="r num"><b>19 mo</b></td></tr><tr><td>8% up</td><td className="r num">24+ mo</td></tr></tbody></table></div></li>
<li className="card"><p className="mono xs mu">4 · Understand the result</p><h3 className="h3" style={{marginTop: "8px", fontSize: "19px"}}>A cited explanation</h3><p className="sm" style={{marginTop: "8px"}}>“With growth at 2% instead of 6%, cash falls below zero in Aug 2028 (−$258,662)…”</p><p className="xs mu" style={{marginTop: "8px"}}>Written from the selected run’s values, not by a language model.</p></li>
</ol>
<div className="row" style={{marginTop: "24px"}}><Link className="btn p" href="/explore/models/cash-flow-runway#try">Run it yourself</Link><Link className="btn q" href="/resources/methods/runway-calculation">How the calculation works</Link></div>
</div>
</section>

<section className="sec alt" aria-labelledby="ev">
<div className="wrap split">
<div className="a">
<h2 id="ev" className="h2">What was checked, and what wasn’t</h2>
<p className="lead" style={{marginTop: "8px"}}>A calculation can be correct and still rest on wrong assumptions. We say which is which.</p>
<div className="g2" style={{marginTop: "28px", gap: "16px"}}>
<div className="card"><h3 className="b" style={{fontSize: "17px"}}>Checked on the sample runs</h3><ExampleChecks /><Link className="sm" href="/explore/models/cash-flow-runway#checks" style={{display: "inline-block", marginTop: "10px"}}>How each check is defined</Link></div>
<div className="card"><h3 className="b" style={{fontSize: "17px"}}>Not claimed</h3><ul className="sm" style={{marginTop: "10px", paddingLeft: "0", listStyle: "none", display: "flex", flexDirection: "column", gap: "8px"}}>
<li className="row" style={{gap: "8px", flexWrap: "nowrap", alignItems: "flex-start"}}><span style={{color: "#B45309"}}><SiteIcon name="dash" size={16} /></span>That 6% growth is realistic. It is a sample assumption</li>
<li className="row" style={{gap: "8px", flexWrap: "nowrap", alignItems: "flex-start"}}><span style={{color: "#B45309"}}><SiteIcon name="dash" size={16} /></span>Accuracy against actual results: there is no history to test against</li>
<li className="row" style={{gap: "8px", flexWrap: "nowrap", alignItems: "flex-start"}}><span style={{color: "#B45309"}}><SiteIcon name="dash" size={16} /></span>Any investment or funding advice</li></ul></div>
</div>
</div>
<aside className="b card" aria-labelledby="pv">
<p className="eyebrow">Your data in this example</p>
<h2 id="pv" className="h3" style={{marginTop: "8px"}}>Nothing leaves your browser unless you save it</h2>
<p className="sm mu" style={{marginTop: "8px"}}>The runway example calculates in this tab. Your inputs aren’t sent to GeFi and disappear when you reload, unless you choose to keep them in this browser or, where this site offers it, to save them to My workspace. A download contains only the inputs, the 24 monthly rows and the explanation.</p>
<Link className="btn" href="/privacy" style={{marginTop: "16px"}}>What happens to my data</Link>
</aside>
</div>
</section>

<section className="sec" aria-labelledby="more">
<div className="wrap">
<div className="split" style={{gap: "48px"}}>
<div className="a"><h2 id="more" className="h3">Learn to read the results</h2>
<div className="stack" style={{marginTop: "16px", gap: "0"}}>
<Link className="arow" href="/resources/methods/runway-calculation" style={{textDecoration: "none", color: "inherit"}}><span><span className="eyebrow" style={{fontSize: "12px"}}>Method</span><br /><span className="b">How the runway calculation works</span></span><span className="xs mu">6 min</span></Link>
{homeGuides.map((guide) => <Link className="arow" href={`/resources/guides/${guide.slug}`} key={guide.slug} style={{textDecoration: "none", color: "inherit"}}><span><span className="eyebrow" style={{fontSize: "12px"}}>Guide</span><br /><span className="b">{guide.title}</span></span><span className="xs mu">{guide.minutes} min</span></Link>)}
</div></div>
<div className="b"><h2 className="h3">Questions</h2>
<div className="stack" style={{marginTop: "12px", gap: "0"}}>
<details className="dis" style={{borderBottom: "1px solid #E2E5F0"}}><summary>Is the runway result a forecast? <SiteIcon name="chev" size={14} /></summary><p className="sm mu" style={{paddingBottom: "14px"}}>No. It calculates what follows from the inputs you give. Change an input and the result changes with it.</p></details>
<details className="dis" style={{borderBottom: "1px solid #E2E5F0"}}><summary>Can I use my own numbers? <SiteIcon name="chev" size={14} /></summary><p className="sm mu" style={{paddingBottom: "14px"}}>Yes, in the runway example. It calculates in your browser and your figures are not sent to GeFi. To keep your work, <Link href={PERSONAL_SIGN_IN_HREF}>sign in to My workspace</Link>, where this site offers it. Where it does not yet, access is by request. My workspace takes synthetic data only for now, so do not enter real company figures if you plan to save.</p></details>
<details className="dis" style={{borderBottom: "1px solid #E2E5F0"}}><summary>How many models can I run today? <SiteIcon name="chev" size={14} /></summary><p className="sm mu" style={{paddingBottom: "14px"}}>One, the runway model. There is one more sample result and 90 research specifications. The catalogue shows which is which.</p></details>
</div></div>
</div>
</div>
</section>

<section className="sec" style={{paddingTop: "0"}} aria-labelledby="cta">
<div className="wrap"><div className="card" style={{padding: "40px", display: "flex", flexWrap: "wrap", gap: "24px", alignItems: "center", justifyContent: "space-between"}}>
<div><h2 id="cta" className="h2" style={{fontSize: "32px"}}>Change the sample figures yourself</h2><p className="mu" style={{marginTop: "6px"}}>Five minutes, no account, nothing stored.</p></div>
<div className="row"><Link className="btn p" href="/explore/models/cash-flow-runway#try">Try the runway example</Link><Link className="btn" href="/contact?topic=access">Request access</Link></div>
<p className="sm mu" style={{flexBasis: "100%"}}>Want to see the team workspace first? <Link href="/home">Open the demo workspace</Link>. It uses fictional Northwind Analytics records and does not sign you in.</p>
</div></div>
</section>

    </>
  );
}
