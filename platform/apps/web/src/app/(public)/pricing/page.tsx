import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";
import { PendingFact } from "@/components/site/pending-fact";

export const metadata: Metadata = publicPageMetadata("/pricing", { title: "Pricing", description: "Free public tools, paid access requests and which paid terms are not confirmed." });

// Design source: canvas "GeFi public website — results & privacy" · Pricing
export default function PricingPage() {
  return (
    <>
<section className="sec" style={{paddingTop: "56px", paddingBottom: "32px"}}>
<div className="wrap">
<p className="eyebrow">Pricing</p>
<h1 className="h2" style={{marginTop: "8px"}}>Free public tools and paid access</h1>
<p className="lead" style={{marginTop: "10px", maxWidth: "760px"}}>Try the public runway example and browse model research without an account. Paid platform access and model licences have separate terms.</p>
<div className="prov wa" style={{marginTop: "20px", maxWidth: "860px"}}><SiteIcon name="warn" size={16} /><span><b>GeFi does not publish paid prices, and paid terms are not confirmed.</b> The site takes no payment. You can request access or ask about terms.</span></div>
<p className="sm mu" style={{marginTop: "20px"}}>Yearly billing: <PendingFact id="yearly-billing" /></p>
</div>
</section>
<section className="sec" style={{paddingTop: "0"}} aria-label="Platform plans">
<div className="wrap g3">
<div className="card" style={{padding: "28px"}}><h2 className="h3">Free</h2><p className="mono" style={{fontSize: "36px", fontWeight: "600", marginTop: "10px"}}>$0</p><p className="sm mu">no account needed</p>
<ul className="sm" style={{listStyle: "none", padding: "0", marginTop: "18px", display: "flex", flexDirection: "column", gap: "8px"}}><li className="row" style={{flexWrap: "nowrap", gap: "8px"}}><SiteIcon name="check" size={16} />Runway example: change the sample figures and compare</li><li className="row" style={{flexWrap: "nowrap", gap: "8px"}}><SiteIcon name="check" size={16} />Catalogue and all 90 research specifications</li><li className="row" style={{flexWrap: "nowrap", gap: "8px"}}><SiteIcon name="check" size={16} />Download results to your computer</li><li className="row mu" style={{flexWrap: "nowrap", gap: "8px"}}><SiteIcon name="dash" size={16} />No saved work</li></ul>
<Link className="btn" href="/explore/models/cash-flow-runway#try" style={{width: "100%", marginTop: "22px"}}>Try the runway example</Link></div>
<div className="card" style={{padding: "28px", border: "2px solid #4F3FE0"}}>
  <div className="row" style={{justifyContent: "space-between"}}><h2 className="h3">Pro</h2><span className="st out">By request</span></div>
  <p style={{marginTop: "10px"}}>Price and plan features: <PendingFact id="pro-price" detail /></p>
  <Link className="btn p" href="/contact?topic=access" style={{width: "100%", marginTop: "22px"}}>Request access</Link>
  <p className="xs mu" style={{marginTop: "8px"}}>Self-serve signup isn’t available yet.</p>
</div>
<div className="card" style={{padding: "28px"}}>
  <h2 className="h3">Enterprise</h2>
  <p style={{marginTop: "10px"}}>Price, contract duration and included services: <PendingFact id="enterprise-terms" detail /></p>
  <Link className="btn" href="/contact" style={{width: "100%", marginTop: "22px"}}>Talk to us</Link>
</div>
</div>
</section>
<section className="sec alt" id="usage" aria-labelledby="u">
<div className="wrap g2" style={{gap: "40px"}}>
<div><h2 id="u" className="h3">Usage and spend controls</h2>
<p style={{marginTop: "10px"}}>Included API usage, overage rates, spend caps and alerts: <PendingFact id="usage-terms" detail /></p></div>
<div><h2 className="h3">Model licences</h2><p style={{marginTop: "10px"}}>A model licence covers use of a specific model. Model prices are not published, and licence terms are not confirmed.</p><p className="sm mu" style={{marginTop: "10px"}}>No paid model licences are on sale today.</p></div>
</div>
</section>
<section className="sec" aria-labelledby="f">
<div className="wrap read"><h2 id="f" className="h3">Questions</h2>
<details className="dis" style={{borderBottom: "1px solid #E2E5F0", marginTop: "8px"}}><summary>Is there a free trial of Pro? <SiteIcon name="chev" size={14} /></summary><p className="sm mu" style={{paddingBottom: "14px"}}><span>No. GeFi offers no trial of Pro.</span>{" "}The owner decided this on 24 December 2026. Legal counsel has not reviewed it. <Link href="/explore/models/cash-flow-runway#try">Try the public runway calculator</Link> without an account.</p></details>
<details className="dis" style={{borderBottom: "1px solid #E2E5F0"}}><summary>Which payment methods will you accept? <SiteIcon name="chev" size={14} /></summary><p className="sm mu" style={{paddingBottom: "14px"}}><PendingFact id="payment-methods" />. No payment is taken on the site today.</p></details>
</div>
</section>

    </>
  );
}
