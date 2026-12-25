import Link from "next/link";
import { notFound } from "next/navigation";
import { FinishedScreen } from "@/components/m8/issue-screens/finished-screen";
import { IssueDesignView } from "@/components/m8/issue-design-view";
import { Shell } from "@/components/m8/shell";
import { allDesigns, designFor, issueHref, parseIssueParam } from "@/lib/m8/issue-designs";
import { finishedDesign, type FinishedDesign } from "@/lib/m8/issue-screens/finished";

type Props = { params: Promise<{ issue: string }> };

export function generateStaticParams() {
  return allDesigns().map((d) => ({ issue: String(d.n) }));
}

function lookup(issue: string) {
  const n = parseIssueParam(issue);
  return n === null ? null : designFor(n);
}

export async function generateMetadata({ params }: Props) {
  const found = lookup((await params).issue);
  const finished = found && finishedDesign(found.design.n);
  return { title: found ? `#${found.design.n} ${finished?.title ?? found.design.title} — GeFi` : "Issue design not found — GeFi" };
}

function Notes({ title, items, ordered = false }: { title: string; items: string[]; ordered?: boolean }) {
  const List = ordered ? "ol" : "ul";
  return (
    <section className="card" aria-label={title}>
      <div className="ch"><h3>{title}</h3></div>
      <List className="col sm" style={{ gap: "6px", margin: 0, paddingLeft: "18px" }}>
        {items.map((t, i) => <li key={i}>{t}</li>)}
      </List>
    </section>
  );
}

// The finished screen fills the page and its design notes follow it.
function FinishedBody({ finished }: { finished: FinishedDesign }) {
  return (
    <>
      <FinishedScreen issue={finished.n} />
      <section className="g3" aria-label="Design notes" data-testid="issue-notes">
        {finished.notes.map((note) => {
          const List = note.ordered ? "ol" : "ul";
          return (
            <section key={note.title} className="card" aria-label={note.title}>
              <div className="ch"><h2 className="h3s">{note.title}</h2></div>
              {note.paragraphs.map((p, i) => <p key={i} className={i ? "xs mu" : "sm"} style={i ? { marginTop: "6px" } : undefined}>{p}</p>)}
              {note.items.length > 0 && (
                <List className="col sm" style={{ gap: "6px", margin: 0, paddingLeft: "18px" }}>
                  {note.items.map((t, i) => <li key={i}>{t}</li>)}
                </List>
              )}
            </section>
          );
        })}
      </section>
    </>
  );
}

// Design source: "GeFi — Claude Design issues" canvas · one artboard per issue (#1513)
export default async function IssueDesignPage({ params }: Props) {
  const found = lookup((await params).issue);
  if (!found) notFound();
  const { design, section, sectionIndex, previous, next } = found;
  const r = design.responsive;
  const finished = finishedDesign(design.n);
  return (
    <Shell active="" crumbs={["Northwind Analytics", "Design system", "Issue designs", `#${design.n}`]}>
      <div className="ph">
        <div>
          <div className="sec">Issue #{design.n} · {sectionIndex + 1} · {section.name}</div>
          <h1 style={{ marginTop: "6px" }}>{finished?.title ?? design.title}</h1>
          <p>
            {finished ? finished.line : <>
              {design.route} · {design.mode === "workspace" ? "workspace" : "public page"} · design reference with fictional records.
              Nothing here sends, publishes, trades, funds, grants access or releases.
            </>}
          </p>
        </div>
        <div className="acts">
          <Link className="btn" href="/issue-designs">All issue designs</Link>
        </div>
      </div>

      {finished ? <FinishedBody finished={finished} /> : (
      <div className="split">
        <div className="wide">
          <IssueDesignView design={design} />
        </div>
        <aside className="col" style={{ gap: "12px", flex: "1 1 300px", minWidth: 0 }} aria-label="Design notes">
          <section className="card" aria-label="Decision this screen answers">
            <div className="ch"><h3>Decision this screen answers</h3></div>
            <p className="sm">{design.question}</p>
            <p className="xs mu" style={{ marginTop: "6px" }}>For: {design.user}</p>
          </section>
          <Notes title="Keyboard walkthrough" items={design.keyboard} ordered />
          <Notes title="1024 · 390 · 320 · 200% zoom" items={[`1024 — ${r.w1024}`, `390 — ${r.w390}`, `320 — ${r.w320}`, `200% zoom — ${r.zoom200}`]} />
          <Notes title="Accessibility" items={design.a11y} />
          <Notes title="Held or unavailable here" items={design.held.length ? design.held.map((h) => `${h.name}: ${h.reason}`) : ["None on this screen."]} />
          <section className="card" aria-label="Start condition and dependencies">
            <div className="ch"><h3>Start condition and dependencies</h3></div>
            <p className="sm">{design.start}</p>
            <ul className="col sm" style={{ gap: "4px", margin: "8px 0 0", paddingLeft: "18px" }}>{design.deps.map((d, i) => <li key={i}>{d}</li>)}</ul>
          </section>
          <Notes title="Pilot restrictions kept" items={design.pilot} />
          <Notes title="Evidence to return (a design cannot show success)" items={design.evidence} />
        </aside>
      </div>
      )}

      <nav aria-label="Other issue designs" className="row" style={{ justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
        {previous ? <Link className="btn wrap" href={issueHref(previous.n)}>Previous: #{previous.n} {finishedDesign(previous.n)?.title ?? previous.title}</Link> : <span />}
        {next ? <Link className="btn wrap" href={issueHref(next.n)}>Next: #{next.n} {finishedDesign(next.n)?.title ?? next.title}</Link> : <span />}
      </nav>
    </Shell>
  );
}
