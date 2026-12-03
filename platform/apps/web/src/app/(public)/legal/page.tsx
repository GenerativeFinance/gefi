import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";

export const metadata: Metadata = { title: "Legal", description: "Terms, privacy notice and support." };

// Design source: canvas "GeFi public website — results & privacy" · Legal
export default function LegalPage() {
  return (
    <>
<section className="sec" style={{paddingTop: "48px"}}>
<div className="wrap split" style={{gap: "48px"}}>
<nav className="b" aria-label="Legal and support" style={{flex: "0 1 260px", maxWidth: "280px"}}>
<p className="eyebrow">Legal &amp; support</p>
<ul style={{listStyle: "none", padding: "0", marginTop: "12px", display: "flex", flexDirection: "column", gap: "2px"}}>
<li className="sm mu" style={{padding: "10px 8px"}}>Terms of service <span className="xs">· text to migrate</span></li>
<li className="sm b" style={{padding: "10px 8px", background: "#EEEBFF", borderRadius: "8px"}} aria-current="page">Privacy policy</li>
<li className="sm mu" style={{padding: "10px 8px"}}>Cookies <span className="xs">· text to migrate</span></li>
<li className="sm mu" style={{padding: "10px 8px"}}>Data processing agreement <span className="xs">· text to migrate</span></li>
<li className="sm mu" style={{padding: "10px 8px"}}>Acceptable use <span className="xs">· text to migrate</span></li>
<li style={{borderTop: "1px solid #E2E5F0", marginTop: "8px", paddingTop: "8px"}}><a href="#support" className="btn q" style={{justifyContent: "flex-start", width: "100%"}}>Support</a></li>
</ul>
</nav>
<article className="a read" aria-labelledby="lt">
<h1 id="lt" className="h2">Privacy policy</h1>
<p className="sm mu" style={{marginTop: "8px"}}>Version 3 · effective [date] · <Link href="/privacy">Plain-language overview</Link></p>
<div className="prov wa" style={{marginTop: "20px"}}><SiteIcon name="warn" size={16} /><span><b>Before launch:</b> the retention schedule and certification statements must match the overview and the single status list. See the handoff for conflicts.</span></div>
<h2 className="h3" style={{marginTop: "32px"}}>1. Who we are</h2>
<p style={{marginTop: "8px"}}>[Legal entity name, address and contact for privacy requests.]</p>
<h2 className="h3" style={{marginTop: "28px"}}>2. What we collect</h2>
<p style={{marginTop: "8px"}}>[Policy text.] Laid out at 17 px, max 720 px wide, numbered headings, anchor links.</p>
<h2 className="h3" style={{marginTop: "28px"}}>3. Retention</h2>
<div className="tw" tabIndex={0} role="region" aria-label="Table, scrolls sideways on small screens" style={{marginTop: "12px"}}><table className="tbl"><caption>Retention schedule — values to be confirmed</caption><thead><tr><th scope="col">Data</th><th scope="col">Kept for</th><th scope="col">Deletion removes</th></tr></thead><tbody><tr><td>Contact requests</td><td>[period]</td><td>The request and our replies</td></tr><tr><td>Account data (when accounts exist)</td><td>[period]</td><td>Profile and visible history</td></tr><tr><td>Security and audit logs</td><td>[period]</td><td>Not removed by account deletion</td></tr></tbody></table></div>
</article>
</div>
</section>
<section className="sec alt" id="support" aria-labelledby="sp">
<div className="wrap g3">
<div><h2 id="sp" className="h3">Support</h2><p className="mu" style={{marginTop: "8px"}}>How to get help, and how long it takes.</p></div>
<div className="card"><p className="b">Questions about a model or result</p><p className="sm mu" style={{marginTop: "6px"}}>Use the contact form and include the model name. Reply within two working days.</p><Link className="btn sm" href="/contact" style={{marginTop: "12px"}}>Contact us</Link></div>
<div className="card"><p className="b">Privacy or deletion request</p><p className="sm mu" style={{marginTop: "6px"}}>Choose “A privacy question” on the form. We confirm your identity before acting.</p><Link className="btn sm" href="/contact" style={{marginTop: "12px"}}>Make a request</Link></div>
</div>
</section>

    </>
  );
}
