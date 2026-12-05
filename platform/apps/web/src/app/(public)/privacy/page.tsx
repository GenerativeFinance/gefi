import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";

export const metadata: Metadata = { title: "Privacy, in plain language", description: "What GeFi keeps, what it never sees, and what you control \u2014 answered in six questions." };

// Design source: canvas "GeFi public website — results & privacy" · Privacy
export default function PrivacyPage() {
  return (
    <>
<section className="sec" style={{paddingTop: "56px"}}>
<div className="wrap split" style={{gap: "56px"}}>
<div className="a read">
<p className="eyebrow">Privacy overview</p>
<h1 className="h1" style={{fontSize: "52px", marginTop: "10px"}}>What happens to your data</h1>
<p className="lead" style={{marginTop: "16px"}}>It depends on what you do. Here is each thing you can do on GeFi today, the data it involves, and where that data goes. The <Link href="/legal">privacy policy</Link> is the binding version.</p>
</div>
<aside className="b card" aria-labelledby="short">
<h2 id="short" className="b" style={{fontSize: "17px"}}>The short version</h2>
<ul className="sm" style={{listStyle: "none", padding: "0", marginTop: "12px", display: "flex", flexDirection: "column", gap: "10px"}}>
<li className="row" style={{flexWrap: "nowrap", gap: "10px", alignItems: "flex-start"}}><SiteIcon name="lock" size={16} /><span>The runway example runs in your browser. We never receive those numbers.</span></li>
<li className="row" style={{flexWrap: "nowrap", gap: "10px", alignItems: "flex-start"}}><SiteIcon name="msg" size={16} /><span>If you contact us, we receive what you type in the form.</span></li>
<li className="row" style={{flexWrap: "nowrap", gap: "10px", alignItems: "flex-start"}}><SiteIcon name="upload" size={16} /><span>Uploads, saved work and connected data aren’t available yet.</span></li>
</ul>
<p className="xs mu" style={{marginTop: "12px"}}>Last reviewed Dec 3, 2026 · <Link href="/legal">Privacy policy</Link></p>
</aside>
</div>
</section>

<section className="sec alt" id="your-data" aria-labelledby="six">
<div className="wrap">
<h2 id="six" className="h2">Six questions, by activity</h2>
<p className="mu" style={{marginTop: "8px"}}>The same six questions appear in a short summary wherever you run, upload, share or export something.</p>
<div className="tw" tabIndex={0} role="region" aria-label="Privacy answers by activity; scrolls sideways on small screens" style={{marginTop: "24px"}}><table className="tbl">
<thead><tr><th scope="col" style={{minWidth: "160px"}}></th><th scope="col" style={{minWidth: "220px"}}>Runway example</th><th scope="col" style={{minWidth: "220px"}}>Contact or access request</th><th scope="col" style={{minWidth: "220px"}}>Demo workspace (<Link href="/home">/home</Link>)</th><th scope="col" style={{minWidth: "220px"}}>Accounts, uploads, connections</th></tr></thead>
<tbody>
<tr><th scope="row">Status</th><td><span className="st run"><SiteIcon name="check" size={12} />Available</span></td><td><span className="st run"><SiteIcon name="check" size={12} />Available</span></td><td><span className="st sample"><SiteIcon name="eye" size={12} />Demo data only</span></td><td><span className="st spec"><SiteIcon name="clock" size={12} />Not available yet</span></td></tr>
<tr><th scope="row">What data is used?</th><td>The six numbers you type, or the sample values</td><td>Name, work email, organisation, topic, message</td><td>Fictional sample records; any edits you make</td><td>Not collected</td></tr>
<tr><th scope="row">Where is it processed?</th><td>In your browser tab</td><td>By GeFi’s form service <span className="xs mu">[provider and region to confirm]</span></td><td>In your browser tab (session memory)</td><td>—</td></tr>
<tr><th scope="row">Who can see it?</th><td>Only you</td><td>The GeFi team handling requests</td><td>Only you</td><td>—</td></tr>
<tr><th scope="row">Used for training?</th><td>No. It never reaches us</td><td>No models are trained on contact messages <span className="xs mu">[confirm in policy]</span></td><td>No. It never reaches us</td><td>Policy not yet decided; we’ll ask before any use</td></tr>
<tr><th scope="row">What is kept? What does deletion remove?</th><td>Nothing after reload. Close the tab to delete</td><td>Kept to answer you; retention per policy <span className="xs mu">[period to confirm]</span>. Ask us to delete it</td><td>Nothing after reload</td><td>—</td></tr>
<tr><th scope="row">What’s in a share or export?</th><td>The download holds your inputs, 24 monthly rows and the explanation. You choose who gets it</td><td>Nothing is shared outside GeFi</td><td>Downloads hold the selected run only</td><td>—</td></tr>
</tbody></table></div>
<p className="xs mu" style={{marginTop: "10px"}}>Bracketed items need confirmation from the policy owner before launch. They’re shown here so they can’t be quietly filled in.</p>
</div>
</section>

<section className="sec" id="retention" aria-labelledby="ret">
<div className="wrap g2" style={{gap: "40px"}}>
<div>
<h2 id="ret" className="h3">Logs and history aren’t the same thing</h2>
<p style={{marginTop: "10px"}}>Your <b>history</b> is what you can see and reopen, such as past runs or reports. A <b>log</b> is our internal record that something happened, kept for security and audit.</p>
<p style={{marginTop: "10px"}}>Deleting history removes it from your view. Logs follow their own retention period in the policy and may outlive it. Today there are no accounts, so neither exists for the runway example.</p>
</div>
<div className="card" style={{background: "#FAFBFF"}}>
<p className="b sm">Example, once accounts exist <span className="st spec" style={{marginLeft: "6px"}}>Proposed</span></p>
<div className="tw" tabIndex={0} role="region" aria-label="Table, scrolls sideways on small screens" style={{marginTop: "10px"}}><table className="tbl" style={{fontSize: "14px"}}><thead><tr><th scope="col"></th><th scope="col">Your history</th><th scope="col">Our log</th></tr></thead><tbody><tr><th scope="row">Contains</th><td>Inputs, results, reports</td><td>Who ran which model version, when</td></tr><tr><th scope="row">Visible to you</th><td>Yes</td><td>On request</td></tr><tr><th scope="row">Delete</th><td>Anytime</td><td>Per policy period</td></tr></tbody></table></div>
</div>
</div>
</section>

<section className="sec alt" id="security-status" aria-labelledby="sec">
<div className="wrap">
<h2 id="sec" className="h3">Security and certification status</h2>
<p className="mu" style={{marginTop: "8px", maxWidth: "720px"}}>GeFi holds no security certification yet. The table shows what is in progress, from one shared status list.</p>
<div className="g4" style={{marginTop: "20px"}}>
<div className="card"><p className="b">SOC 2 Type II</p><span className="st down" style={{marginTop: "8px"}}><SiteIcon name="clock" size={12} />In progress</span><p className="xs mu" style={{marginTop: "8px"}}>No report issued</p></div>
<div className="card"><p className="b">ISO 27001</p><span className="st down" style={{marginTop: "8px"}}><SiteIcon name="clock" size={12} />In progress</span><p className="xs mu" style={{marginTop: "8px"}}>Not certified</p></div>
<div className="card"><p className="b">ISO 42001</p><span className="st down" style={{marginTop: "8px"}}><SiteIcon name="clock" size={12} />In progress</span><p className="xs mu" style={{marginTop: "8px"}}>Not certified</p></div>
<div className="card"><p className="b">GDPR · EU AI Act</p><span className="st spec" style={{marginTop: "8px"}}>Self-assessed alignment</span><p className="xs mu" style={{marginTop: "8px"}}>Not an external certification</p></div>
</div>
<div className="row" style={{marginTop: "24px"}}><Link className="btn" href="/legal">Read the privacy policy</Link><Link className="btn q" href="/contact">Ask a privacy question</Link></div>
</div>
</section>

    </>
  );
}
