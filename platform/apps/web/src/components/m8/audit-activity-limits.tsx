// #1557: what the activity list on /admin/activity cannot prove, and what does not exist yet. Fixed text only: it makes no
// request, shows no figure about the caller's events, and lists missing functions with a reason instead of as controls.
import Link from "next/link";

const CHAIN_DOC = "https://github.com/GenerativeFinance/gefi/blob/main/platform/docs/security/audit-chain.md";
const EXPORT_DOC = "https://github.com/GenerativeFinance/gefi/blob/main/platform/docs/financial/control-audit-handoff-reference.md";
const list = { paddingLeft: 18, margin: 0, maxWidth: "72ch" } as const;
const target = { minHeight: 44, display: "inline-flex", alignItems: "center" } as const;

const UNAVAILABLE = [
  { name: "Connect monitoring", reason: "No destination is approved, and no connection exists." },
] as const;

export function AuditActivityLimits() {
  return (
    <section className="card col" aria-labelledby="activity-limits-title" data-testid="audit-activity-limits">
      <h2 className="b" id="activity-limits-title">What this list can and cannot show</h2>
      <ul className="sm col" style={{ ...list, gap: 6 }}>
        <li>The server chooses the events before they reach this page. It returns only events your access allows today.</li>
        <li>Some kinds of event are not shown to anyone here, including owners and administrators. Events about something that can no longer be found are also left out.</li>
        <li>The server does not say how many events it left out, because a count would reveal them.</li>
        <li>This page cannot tell whether an event was changed or removed. It does not check for that.</li>
      </ul>
      <h3 className="b">The separate operator check</h3>
      <p className="sm" style={{ maxWidth: "72ch" }}>
        An operator can check the event records in the PostgreSQL store, outside this app. This page does not show whether or when that was done. The check has limits:
      </p>
      <ul className="sm col" style={{ ...list, gap: 6 }}>
        <li>It finds events removed from the end, or a record chain rewritten from some event on, only when it is compared with an earlier saved report that covered those events.</li>
        <li>It does not show that every action was recorded, or who made a change.</li>
      </ul>
      <p className="sm"><a href={CHAIN_DOC} style={target}>Read how the operator check works</a></p>
      <h3 className="b">Not available yet</h3>
      <ul className="sm col" style={{ ...list, gap: 6 }} data-testid="audit-activity-unavailable">
        {UNAVAILABLE.map((item) => <li key={item.name}><b>{item.name}.</b> {item.reason}</li>)}
      </ul>
      <p className="sm" style={{ maxWidth: "72ch" }}>
        Someone with time-limited access can export the audit history on a separate page, where a saved export can also be checked.
      </p>
      <p className="sm"><Link href="/admin/activity/exports" prefetch={false} style={target}>Open audit exports</Link> · <a href={EXPORT_DOC} style={target}>Read the export reference</a></p>
      <details className="sm mu">
        <summary style={{ minHeight: 44, paddingBlock: 12 }}>Technical details</summary>
        <p>Recorded work: issue #1557 for exports and monitoring.</p>
      </details>
    </section>
  );
}
