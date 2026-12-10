import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteIcon } from "@/components/site/icon";
import { AVAILABILITY_LABEL, findEntry } from "@/lib/site/inventory";
import { findUseCase, USE_CASES } from "@/lib/site/use-cases";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  // The existing runway route has its own dedicated interactive explanation.
  return USE_CASES.filter((c) => c.slug !== "forecast-cash-runway").map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const item = findUseCase((await params).slug);
  if (!item) return { title: "Use case not found" };
  return publicPageMetadata("/use-cases/" + item.slug, {
    title: item.title + " — GeFi use cases",
    description: item.summary,
  });
}

export default async function UseCaseDetailPage({ params }: Props) {
  const item = findUseCase((await params).slug);
  if (!item) notFound();
  const models = item.modelSlugs.map((slug) => findEntry(slug)).filter((e) => e !== undefined);
  const runnable = models.some((m) => m.availability === "run");
  const sample = models.some((m) => m.availability === "sample");

  return (
    <>
      <section className="sec" style={{ paddingTop: 42, paddingBottom: 48 }}>
        <div className="wrap split">
          <div className="a">
            <nav className="sm" aria-label="Breadcrumb">
              <Link href="/use-cases">Use cases</Link> <span className="mu">/</span> <span aria-current="page">{item.title}</span>
            </nav>
            <p className="eyebrow" style={{ marginTop: 24 }}>{item.category}</p>
            <h1 className="h1" style={{ fontSize: "clamp(36px, 6vw, 54px)", marginTop: 10 }}>{item.question}</h1>
            <p className="lead" style={{ marginTop: 16 }}>{item.summary}</p>
            <p className="sm mu" style={{ marginTop: 14 }}>For {item.audience.toLowerCase()}</p>
            <div className="row" style={{ marginTop: 22 }}>
              <span className={"st " + (runnable ? "run" : sample ? "sample" : "spec")}>
                <SiteIcon name={runnable ? "check" : sample ? "chart" : "doc"} size={14} />
                {runnable ? "Working example linked" : sample ? "Sample evaluation linked" : "Research models only"}
              </span>
              <Link className="btn p" href={"/explore/models/" + models[0].slug}>
                {runnable ? "See linked model" : "Read model status"} <SiteIcon name="arrow" size={14} />
              </Link>
            </div>
          </div>
          <aside className="b card dark" style={{ background: "#0B0E1A" }}>
            <h2 className="h3">Intended decision support</h2>
            <ul className="stack sm" style={{ paddingLeft: 20, marginTop: 16, gap: 12 }}>
              {item.outcomes.map((outcome) => <li key={outcome}>{outcome}</li>)}
            </ul>
            <p className="xs" style={{ color: "#A3AAC2", marginTop: 20 }}>Intended outputs, not a claim of delivered features or model accuracy.</p>
          </aside>
        </div>
      </section>
      <section className="sec alt" aria-labelledby="requirements">
        <div className="wrap g2">
          <div>
            <h2 id="requirements" className="h3">Inputs to prepare</h2>
            <ul className="stack" style={{ marginTop: 18, paddingLeft: 20 }}>
              {item.inputs.map((input) => <li key={input}>{input}</li>)}
            </ul>
          </div>
          <div>
            <h2 className="h3">How to examine the decision</h2>
            <ol className="stack" style={{ marginTop: 18, paddingLeft: 20 }}>
              {item.steps.map((step) => <li key={step}>{step}</li>)}
            </ol>
          </div>
        </div>
      </section>
      <section className="sec" aria-labelledby="models">
        <div className="wrap split">
          <div className="a">
            <h2 id="models" className="h3">Related GeFi models</h2>
            <p className="sm mu" style={{ marginTop: 8 }}>Status comes from the public model inventory. Only a model marked “Available to run” is runnable.</p>
            <div className="tw" role="region" tabIndex={0} aria-label="Related model status table, scrolls horizontally on small screens" style={{ marginTop: 18 }}>
              <table className="tbl">
                <thead><tr><th scope="col">Model</th><th scope="col">Actual availability</th><th scope="col">Output type</th></tr></thead>
                <tbody>{models.map((model) => (
                  <tr key={model.slug}>
                    <td><Link href={"/explore/models/" + model.slug}>{model.name}</Link></td>
                    <td><span className={"st " + model.availability}>{AVAILABILITY_LABEL[model.availability]}</span></td>
                    <td>{model.output}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </div>
          <aside className="b stack">
            <div className="card">
              <h2 className="b" style={{ fontSize: 17 }}>Important limitations</h2>
              <ul className="stack sm mu" style={{ marginTop: 14, paddingLeft: 20, gap: 10 }}>
                {item.limitations.map((limitation) => <li key={limitation}>{limitation}</li>)}
              </ul>
              <p className="sm" style={{ marginTop: 16 }}>Do not use an unvalidated research specification for a lending, investment, trading or regulatory decision.</p>
            </div>
            <div className="prov">
              <SiteIcon name="lock" size={16} />
              <span>This is a public information page, not a secure upload surface. Do not submit financial records here. <Link href="/privacy">Privacy overview</Link>.</span>
            </div>
            {item.sources && item.sources.length > 0 && (
              <div className="card">
                <h2 className="b" style={{ fontSize: 17 }}>Further reading</h2>
                <ul className="stack sm" style={{ marginTop: 12, paddingLeft: 20 }}>
                  {item.sources.map((source) => <li key={source.url}><a href={source.url} rel="noopener noreferrer" target="_blank">{source.label}</a></li>)}
                </ul>
              </div>
            )}
          </aside>
        </div>
      </section>
      <section className="sec alt">
        <div className="wrap row" style={{ justifyContent: "space-between" }}>
          <Link className="btn" href="/use-cases">All use cases</Link>
          <Link className="btn p" href="/contact?topic=model">Discuss this use case</Link>
        </div>
      </section>
    </>
  );
}
