import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { SiteIcon } from "@/components/site/icon";
import { PendingFact } from "@/components/site/pending-fact";

type QuestionKey = "data" | "where" | "who" | "training" | "kept" | "export";
const QUESTIONS: { key: QuestionKey; label: string }[] = [
  { key: "data", label: "What data is used?" },
  { key: "where", label: "Where is it processed?" },
  { key: "who", label: "Who can see it?" },
  { key: "training", label: "Used for training?" },
  { key: "kept", label: "What is kept? What does deletion remove?" },
  { key: "export", label: "What’s in a share or export?" },
];
// One list feeds both the per-activity panels and the comparison table, so they cannot disagree.
const ACTIVITIES: { id: string; name: string; heading: ReactNode; status: ReactNode; answers: Record<QuestionKey, ReactNode>; action: ReactNode }[] = [
  {
    id: "runway", name: "Runway example", heading: "Runway example",
    status: <span className="st run"><SiteIcon name="check" size={12} />Available</span>,
    answers: { data: "The six numbers you type, or the sample values", where: "In your browser tab", who: "Only you", training: "No. It never reaches us", kept: "Nothing after reload. Close the tab to delete", export: "The download holds your inputs, 24 monthly rows and the explanation. You choose who gets it" },
    action: <Link className="btn" href="/explore/models/cash-flow-runway#try">Try the runway example</Link>,
  },
  {
    id: "contact", name: "Contact or access request", heading: "Contact or access request",
    status: <span className="st spec"><SiteIcon name="clock" size={12} />Delivery not confirmed</span>,
    answers: {
      data: "Name, work email, organisation, topic, message",
      where: <>Each submission reaches GeFi’s web server, which forwards these fields to the contact service only when delivery is configured. Providers and regions: <PendingFact id="contact-processor" /></>,
      who: <>Recipients and onward sharing: <PendingFact id="contact-audience" /></>,
      training: <>Training use: <PendingFact id="contact-training" />. Confirm the terms before sending sensitive details.</>,
      kept: <>The form keeps your text when delivery fails. Destination retention and deletion terms: <PendingFact id="contact-retention" /></>,
      export: "The submitted fields go to the configured contact service on every delivery attempt, including attempts it does not accept. Further sharing is not confirmed.",
    },
    action: <Link className="btn" href="/contact?topic=access">Open the contact request form</Link>,
  },
  {
    id: "demo", name: "Demo workspace", heading: <>Demo workspace (<Link href="/home">/home</Link>)</>,
    status: <span className="st sample"><SiteIcon name="eye" size={12} />Demo data only</span>,
    answers: { data: "Fictional sample records; any edits you make", where: "In your browser tab (session memory)", who: "Only you", training: "No. It never reaches us", kept: "Nothing after reload", export: "Downloads hold the selected run only" },
    action: <Link className="btn" href="/home">Open the demo workspace</Link>,
  },
  {
    id: "accounts", name: "Accounts, uploads, connections", heading: "Accounts, uploads, connections",
    status: <span className="st spec"><SiteIcon name="clock" size={12} />Not available yet</span>,
    answers: { data: "Not collected", where: "—", who: "—", training: "Policy not yet decided; we’ll ask before any use", kept: "—", export: "—" },
    action: <p className="xs mu">No action yet. Nothing can be uploaded or connected.</p>,
  },
];

export const metadata: Metadata = publicPageMetadata("/privacy", { title: "Privacy, in plain language", description: "What GeFi keeps, what it never sees, and what you control \u2014 answered in six questions." });

// Design source: canvas "GeFi public website — results & privacy" · Privacy
export default function PrivacyPage() {
  return (
    <>
<section className="sec" style={{paddingTop: "56px"}}>
<div className="wrap split" style={{gap: "56px"}}>
<div className="a read">
<p className="eyebrow">Privacy overview</p>
<h1 className="h1" style={{fontSize: "52px", marginTop: "10px"}}>What happens to your data</h1>
<p className="lead" style={{marginTop: "16px"}}>It depends on what you do. Here is each thing you can do on GeFi today, the data it involves, and where that data goes. The full privacy policy isn’t published yet; <Link href="/legal#open-items">see what’s still open</Link> and who confirms it.</p>
</div>
<aside className="b card" aria-labelledby="short">
<h2 id="short" className="b" style={{fontSize: "17px"}}>The short version</h2>
<ul className="sm" style={{listStyle: "none", padding: "0", marginTop: "12px", display: "flex", flexDirection: "column", gap: "10px"}}>
<li className="row" style={{flexWrap: "nowrap", gap: "10px", alignItems: "flex-start"}}><SiteIcon name="lock" size={16} /><span>The runway example runs in your browser. We never receive those numbers.</span></li>
<li className="row" style={{flexWrap: "nowrap", gap: "10px", alignItems: "flex-start"}}><SiteIcon name="msg" size={16} /><span>A contact request goes to GeFi’s web server, which forwards it only when delivery is configured. The form reports failure or unavailability and keeps your text.</span></li>
<li className="row" style={{flexWrap: "nowrap", gap: "10px", alignItems: "flex-start"}}><SiteIcon name="upload" size={16} /><span>Uploads, saved work and connected data aren’t available yet.</span></li>
</ul>
<p className="xs mu" style={{marginTop: "12px"}}>Last reviewed Dec 3, 2026 · <Link href="/legal#open-items">Open items</Link></p>
</aside>
</div>
</section>

<section className="sec alt" id="your-data" aria-labelledby="six">
<div className="wrap">
<h2 id="six" className="h2">Six questions, by activity</h2>
<p className="mu" style={{marginTop: "8px"}}>The same six questions appear in a short summary wherever you run, upload, share or export something.</p>
<div className="privacy-panels" style={{marginTop: "24px"}}>
{ACTIVITIES.map((activity) => (
<section key={activity.id} className="card" aria-labelledby={`activity-${activity.id}`} data-activity={activity.id}>
<div className="row" style={{justifyContent: "space-between", gap: "8px"}}><h3 id={`activity-${activity.id}`} className="b" style={{fontSize: "17px"}}>{activity.name}</h3>{activity.status}</div>
<dl className="privacy-answers sm">
{QUESTIONS.map((question) => <div key={question.key}><dt>{question.label}</dt><dd>{activity.answers[question.key]}</dd></div>)}
</dl>
{activity.action}
</section>
))}
</div>
<div className="tw privacy-matrix" tabIndex={0} role="region" aria-label="Compare all activities side by side; scrolls sideways on small screens" style={{marginTop: "24px"}}><table className="tbl">
<thead><tr><th scope="col" style={{minWidth: "160px"}}></th>{ACTIVITIES.map((activity) => <th key={activity.id} scope="col" style={{minWidth: "220px"}}>{activity.heading}</th>)}</tr></thead>
<tbody>
<tr><th scope="row">Status</th>{ACTIVITIES.map((activity) => <td key={activity.id}>{activity.status}</td>)}</tr>
{QUESTIONS.map((question) => <tr key={question.key}><th scope="row">{question.label}</th>{ACTIVITIES.map((activity) => <td key={activity.id}>{activity.answers[question.key]}</td>)}</tr>)}
</tbody></table></div>
<p className="xs mu" style={{marginTop: "10px"}}>“Not confirmed yet” marks a fact its owner hasn’t confirmed. Each one is on the <Link href="/legal#open-items">open items list</Link> with what you can rely on meanwhile.</p>
</div>
</section>

<section className="sec" id="retention" aria-labelledby="ret">
<div className="wrap g2" style={{gap: "40px"}}>
<div>
<h2 id="ret" className="h3">Logs and history aren’t the same thing</h2>
<p style={{marginTop: "10px"}}>Your <b>history</b> is what you can see and reopen, such as past runs or reports. A <b>log</b> is our internal record that something happened, kept for security and audit.</p>
<p style={{marginTop: "10px"}}>Deleting history removes it from your view. Logs follow their own retention period and may outlive it (<PendingFact id="log-retention" />). Today there are no accounts, so neither exists for the runway example.</p>
</div>
<div className="card" style={{background: "#FAFBFF"}}>
<p className="b sm">Example, once accounts exist <span className="st spec" style={{marginLeft: "6px"}}>Proposed</span></p>
<div className="tw" tabIndex={0} role="region" aria-label="Table, scrolls sideways on small screens" style={{marginTop: "10px"}}><table className="tbl" style={{fontSize: "14px"}}><thead><tr><th scope="col"></th><th scope="col">Your history</th><th scope="col">Our log</th></tr></thead><tbody><tr><th scope="row">Contains</th><td>Inputs, results, reports</td><td>Who ran which model version, when</td></tr><tr><th scope="row">Visible to you</th><td>Yes</td><td>On request</td></tr><tr><th scope="row">Delete</th><td>Anytime</td><td>After the log retention period</td></tr></tbody></table></div>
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
<div className="row" style={{marginTop: "24px"}}><Link className="btn" href="/legal#open-items">See what’s not confirmed yet</Link><Link className="btn q" href="/contact">Ask a privacy question</Link></div>
</div>
</section>

    </>
  );
}
