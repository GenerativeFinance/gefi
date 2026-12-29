import Link from "next/link";
import { guideHref } from "@/lib/site/model-guide-index";
import { figureText, withFigures } from "@/lib/site/publication-figures";
import { DRILL, STANDING_TEXT, eventOf, publicationHref, publishedRevision, standing, withdrawal, type Study } from "@/lib/site/publications";

export const DrillNotice = () => DRILL && <p role="note" className="prov warn" style={{ marginBottom: 18 }}><strong>Drill.</strong>&nbsp;Every study here is invented, to rehearse corrections and withdrawals.</p>;

/** A link to a study that carries its status today, so a citation cannot hide a correction or a withdrawal. */
export function StudyLink({ study }: { study: Study }) {
  const newest = publishedRevision(study)!, gone = withdrawal(study), row = study.revisions[newest - 1]!;
  return <><Link href={publicationHref(study.id)}>{row.title}</Link>{gone ? <strong> · Withdrawn {gone.on}</strong> : newest > 1 ? <strong> · Corrected {eventOf(study, newest)!.on}</strong> : ` · Published ${eventOf(study, newest)!.on}`}</>;
}

const EVIDENCE = { synthetic_calculation: "Calculation on synthetic cases", synthetic_experiment: "Experiment on synthetic data" } as const;
const REVIEW = { none: "Not reviewed", internal: "Reviewed inside GeFi", independent: "Reviewed by someone independent of GeFi" } as const;

export function PublicationArticle({ study, revision }: { study: Study; revision: number }) {
  const row = study.revisions[revision - 1]!, status = standing(study, revision), newest = publishedRevision(study), gone = withdrawal(study), first = eventOf(study, 1);
  const none = <span className="mu">Not yet stated</span>;
  const facts: [string, React.ReactNode][] = [
    ["Status", STANDING_TEXT[status]], ["Edition", `Revision ${revision} of ${study.revisions.length}`], ["Data up to", row.dataCutoff], ["First published", first?.on ?? none],
    ["Reviewed", row.reviewedOn ?? none], ["Corrected", study.events.filter((event) => event.kind === "corrected").map((event) => event.on).join(", ") || "Never"],
    ["Author", row.author], ["Reviewer", row.reviewer ?? none], ["Review", REVIEW[row.reviewType]], ["Evidence", EVIDENCE[row.evidenceType]],
    ["Conflicts", row.conflicts ?? none], ["Funding", row.funding ?? none], ["Rights", row.rights ?? none],
  ];
  return (
    <article className="sec" style={{ paddingTop: 40, paddingBottom: 64 }} aria-labelledby="study-title" data-standing={status}>
      <div className="wrap" style={{ maxWidth: 860, minWidth: 0 }}>
        <DrillNotice />
        <nav aria-label="Breadcrumb" className="sm"><Link href="/resources">Resources</Link> <span className="mu">/</span> <Link href="/publications">Publications</Link> <span className="mu">/</span> <span aria-current="page">Revision {revision}</span></nav>
        <h1 id="study-title" className="h2" style={{ marginTop: 18 }}>{row.title}</h1>
        {status === "draft" && <p role="note" className="prov inf" style={{ marginTop: 18 }}>Draft, not published. Nobody has reviewed it. Do not cite it.</p>}
        {status === "withdrawn" && <div role="note" className="prov warn" style={{ marginTop: 18 }}><p><strong>Withdrawn on {gone!.on}.</strong> {gone!.reason} Do not rely on this study. The text is kept so that old citations can be checked.</p></div>}
        {status === "corrected" && <div role="note" className="prov warn" style={{ marginTop: 18 }}><p><strong>This edition was replaced on {eventOf(study, revision + 1)!.on}.</strong> <Link href={publicationHref(study.id, newest!)}>Read the corrected edition</Link></p></div>}
        <p className="lead" style={{ marginTop: 16 }}>{row.question}</p>
        <p style={{ marginTop: 14 }}><strong>{row.summary}</strong></p>
        {row.findings.map((text) => <p key={text} style={{ marginTop: 12 }}>{withFigures(row, text)}</p>)}
        <h2 className="h3" style={{ marginTop: 34 }}>Limits</h2>
        <ul style={{ marginTop: 12, paddingLeft: 22, display: "grid", gap: 8 }}>{row.limits.map((text) => <li key={text}>{text}</li>)}</ul>
        <h2 className="h3" style={{ marginTop: 34 }}>Where each figure comes from</h2>
        <dl style={{ marginTop: 12, display: "grid", gap: 12 }}>{row.figures.map((figure) => <div key={figure.id} style={{ overflowWrap: "anywhere" }}>
          <dt>{figure.label}: <strong>{figureText(row, figure.id)}</strong></dt><dd className="xs mu" style={{ margin: 0 }}><code>{figure.case}</code> · <code>{figure.path}</code></dd></div>)}</dl>
        <p className="sm" style={{ marginTop: 14 }}>To recompute them from a copy of the repository:</p>
        <pre className="sm" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>python3 platform/evaluation/publication_figures.py</pre>
        <p className="xs mu" style={{ marginTop: 8, overflowWrap: "anywhere" }}>Source <code>platform/{row.source.file}</code>, SHA-256 <code>{row.source.sha256}</code>. Code revision <code>{row.codeRevision}</code>. <Link href={guideHref(row.model.versionId)}>{row.model.catalogueId}, {row.model.versionId}</Link></p>
        <h2 className="h3" style={{ marginTop: 34 }}>Method</h2>
        <dl style={{ marginTop: 12, display: "grid", gap: 10 }}>
          {([["Sample", row.method.sample], ["Compared with", row.method.comparator], ["Left out", row.method.exclusions], ["Costs", row.method.costs], ["Uncertainty", row.method.uncertainty], ["Tolerance", row.method.tolerance], ["Inputs made", row.inputVintage],
            ["Open materials", row.materials.public.join(" ") || "None"], ["Restricted materials", row.materials.restricted.join(" ") || "None"], ["Missing materials", row.materials.unavailable.join(" ") || "None"]] as const)
            .map(([name, value]) => <div key={name}><dt className="b">{name}</dt><dd style={{ margin: 0 }}>{value}</dd></div>)}</dl>
        <h2 className="h3" style={{ marginTop: 34 }}>Editorial record</h2>
        <dl style={{ marginTop: 12, display: "grid", gap: 6 }}>{facts.map(([name, value]) => <div key={name}><dt className="b" style={{ display: "inline" }}>{name}:</dt> <dd style={{ display: "inline", margin: 0 }}>{value}</dd></div>)}</dl>
        {study.events.length > 0 && <><h3 className="b" style={{ marginTop: 20 }}>History</h3><ol style={{ marginTop: 8, paddingLeft: 22, display: "grid", gap: 8 }}>
          {study.events.map((event) => <li key={`${event.kind}-${event.on}`}>{event.on}: {event.kind === "withdrawn" ? `Withdrawn. ${event.reason}` : <><Link href={publicationHref(study.id, event.revision)}>Revision {event.revision}</Link> {event.kind === "published" ? "published." : `corrected${event.material ? ", material" : ""}. ${event.reason}`}</>}</li>)}</ol></>}
      </div>
    </article>
  );
}
