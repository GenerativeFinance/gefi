import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";
import { PendingFact } from "@/components/site/pending-fact";
import { PENDING_AS_OF, pendingFacts } from "@/lib/site/pending-facts";

export const metadata: Metadata = publicPageMetadata("/legal", { title: "Legal", description: "Which legal documents are published, what is not confirmed yet, and how to get support." });

const DOCUMENTS = [
  { name: "Privacy overview", state: "Published", href: "/privacy" },
  { name: "Privacy policy", state: "Not published yet", pending: "privacy-policy" },
  { name: "Terms of service", state: "Not published yet", pending: "other-legal" },
  { name: "Cookies", state: "Not published yet", pending: "other-legal" },
  { name: "Data processing agreement", state: "Not published yet", pending: "other-legal" },
  { name: "Acceptable use", state: "Not published yet", pending: "other-legal" },
] as const;

// Design source: canvas "GeFi public website — results & privacy" · Legal.
// #328 trust path: publication state and open items come from one registry (lib/site/pending-facts).
export default function LegalPage() {
  const open = pendingFacts();
  return (
    <>
<section className="sec" style={{paddingTop: "48px"}}>
<div className="wrap split" style={{gap: "48px"}}>
<nav className="b" aria-label="Legal and support" style={{flex: "0 1 260px", maxWidth: "280px"}}>
<p className="eyebrow">Legal &amp; support</p>
<ul style={{listStyle: "none", padding: "0", marginTop: "12px", display: "flex", flexDirection: "column", gap: "2px"}}>
{DOCUMENTS.map((doc) => (
<li key={doc.name} className="sm" style={{padding: "10px 8px"}}>
{"href" in doc ? <Link href={doc.href}>{doc.name}</Link> : <span className="mu">{doc.name}</span>}
<span className="xs mu"> · {"pending" in doc ? <a href={`#open-${doc.pending}`}>{doc.state}</a> : doc.state}</span>
</li>
))}
<li style={{borderTop: "1px solid #E2E5F0", marginTop: "8px", paddingTop: "8px"}}><a href="#open-items" className="btn q" style={{justifyContent: "flex-start", width: "100%"}}>Open items</a></li>
<li><a href="#support" className="btn q" style={{justifyContent: "flex-start", width: "100%"}}>Support</a></li>
</ul>
</nav>
<article className="a read" aria-labelledby="lt">
<h1 id="lt" className="h2">Legal documents</h1>
<p className="lead" style={{marginTop: "10px"}}>Only the plain-language <Link href="/privacy">privacy overview</Link> is published. The privacy policy, terms, cookie notice, data processing agreement and acceptable-use text are not. The public runway example needs no account or payment. Owner-service routes separately require a current authorized session.</p>
<div className="prov inf" style={{marginTop: "20px"}}><SiteIcon name="info" size={16} /><span>Where a fact isn’t confirmed, this site says <b>Not confirmed yet</b>, names who confirms it and gives the date of that status. The <a href="#open-items">open items</a> below say what you can rely on meanwhile.</span></div>
<h2 className="h3" style={{marginTop: "32px"}}>Retention</h2>
<div className="tw" tabIndex={0} role="region" aria-label="Retention schedule; scrolls sideways on small screens" style={{marginTop: "12px"}}><table className="tbl"><caption>Retention schedule</caption><thead><tr><th scope="col">Data</th><th scope="col">Kept for</th><th scope="col">Deletion removes</th></tr></thead><tbody>
<tr><td>Contact requests</td><td><PendingFact id="contact-retention" /></td><td>Deletion scope, including service copies and replies, is not confirmed.</td></tr>
<tr><td>Provisioned owner-service identity records</td><td><PendingFact id="account-retention" /></td><td>Deletion scope is not reported here.</td></tr>
<tr><td>Owner-stored cash records and audit history</td><td><PendingFact id="cash-retention" /></td><td>A reload does not delete these records. Deletion scope is not reported here.</td></tr>
<tr><td>Security and audit logs</td><td><PendingFact id="log-retention" /></td><td>Deletion scope, including retained service copies, is not confirmed.</td></tr>
</tbody></table></div>
</article>
</div>
</section>
<section className="sec alt" id="open-items" aria-labelledby="oi">
<div className="wrap">
<h2 id="oi" className="h3">Open items</h2>
<p className="mu" style={{marginTop: "8px", maxWidth: "760px"}}>Facts this site doesn’t state yet, who must confirm each one, and what you can rely on until then. Status as of {PENDING_AS_OF}, unless an item gives a later date.</p>
<p className="b sm" id="oi-count" style={{marginTop: "16px"}}>{open.length} open items as of {PENDING_AS_OF}</p>
<ol className="open-items" aria-labelledby="oi-count">
{open.map((fact) => (
<li key={fact.id} id={`open-${fact.id}`} className="card" tabIndex={-1}>
<h3 className="b" style={{fontSize: "16px"}}>{fact.item}</h3>
<dl className="privacy-answers sm">
<div><dt>Who confirms it</dt><dd>{fact.ownerName}</dd></div>
{fact.asOf !== PENDING_AS_OF && <div><dt>Status as of</dt><dd>{fact.asOf}</dd></div>}
<div><dt>Meanwhile</dt><dd>{fact.meanwhile}</dd></div>
<div><dt>Shown on</dt><dd><Link href={fact.page}>{fact.page}</Link></dd></div>
</dl>
</li>
))}
</ol>
</div>
</section>
<section className="sec" id="support" aria-labelledby="sp">
<div className="wrap g3">
<div><h2 id="sp" className="h3">Support</h2><p className="mu" style={{marginTop: "8px"}}>How to get help, and how long it takes.</p></div>
<div className="card"><p className="b">Questions about a model or result</p><p className="sm mu" style={{marginTop: "6px"}}>Use the contact form and include the model name. Response time: <PendingFact id="contact-response-time" /></p><Link className="btn sm" href="/contact" style={{marginTop: "12px"}}>Contact us</Link></div>
<div className="card"><p className="b">Privacy or deletion request</p><p className="sm mu" style={{marginTop: "6px"}}>Choose “A privacy question” on the form. The route for confirming identity and completing deletion is not published; do not assume that submitting the form deletes a record.</p><Link className="btn sm" href="/contact?topic=privacy" style={{marginTop: "12px"}}>Make a request</Link></div>
</div>
</section>

    </>
  );
}
