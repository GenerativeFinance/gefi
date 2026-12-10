import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";
import { initialRuns } from "@/lib/m8/model-workspace";
import { EXAMPLE_NAME, money, pct, runFor, runwayText } from "@/lib/site/runway-example";

export const metadata: Metadata = publicPageMetadata("/use-cases/forecast-cash-runway", { title: "Forecast cash runway", description: "See how many months your cash lasts under three growth scenarios, and which assumption moves it most." });

// Design source: canvas "GeFi public website — results & privacy" · UseCase
export default function ForecastCashRunwayPage() {
  const [baselineFixture] = initialRuns();
  const baseline = runFor("baseline");
  const downside = runFor("downside");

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
<section className="b card dark" aria-labelledby="runway-worked-example" style={{padding: "22px"}}>
  <h2 id="runway-worked-example" className="h3">{EXAMPLE_NAME}</h2>
  <p className="xs mu" style={{marginTop: "6px"}}>
    Fictional sample · Cash-flow &amp; runway v{baselineFixture.modelVersion}<br />
    USD · {baseline.periods[0].label} to {baseline.closing.label}
  </p>
  <p className="sm" style={{marginTop: "14px"}}>
    Monthly revenue growth falls from <strong>{pct(baseline.inputs["A-03"])} to {pct(downside.inputs["A-03"])}</strong>. The other five inputs stay fixed.
  </p>
  <p className="sm" style={{marginTop: "8px"}}>
    Closing cash in {baseline.closing.label} goes from <strong className="num">{money(baseline.closing.cash)}</strong> to <strong className="num">{money(downside.closing.cash)}</strong>.
    {" "}Runway goes from {runwayText(baseline.runway)} to {runwayText(downside.runway)}.
  </p>
  <Link className="btn" href="/explore/models/cash-flow-runway#checks" style={{marginTop: "14px"}}>Inspect the sample checks</Link>
</section>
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
