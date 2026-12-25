import type { Metadata } from "next";
import Link from "next/link";
import { ModelGuideSearch } from "@/components/site/model-guide-search";
import { guideHref } from "@/lib/site/model-guide-index";
import { guideMap, guidePassages } from "@/lib/site/model-guides";
import { publicPageMetadata } from "@/lib/site/public-metadata";

export const metadata: Metadata = publicPageMetadata("/resources/model-guides", {
  title: "Model guides by version",
  description: "What each model version needs, calculates and refuses, with a worked synthetic case.",
});

const STATE = { current: "Draft guide", withheld: "Withheld: the version changed", none: "No guide yet" } as const;

export default function ModelGuidesPage() {
  const rows = guideMap(), run = rows.filter((row) => row.actions === "run");
  return (
    <section className="sec" style={{ paddingTop: 40, paddingBottom: 64 }}>
      <div className="wrap" style={{ display: "grid", gap: 28, minWidth: 0 }}>
        <header>
          <nav aria-label="Breadcrumb" className="sm"><Link href="/resources">Resources</Link> <span className="mu">/</span> <span aria-current="page">Model guides</span></nav>
          <h1 className="h2" style={{ marginTop: 18 }}>Model guides by version</h1>
          <p className="lead" style={{ marginTop: 12, maxWidth: 760 }}>A guide describes one version of one model. A stored result links to the guide for the version that made it.</p>
        </header>
        <ModelGuideSearch passages={guidePassages()} />
        <section aria-labelledby="runnable">
          <h2 id="runnable" className="h3">Versions a project can run</h2>
          <p className="sm mu" style={{ marginTop: 8 }}>A project owner activates a version first. No version here is approved for real company data.</p>
          <ul style={{ marginTop: 14, display: "grid", gap: 14, listStyle: "none", padding: 0 }}>
            {run.map((row) => <li key={row.versionId} className="card" style={{ padding: 18, overflowWrap: "anywhere" }}>
              <p className="b">{row.guide === "none" ? row.name : <Link href={guideHref(row.versionId!)}>{row.name}</Link>}</p>
              <p className="sm">{row.catalogueId} · <code>{row.versionId}</code> · {STATE[row.guide]}{row.revision && `, revision ${row.revision}, ${row.revisedOn}`}</p>
              <p className="sm mu">Owner: {row.owner ?? "not assigned"} · {row.pageShowsAnother ? "No public evidence page: the catalogue shows MDL-0007 in its place" : <Link href={`/explore/models/${row.page}`}>Evidence for {row.name}</Link>}</p>
            </li>)}
          </ul>
        </section>
        <section aria-labelledby="specified">
          <h2 id="specified" className="h3">Models with no version to run</h2>
          <p className="sm mu" style={{ marginTop: 8 }}>These are research specifications. You can read them, not run them, so they have no guide.</p>
          <details style={{ marginTop: 12 }}>
            <summary style={{ minHeight: 44, cursor: "pointer" }}>Show all {rows.length - run.length}</summary>
            <ul style={{ paddingLeft: 20, display: "grid", gap: 6 }}>
              {rows.filter((row) => row.actions === "read").map((row) => <li key={row.catalogueId}>{row.catalogueId} · <Link href={`/explore/models/${row.page}`}>{row.name}</Link></li>)}
            </ul>
          </details>
        </section>
        <p className="sm">The fictional Atlas example in the demo workspace uses a different model, MDL-0007 v1.3. It is not GF-M38 and its figures are not comparable. <Link href="/resources/methods/runway-calculation">Read the MDL-0007 method</Link></p>
      </div>
    </section>
  );
}
