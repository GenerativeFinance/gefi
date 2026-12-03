import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Resources", description: "Methods, guides and notes on how GeFi results are produced." };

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
<section className="sec" style={{paddingTop: "8px"}} aria-label="Featured">
<div className="wrap g2">
<Link className="card link" href="/resources/methods/runway-calculation" style={{padding: "28px"}}><span className="eyebrow">Method · 6 min</span><h2 className="h3" style={{marginTop: "8px"}}>How the runway calculation works</h2><p className="mu" style={{marginTop: "8px"}}>Every formula, the checks run on each result and what isn’t modelled, using the Atlas sample.</p><p className="xs mu" style={{marginTop: "12px"}}>Applies to Cash-flow &amp; runway v1.3</p></Link>
<div className="card" style={{padding: "28px"}}><span className="eyebrow">Guide · 5 min</span><h2 className="h3" style={{marginTop: "8px"}}>Calculated, forecast or generated?</h2><p className="mu" style={{marginTop: "8px"}}>Why a deterministic result has no confidence band, a forecast does, and a generated scenario is an illustration.</p><p className="xs mu" style={{marginTop: "12px"}}>Applies to all models · in preparation</p></div>
</div>
<div className="wrap" style={{marginTop: "20px"}}>
<div className="card" style={{padding: "8px 24px"}}>
<div className="arow"><span><span className="eyebrow" style={{fontSize: "12px"}}>Guide</span><br /><span className="b">Reading a scenario comparison</span><br /><span className="sm mu">What the difference column means and why only one input should change.</span></span><span className="xs mu">In preparation</span></div>
<div className="arow"><span><span className="eyebrow" style={{fontSize: "12px"}}>Guide</span><br /><span className="b">Choosing sensible runway assumptions</span><br /><span className="sm mu">Where each of the six inputs usually comes from.</span></span><span className="xs mu">In preparation</span></div>
<div className="arow"><span><span className="eyebrow" style={{fontSize: "12px"}}>Method</span><br /><span className="b">Evaluating a credit default model out of time</span><br /><span className="sm mu">The test design behind the sample credit evaluation.</span></span><span className="xs mu">In preparation</span></div>
<div className="arow"><span><span className="eyebrow" style={{fontSize: "12px"}}>Research note</span><br /><span className="b">Working-capital forecasting: specification notes</span><br /><span className="sm mu">Draft method for a model that isn’t runnable yet.</span></span><span className="xs mu">In preparation</span></div>
<div className="arow"><span><span className="eyebrow" style={{fontSize: "12px"}}>Update</span><br /><span className="b">What’s runnable today, and what isn’t</span><br /><span className="sm mu">Dec 2026 inventory: 1 runnable, 1 sample, 90 specifications.</span></span><span className="xs mu">In preparation</span></div>
</div>
<p className="xs mu" style={{marginTop: "12px"}}>Filtering by type arrives with more articles. Old /blog, /research and /docs links will redirect here when the legacy site is retired.</p>
</div>
</section>

    </>
  );
}
