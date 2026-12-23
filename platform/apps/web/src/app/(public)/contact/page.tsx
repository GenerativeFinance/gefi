import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { ContactForm } from "@/components/site/contact-form";
import { PendingFact } from "@/components/site/pending-fact";

export const metadata: Metadata = publicPageMetadata("/contact", { title: "Contact \u2014 request access or a call", description: "Request access, ask for a demo call back, suggest a model or ask a privacy question." });

// Design source: canvas "GeFi public website — results & privacy" · Contact
export default async function ContactPage({ searchParams }: { searchParams: Promise<{ topic?: string | string[] }> }) {
  const raw = (await searchParams).topic;
  const topic = typeof raw === "string" ? raw : "access";
  return (
    <>
<section className="sec" style={{paddingTop: "56px"}}>
<div className="wrap split" style={{gap: "56px"}}>
<div className="a" style={{maxWidth: "680px"}}>
<p className="eyebrow">Contact</p>
<h1 className="h2" style={{marginTop: "8px"}}>Request access or a call</h1>
<p className="lead" style={{marginTop: "10px"}}>For people whose organization does not use GeFi yet, or who have no membership. Sending this form asks GeFi to reply; it does not create an account, book a call or grant access. Reply time: <PendingFact id="contact-response-time" /></p>
<ContactForm initialTopic={topic} />
</div>
<aside className="b stack" style={{maxWidth: "380px"}}>
<div className="card"><h2 className="b" style={{fontSize: "17px"}}>What happens next</h2><ol className="sm" style={{marginTop: "10px", paddingLeft: "18px", display: "flex", flexDirection: "column", gap: "8px"}}><li>The form confirms acceptance only after the configured contact service accepts the request.</li><li>Response time: <PendingFact id="contact-response-time" /></li><li>A demo request asks for a call back; this form does not book a meeting.</li><li>If your organization already uses GeFi, <Link href="/workspace/access">sign in through your organization</Link> instead. This form does not create an account or grant access.</li></ol></div>
<div className="card"><h2 className="b" style={{fontSize: "17px"}}>Don’t need to talk yet?</h2><Link className="btn" href="/explore/models/cash-flow-runway#try" style={{marginTop: "10px"}}>Try the runway example</Link></div>
</aside>
</div>
</section>

    </>
  );
}
