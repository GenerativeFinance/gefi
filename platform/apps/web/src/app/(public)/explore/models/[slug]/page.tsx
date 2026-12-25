import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { SiteIcon } from "@/components/site/icon";
import { WaterfallResearch } from "@/components/site/waterfall-research";
import { WorkingCapitalResearch } from "@/components/site/working-capital-research";
import { CommodityFlowCoverage } from "@/components/site/commodity-flow-coverage";
import { EvidenceChipLink, ModelEvidencePairs, ModelEvidenceSection } from "@/components/site/model-evidence";
import { modelEvidenceFor } from "@/lib/site/model-evidence";
import { AVAILABILITY_LABEL, INVENTORY, JOBS, findEntry } from "@/lib/site/inventory";
import definitions from "@/lib/m8/catalogue-definitions.json" with { type: "json" };
import leads from "@/lib/site/model-leads.json" with { type: "json" };
import researchLinks from "@/lib/site/model-research-links.json" with { type: "json" };
import { FocusHeading } from "@/components/m8/focus-heading";
import { CREDIT_ORACLE_COPY, CREDIT_ORACLE_SAMPLE_ID, HISTORICAL_STUDY_LABEL, creditOracleKind, creditOracleSampleState, modelPageState, modelResultKind } from "@/lib/site/model-page";

/** Label on a recorded study kept for reading: not a result of this model. */
function HistoricalStudy() {
  return <span className="st out">{HISTORICAL_STUDY_LABEL}</span>;
}

/**
 * Generic page for every catalogue entry that has no hand-built page.
 * It only shows what the inventory knows: name, family, availability, the
 * one-line summary from the research write-up (_models/<slug>.md `lead`) and,
 * where written, the question it answers or a published research section.
 * Evidence (the third chip, the info panel's evidence sentence and the evidence list) comes only from the
 * model evidence register through the #1289 contract (#1280 PR 1); see lib/site/model-evidence.ts.
 */
type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return INVENTORY.filter((e) => e.slug !== "cash-flow-runway").map((e) => ({ slug: e.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const e = findEntry((await params).slug);
  if (!e) return { title: "Model not found" };
  return publicPageMetadata(`/explore/models/${e.slug}`, { title: `${e.name} — ${AVAILABILITY_LABEL[e.availability]}`, description: e.slug === "waterfall-distribution" ? "Research on company exit proceeds, liquidation preferences, conversion thresholds and participation caps, with a worked payout example." : e.question ?? (leads as Record<string, string>)[e.sourceSlug] });
}

export default async function ModelEntryPage({ params }: Props) {
  const { slug } = await params;
  const e = findEntry(slug);
  if (!e) notFound();
  if (e.slug !== slug) permanentRedirect(`/explore/models/${e.slug}`);
  const def = definitions.find((d) => d.slug === e.sourceSlug);
  const lead = (leads as Record<string, string>)[e.sourceSlug];
  const researchHref = (researchLinks as Record<string, string>)[e.sourceSlug];
  const job = JOBS.find((j) => j.id === e.job);
  const sample = e.availability === "sample";
  const creditOracle = e.sourceSlug === "credit-oracle";
  const hasWaterfallResearch = e.slug === "waterfall-distribution";
  const workingCapital = e.slug === "working-capital-forecaster";
  const strategyConstruction = e.slug === "strategy-construction-engine";
  const commodityFlow = e.sourceSlug === "commodities-flow-nowcast";
  const evidence = modelEvidenceFor(e.sourceSlug);
  const pageState = modelPageState(e, lead);
  const sampleState = creditOracle ? creditOracleSampleState() : null;
  const sampleDown = sampleState === "down";
  const availabilityText = sampleDown ? CREDIT_ORACLE_COPY.down.availability : AVAILABILITY_LABEL[e.availability];

  return (
    <>
      <section className="sec" style={{ paddingTop: 40, paddingBottom: 40 }}>
        <div className="wrap">
          <nav aria-label="Breadcrumb" className="sm">
            <Link href="/explore/models">Models</Link> <span className="mu">/</span>{" "}
            {job && <><Link href={`/explore/models?job=${job.id}`}>{job.label}</Link> <span className="mu">/</span>{" "}</>}
            <span aria-current="page">{e.name}</span>
          </nav>
          {/* On arrival focus is on the h1, except while the sample alert below takes focus. */}
          <FocusHeading level={1} className="h1" describedBy="kind" autoFocus={!sampleDown} style={{ fontSize: "clamp(36px, 6vw, 52px)", marginTop: 18 }}>{e.name}</FocusHeading>
          {hasWaterfallResearch ? (
            <p className="lead" style={{ marginTop: 12, maxWidth: 680 }}>How much does each holder receive when a company is sold?</p>
          ) : strategyConstruction ? (
            <p className="lead" style={{ marginTop: 12, maxWidth: 680 }}>Research-stage, deterministic construction of provisional portfolio positions from supplied signals, risk inputs and constraints.</p>
          ) : e.question && <p className="lead" style={{ marginTop: 12, maxWidth: 680 }}>{e.question}</p>}
          <div className="row" style={{ gap: 8, marginTop: 18 }}>
            <span id="kind" className="st out">{sampleState ? creditOracleKind(e, sampleState) : modelResultKind(e)}</span>
            <span className={`st ${e.availability}`}><SiteIcon name={sample ? "chart" : "doc"} size={14} />{availabilityText}</span>
            <span className="st out">Not runnable</span>
            <EvidenceChipLink chip={evidence.headline} axis="Evidence" />
          </div>
          <ModelEvidencePairs evidence={evidence} />
          <div className="prov inf" style={{ marginTop: 20, maxWidth: 820 }}>
            <SiteIcon name="info" size={16} />
            <span>
              {creditOracle && sampleDown ? (
                <><b>Credit Oracle has one sample evaluation, which can’t be loaded right now.</b> A public Credit Oracle runner is unavailable.</>
              ) : creditOracle ? (
                <><b>You can inspect a synthetic credit evaluation.</b> A public Credit Oracle runner is unavailable.</>
              ) : sample ? (
                <><b>This model has a sample evaluation, not a working model.</b> The sample uses fictional data and shows how results would be reported. You can’t run it on your own numbers.</>
              ) : hasWaterfallResearch ? (
                <><b>Company exit allocation research.</b> Read the method and a worked example using fictional terms. <Link href="#research">Go to the research</Link></>
              ) : commodityFlow ? (
                <><b>Recorded studies and source reviews are available to inspect.</b> The port-week studies use fictional movements. A public nowcast is unavailable. <Link href="#coverage">Read the coverage explanation</Link></>
              ) : workingCapital ? (
                <><b>This research specification covers a proposed forecast.</b> GeFi has tested its accounting and scheduling components on fictional data. The forecast is unavailable to run here.</>
              ) : strategyConstruction ? (
                <><b>This is a research specification, not a validated investment strategy.</b> Synthetic arithmetic tests pass; the registered investment experiment has not been run. No live market data, public runner, complete-workload proof or order execution is established.</>
              ) : (
                <><b>This is a research specification, not a working model.</b></>
              )}
              <span data-evidence-sentence style={{ display: "block", marginTop: 4 }}>{evidence.sentence}</span>
            </span>
          </div>
          {creditOracle && sampleState === "sample" && (
            <div className="prov inf" role="note" aria-labelledby="sample-title" style={{ marginTop: 12, maxWidth: 820 }}>
              <SiteIcon name="chart" size={16} />
              <span><b id="sample-title">{CREDIT_ORACLE_COPY.sample.title}.</b> {CREDIT_ORACLE_COPY.sample.body}</span>
            </div>
          )}
          {creditOracle && sampleState === "down" && (
            <section className="prov wa" role="alert" aria-labelledby="sample-down" style={{ marginTop: 12, maxWidth: 820, display: "block" }}>
              <FocusHeading id="sample-down" className="b">{CREDIT_ORACLE_COPY.down.title}</FocusHeading>
              <p className="sm" style={{ marginTop: 4 }}>{CREDIT_ORACLE_COPY.down.body}</p>
              <Link className="btn p sm" href="/explore/models/cash-flow-runway#try" style={{ marginTop: 10 }}>Try the runway model instead</Link>
            </section>
          )}
          {creditOracle && !sampleDown && (
            <div className="tw" role="region" aria-label="What exists for Credit Oracle" tabIndex={0} style={{ marginTop: 16, maxWidth: 820 }}>
              <table className="tbl">
                <caption>What exists for Credit Oracle</caption>
                <thead><tr><th scope="col">Section</th><th scope="col">Record</th><th scope="col">Result kind</th><th scope="col">Action</th></tr></thead>
                <tbody>
                  <tr>
                    <th scope="row">Sample evaluation</th>
                    <td className="mono" style={{ overflowWrap: "anywhere" }}>{CREDIT_ORACLE_SAMPLE_ID} · MDL-0012 v0.5</td>
                    <td>{modelResultKind(e)}</td>
                    <td><Link href="/evaluation#sample-evaluation">Open the sample evaluation</Link></td>
                  </tr>
                  <tr>
                    <th scope="row">Method and synthetic study</th>
                    <td className="mono">{def?.experimentId ?? "—"}</td>
                    <td>{HISTORICAL_STUDY_LABEL}</td>
                    <td><span className="mu">Linked under “What you can do now”</span></td>
                  </tr>
                  <tr>
                    <th scope="row">Run</th>
                    <td>—<span className="xs mu"> no public runner</span></td>
                    <td>None</td>
                    <td><span className="mu">Not available</span></td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          {!creditOracle && (
            <div className="row" style={{ marginTop: 16 }}>
              {commodityFlow ? (
                <Link className="btn p" href="#coverage">Read coverage and evidence</Link>
              ) : hasWaterfallResearch ? (
                <Link className="btn p" href="#waterfall-example">See the worked example</Link>
              ) : strategyConstruction ? (
                <Link className="btn p" href="/resources/methods/strategy-construction-engine">Read the research dossier</Link>
              ) : pageState === "nosummary" ? (
                <Link className="btn p" href="/explore/models">Back to all models</Link>
              ) : (
                <Link className="btn p" href="/explore/models/cash-flow-runway#try">Try the runway model instead</Link>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="sec alt" aria-labelledby="what">
        <div className="wrap split">
          <div className="a stack" style={{ gap: 28 }}>
            <div>
              <h2 id="what" className="h3">What it is designed to do</h2>
              {hasWaterfallResearch ? (
                <p style={{ marginTop: 8 }}>Allocate net equity proceeds across preferred and common shares, then show how recoveries change as preferences fill, caps bind and investors elect to convert.</p>
              ) : lead ? (
                <p style={{ marginTop: 8 }}>{lead}</p>
              ) : (
                <p className="mu" style={{ marginTop: 8 }}>The summary for this specification hasn’t been written yet.</p>
              )}
              {!hasWaterfallResearch && lead && <p className="xs mu" style={{ marginTop: 8 }}>Summary from the research write-up. It describes intended behaviour, not something you can use today.</p>}
              {e.sourceSlug === "portfolio-optimiser" && (
                <div className="sm" style={{ marginTop: 14 }}>
                  <Link href="/resources/methods/portfolio-optimiser">
                    Read the GF-M02 research, synthetic results and limitations
                  </Link>
                  {" "}— model formulation, evidence, literature and next validation gates.
                </div>
              )}
              {e.sourceSlug === "reversal-detector" && (
                <div className="prov inf" style={{ marginTop: 16 }}>
                  <SiteIcon name="info" size={16} />
                  <span>
                    <HistoricalStudy />{" "}
                    <b>The current GF-M54 prototype does not generate reversal predictions.</b> It evaluates
                    caller-supplied signals on synthetic or caller-provided data. Its seven numerical
                    reference tests passed, but the full predictive experiment has not run and no
                    real-market accuracy or trading performance is established.{" "}
                    <Link href="/resources/methods/reversal-detector">Read the quantitative research and validation method</Link>.
                  </span>
                </div>
              )}
              {e.sourceSlug === "accretion-dilution" && (
                <p className="sm" style={{ marginTop: 14 }}>
                  <Link href="/resources/methods/accretion-dilution">
                    Read the GF-M22 research method and worked example
                  </Link>
                  {" "}— formulas, funding and accounting assumptions, evidence and limitations.
                </p>
              )}
              {e.sourceSlug === "real-options-valuation" && (
                <p className="sm" style={{ marginTop: 14 }}>
                  <Link href="/resources/methods/real-options-valuation">
                    Read the GF-M20 research method and numerical reference study
                  </Link>
                  {" "}— payoffs, CRR lattice, exercise policies, calibration, evidence and limitations.
                </p>
              )}
              {strategyConstruction && (
                <div className="sm" style={{ marginTop: 14 }}>
                  <Link href="/resources/methods/strategy-construction-engine">
                    Read the GF-M75 research dossier
                  </Link>
                  {" "}— quantitative methods, producer scope, evidence, risks and validation roadmap.
                </div>
              )}
              {researchHref && (
                <p style={{ marginTop: 16 }}>
                  <a href={researchHref} target="_blank" rel="noopener noreferrer">Read the detailed research, methodology and validation plan</a>
                  <span className="xs mu" style={{ display: "block", marginTop: 6 }}>Evidence requirements and research citations, not a validated model result.</span>
                </p>
              )}
            </div>
            {workingCapital && <WorkingCapitalResearch />}
            {sample && !creditOracle && (
              <div>
                <h2 className="h3">The sample</h2>
                <p style={{ marginTop: 8 }}>
                  The demo workspace shows a sample evaluation for this model on fictional data, with its checks and limits.{" "}
                  <Link href="/evaluation">Open the sample evaluation</Link>
                </p>
              </div>
            )}
            {creditOracle && (
              <div>
                <h2 className="h3">Research and validation evidence</h2>
                <p style={{ marginTop: 8 }}><HistoricalStudy /></p>
                <p style={{ marginTop: 8 }}>
                  In the synthetic 12-month default study, defaults on later originations exceeded
                  predicted probabilities. The registered outcome was inconclusive. Performance on
                  real small-business loans remains unknown.
                </p>
              </div>
            )}
          </div>
          <aside className="b stack">
            <div className="card">
              <h2 className="b" style={{ fontSize: 17 }}>What you can do now</h2>
              <div className="stack" style={{ gap: 10, marginTop: 12 }}>
                {creditOracle ? (
                  <>
                    <Link className="btn p" href="/resources/methods/credit-oracle#study">Read the synthetic credit evaluation</Link>
                    <Link className="btn" href="/explore/models/cash-flow-runway#try">Run the separate runway calculator</Link>
                  </>
                ) : (
                  <>
                    {pageState === "nosummary" && <Link className="btn" href="/explore/models/cash-flow-runway#try">Try the runway model instead</Link>}
                    <Link className="btn" href="/contact?topic=model">Tell us you need this</Link>
                  </>
                )}
                <button className="btn" type="button" disabled aria-describedby="run-why">Run · not available</button>
                <p id="run-why" className="xs mu">
                  {creditOracle
                    ? "Credit Oracle cannot score borrower data here."
                    : hasWaterfallResearch
                    ? "The reference engine is available in the repository. This page has no public runner."
                    : commodityFlow
                      ? "Public nowcasts are unavailable. Provider-approved discharge inputs and authorized run binding remain required."
                    : e.sourceSlug === "vendor-risk-aiops"
                      ? "Research-only numerical components exist, but no authorized, evaluated vendor-scoring service is available."
                    : workingCapital
                      ? "Public runs are unavailable for this research specification."
                      : "Run is unavailable on this public page. It describes the model and creates no run. Recorded evidence does not change that."}
                </p>
              </div>
            </div>
            <div className="card">
              <h2 className="b" style={{ fontSize: 17 }}>Status</h2>
              <dl className="sm" style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", marginTop: 10 }}>
                <dt className="mu">Availability</dt><dd style={{ margin: 0 }}>{availabilityText}</dd>
                <dt className="mu">Pricing</dt>
                <dd style={{ margin: 0 }}>No confirmed model price.{creditOracle && <> <Link href="/pricing#usage">Read about model pricing</Link>.</>}</dd>
                <dt className="mu">Output type</dt><dd style={{ margin: 0 }}>{e.output}</dd>
                <dt className="mu">Family</dt><dd style={{ margin: 0 }}>{e.family}</dd>
                {def?.wing && <><dt className="mu">Area</dt><dd style={{ margin: 0 }}>{def.wing}</dd></>}
                {def?.experimentId && <><dt className="mu">Reference</dt><dd className="mono" style={{ margin: 0 }}>{def.experimentId}</dd></>}
              </dl>
            </div>
            <div className="prov">
              <SiteIcon name="lock" size={16} />
              <span>{creditOracle ? "Reading the credit study requires no borrower inputs." : "Reading this page involves no data of yours."} <Link href="/privacy">Privacy overview</Link></span>
            </div>
          </aside>
        </div>
      </section>
      <ModelEvidenceSection evidence={evidence} />
      {hasWaterfallResearch && <WaterfallResearch />}
      {commodityFlow && <CommodityFlowCoverage />}
      {e.sourceSlug === "vendor-risk-aiops" && (
        <section className="sec" aria-labelledby="gf-m09-method">
          <div className="wrap stack" style={{ gap: 20 }}>
            <div>
              <p className="sm mu">GF-M09 · Research updated 7 December 2026</p>
              <h2 id="gf-m09-method" className="h3" style={{ marginTop: 8 }}>Evidence-first third-party risk</h2>
              <p style={{ marginTop: 12, maxWidth: 850 }}>
                The proposed model separates the risk of a vendor from the institution’s reliance on it.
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
