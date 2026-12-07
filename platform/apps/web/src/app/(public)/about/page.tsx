import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = publicPageMetadata("/about", { title: "About GeFi", description: "Who builds GeFi and why." });

// Design source: canvas "GeFi public website — results & privacy" · About
export default function AboutPage() {
  return (
    <>
<section className="sec" style={{paddingTop: "56px"}}>
<div className="wrap split" style={{gap: "56px"}}>
<div className="a read">
<p className="eyebrow">About</p>
<h1 className="h2" style={{marginTop: "8px"}}>Financial models should show their working</h1>
<p className="lead" style={{marginTop: "14px"}}>GeFi makes financial models whose results come with their assumptions, method, checks and limits. A finance team should be able to explain a number before relying on it.</p>
<p style={{marginTop: "16px"}}>We’re a small team. Today one model runs end to end in your browser and 90 more are written up as research specifications. We publish what is runnable and what isn’t.</p>
</div>
<div className="b card"><h2 className="b" style={{fontSize: "17px"}}>Team</h2>
<div className="arow"><div><p className="b">Guillaume Lauzier</p><p className="sm mu">Founder</p></div></div>
<p className="sm mu" style={{marginTop: "12px"}}>Other roles are open. <Link href="/contact">Get in touch</Link></p></div>
</div>
</section>
<section className="sec alt" id="partnerships" aria-labelledby="p">
<div className="wrap">
<h2 id="p" className="h2">Partnerships</h2>
<p className="lead" style={{marginTop: "8px", maxWidth: "720px"}}>Three ways to work with us. Each one starts with a conversation, and nothing is automated yet.</p>
<div className="g3" style={{marginTop: "28px"}}>
<div className="card"><h3 className="h3">Model authors</h3><p className="mu" style={{marginTop: "8px"}}>Turn a research specification into a runnable, documented model with a worked example and evaluation.</p><Link className="btn" href="/contact" style={{marginTop: "16px"}}>Propose a model</Link></div>
<div className="card"><h3 className="h3">Data providers</h3><p className="mu" style={{marginTop: "8px"}}>Supply reference data that models can use, under terms that say exactly what it may be used for.</p><Link className="btn" href="/contact" style={{marginTop: "16px"}}>Discuss data terms</Link></div>
<div className="card"><h3 className="h3">Finance teams</h3><p className="mu" style={{marginTop: "8px"}}>Pilot a use case with us and shape what becomes runnable next.</p><Link className="btn" href="/contact" style={{marginTop: "16px"}}>Request access</Link></div>
</div>
<p className="xs mu" style={{marginTop: "16px"}}>No partner logos are shown until agreements allow it.</p>
</div>
</section>

    </>
  );
}
