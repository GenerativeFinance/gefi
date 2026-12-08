import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";

export const metadata: Metadata = publicPageMetadata("/use-cases/forecast-cash-runway", { title: "Forecast cash runway", description: "See how many months your cash lasts under three growth scenarios, and which assumption moves it most." });

// Design source: canvas "GeFi public website — results & privacy" · UseCase
export default function ForecastCashRunwayPage() {
  return (
    <>
<section className="sec" style={{paddingTop: "56px"}}>
<div className="wrap split" style={{gap: "56px", alignItems: "center"}}>
<div className="a">
<nav aria-label="Breadcrumb" className="sm"><Link href="/use-cases">Use cases</Link> <span className="mu">/</span> <span aria-current="page">Forecast cash &amp; runway</span></nav>
<h1 className="h1" style={{fontSize: "52px", marginTop: "14px"}}>How long will our cash last?</h1>
<p className="lead" style={{marginTop: "14px", maxWidth: "620px"}}>For finance leads and analysts at early-stage and growing companies who need to show a board or lender the runway and what would change it.</p>
<div className="row" style={{marginTop: "24px"}}><Link className="btn p" href="/explore/models/cash-flow-runway#try">Try the runway example</Link><Link href="/explore/models/cash-flow-runway">See the worked result</Link></div>
</div>
<div className="b card dark" style={{background: "#0B0E1A", padding: "22px"}}>
<p className="xs" style={{color: "#A3AAC2"}}>What you leave with</p>
<ul className="sm" style={{listStyle: "none", padding: "0", marginTop: "10px", display: "flex", flexDirection: "column", gap: "10px"}}>
<li className="row" style={{flexWrap: "nowrap", gap: "10px", alignItems: "flex-start"}}><span style={{color: "#B3AAFF"}}><SiteIcon name="chart" size={16} /></span>Monthly cash, burn and runway for 24 months</li>
<li className="row" style={{flexWrap: "nowrap", gap: "10px", alignItems: "flex-start"}}><span style={{color: "#B3AAFF"}}><SiteIcon name="table" size={16} /></span>Baseline vs downside vs upside, side by side</li>
<li className="row" style={{flexWrap: "nowrap", gap: "10px", alignItems: "flex-start"}}><span style={{color: "#B3AAFF"}}><SiteIcon name="doc" size={16} /></span>A plain-English explanation citing the exact values</li>
<li className="row" style={{flexWrap: "nowrap", gap: "10px", alignItems: "flex-start"}}><span style={{color: "#B3AAFF"}}><SiteIcon name="dl" size={16} /></span>A downloadable file with inputs and results</li></ul>
</div>
</div>
</section>

<section className="sec alt" aria-labelledby="how">
<div className="wrap">
<h2 id="how" className="h2">How it works</h2>
<ol className="g4" style={{listStyle: "none", padding: "0", marginTop: "28px"}}>
<li className="card"><p className="mono xs mu">Step 1</p><h3 className="h3" style={{fontSize: "19px", marginTop: "6px"}}>Enter six numbers</h3><p className="sm mu" style={{marginTop: "6px"}}>Opening cash, first-month revenue, growth, gross margin, opex, opex growth.</p></li>
<li className="card"><p className="mono xs mu">Step 2</p><h3 className="h3" style={{fontSize: "19px", marginTop: "6px"}}>Calculate the baseline</h3><p className="sm mu" style={{marginTop: "6px"}}>24 monthly periods, deterministic: same inputs, same result.</p></li>
<li className="card"><p className="mono xs mu">Step 3</p><h3 className="h3" style={{fontSize: "19px", marginTop: "6px"}}>Change one assumption</h3><p className="sm mu" style={{marginTop: "6px"}}>See how far runway moves, for example when growth falls from 6% to 2%.</p></li>
<li className="card"><p className="mono xs mu">Step 4</p><h3 className="h3" style={{fontSize: "19px", marginTop: "6px"}}>Explain and export</h3><p className="sm mu" style={{marginTop: "6px"}}>Keep the explanation and the numbers it cites together.</p></li>
</ol>
</div>
</section>

<section className="sec" aria-labelledby="models">
<div className="wrap split">
<div className="a">
<h2 id="models" className="h3">Models for this job</h2>
<div className="tw" tabIndex={0} role="region" aria-label="Table, scrolls sideways on small screens" style={{marginTop: "14px"}}><table className="tbl"><thead><tr><th scope="col">Model</th><th scope="col">Availability</th><th scope="col">Output</th></tr></thead><tbody>
<tr><td><Link href="/explore/models/cash-flow-runway">Cash-flow &amp; runway</Link></td><td><span className="st run"><SiteIcon name="check" size={12} />Available to run</span></td><td className="sm">Calculated</td></tr>
<tr><td><Link href="/explore/models/working-capital-forecaster">Working capital forecaster</Link></td><td><span className="st spec">Research specification</span></td><td className="sm">Calculated + forecast</td></tr>
<tr><td><Link href="/explore/models/debt-schedule-engine">Debt schedule engine</Link></td><td><span className="st spec">Research specification</span></td><td className="sm">Calculated</td></tr>
<tr><td><Link href="/explore/models/fund-cash-flow-modeler">Fund cash-flow modeler</Link></td><td><span className="st spec">Research specification</span></td><td className="sm">Calculated</td></tr>
</tbody></table></div>
<Link href="/explore/models" className="sm" style={{display: "inline-block", marginTop: "10px"}}>All 5 “Forecast cash” models</Link>
</div>
<div className="b stack">
<div className="card"><h3 className="b" style={{fontSize: "17px"}}>Good to know</h3><ul className="sm mu" style={{marginTop: "10px", paddingLeft: "18px", display: "flex", flexDirection: "column", gap: "6px"}}><li>Tax, financing and receivable timing aren’t modelled yet.</li><li>The result is only as good as the assumptions; GeFi checks the arithmetic, not your plan.</li><li>Nothing here is investment or funding advice.</li></ul></div>
<div className="prov"><SiteIcon name="lock" size={16} /><span>The example runs in your browser and nothing is sent to GeFi. <Link href="/privacy">Privacy overview</Link></span></div>
</div>
</div>
</section>

    </>
  );
}
