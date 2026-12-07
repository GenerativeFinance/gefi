import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";
import { PendingFact } from "@/components/site/pending-fact";

export const metadata: Metadata = publicPageMetadata("/pricing", { title: "Pricing", description: "What is free today, what needs access, and what is planned." });

// Design source: canvas "GeFi public website — results & privacy" · Pricing
export default function PricingPage() {
  return (
    <>
<section className="sec" style={{paddingTop: "56px", paddingBottom: "32px"}}>
<div className="wrap">
<p className="eyebrow">Pricing</p>
<h1 className="h2" style={{marginTop: "8px"}}>Pay for the platform. License models separately.</h1>
<p className="lead" style={{marginTop: "10px", maxWidth: "760px"}}>A platform plan covers your workspace and usage. A model licence covers a specific model. Today only the free plan is self-serve. Paid plans start with an access request.</p>
<div className="prov wa" style={{marginTop: "20px", maxWidth: "860px"}}><SiteIcon name="warn" size={16} /><span><b>Paid prices are proposed, not confirmed.</b> Each one is marked “Not confirmed yet” with its owner. Nothing is billed on the site, and a paid plan starts with an access request and a written quote.</span></div>
<p className="sm mu" style={{marginTop: "20px"}}>Prices per month. Yearly billing: <PendingFact id="yearly-billing" /></p>
</div>
</section>
<section className="sec" style={{paddingTop: "0"}} aria-label="Platform plans">
<div className="wrap g3">
<div className="card" style={{padding: "28px"}}><h2 className="h3">Free</h2><p className="mono" style={{fontSize: "36px", fontWeight: "600", marginTop: "10px"}}>$0</p><p className="sm mu">no account needed</p>
<ul className="sm" style={{listStyle: "none", padding: "0", marginTop: "18px", display: "flex", flexDirection: "column", gap: "8px"}}><li className="row" style={{flexWrap: "nowrap", gap: "8px"}}><SiteIcon name="check" size={16} />Runway example on sample or your own numbers</li><li className="row" style={{flexWrap: "nowrap", gap: "8px"}}><SiteIcon name="check" size={16} />Catalogue and all 90 research specifications</li><li className="row" style={{flexWrap: "nowrap", gap: "8px"}}><SiteIcon name="check" size={16} />Download results to your computer</li><li className="row mu" style={{flexWrap: "nowrap", gap: "8px"}}><SiteIcon name="dash" size={16} />No saved work</li></ul>
<Link className="btn" href="/explore/models/cash-flow-runway#try" style={{width: "100%", marginTop: "22px"}}>Try the runway example</Link></div>
<div className="card" style={{padding: "28px", border: "2px solid #4F3FE0"}}><div className="row" style={{justifyContent: "space-between"}}><h2 className="h3">Pro</h2><span className="st out">By request</span></div><p className="mono" style={{fontSize: "36px", fontWeight: "600", marginTop: "10px"}}><span className="sm mu" style={{fontFamily: "Inter"}}>From </span>$499<span className="sm mu" style={{fontFamily: "Inter"}}>/mo</span></p><p className="sm mu">billed monthly · excl. tax</p><p style={{marginTop: "6px"}}><PendingFact id="pro-price" /></p>
<ul className="sm" style={{listStyle: "none", padding: "0", marginTop: "18px", display: "flex", flexDirection: "column", gap: "8px"}}><li className="row" style={{flexWrap: "nowrap", gap: "8px"}}><SiteIcon name="check" size={16} />Saved projects and run history</li><li className="row" style={{flexWrap: "nowrap", gap: "8px"}}><SiteIcon name="check" size={16} />Included usage: 5,000 API calls a day</li><li className="row" style={{flexWrap: "nowrap", gap: "8px"}}><SiteIcon name="check" size={16} />Spend cap and usage alerts</li><li className="row" style={{flexWrap: "nowrap", gap: "8px"}}><SiteIcon name="check" size={16} />Up to 10 API keys</li></ul>
<Link className="btn p" href="/contact?topic=access" style={{width: "100%", marginTop: "22px"}}>Request access</Link><p className="xs mu" style={{marginTop: "8px"}}>Self-serve signup isn’t available yet.</p></div>
<div className="card" style={{padding: "28px"}}><h2 className="h3">Enterprise</h2><p className="mono" style={{fontSize: "36px", fontWeight: "600", marginTop: "10px"}}>Custom</p><p className="sm mu">annual agreement</p>
<ul className="sm" style={{listStyle: "none", padding: "0", marginTop: "18px", display: "flex", flexDirection: "column", gap: "8px"}}><li className="row" style={{flexWrap: "nowrap", gap: "8px"}}><SiteIcon name="check" size={16} />Everything in Pro</li><li className="row" style={{flexWrap: "nowrap", gap: "8px"}}><SiteIcon name="check" size={16} />Custom usage, data and review terms</li><li className="row" style={{flexWrap: "nowrap", gap: "8px"}}><SiteIcon name="check" size={16} />Data processing agreement</li></ul>
<Link className="btn" href="/contact" style={{width: "100%", marginTop: "22px"}}>Talk to us</Link></div>
</div>
</section>
<section className="sec alt" id="usage" aria-labelledby="u">
<div className="wrap g2" style={{gap: "40px"}}>
<div><h2 id="u" className="h3">Usage and spend controls</h2>
<div className="tw" tabIndex={0} role="region" aria-label="Table, scrolls sideways on small screens" style={{marginTop: "14px"}}><table className="tbl"><thead><tr><th scope="col">Item</th><th scope="col">Pro plan</th></tr></thead><tbody>
<tr><th scope="row" style={{fontWeight: "500"}}>Included calls</th><td>5,000 API calls per day</td></tr>
<tr><th scope="row" style={{fontWeight: "500"}}>Overage</th><td className="num">$0.0008 per call</td></tr>
<tr><th scope="row" style={{fontWeight: "500"}}>Spend cap</th><td>You set a monthly cap. Calls stop at the cap; nothing is billed beyond it</td></tr>
<tr><th scope="row" style={{fontWeight: "500"}}>Alerts</th><td>At 50%, 80% and 100% of the cap</td></tr>
</tbody></table></div>
<p style={{marginTop: "8px"}}><PendingFact id="usage-terms" detail /></p></div>
<div><h2 className="h3">Model licences</h2><p style={{marginTop: "10px"}}>Some models will carry their own licence on top of a plan, priced per model and shown on that model’s page before you use it. A licence gives you the right to use the model. It never moves or allocates your capital.</p><p className="sm mu" style={{marginTop: "10px"}}>No paid model licences are on sale today.</p></div>
</div>
</section>
<section className="sec" aria-labelledby="f">
<div className="wrap read"><h2 id="f" className="h3">Questions</h2>
<details className="dis" style={{borderBottom: "1px solid #E2E5F0", marginTop: "8px"}}><summary>Is there a free trial of Pro? <SiteIcon name="chev" size={14} /></summary><p className="sm mu" style={{paddingBottom: "14px"}}>Not yet. Trials need self-serve signup, which isn’t built. The Free plan needs no account.</p></details>
<details className="dis" style={{borderBottom: "1px solid #E2E5F0"}}><summary>Which payment methods will you accept? <SiteIcon name="chev" size={14} /></summary><p className="sm mu" style={{paddingBottom: "14px"}}><PendingFact id="payment-methods" />. No payment is taken on the site today.</p></details>
</div>
</section>

    </>
  );
}
