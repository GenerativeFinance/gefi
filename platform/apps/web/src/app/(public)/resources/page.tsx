import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { INVENTORY, countBy } from "@/lib/site/inventory";
import { ResourcesSearch } from "@/components/m8/learning-library";

const counts = countBy(INVENTORY);

export const metadata: Metadata = publicPageMetadata("/resources", { title: "Resources", description: "Methods, guides and notes on how GeFi results are produced." });

// Design source: canvas "GeFi public website — results & privacy" · Resources
export default function ResourcesPage() {
  return (
    <>
<section className="sec" style={{paddingTop: "56px", paddingBottom: "32px"}}>
<div className="wrap">
<p className="eyebrow">Resources</p>
<h1 className="h2" style={{marginTop: "8px"}}>Learn to read a financial result</h1>
<p className="lead" style={{marginTop: "10px", maxWidth: "760px"}}>Guides, methods and research notes in one place. Each one says which model and version it applies to.</p>
<div className="row" style={{marginTop: "24px", justifyContent: "space-between"}}>


</div>
</div>
</section>
<ResourcesSearch />
<section className="sec" style={{paddingTop: "8px"}} aria-label="Featured">
<div className="wrap g2">
<Link className="card link" href="/resources/methods/runway-calculation" style={{padding: "28px"}}><span className="eyebrow">Method · 6 min</span><h2 className="h3" style={{marginTop: "8px"}}>How the runway calculation works</h2><p className="mu" style={{marginTop: "8px"}}>Every formula, the checks run on each result and what isn’t modelled, using the Atlas sample.</p><p className="xs mu" style={{marginTop: "12px"}}>Applies to Cash-flow &amp; runway v1.3</p></Link>
<div className="card" style={{padding: "28px"}}><span className="eyebrow">Guide · in preparation</span><h2 className="h3" style={{marginTop: "8px"}}>Calculated, forecast or generated?</h2><p className="mu" style={{marginTop: "8px"}}>Why a deterministic result has no confidence band, a forecast does, and a generated scenario is an illustration.</p><p className="xs mu" style={{marginTop: "12px"}}>Applies to all models · in preparation</p></div>
<Link className="card link" href="/resources/methods/credit-oracle" style={{padding: "28px"}}><span className="eyebrow">Research method · GF-M06</span><h2 className="h3" style={{marginTop: "8px"}}>Evaluating a 12-month credit default model</h2><p className="mu" style={{marginTop: "8px"}}>See the actual synthetic calibration results, scorecard methodology, test design and what has not been validated for lending.</p><p className="xs mu" style={{marginTop: "12px"}}>Applies to Credit Oracle · sample only</p></Link>
<Link className="card link" href="/resources/methods/reversal-detector" style={{padding: "28px"}}><span className="eyebrow">Quantitative research · GF-M54</span><h2 className="h3" style={{marginTop: "8px"}}>Researching market tops, bottoms and reversals</h2><p className="mu" style={{marginTop: "8px"}}}>Event definitions, leakage-safe evaluation, directional-change and regime research, and the evidence required before predictive claims.</p><p className="xs mu" style={{marginTop: "12px"}}>Applies to Reversal Detector · research specification</p></Link>
</div>
<div className="wrap" style={{marginTop: "20px"}}>
<Link
  className="card link"
  href="/resources/methods/accretion-dilution"
  style={{padding: "24px", display: "block"}}
>
  <span className="eyebrow">Published research method · GF-M22</span>
  <h2 className="h3" style={{marginTop: "8px"}}>How mergers change earnings per share</h2>
  <p className="mu" style={{marginTop: "8px"}}>
    Explore a worked accretion/dilution bridge, conditional break-even synergy,
    financing mix and closing-date effects, and the limits of synthetic tests.
  </p>
  <p className="xs mu" style={{marginTop: "12px"}}>
    Accretion / Dilution · research specification · not runnable
  </p>
</Link>
</div>
<div className="wrap" style={{marginTop: "20px"}}>
<h2 id="in-preparation" className="h3" style={{marginBottom: "10px"}}>In preparation</h2>
<p className="sm mu" style={{marginBottom: "12px"}}>These are not published yet, so they have no reading time. Where something related already exists, it is linked.</p>
<div className="card" style={{padding: "8px 24px"}}>
<div className="arow"><span><span className="eyebrow" style={{fontSize: "12px"}}>Guide</span><br /><span className="b">Reading a scenario comparison</span><br /><span className="sm mu">What the difference column means and why only one input should change. Until then, <Link href="/explore/models/cash-flow-runway#ex">the worked runway example compares three scenarios</Link>.</span></span><span className="xs mu">In preparation</span></div>
<div className="arow"><span><span className="eyebrow" style={{fontSize: "12px"}}>Guide</span><br /><span className="b">Choosing sensible runway assumptions</span><br /><span className="sm mu">Where each of the six inputs usually comes from. Until then, <Link href="/resources/methods/runway-calculation#m1">the runway method shows how each input is used</Link>.</span></span><span className="xs mu">In preparation</span></div>
<div className="arow"><span><span className="eyebrow" style={{fontSize: "12px"}}>Research note</span><br /><span className="b">Working-capital forecasting: specification notes</span><br /><span className="sm mu">Draft method for a model that isn’t runnable yet. Until then, <Link href="/explore/models/working-capital-forecaster">read the working-capital research specification</Link>.</span></span><span className="xs mu">In preparation</span></div>
<div className="arow"><span><span className="eyebrow" style={{fontSize: "12px"}}>Update</span><br /><span className="b">What’s runnable today, and what isn’t</span><br /><span className="sm mu">Current inventory: {counts.run} runnable, {counts.sample} sample, {counts.spec} specifications. <Link href="/explore/models">See each model’s availability in the catalogue</Link>.</span></span><span className="xs mu">In preparation</span></div>
</div>
<p className="xs mu" style={{marginTop: "12px"}}>Search the published references above. The in-preparation titles have no article or completion claim. Old /blog, /research and /docs links will redirect here when the legacy site is retired.</p>
</div>
</section>

    </>
  );
}
