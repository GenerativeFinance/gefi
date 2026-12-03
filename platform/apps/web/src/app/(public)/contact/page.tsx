import type { Metadata } from "next";
import Link from "next/link";
import { ContactForm } from "@/components/site/contact-form";

export const metadata: Metadata = { title: "Contact \u2014 request access or a call", description: "Request access, ask for a demo call back, suggest a model or ask a privacy question." };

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
<p className="lead" style={{marginTop: "10px"}}>We reply by email within two working days. A demo request asks for a call back. It doesn’t book a time.</p>
<ContactForm initialTopic={topic} />
</div>
<aside className="b stack" style={{maxWidth: "380px"}}>
<div className="card"><h2 className="b" style={{fontSize: "17px"}}>What happens next</h2><ol className="sm" style={{marginTop: "10px", paddingLeft: "18px", display: "flex", flexDirection: "column", gap: "8px"}}><li>The form only says “received” once our inbox has actually accepted your request.</li><li>Someone from the team replies within two working days.</li><li>For a demo we suggest times; nothing is booked until you confirm.</li></ol></div>
<div className="card"><h2 className="b" style={{fontSize: "17px"}}>Don’t need to talk yet?</h2><Link className="btn" href="/explore/models/cash-flow-runway#try" style={{marginTop: "10px"}}>Try the runway example</Link></div>
</aside>
</div>
</section>

    </>
  );
}
