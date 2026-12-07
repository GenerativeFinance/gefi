import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";

export const metadata: Metadata = publicPageMetadata("/resources/methods/runway-calculation", { title: "How the runway calculation works", description: "The deterministic monthly calculation behind the cash-flow & runway model, step by step." });

// Design source: canvas "GeFi public website — results & privacy" · Article
export default function RunwayMethodPage() {
  return (
    <>
<article className="sec" style={{paddingTop: "48px"}} aria-labelledby="t">
<div className="wrap split" style={{gap: "56px"}}>
<div className="a read">
<nav aria-label="Breadcrumb" className="sm"><Link href="/resources">Resources</Link> <span className="mu">/</span> <Link href="/resources">Methods</Link></nav>
<h1 id="t" className="h2" style={{marginTop: "14px"}}>How the runway calculation works</h1>
<p className="sm mu" style={{marginTop: "10px"}}>Method · 6 min read · applies to Cash-flow &amp; runway v1.3 · reviewed Dec 3, 2026</p>
<p className="lead" style={{marginTop: "24px"}}>The runway model turns six inputs into 24 months of cash. Nothing is estimated or learned, so the same inputs always give the same answer. This page walks through it using the Atlas sample.</p>
<h2 id="m1" className="h3" style={{marginTop: "36px"}}>1. From revenue to net cash flow</h2>
<p style={{marginTop: "10px"}}>Revenue starts at $180,000 in Jan 2027 and grows by a fixed share each month. Gross profit keeps 72% of revenue. Operating expenses start at $400,000 and grow 1% a month. Net cash flow is gross profit minus operating expenses.</p>
<div className="card" style={{marginTop: "16px", padding: "18px", background: "#FAFBFF"}}><p className="mono sm">net cash flow, Jan 2027 = 180,000 × 0.72 − 400,000 = <b>−270,400</b></p></div>
<h2 id="m2" className="h3" style={{marginTop: "36px"}}>2. From net cash flow to runway</h2>
<p style={{marginTop: "10px"}}>Cash starts at $5,400,000 and each month adds that month’s net cash flow. Runway is the last month with cash at or above zero. If cash never goes negative within 24 months we write “24+”, because we haven’t calculated beyond the horizon.</p>
<figure className="card" style={{marginTop: "16px", padding: "18px"}}><figcaption className="b sm">Downside sample, growth 2% a month</figcaption>
<div className="tw" tabIndex={0} role="region" aria-label="Table, scrolls sideways on small screens" style={{marginTop: "10px"}}><table className="tbl" style={{fontSize: "15px"}}><thead><tr><th scope="col">Month</th><th scope="col" className="r">Net cash flow</th><th scope="col" className="r">Cash at month end</th></tr></thead><tbody><tr><th scope="row" style={{fontWeight: "500"}}>Jul 2028</th><td className="r num">−293,358</td><td className="r num">35,778</td></tr><tr><th scope="row" style={{fontWeight: "500"}}>Aug 2028</th><td className="r num">−294,441</td><td className="r num">−258,662</td></tr></tbody></table></div>
<p className="sm mu" style={{marginTop: "10px"}}>Cash first goes negative in Aug 2028, so runway is 19 months (Jan 2027 – Jul 2028).</p></figure>
<h2 id="m3" className="h3" style={{marginTop: "36px"}}>3. What’s checked</h2>
<p style={{marginTop: "10px"}}>Each run checks that closing cash equals opening cash plus the sum of every month’s net cash flow, that all inputs are finite and in range, and that every amount is USD per month. These checks show the arithmetic is consistent. They don’t show the assumptions are right.</p>
<h2 id="m4" className="h3" style={{marginTop: "36px"}}>4. What isn’t modelled</h2>
<ul style={{marginTop: "10px", paddingLeft: "20px", display: "flex", flexDirection: "column", gap: "6px"}}><li>Tax, interest and financing flows</li><li>Timing of receivables and payables</li><li>Seasonality or one-off items</li></ul>
<div className="prov" style={{marginTop: "28px"}}><SiteIcon name="info" size={16} /><span>Want to check a number? <Link href="/explore/models/cash-flow-runway#try">Open the example</Link>, set growth to 2 and compare your result with the table above.</span></div>
</div>
<aside className="b" style={{flexBasis: "280px", maxWidth: "320px"}}>
<div className="card" style={{padding: "18px"}}><p className="b sm">On this page</p><ol className="sm" style={{marginTop: "8px", paddingLeft: "18px", display: "flex", flexDirection: "column", gap: "6px"}}><li><a href="#m1">Revenue to net cash flow</a></li><li><a href="#m2">Net cash flow to runway</a></li><li><a href="#m3">What’s checked</a></li><li><a href="#m4">What isn’t modelled</a></li></ol></div>
<div className="card" style={{padding: "18px", marginTop: "16px"}}><p className="b sm">Related</p><Link className="sm" href="/explore/models/cash-flow-runway" style={{display: "block", marginTop: "8px"}}>Cash-flow &amp; runway model</Link><Link className="sm" href="/use-cases/forecast-cash-runway" style={{display: "block", marginTop: "6px"}}>Use case: forecast cash</Link></div>
</aside>
</div>
</article>

    </>
  );
}
