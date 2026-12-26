import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { GUIDES_PATH, MODEL_GUIDES, guideEntry, guideHref, guideSlug, versionOfSlug, type GuideSection } from "@/lib/site/model-guide-index";
import { GUIDE_TEXT, guideMap, guideSources, valueAt, type GuideField } from "@/lib/site/model-guides";
import { StudyLink } from "@/components/site/publication";
import { studiesFor } from "@/lib/site/publications";
import { publicPageMetadata } from "@/lib/site/public-metadata";

type Props = { params: Promise<{ version: string }> };
export const generateStaticParams = () => MODEL_GUIDES.map(({ versionId }) => ({ version: guideSlug(versionId) }));
const versionOf = async ({ params }: Props) => {
  return versionOfSlug((await params).version) ?? notFound();
};
export async function generateMetadata(props: Props): Promise<Metadata> {
  const version = await versionOf(props), entry = guideEntry(version);
  const page = publicPageMetadata(guideHref(version), { title: entry ? `${entry.name} guide (${version})` : `No guide for ${version}`,
    description: entry ? `What ${version} needs, calculates and refuses.` : "This model version has no guide." });
  return entry ? page : { ...page, robots: { index: false } };
}

const text = (value: unknown) => typeof value === "string" ? value : JSON.stringify(value);
/** 1/6 (16.67%) for an exact fraction. The percentage is only an aid to reading. */
function shown(value: unknown) {
  if (value && typeof value === "object" && "numerator" in value && "denominator" in value) {
    const { numerator, denominator, unit } = value as { numerator: string | null; denominator: string | null; unit?: string };
    if (numerator === null || denominator === null) return "unbounded";
    const ratio = Number(numerator) / Number(denominator);
    return `${numerator}/${denominator}${unit ? ` ${unit} (${ratio.toFixed(2)})` : ` (${(ratio * 100).toFixed(2)}%)`}`;
  }
  return text(value);
}

function Part({ id, title, children }: { id: GuideSection; title: string; children: ReactNode }) {
  return <section aria-labelledby={id} style={{ marginTop: 34 }}><h2 id={id} tabIndex={-1} className="h3" style={{ scrollMarginTop: 96 }}>{title}</h2>{children}</section>;
}
const Fields = ({ rows }: { rows: GuideField[] }) => (
  <dl style={{ marginTop: 12, display: "grid", gap: 14 }}>
    {rows.map((row) => <div key={row.path} style={{ overflowWrap: "anywhere" }}>
      <dt className="b">{row.label} <code className="xs mu">{row.path}</code></dt>
      <dd style={{ margin: 0 }}>{row.help} <span className="mu">Unit: {row.unit}.</span></dd></div>)}
  </dl>
);
const List = ({ items }: { items: readonly string[] }) => <ul style={{ marginTop: 12, paddingLeft: 22, display: "grid", gap: 8 }}>{items.map((item) => <li key={item}>{item}</li>)}</ul>;

export default async function ModelGuidePage(props: Props) {
  const version = await versionOf(props), entry = guideEntry(version), sources = guideSources(version), guide = GUIDE_TEXT[version];
  const row = guideMap().find((item) => item.versionId === version);
  const crumbs = <nav aria-label="Breadcrumb" className="sm"><Link href="/resources">Resources</Link> <span className="mu">/</span> <Link href={GUIDES_PATH}>Model guides</Link> <span className="mu">/</span> <span aria-current="page">{version}</span></nav>;
  if (!entry || !sources || !guide || row?.guide !== "current") return (
    <section className="sec" style={{ paddingTop: 40, paddingBottom: 64 }}><div className="wrap">
      {crumbs}
      <h1 className="h2" style={{ marginTop: 18 }}>{entry ? "This guide is withheld" : "There is no guide for this version"}</h1>
      <p style={{ marginTop: 12, maxWidth: 760, overflowWrap: "anywhere" }}>{entry ? <>The record of <code>{version}</code> changed after its guide was written, so its instructions may be wrong.</>
        : <>No guide was written for <code>{version}</code>. A guide for another version is not shown in its place, because inputs and units can differ.</>} Stored results are not affected.</p>
      <p style={{ marginTop: 16 }}><Link className="btn" href={GUIDES_PATH}>See which versions have a guide</Link></p>
    </div></section>
  );
  const studies = studiesFor(version);
  const { declaration, account, example, studyId } = sources;
  return (
    <article className="sec" style={{ paddingTop: 40, paddingBottom: 64 }} aria-labelledby="guide-title">
      <div className="wrap" style={{ maxWidth: 860 }}>
        {crumbs}
        <h1 id="guide-title" className="h2" style={{ marginTop: 18 }}>{entry.name}</h1>
        <p className="lead" style={{ marginTop: 12 }}>{guide.question}</p>
        <p className="sm mu" style={{ marginTop: 10, overflowWrap: "anywhere" }}>{entry.catalogueId} · <code>{version}</code> · guide revision {entry.revision}, {entry.revisedOn} · model owner: {account.owner}</p>
        <div className="prov inf" style={{ marginTop: 18 }}><span><strong>Draft.</strong> No named person has reviewed this guide. It describes this version only, and does not approve it for any decision or for real company data.</span></div>
        <nav aria-label="On this page" className="sm" style={{ marginTop: 18, display: "flex", flexWrap: "wrap", gap: "10px 18px" }}>
          {[["purpose", "When to use it"], ["inputs", "Inputs"], ["steps", "Calculation"], ["outputs", "Results"], ["refusals", "Refusals"], ["limits", "Limits"], ["example", "Example"], ["reproduce", "Reproduce"]].map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
        </nav>
        <Part id="purpose" title="When to use it"><p style={{ marginTop: 12 }}>{account.permittedUse.join(" ")}</p>
          <p className="b" style={{ marginTop: 14 }}>Not for</p><List items={[...guide.notFor, ...account.prohibitedUses]} /></Part>
        <Part id="inputs" title="Inputs"><p style={{ marginTop: 12 }}>Every input is required; a missing one is an error, never zero. The names in small type are those of the API and of exported records.</p><Fields rows={guide.inputs} /></Part>
        <Part id="steps" title="How it is calculated"><ol style={{ marginTop: 12, paddingLeft: 22, display: "grid", gap: 8 }}>{guide.steps.map((step) => <li key={step}>{step}</li>)}</ol>
          <p style={{ marginTop: 12 }}><strong>Dates.</strong> {guide.timeBasis}</p><p style={{ marginTop: 8 }}><strong>Rounding.</strong> {declaration.rounding}</p></Part>
        <Part id="outputs" title="What the results mean"><Fields rows={guide.outputs} /></Part>
        <Part id="refusals" title="When it refuses"><dl style={{ marginTop: 12, display: "grid", gap: 14 }}>{guide.refusals.map((item) => <div key={item.code} style={{ overflowWrap: "anywhere" }}><dt className="b"><code>{item.code}</code></dt><dd style={{ margin: 0 }}>{item.when} {item.fix}</dd></div>)}</dl></Part>
        <Part id="limits" title="Limits and uncertainty"><p style={{ marginTop: 12 }}>{guide.uncertainty}</p><List items={declaration.limitations} />
          <p style={{ marginTop: 12 }}><strong>Range covered.</strong> {declaration.horizon}</p><p style={{ marginTop: 8 }}><strong>Missing values.</strong> {declaration.missingValues}</p></Part>
        <Part id="example" title="Worked example"><p style={{ marginTop: 12, overflowWrap: "anywhere" }}>A synthetic case recorded in study <code>{studyId}</code>, case <code>{example.id}</code>. It is not your run. Amounts are in cents.</p>
          <dl style={{ marginTop: 12, display: "grid", gap: 8 }}>{guide.examplePaths.map((path) => <div key={path} style={{ overflowWrap: "anywhere" }}><dt style={{ display: "inline" }}><code>{path}</code></dt>{" "}<dd className="b" style={{ display: "inline", margin: 0 }}>{shown(valueAt(example.observed, path))}</dd></div>)}</dl>
          <details style={{ marginTop: 12 }}><summary style={{ minHeight: 44, cursor: "pointer" }}>Show the inputs</summary><pre className="xs" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(example.input, null, 2)}</pre></details></Part>
        <Part id="reproduce" title="Reproduce a run"><p style={{ marginTop: 12 }}>Once a reviewer has approved a run for a use, export its archive from the evidence review page. Then, from a copy of the repository:</p>
          <pre className="sm" style={{ marginTop: 10, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{"cd platform\npnpm install\npnpm evidence:verify export.tar\npnpm evidence:reproduce export.tar"}</pre>
          <p style={{ marginTop: 10 }}>The last command answers <code>identical</code>, <code>different</code> with the item that differs, or why it could not run. Identical means the same calculation, not a correct assumption.</p>
          {studies.length > 0 && <><p className="b" style={{ marginTop: 18 }}>Studies about this version</p><ul style={{ marginTop: 8, paddingLeft: 22 }}>{studies.map((study) => <li key={study.id}><StudyLink study={study} /></li>)}</ul></>}
          <p className="xs mu" style={{ marginTop: 10, overflowWrap: "anywhere" }}>This guide was written for the declaration with SHA-256 <code>{entry.declarationSha256}</code>.</p></Part>
      </div>
    </article>
  );
}
