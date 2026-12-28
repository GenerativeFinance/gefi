import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { INVENTORY, countBy } from "@/lib/site/inventory";
import { ResourcesSearch } from "@/components/m8/learning-library";
import { RESOURCE_GUIDES } from "@/lib/site/resource-guides";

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
<section className="sec" style={{paddingTop: "8px", paddingBottom: "16px"}} aria-labelledby="published-guides">
<div className="wrap">
<h2 id="published-guides" className="h3">Published guides and methods</h2>
<p className="sm mu" style={{marginTop: "10px", marginBottom: "18px"}}>Read complete articles with worked examples, applicability, limitations and primary references. These are educational resources, not evidence that a research model is runnable.</p>
<div className="g2">
<Link className="card link" href="/publications" style={{padding: "24px"}}><span className="eyebrow">Research</span><h3 className="h3" style={{marginTop: "8px"}}>Publications</h3><p className="mu" style={{marginTop: "8px"}}>Reviewed studies, with their corrections and withdrawals.</p></Link>
<Link className="card link" href="/resources/model-guides" style={{padding: "24px"}}><span className="eyebrow">Model guides</span><h3 className="h3" style={{marginTop: "8px"}}>Inputs, units and results by model version</h3><p className="mu" style={{marginTop: "8px"}}>What each version needs, calculates and refuses, with a worked synthetic case.</p><p className="xs mu" style={{marginTop: "12px"}}>Applies to GF-M31, GF-M32 and GF-M38 · draft</p></Link>
<Link className="card link" href="/resources/methods/runway-calculation" style={{padding: "24px"}}><span className="eyebrow">Method · 6 min</span><h3 className="h3" style={{marginTop: "8px"}}>How the runway calculation works</h3><p className="mu" style={{marginTop: "8px"}}>The actual formulas and consistency checks behind the fictional Atlas cash example.</p><p className="xs mu" style={{marginTop: "12px"}}>Cash-flow &amp; runway · MDL-0007 v1.3</p></Link>
{RESOURCE_GUIDES.map((guide) => <Link className="card link" href={`/resources/guides/${guide.slug}`} key={guide.slug} style={{padding: "24px"}}>
  <span className="eyebrow">{guide.kind} · {guide.minutes} min</span>
  <h3 className="h3" style={{marginTop: "8px"}}>{guide.title}</h3>
  <p className="mu" style={{marginTop: "8px"}}>{guide.description}</p>
  <p className="xs mu" style={{marginTop: "12px"}}>Applies to: {guide.appliesTo}</p>
</Link>)}
<Link className="card link" href="/resources/methods/credit-oracle" style={{padding: "24px"}}><span className="eyebrow">Research method · GF-M06</span><h3 className="h3" style={{marginTop: "8px"}}>Evaluating a 12-month credit default model</h3><p className="mu" style={{marginTop: "8px"}}>See the actual synthetic calibration results, scorecard methodology, test design and what has not been validated for lending.</p><p className="xs mu" style={{marginTop: "12px"}}>Applies to Credit Oracle · sample only</p></Link>
<Link className="card link" href="/resources/methods/accretion-dilution" style={{padding: "24px"}}><span className="eyebrow">Published research method · GF-M22</span><h3 className="h3" style={{marginTop: "8px"}}>How mergers change earnings per share</h3><p className="mu" style={{marginTop: "8px"}}>Explore a worked accretion/dilution bridge, conditional break-even synergy, financing mix and closing-date effects, and the limits of synthetic tests.</p><p className="xs mu" style={{marginTop: "12px"}}>Accretion / Dilution · research specification · not runnable</p></Link>
<Link className="card link" href="/resources/methods/reversal-detector" style={{padding: "24px"}}><span className="eyebrow">Quantitative research · GF-M54</span><h3 className="h3" style={{marginTop: "8px"}}>Researching market tops, bottoms and reversals</h3><p className="mu" style={{marginTop: "8px"}}>Event definitions, leakage-safe evaluation, directional-change and regime research, and the evidence required before predictive claims.</p><p className="xs mu" style={{marginTop: "12px"}}>Applies to Reversal Detector · research specification</p></Link>
</div>
<p className="sm mu" style={{marginTop: "20px"}}>Model availability is independent of the reading library: {counts.run} runnable, {counts.sample} sample, {counts.spec} research specifications. <Link href="/explore/models">Check the model catalogue</Link> before attempting to run anything.</p>
</div>
</section>
<section className="sec" style={{paddingTop: "12px"}} aria-labelledby="in-preparation">
<div className="wrap" style={{marginTop: "20px"}}>
<h2 id="in-preparation" className="h3" style={{marginBottom: "10px"}}>In preparation</h2>
<p className="sm mu" style={{marginBottom: "12px"}}>These future methods are not yet published. Existing model specifications are linked for context; they are not runnable tutorials.</p>
<div className="card" style={{padding: "8px 24px"}}>
<div className="arow"><span><span className="eyebrow" style={{fontSize: "12px"}}>Method</span><br /><span className="b">Evaluating a credit default model out of time</span><br /><span className="sm mu">The test design behind the sample credit evaluation. Until then, <Link href="/explore/models/credit-oracle">see the sample credit evaluation</Link>.</span></span><span className="xs mu">In preparation</span></div>
<div className="arow"><span><span className="eyebrow" style={{fontSize: "12px"}}>Research note</span><br /><span className="b">Working-capital forecasting: specification notes</span><br /><span className="sm mu">Draft method for a model that isn’t runnable yet. Until then, <Link href="/explore/models/working-capital-forecaster">read the working-capital research specification</Link>.</span></span><span className="xs mu">In preparation</span></div>
</div>
<p className="xs mu" style={{marginTop: "12px"}}>Search all published guides and engineering references above. In-preparation topics are labelled separately; none is represented as completed or validated.</p>
</div>
</section>

    </>
  );
}
