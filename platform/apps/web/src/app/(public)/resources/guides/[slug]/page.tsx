import { publicPageMetadata } from "@/lib/site/public-metadata";
import { RESOURCE_GUIDES, findResourceGuide } from "@/lib/site/resource-guides";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return RESOURCE_GUIDES.map((guide) => ({ slug: guide.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const guide = findResourceGuide((await params).slug);
  if (!guide) return { title: "Resource not found" };
  return publicPageMetadata(`/resources/guides/${guide.slug}`, {
    title: guide.title,
    description: guide.description,
  });
}

export default async function ResourceGuidePage({ params }: Props) {
  const { slug } = await params;
  const guide = findResourceGuide(slug);
  if (!guide) notFound();

  return (
    <article className="sec" style={{ paddingTop: 48, paddingBottom: 64 }} aria-labelledby="resource-title">
      <div className="wrap split" style={{ gap: 48 }}>
        <div className="a read" style={{ minWidth: 0 }}>
          <nav aria-label="Breadcrumb" className="sm">
            <Link href="/resources">Resources</Link> <span className="mu">/</span>{" "}
            <span aria-current="page">{guide.kind}</span>
          </nav>
          <h1 id="resource-title" className="h2" style={{ marginTop: 16 }}>{guide.title}</h1>
          <p className="sm mu" style={{ marginTop: 10 }}>
            {guide.kind} · {guide.minutes} min read · Updated 7 Dec 2026
          </p>
          <p className="lead" style={{ marginTop: 22 }}>{guide.description}</p>
          <div className="prov inf" style={{ marginTop: 22 }}>
            <span><strong>Applies to:</strong> {guide.appliesTo}. Educational material only; it does not certify performance or change model availability.</span>
          </div>

          {guide.sections.map((section, index) => (
            <section key={section.heading} aria-labelledby={`part-${index + 1}`} style={{ marginTop: 34 }}>
              <h2 id={`part-${index + 1}`} className="h3">{index + 1}. {section.heading}</h2>
              {section.paragraphs?.map((paragraph) => (
                <p key={paragraph} style={{ marginTop: 12 }}>{paragraph}</p>
              ))}
              {section.bullets && (
                <ul style={{ marginTop: 12, paddingLeft: 22, display: "grid", gap: 9 }}>
                  {section.bullets.map((item) => <li key={item}>{item}</li>)}
                </ul>
              )}
              {section.example && (
                <figure className="card" style={{ marginTop: 18, padding: 20 }}>
                  <figcaption className="b sm">Worked illustration — not an observed GeFi run</figcaption>
                  <pre className="sm" style={{ marginTop: 10, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{section.example}</pre>
                </figure>
              )}
            </section>
          ))}
          <section aria-labelledby="resource-sources" style={{ marginTop: 38 }}>
            <h2 id="resource-sources" className="h3">Sources and further reading</h2>
            <p className="sm mu" style={{ marginTop: 8 }}>
              External methods references. Their inclusion is not a claim of certification or endorsement.
            </p>
            <ul style={{ marginTop: 12, paddingLeft: 22, display: "grid", gap: 10 }}>
              {guide.sources.map((source) => (
                <li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer">{source.name}</a></li>
              ))}
            </ul>
          </section>
          <p className="sm mu" style={{ marginTop: 32 }}>
            Illustrations are fictional or explicitly hypothetical. Financial results depend on assumptions, available evidence and the decision context. Nothing here is investment advice.
          </p>
        </div>
        <aside className="b" style={{ flexBasis: 290, maxWidth: 330 }}>
          <nav className="card" style={{ padding: 20 }} aria-label="Guide sections">
            <p className="b sm">On this page</p>
            <ol className="sm" style={{ marginTop: 12, paddingLeft: 20, display: "grid", gap: 9 }}>
              {guide.sections.map((section, index) => (
                <li key={section.heading}><a href={`#part-${index + 1}`}>{section.heading}</a></li>
              ))}
              <li><a href="#resource-sources">Sources and further reading</a></li>
            </ol>
          </nav>
          <div className="card" style={{ padding: 20, marginTop: 16 }}>
            <p className="b sm">Who this is for</p>
            <p className="sm mu" style={{ marginTop: 8 }}>{guide.audience}</p>
            <p className="b sm" style={{ marginTop: 18 }}>Related reading</p>
            <div style={{ marginTop: 9, display: "grid", gap: 12 }}>
              {guide.related.map((item) => <Link className="sm" href={item.href} key={item.href}>{item.label}</Link>)}
              <Link className="sm" href="/resources">Explore all resources</Link>
            </div>
          </div>
        </aside>
      </div>
    </article>
  );
}
