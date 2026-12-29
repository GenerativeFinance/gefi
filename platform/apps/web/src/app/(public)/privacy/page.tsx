import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { SiteIcon } from "@/components/site/icon";
import { CopyWording } from "@/components/site/copy-wording";
import { PendingFact } from "@/components/site/pending-fact";
import { CAPABILITY_TRUTH } from "@/lib/m8/capability-truth";
import { CERTIFICATION_DECISION, CERTIFICATION_OWNER, certificationWording, CERTIFICATIONS, CERTIFICATIONS_AS_OF } from "@/lib/site/certifications";

// The same row /programme shows, printed unchanged; there is no second list here (#1288).
const SIGN_IN = CAPABILITY_TRUTH.find((row) => row.capability === "Sign-in and sessions");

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
    answers: { data: "The six numbers you type, or the sample values", where: "In your browser tab. Saving a run to My workspace is a separate activity", who: "Only you", training: "No. It never reaches us unless you save it", kept: "Nothing after reload, unless you choose Keep in this browser. Close the tab to delete the rest", export: "The download holds your inputs, 24 monthly rows and the explanation. You choose who gets it" },
    action: <Link className="btn" href="/explore/models/cash-flow-runway#try">Try the runway example</Link>,
  },
  {
    id: "personal", name: "My workspace", heading: "My workspace",
    status: <span className="st spec">Only where this site offers it</span>,
    answers: {
      data: "The six numbers of a run you choose to save, and the result calculated from them. A saved report draft holds your choices and no figure. Synthetic figures only for now",
      where: <>The workspace service of this site stores them. Providers and regions: <PendingFact id="personal-processor" /></>,
      who: "Only you can open them, after signing in. My workspace has no members, and an organization’s administrators cannot open it. This describes who can open it, not a separate system",
      training: <PendingFact id="personal-training" />,
      kept: <>Saved runs and drafts stay after you reload or sign out. Retention and deletion terms: <PendingFact id="personal-retention" /></>,
      export: "Nothing is shared or sent. You print a private report from your browser, and you choose who gets it",
    },
    action: <Link className="btn" href="/workspace/personal">Open My workspace</Link>,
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
    id: "demo", name: "Local workspace samples", heading: <>Local workspace samples (<Link href="/home">/home</Link>)</>,
    status: <span className="st sample"><SiteIcon name="eye" size={12} />Demo data only</span>,
    answers: { data: "Fictional sample records; any edits you make", where: "In your browser tab (session memory)", who: "Only you", training: "No. It never reaches us", kept: "Nothing after reload", export: "Downloads hold the selected run only" },
    action: <Link className="btn" href="/home">Open the demo workspace</Link>,
  },
  {
    id: "cash", name: "Owner-authorized cash review", heading: "Owner-authorized cash review",
    status: <span className="st spec">Current session and configured service required</span>,
    answers: {
      data: "Model inputs, retained runs, artifacts and review decisions from a project you may currently read",
      where: <>The configured owner service stores these records. Providers and regions: <PendingFact id="cash-processor" /></>,
      who: <>Service reads recheck current project access; export also rechecks approval and policy. Recipient and onward-sharing terms: <PendingFact id="cash-audience" /></>,
      training: <PendingFact id="cash-training" />,
      kept: <>Records survive a page reload; a displayed value reflects the last authorized read. Retention and deletion scope: <PendingFact id="cash-retention" /></>,
      export: "An approved cash-result download contains the exact selected run's JSON artifact, including recorded inputs and outputs. The service checks current review, access and policy before returning bytes. A downloaded copy is a separate file.",
    },
    action: <Link className="btn" href="/workspace/access">Check current project access</Link>,
  },
  {
    id: "accounts", name: "Public registration and connections", heading: "Public registration and connections",
    status: <span className="st spec"><SiteIcon name="clock" size={12} />Not available yet</span>,
    answers: { data: "No self-service registration or external data connection is offered here", where: "—", who: "—", training: <>Published terms: <PendingFact id="privacy-policy" /></>, kept: "—", export: "—" },
    action: <p className="xs mu">Local file analysis, My workspace and provisioned owner-service readers are separate activities. This public page does not create an account or connect a dataset.</p>,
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
<p className="lead" style={{marginTop: "16px"}}>It depends on the activity. Local examples, runs saved to My workspace, contact requests and owner-authorized records have different data and storage rules. The full privacy policy isn’t published yet; <Link href="/legal#open-items">see what’s still open</Link> and who confirms it.</p>
</div>
<aside className="b card" aria-labelledby="short">
<h2 id="short" className="b" style={{fontSize: "17px"}}>The short version</h2>
<ul className="sm" style={{listStyle: "none", padding: "0", marginTop: "12px", display: "flex", flexDirection: "column", gap: "10px"}}>
<li className="row" style={{flexWrap: "nowrap", gap: "10px", alignItems: "flex-start"}}><SiteIcon name="lock" size={16} /><span>The runway example runs in your browser. We never receive those numbers unless you save a run to My workspace, where this site offers it.</span></li>
<li className="row" style={{flexWrap: "nowrap", gap: "10px", alignItems: "flex-start"}}><SiteIcon name="msg" size={16} /><span>A contact request goes to GeFi’s web server, which forwards it only when delivery is configured. The form reports failure or unavailability and keeps your text.</span></li>
<li className="row" style={{flexWrap: "nowrap", gap: "10px", alignItems: "flex-start"}}><SiteIcon name="upload" size={16} /><span>Owner-authorized cash review uses a separate service with retained records and current-access checks. It does not share the local example’s storage rules.</span></li>
</ul>
<p className="xs mu" style={{marginTop: "12px"}}>Scope reviewed Dec 7, 2026 · <Link href="/legal#open-items">Unconfirmed policy facts</Link></p>
</aside>
</div>
</section>

<section className="sec alt" id="your-data" aria-labelledby="six">
<div className="wrap">
<h2 id="six" className="h2">Six questions, by activity</h2>
<p className="mu" style={{marginTop: "8px"}}>Check these six questions for the activity you are using before you run, upload, share or export data.</p>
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

<section className="sec" id="your-request" aria-labelledby="req">
<div className="wrap">
<h2 id="req" className="h3">See, correct or delete your own data</h2>
<div className="g2" style={{marginTop: "16px"}}>
<div className="card"><h3 className="b" style={{fontSize: "17px"}}>What you can do yourself</h3><ul className="sm" style={{marginTop: "8px", paddingLeft: "18px", display: "flex", flexDirection: "column", gap: "6px"}}><li>Close the tab, or clear this site’s data in your browser. That removes what the examples keep there.</li><li>In <Link href="/workspace/personal">My workspace</Link>, where this site offers it, open a saved run and erase its figures.</li></ul></div>
<div className="card"><h3 className="b" style={{fontSize: "17px"}}>Ask GeFi</h3><p className="sm" style={{marginTop: "8px"}}>Choose “A privacy question” on the <Link href="/contact?topic=privacy">contact form</Link>. Sending it deletes nothing. If the form says it isn’t connected, your request was not forwarded, so keep a copy of your text. A direct contact address: <PendingFact id="direct-contact" /></p><p className="sm" style={{marginTop: "8px"}}>If you get a request number, keep it. An email address alone does not prove who you are. The full procedure: <PendingFact id="privacy-policy" /></p></div>
</div>
</div>
</section>

<section className="sec" id="retention" aria-labelledby="ret">
<div className="wrap g2" style={{gap: "40px"}}>
<div>
<h2 id="ret" className="h3">Logs and history aren’t the same thing</h2>
<p style={{marginTop: "10px"}}>Your <b>history</b> is what you can see and reopen, such as past runs or reports. A <b>log</b> is our internal record that something happened, kept for security and audit.</p>
<p style={{marginTop: "10px"}}>The public runway example has no saved service-side run history unless you save a run to My workspace. Owner-authorized cash review retains records separately. Whether deletion removes visible history, audit records or service copies depends on terms that are not reported here (<PendingFact id="log-retention" />).</p>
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
<p className="mu" style={{marginTop: "8px", maxWidth: "720px"}}>GeFi holds no security certification. No audit engagement, auditor or report is recorded for any of them. These rows are read from the certification list in <span className="mono">lib/site/certifications.ts</span>, as of {CERTIFICATIONS_AS_OF}; its owner is the {CERTIFICATION_OWNER.toLowerCase()}. The company owner decided that every row reads “Not certified” until a dated engagement record is linked (<a href={CERTIFICATION_DECISION.answerUrl}>answer of {CERTIFICATION_DECISION.answeredOn}</a>).{CERTIFICATION_DECISION.counselReviewed ? null : " Legal counsel has not reviewed that decision."}</p>
<h3 className="b" style={{fontSize: "17px", marginTop: "24px"}}>Check a claim</h3>
<p className="sm mu" style={{marginTop: "4px"}}>Open a claim to see its record, what is missing, and wording you can copy.</p>
<div className="card" style={{marginTop: "12px", paddingTop: "8px", paddingBottom: "8px"}}>
{CERTIFICATIONS.map((row, index) => {
const wording = certificationWording(row);
return (
<details className="dis" key={row.id} data-claim={row.id} style={index ? {borderTop: "1px solid #E2E5F0"} : undefined}>
<summary><span style={{minWidth: 0}}>{row.name}</span> <span className="st spec" style={{marginLeft: "auto"}}>{row.status}</span> <SiteIcon name="chev" size={14} /></summary>
<dl className="privacy-answers sm">
<div><dt>Record</dt><dd>{row.evidence ? <a href={row.evidence}>{row.note}</a> : row.note}</dd></div>
<div><dt>Would need</dt><dd>{row.needs}</dd></div>
<div><dt>Who decides the wording</dt><dd>{row.ownerRole}. The owner <a href={CERTIFICATION_DECISION.answerUrl}>{CERTIFICATION_DECISION.state} issue #{row.decision}</a> on {CERTIFICATION_DECISION.answeredOn}.{CERTIFICATION_DECISION.counselReviewed ? null : " Counsel has not reviewed it."}</dd></div>
<div><dt>As of</dt><dd>{row.asOf}</dd></div>
</dl>
{wording ? (
<div style={{paddingBottom: "16px"}}>
<p className="b sm">Wording you can use in your assessment</p>
<p className="sm" data-wording style={{marginTop: "4px", overflowWrap: "anywhere"}}>{wording}</p>
<CopyWording text={wording} about={row.name} />
</div>
) : null}
</details>
);
})}
</div>
<div className="g2" style={{marginTop: "20px"}}>
<div className="card"><h3 className="b" style={{fontSize: "17px"}}>Engineering control</h3><p className="sm mu" style={{marginTop: "6px"}}>Something GeFi built, such as sign-in. It is not an outside check.</p></div>
<div className="card"><h3 className="b" style={{fontSize: "17px"}}>Independent assessment</h3><p className="sm mu" style={{marginTop: "6px"}}>Work by an outside auditor with a scope, dates and a report. GeFi has none on record.</p></div>
</div>
<div style={{marginTop: "20px"}}>
<button type="button" className="btn" aria-disabled="true" aria-describedby="assurance-reason">Request an assurance report</button>
<p id="assurance-reason" className="sm mu" style={{marginTop: "6px"}}>Unavailable. No assurance report exists, so there is nothing to request.</p>
</div>
<div id="in-the-code" style={{marginTop: "32px"}}>
<h3 className="b" style={{fontSize: "17px"}}>What the code contains</h3>
{SIGN_IN ? (
<div className="card" data-capability style={{marginTop: "12px"}}>
<div className="row" style={{justifyContent: "space-between", gap: "8px"}}><h4 className="b">{SIGN_IN.capability}</h4><span className="st spec">{SIGN_IN.status}</span></div>
<p className="xs mu" style={{marginTop: "6px"}}>Engineering control, not independently assessed</p>
<p className="sm" style={{marginTop: "10px", overflowWrap: "anywhere"}}>{SIGN_IN.detail}</p>
</div>
) : null}
<p className="sm" style={{marginTop: "12px"}}>No independent security test is recorded.</p>
<p className="sm mu" style={{marginTop: "4px"}}>The full capability table is in the demo workspace, next to fictional sample records.</p>
<div className="row" style={{marginTop: "12px"}}><Link className="btn" href="/programme#h-truth">Open the capability table in the demo workspace</Link></div>
</div>
<div className="row" style={{marginTop: "24px"}}><Link className="btn" href="/legal#open-items">See what’s not confirmed yet</Link><Link className="btn q" href="/contact?topic=privacy">Ask a privacy question</Link></div>
</div>
</section>

    </>
  );
}
