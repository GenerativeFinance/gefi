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
import { FirstScreen } from "@/components/site/model-page/first-screen";
import styles from "@/components/site/model-page/model-page.module.css";
import { ModelParts } from "@/components/site/model-page/model-parts";
import { AVAILABILITY_LABEL, INVENTORY, JOBS, findEntry } from "@/lib/site/inventory";
import { SAMPLE_ANCHOR } from "@/lib/site/model-page-parts";
import { loadModelPage } from "@/lib/site/model-page-view";
import definitions from "@/lib/m8/catalogue-definitions.json" with { type: "json" };
import leads from "@/lib/site/model-leads.json" with { type: "json" };
import researchLinks from "@/lib/site/model-research-links.json" with { type: "json" };
import { FocusHeading } from "@/components/m8/focus-heading";
import { CREDIT_ORACLE_COPY, CREDIT_ORACLE_SAMPLE_ID, HISTORICAL_STUDY_LABEL, creditOracleKind, creditOracleSampleState, modelPageState, modelResultKind } from "@/lib/site/model-page";

/** A link that stands alone in its table cell. */
const TARGET = { display: "inline-flex", alignItems: "center", minHeight: 44 } as const;

/** Label on a recorded study kept for reading: not a result of this model. */
function HistoricalStudy() {
  return <span className="st out">{HISTORICAL_STUDY_LABEL}</span>;
}

/**
 * Page of every catalogue entry that has no hand-built page. The first screen and the parts below it are shared with the
 * workspace page of the same model (`lib/site/model-page-view.ts`). This file adds what only the public page has: the
 * way back to the catalogue, the hand-written research sections, the price and the contact link.
 * Evidence (the chip, the sentence beside it and the evidence list) comes only from the model evidence register through
 * the #1289 contract (#1280 PR 1); see lib/site/model-evidence.ts.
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
  const creditOracle = e.sourceSlug === "credit-oracle";
  const hasWaterfallResearch = e.slug === "waterfall-distribution";
  const workingCapital = e.slug === "working-capital-forecaster";
  const strategyConstruction = e.slug === "strategy-construction-engine";
  const commodityFlow = e.sourceSlug === "commodities-flow-nowcast";
  const evidence = modelEvidenceFor(e.sourceSlug);
  const page = await loadModelPage(e.sourceSlug, "public");
  const sample = modelPageState(e, lead) === "sample";
  const sampleState = creditOracle ? creditOracleSampleState() : null;
  const sampleDown = sampleState === "down";
  const availabilityText = sampleDown ? CREDIT_ORACLE_COPY.down.availability : AVAILABILITY_LABEL[e.availability];

  return (
    <>
      <section className="sec" style={{ paddingTop: 32, paddingBottom: 24 }}>
        <div className="wrap">
          <FirstScreen
            page={page}
            heading={<>
              <nav aria-label="Breadcrumb" className="sm">
                <Link href="/explore/models">Models</Link> <span className="mu">/</span>{" "}
                {job && <><Link href={`/explore/models?job=${job.id}`}>{job.label}</Link> <span className="mu">/</span>{" "}</>}
                <span aria-current="page">{e.name}</span>
              </nav>
              {/* On arrival focus is on the h1, except while the sample alert below takes focus. */}
              <FocusHeading level={1} className="h1" describedBy="kind" autoFocus={!sampleDown} style={{ fontSize: "clamp(34px, 5vw, 46px)", marginTop: 12 }}>{e.name}</FocusHeading>
              <div className="row" style={{ gap: 8, marginTop: 12 }}>
                <span id="kind" className="st out">{sampleState ? creditOracleKind(e, sampleState) : AVAILABILITY_LABEL[e.availability]}</span>
                <EvidenceChipLink chip={evidence.headline} axis="Evidence" />
              </div>
            </>}
            status={creditOracle && sampleState === "down" && (
              <section className="prov wa" role="alert" aria-labelledby="sample-down" style={{ display: "block" }}>
                <FocusHeading id="sample-down" className="b">{CREDIT_ORACLE_COPY.down.title}</FocusHeading>
                <p className="sm" style={{ marginTop: 4 }}>{CREDIT_ORACLE_COPY.down.body}</p>
              </section>
            )}
            evidence={
              <span>
                {creditOracle && sampleDown ? (
                  <><b>Credit Oracle has one sample evaluation, which can’t be loaded right now.</b> A public Credit Oracle runner is unavailable.</>
                ) : creditOracle ? (
                  <><b>You can inspect a synthetic credit evaluation.</b> A public Credit Oracle runner is unavailable.</>
                ) : sample ? (
                  <><b>This model has a sample evaluation, not a working model.</b> The sample uses fictional data and shows how results would be reported. You can’t run it on your own numbers.</>
                ) : commodityFlow ? (
                  <><b>Recorded studies and source reviews are available to inspect.</b> The port-week studies use fictional movements. A public nowcast is unavailable.</>
                ) : workingCapital ? (
                  <><b>This research specification covers a proposed forecast.</b> GeFi has tested its accounting and scheduling components on fictional data. The forecast is unavailable to run here.</>
                ) : strategyConstruction ? (
                  <><b>This is a research specification, not a validated investment strategy.</b> Synthetic arithmetic tests pass; the registered investment experiment has not been run.</>
                ) : (
                  <><b>This is a research specification, not a working model.</b></>
                )}
                <span data-evidence-sentence style={{ display: "block", marginTop: 4 }}>{evidence.sentence}</span>
              </span>
            }
            links={commodityFlow ? <Link href="#coverage">Read coverage and evidence</Link> : hasWaterfallResearch && <Link href="#research">Go to the research</Link>}
          />
        </div>
      </section>

      <section className="sec" style={{ paddingTop: 0 }}>
        <div className="wrap">
          <ModelParts
            page={page}
            run={<>
              <button className="btn" type="button" disabled aria-describedby="run-why">Run · not available</button>
              <p id="run-why" className="sm mu" style={{ marginTop: 6 }}>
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
            </>}
            now={<>
              {creditOracle && sampleState === "sample" && (
                <div className="prov inf" role="note" aria-labelledby="sample-title">
                  <SiteIcon name="chart" size={16} />
                  <span><b id="sample-title">{CREDIT_ORACLE_COPY.sample.title}.</b> {CREDIT_ORACLE_COPY.sample.body}</span>
                </div>
              )}
              {creditOracle && !sampleDown && (
                <div id={SAMPLE_ANCHOR} role="region" aria-label="What exists for Credit Oracle" tabIndex={-1}>
                  <table className={`${styles.table} ${styles.stack}`}>
                    <caption>What exists for Credit Oracle</caption>
                    <thead><tr><th scope="col">Section</th><th scope="col">Record</th><th scope="col">Result kind</th><th scope="col">Action</th></tr></thead>
                    <tbody>
                      <tr>
                        <th scope="row">Sample evaluation</th>
                        <td className="mono">{CREDIT_ORACLE_SAMPLE_ID} · MDL-0012 v0.5</td>
                        <td>{modelResultKind(e)}</td>
                        <td><Link href="/evaluation#sample-evaluation" style={TARGET}>Open the sample evaluation</Link></td>
                      </tr>
                      <tr>
                        <th scope="row">Method and synthetic study</th>
                        <td className="mono">{def?.experimentId ?? "—"}</td>
                        <td>{HISTORICAL_STUDY_LABEL}</td>
                        <td><Link href="/resources/methods/credit-oracle#study" style={TARGET}>Read the synthetic credit evaluation</Link></td>
                      </tr>
                      <tr>
                        <th scope="row">Run</th>
                        <td>—<span className="xs mu"> no public runner</span></td>
                        <td>No result</td>
                        <td><span className="mu">Not available</span></td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
              <p>
                <b>Price.</b> No confirmed model price.{creditOracle && <> <Link href="/pricing#usage">Read about model pricing</Link>.</>}
              </p>
              <p>{creditOracle ? "Reading the credit study requires no borrower inputs." : "Reading this page involves no data of yours."} <Link href="/privacy">Privacy overview</Link></p>
              <div className="row">
                {creditOracle ? <Link className="btn" href="/explore/models/cash-flow-runway#try">Run the separate runway calculator</Link>
                  : <Link className="btn" href="/contact?topic=model">Tell us you need this</Link>}
              </div>
            </>}
            summary={hasWaterfallResearch ? (
              <p>Allocate net equity proceeds across preferred and common shares, then show how recoveries change as preferences fill, caps bind and investors elect to convert.</p>
            ) : strategyConstruction ? (
              <p>Research-stage, deterministic construction of provisional portfolio positions from supplied signals, risk inputs and constraints. No live market data, public runner, complete-workload proof or order execution is established.</p>
            ) : undefined}
            method={<>
              {hasWaterfallResearch && <p><b>Company exit allocation research.</b> Read the method and a <Link href="#waterfall-example">worked example using fictional terms</Link>.</p>}
              {e.sourceSlug === "portfolio-optimiser" && (
                <p>
                  <Link href="/resources/methods/portfolio-optimiser">
                    Read the GF-M02 research, synthetic results and limitations
                  </Link>
                  {" "}— model formulation, evidence, literature and next validation gates.
                </p>
              )}
              {e.sourceSlug === "reversal-detector" && (
                <div className="prov inf">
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
                <p>
                  <Link href="/resources/methods/accretion-dilution">
                    Read the GF-M22 research method and worked example
                  </Link>
                  {" "}— formulas, funding and accounting assumptions, evidence and limitations.
                </p>
              )}
              {e.sourceSlug === "real-options-valuation" && (
                <p>
                  <Link href="/resources/methods/real-options-valuation">
                    Read the GF-M20 research method and numerical reference study
                  </Link>
                  {" "}— payoffs, CRR lattice, exercise policies, calibration, evidence and limitations.
                </p>
              )}
              {strategyConstruction && (
                <p>
                  <Link href="/resources/methods/strategy-construction-engine">
                    Read the GF-M75 research dossier
                  </Link>
                  {" "}— quantitative methods, producer scope, evidence, risks and validation roadmap.
                </p>
              )}
              {researchHref && (
                <p>
                  <a href={researchHref} target="_blank" rel="noopener noreferrer">Read the detailed research, methodology and validation plan</a>
                  <span className="sm mu" style={{ display: "block", marginTop: 6 }}>Evidence requirements and research citations, not a validated model result.</span>
                </p>
              )}
            </>}
            charts={<ModelEvidencePairs evidence={evidence} />}
            technical={<>
              <section className="card" aria-labelledby="status">
                <h2 id="status" className="b" style={{ fontSize: 17 }}>Status</h2>
                <dl className="sm" style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", marginTop: 10 }}>
                  <dt className="mu">Availability</dt><dd style={{ margin: 0 }}>{availabilityText}</dd>
                  <dt className="mu">Output type</dt><dd style={{ margin: 0 }}>{e.output}</dd>
                  <dt className="mu">Family</dt><dd style={{ margin: 0 }}>{e.family}</dd>
                  {def?.wing && <><dt className="mu">Area</dt><dd style={{ margin: 0 }}>{def.wing}</dd></>}
                  {def?.experimentId && <><dt className="mu">Reference</dt><dd className="mono" style={{ margin: 0 }}>{def.experimentId}</dd></>}
                </dl>
              </section>
              <ModelEvidenceSection evidence={evidence} />
            </>}
          >
            {workingCapital && <div className="card stack"><WorkingCapitalResearch /></div>}
            {sample && !creditOracle && (
              <div className="card">
                <h2 className="h3">The sample</h2>
                <p style={{ marginTop: 8 }}>
                  The demo workspace shows a sample evaluation for this model on fictional data, with its checks and limits.{" "}
                  <Link href="/evaluation">Open the sample evaluation</Link>
                </p>
              </div>
            )}
            {creditOracle && (
              <div className="card">
                <h2 className="h3">Research and validation evidence</h2>
                <p style={{ marginTop: 8 }}><HistoricalStudy /></p>
                <p style={{ marginTop: 8 }}>
                  In the synthetic 12-month default study, defaults on later originations exceeded
                  predicted probabilities. The registered outcome was inconclusive. Performance on
                  real small-business loans remains unknown.
                </p>
              </div>
            )}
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
                    <Link href="https://github.com/GenerativeFinance/gefi/blob/main/platform/docs/financial/gf-m09-vendor-risk-aiops-research.md" style={TARGET}>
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
          </ModelParts>
        </div>
      </section>
    </>
  );
}
