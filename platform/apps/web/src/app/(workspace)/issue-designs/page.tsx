import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { DESIGN_ORDER, ISSUE_SECTIONS, KIND_LABEL, ROADMAP_ISSUE, TAG_LABEL, allDesigns, issueHref } from "@/lib/m8/issue-designs";
import { FINISHED_BY_SECTION, finishedDesign } from "@/lib/m8/issue-screens/finished";

export const metadata = { title: "Issue designs — GeFi" };

// Design source: "GeFi — Claude Design issues" canvas · #1513 roadmap
export default function IssueDesignsPage() {
  const total = allDesigns().length;
  const finished = FINISHED_BY_SECTION.flat().length;
  return (
    <Shell active="" crumbs={["Northwind Analytics", "Design system", "Issue designs"]}>
      <div className="ph">
        <div>
          <div className="sec">#{ROADMAP_ISSUE} · design references</div>
          <h1 style={{ marginTop: "6px" }}>{total} issue screens, one shared system</h1>
          <p>
            Each screen is an issue&apos;s design prompt as a working reference: the primary decision, then the next step, empty,
            loading, denied, stale and recovery states, with keyboard, width and accessibility notes and the evidence the issue still
            needs. {finished} of {total} are working screens you can operate; the others show their first reference. Records are fictional. A screen here does not show that any action succeeded.
          </p>
        </div>
        <div className="acts"><Link className="btn" href="/design-system">Design system</Link></div>
      </div>

      <section aria-labelledby="h-issue-sections" className="col" style={{ gap: "14px" }}>
        <h2 id="h-issue-sections" className="h3s">Issues by section</h2>
        <div className="g3" data-testid="issue-sections">
          {ISSUE_SECTIONS.map((s, i) => (
            <section key={s.key} className="card" aria-labelledby={`h-sec-${s.key}`} data-section={s.key}>
              <div className="ch"><h3 id={`h-sec-${s.key}`}>{i + 1} · {s.name}</h3><span className="xs mu">{s.designs.length} issues</span></div>
              <ul className="col" style={{ gap: "6px", listStyle: "none", margin: 0, padding: 0 }}>
                {s.designs.map((d) => (
                  <li key={d.n} className="sm"><span className="mono mu">#{d.n}</span> <Link href={issueHref(d.n)}>{finishedDesign(d.n)?.title ?? d.title}</Link>{finishedDesign(d.n) && <> <span className="chip pri">Working screen</span></>}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </section>

      <div className="g3">
        <section className="card" aria-labelledby="h-issue-order">
          <div className="ch"><h3 id="h-issue-order">Suggested design order</h3></div>
          <p className="xs mu">A working order from #{ROADMAP_ISSUE}, not a change to GitHub priorities.</p>
          <ol className="col sm" style={{ gap: "6px", margin: "8px 0 0", paddingLeft: "18px" }}>
            {DESIGN_ORDER.map((o) => <li key={o.step}><b>{o.name}</b> <span className="mu">— {o.scope}</span></li>)}
          </ol>
        </section>
        <section className="card" aria-labelledby="h-issue-labels">
          <div className="ch"><h3 id="h-issue-labels">Status labels</h3></div>
          <ul className="col sm" style={{ gap: "8px", listStyle: "none", margin: 0, padding: 0 }}>
            <li><span className={`chip ${KIND_LABEL.recorded.tone}`}>{KIND_LABEL.recorded.label}</span> exists in a stored record</li>
            <li><span className={`chip ${KIND_LABEL.simulated.tone}`}>{KIND_LABEL.simulated.label}</span> computed in the demo, no effect outside it</li>
            <li><span className={`chip ${KIND_LABEL.proposed.tone}`}>{KIND_LABEL.proposed.label}</span> new design, not built</li>
            <li><span className={`chip ${KIND_LABEL.held.tone}`}>{KIND_LABEL.held.label}</span> not authorized in the pilot; never a working control</li>
            <li><span className={`chip ${TAG_LABEL.UNAVAILABLE.tone}`}>{TAG_LABEL.UNAVAILABLE.label}</span> not offered yet</li>
          </ul>
        </section>
        <section className="card" aria-labelledby="h-issue-pilot">
          <div className="ch"><h3 id="h-issue-pilot">Pilot restrictions stay in place</h3></div>
          <p className="sm mu">
            Synthetic pilot under #1250 and #57. No live trading, custody, automatic submissions or investment intermediation.
            Payments, billing, payouts, sending, publishing, granting access and releasing deployments appear only as held decisions.
            FZKML is one optional data-sharing method, never a requirement.
          </p>
        </section>
      </div>
    </Shell>
  );
}
