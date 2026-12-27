import type { Metadata } from "next";
import Link from "next/link";
import { ModelGuideSearch } from "@/components/site/model-guide-search";
import { DrillNotice, StudyLink } from "@/components/site/publication";
import { guidePassages } from "@/lib/site/model-guides";
import { publicPageMetadata } from "@/lib/site/public-metadata";
import { STUDIES, publicationPassages, publishedRevision } from "@/lib/site/publications";

export const metadata: Metadata = publicPageMetadata("/publications", { title: "Research publications", description: "Published studies with their figures, limits, corrections and withdrawals." });

export default function PublicationsPage() {
  const listed = STUDIES.filter((study) => publishedRevision(study) !== null);
  return (
    <section className="sec" style={{ paddingTop: 40, paddingBottom: 64 }}>
      <div className="wrap" style={{ display: "grid", gap: 28, minWidth: 0 }}>
        <header>
          <DrillNotice />
          <nav aria-label="Breadcrumb" className="sm"><Link href="/resources">Resources</Link> <span className="mu">/</span> <span aria-current="page">Publications</span></nav>
          <h1 className="h2" style={{ marginTop: 18 }}>Research publications</h1>
          <p className="lead" style={{ marginTop: 12, maxWidth: 760 }}>Each study names its figures&rsquo; sources and its reviewer. A corrected or withdrawn study keeps its address and says so.</p>
        </header>
        <section aria-labelledby="studies"><h2 id="studies" className="h3">Studies</h2>
          {listed.length === 0 ? <p style={{ marginTop: 12 }}>No study is published yet. A study needs a named reviewer first.</p>
            : <ul style={{ marginTop: 12, paddingLeft: 20, display: "grid", gap: 10 }}>{listed.map((study) => <li key={study.id}><StudyLink study={study} /></li>)}</ul>}
        </section>
        <ModelGuideSearch passages={[...publicationPassages(), ...guidePassages()]} />
      </div>
    </section>
  );
}
