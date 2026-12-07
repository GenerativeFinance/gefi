import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { SiteIcon } from "@/components/site/icon";
import { AVAILABILITY_LABEL, INVENTORY, JOBS, findEntry } from "@/lib/site/inventory";
import definitions from "@/lib/m8/catalogue-definitions.json" with { type: "json" };
import leads from "@/lib/site/model-leads.json" with { type: "json" };

/**
 * Generic page for every catalogue entry that has no hand-built page.
 * It only shows what the inventory knows: name, family, availability, the
 * one-line summary from the research write-up (_models/<slug>.md `lead`) and,
 * where written, the question it answers. No method detail, inputs, accuracy or
 * price is invented here; when a full specification is published it replaces this.
 */
type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return INVENTORY.filter((e) => e.slug !== "cash-flow-runway").map((e) => ({ slug: e.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const e = findEntry((await params).slug);
  if (!e) return { title: "Model not found" };
  return publicPageMetadata(`/explore/models/${e.slug}`, { title: `${e.name} — ${AVAILABILITY_LABEL[e.availability]}`, description: e.question ?? (leads as Record<string, string>)[e.sourceSlug] });
}

export default async function ModelEntryPage({ params }: Props) {
  const { slug } = await params;
  const e = findEntry(slug);
  if (!e) notFound();
  if (e.slug !== slug) permanentRedirect(`/explore/models/${e.slug}`);
  const def = definitions.find((d) => d.slug === e.sourceSlug);
  const lead = (leads as Record<string, string>)[e.sourceSlug];
  const job = JOBS.find((j) => j.id === e.job);
  const sample = e.availability === "sample";

  return (
    <>
      <section className="sec" style={{ paddingTop: 40, paddingBottom: 40 }}>
        <div className="wrap">
          <nav aria-label="Breadcrumb" className="sm">
            <Link href="/explore/models">Models</Link> <span className="mu">/</span>{" "}
            {job && <><Link href={`/explore/models?job=${job.id}`}>{job.label}</Link> <span className="mu">/</span>{" "}</>}
            <span aria-current="page">{e.name}</span>
          </nav>
          <h1 className="h1" style={{ fontSize: "clamp(36px, 6vw, 52px)", marginTop: 18 }}>{e.name}</h1>
          {e.question && <p className="lead" style={{ marginTop: 12, maxWidth: 680 }}>{e.question}</p>}
          <div className="row" style={{ gap: 8, marginTop: 18 }}>
            <span className={`st ${e.availability}`}><SiteIcon name={sample ? "chart" : "doc"} size={14} />{AVAILABILITY_LABEL[e.availability]}</span>
            <span className="st out">Not runnable</span>
            <span className="st out">{sample ? "Sample evaluation only" : "Not evaluated"}</span>
          </div>
          <div className="prov inf" style={{ marginTop: 20, maxWidth: 820 }}>
            <SiteIcon name="info" size={16} />
            <span>
              {sample ? (
                <><b>This model has a sample evaluation, not a working model.</b> The sample uses fictional data and shows how results would be reported. You can’t run it on your own numbers.</>
              ) : (
                <><b>This is a research specification, not a working model.</b> There is no sample result yet, so none is shown, and no accuracy figure is claimed.</>
              )}
            </span>
          </div>
        </div>
      </section>

      <section className="sec alt" aria-labelledby="what">
        <div className="wrap split">
          <div className="a stack" style={{ gap: 28 }}>
            <div>
              <h2 id="what" className="h3">What it is designed to do</h2>
              {lead ? (
                <p style={{ marginTop: 8 }}>{lead}</p>
              ) : (
                <p className="mu" style={{ marginTop: 8 }}>The summary for this specification hasn’t been written yet.</p>
              )}
              <p className="xs mu" style={{ marginTop: 8 }}>Summary from the research write-up. It describes intended behaviour, not something you can use today.</p>
            </div>
            {sample && (
              <div>
                <h2 className="h3">The sample</h2>
                <p style={{ marginTop: 8 }}>
                  The demo workspace shows a sample evaluation for this model on fictional data, with its checks and limits.{" "}
                  <Link href="/evaluation">Open the sample evaluation</Link>
                </p>
              </div>
            )}
          </div>
          <aside className="b stack">
            <div className="card">
              <h2 className="b" style={{ fontSize: 17 }}>What you can do now</h2>
              <div className="stack" style={{ gap: 10, marginTop: 12 }}>
                <Link className="btn p" href="/explore/models/cash-flow-runway#try">Try the runway model instead</Link>
                <Link className="btn" href="/contact?topic=model">Tell us you need this</Link>
                <button className="btn" type="button" disabled aria-describedby="run-why">Run · not available</button>
                <p id="run-why" className="xs mu">{e.sourceSlug === "vendor-risk-aiops" ? "Research-only numerical components exist, but no authorized, evaluated vendor-scoring service is available." : "Run is disabled because this model isn’t built yet."}</p>
              </div>
            </div>
            <div className="card">
              <h2 className="b" style={{ fontSize: 17 }}>Status</h2>
              <dl className="sm" style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", marginTop: 10 }}>
                <dt className="mu">Availability</dt><dd style={{ margin: 0 }}>{AVAILABILITY_LABEL[e.availability]}</dd>
                <dt className="mu">Output type</dt><dd style={{ margin: 0 }}>{e.output}</dd>
                <dt className="mu">Family</dt><dd style={{ margin: 0 }}>{e.family}</dd>
                {def?.wing && <><dt className="mu">Area</dt><dd style={{ margin: 0 }}>{def.wing}</dd></>}
                {def?.experimentId && <><dt className="mu">Reference</dt><dd className="mono" style={{ margin: 0 }}>{def.experimentId}</dd></>}
              </dl>
            </div>
            <div className="prov">
              <SiteIcon name="lock" size={16} />
              <span>Reading this page involves no data of yours. <Link href="/privacy">Privacy overview</Link></span>
            </div>
          </aside>
        </div>
      </section>

      {e.sourceSlug === "vendor-risk-aiops" && (
        <section className="sec" aria-labelledby="gf-m09-method">
          <div className="wrap stack" style={{ gap: 20 }}>
            <div>
              <p className="sm mu">GF-M09 · Research updated 7 December 2026</p>
              <h2 id="gf-m09-method" className="h3" style={{ marginTop: 8 }}>Evidence-first third-party risk</h2>
              <p style={{ marginTop: 12, maxWidth: 850 }}>
                The proposed model separates the risk of a vendor from the institution's reliance on it.
                An apparently healthy supplier can still be a critical single point of failure; multiple
                suppliers may share an unseen cloud or sub-processor dependency.
              </p>
            </div>
            <div className="row" style={{ alignItems: "stretch", flexWrap: "wrap", gap: 14 }}>
              <div className="card" style={{ flex: "1 1 230px" }}>
                <h3 className="b" style={{ fontSize: 17 }}>Evidence and freshness</h3>
                <p className="sm" style={{ marginTop: 8 }}>
                  Financial condition, incidents, cyber controls and contract terms require dated,
                  sourced evidence. Missing or expired assurance stays unknown, not low risk.
                </p>
              </div>
              <div className="card" style={{ flex: "1 1 230px" }}>
                <h3 className="b" style={{ fontSize: 17 }}>Exposure and dependencies</h3>
                <p className="sm" style={{ marginTop: 8 }}>
                  Spend concentration, important business services, fourth-party connections,
                  substitutability and modeled single-provider failures are separate dimensions.
                </p>
              </div>
              <div className="card" style={{ flex: "1 1 230px" }}>
                <h3 className="b" style={{ fontSize: 17 }}>Review and resilience</h3>
                <p className="sm" style={{ marginTop: 8 }}>
                  Versioned scores, traceable alerts, deterministic outage scenarios and
                  human-approved remediation or exit plans are the intended decisions.
                </p>
              </div>
            </div>
            <div className="prov inf" style={{ maxWidth: 900 }}>
              <SiteIcon name="info" size={16} />
              <span>
                No validated probability of vendor failure, alert-precision figure, live monitoring,
                legal-compliance determination or automated contract decision is available today.
                Existing Python components are research-only rule and graph references.
              </span>
            </div>
            <p className="sm">
              <Link href="https://github.com/GenerativeFinance/gefi/blob/main/platform/docs/financial/gf-m09-vendor-risk-aiops-research.md">
                Read the full research, mathematical methods, validation protocol and source bibliography
              </Link>
            </p>
            <p className="xs mu" style={{ maxWidth: 940 }}>
              Regulatory and technical references:{" "}
              <Link href="https://www.bis.org/publications/202512-guidelines-principles-sound-management-third-party-risk">BCBS third-party risk principles (2025)</Link>,{" "}
              <Link href="https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32022R2554">EU DORA</Link>,{" "}
              <Link href="https://www.federalreserve.gov/frrs/guidance/interagency-guidance-on-third-party-relationships.htm">US interagency guidance</Link>,{" "}
              <Link href="https://csrc.nist.gov/pubs/sp/800/161/r1/upd1/final">NIST supply-chain guidance</Link>.
              References are research context, not a claim that the model meets those requirements.
            </p>
          </div>
        </section>
      )}
    </>
  );
}
