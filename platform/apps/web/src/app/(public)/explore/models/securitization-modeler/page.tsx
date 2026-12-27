import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";
import { ModelEvidencePairs } from "@/components/site/model-evidence";
import { ModelParts } from "@/components/site/model-page/model-parts";
import { PhoneFold } from "@/components/site/model-page/phone-fold";
import { loadModelPage } from "@/lib/site/model-page-view";

export const metadata: Metadata = publicPageMetadata("/explore/models/securitization-modeler", {
  title: "Securitization Modeler — research specification",
  description:
    "Research specification for deterministic securitization waterfalls: pool paths, tranche priority, OC/IC and cumulative-loss triggers, WAL, stress testing, model evidence and regulatory context.",
});

const implemented = [
  {
    title: "Two pool input modes",
    text: "An explicit dated collection schedule, or a deterministic constant-rate projection. Pool assumptions are supplied by the caller; they are not statistically fitted.",
  },
  {
    title: "Versioned waterfalls",
    text: "Sequential principal allocation, plus pro-rata principal that permanently switches to sequential after the first failed trigger. Both modes use actual/365 fixed accrual.",
  },
  {
    title: "Three trigger families",
    text: "Overcollateralisation (OC), interest coverage (IC) and cumulative net loss. The output records each test, its numerator and denominator, its state and the trigger responsible for diversion.",
  },
  {
    title: "Tranche-level outcomes",
    text: "Interest and principal paid, arrears, write-downs, reimbursements, principal shortfall, cash multiple and weighted average life (WAL). Realised yield is optional and price-dependent.",
  },
  {
    title: "Declared deterministic stress",
    text: "Caller-defined default multipliers, prepayment multipliers and recovery-rate shocks on a constant-rate pool projection. The stress runner does not estimate correlations.",
  },
  {
    title: "Exact cash accounting",
    text: "Money is represented in minor units, with half-even rounding for accruals and rate-applied amounts. Every period must satisfy the waterfall cash-conservation identity.",
  },
];

const gaps = [
  "No fitted, calibrated or empirically validated pool default / prepayment model; the projection uses caller-supplied deterministic assumptions.",
  "No estimated dependence or correlation model, Monte Carlo simulation, macroeconomic scenario engine or probability-of-loss forecast.",
  "No delinquency roll-rate or cure-state engine, excess-spread trigger, reserve-floor trigger or general event-of-default trigger.",
  "No swap cash flows, interest-rate or FX hedge valuation, clean-up calls, revolving-pool replenishment or asset substitution mechanics.",
  "No asset-class-specific RMBS, CMBS, auto ABS, credit-card or CLO collateral behaviour beyond the explicit schedules and generic rate projection described above.",
  "No automated transaction-document interpretation, legal enforceability opinion, ratings assessment, SEC filing or EU / UK regulatory submission.",
  "No complete-workload proof for the model's broader permitted-use claims; proof-required requests are blocked rather than silently downgraded.",
];

const sources = [
  {
    region: "Basel",
    title: "Basel Framework — CRE 40, Securitisation",
    url: "https://www.bis.org/committees/bcbs/basel-framework/standard/cre/40/inforce/2023-01-01/published/2020-11-26",
    note: "CRE 40.83–40.86 cover payment priorities, trigger observability, early amortisation, sequential repayment and liability cash-flow information.",
  },
  {
    region: "European Union",
    title: "Regulation (EU) 2017/2402",
    url: "https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:32017R2402",
    note: "Article 6 risk retention, Article 7 transparency and Articles 18–22 for the STS framework. The 5% retention rule has detailed conditions and exceptions.",
  },
  {
    region: "European Union",
    title: "ESMA — Securitisation disclosure requirements and templates",
    url: "https://www.esma.europa.eu/esmas-activities/markets-and-infrastructure/securitisation",
    note: "Technical standards and templates cover multiple collateral types, investor reports and significant-event information. Template versions need active governance.",
  },
  {
    region: "United Kingdom",
    title: "FCA Handbook — SECN 4.2",
    url: "https://handbook.fca.org.uk/handbook/secn4/secn4s2",
    note: "Investor due diligence includes underlying exposures and structural features such as payment priorities, triggers, credit and liquidity enhancement and transaction-specific default definitions.",
  },
  {
    region: "United Kingdom",
    title: "FCA PS26/25 — reforming the UK securitisation framework",
    url: "https://www.fca.org.uk/publications/policy-statements/ps26-25-rules-reforming-uk-securitisation-framework",
    note: "Published 25 November 2026. The FCA expects due-diligence changes from 1 January 2027 and most revised rules / templates from 25 May 2027, subject to the required legislative steps.",
  },
  {
    region: "United Kingdom",
    title: "The Securitisation Regulations 2024",
    url: "https://www.legislation.gov.uk/uksi/2024/102/contents",
    note: "The statutory framework underpinning the UK regime, with the main commencement date of 1 November 2024.",
  },
  {
    region: "United States",
    title: "17 CFR Part 229 — Regulation AB",
    url: "https://www.govinfo.gov/content/pkg/CFR-2025-title17-vol3/pdf/CFR-2025-title17-vol3-part229.pdf",
    note: "The ABS disclosure framework includes pool assets, transaction structure, credit enhancement, distribution and pool-performance information, and Schedule AL asset-level information for covered assets.",
  },
  {
    region: "United States",
    title: "SEC Corporation Finance Interpretations — Asset-Backed Securities",
    url: "https://www.sec.gov/rules-regulations/staff-guidance/corporation-finance-interpretations-cfis/asset-backed-securities",
    note: "SEC staff interpretations, updated 23 March 2026.",
  },
  {
    region: "United States",
    title: "SEC 2025 RMBS disclosure concept release",
    url: "https://www.sec.gov/rules-regulations/2025/09/s7-2025-04",
    note: "A concept release for comment, not a final rule. Keep proposed changes distinct from requirements currently in force.",
  },
  {
    region: "Model governance",
    title: "Federal Reserve — Supervisory Guidance on Model Risk Management",
    url: "https://www.federalreserve.gov/frrs/guidance/supervisory-guidance-on-model-risk-management.htm",
    note: "The 2026 interagency guidance addresses model development, validation, outcomes analysis, ongoing monitoring, governance and third-party models.",
  },
];

export default async function SecuritizationModelerPage() {
  const page = await loadModelPage("securitization-modeler", "public");
  return (
    <>
      <section className="sec" style={{ paddingTop: 40, paddingBottom: 36 }}>
        <div className="wrap">
          <nav aria-label="Breadcrumb" className="sm">
            <Link href="/explore/models">Models</Link> <span className="mu">/</span>{" "}
            <span aria-current="page">Securitization Modeler</span>
          </nav>
          <div className="split" style={{ marginTop: 18, gap: 32 }}>
            <div className="a">
              <p className="eyebrow">Structured Finance · GF-M50</p>
              <h1 className="h1" style={{ fontSize: "clamp(36px, 6vw, 52px)", marginTop: 8 }}>
                Securitization Modeler
              </h1>
              <p className="lead" style={{ marginTop: 12, maxWidth: 720 }}>
                How do collateral collections, credit losses and transaction triggers change the cash paid to each note class — and when does the waterfall switch priorities?
              </p>
              <div className="row" style={{ gap: 8, marginTop: 18 }}>
                <span className="st spec"><SiteIcon name="doc" size={14} />Research specification</span>
                <span className="st out">Not publicly runnable</span>
                <span className="st out">Not empirically calibrated</span>
              </div>
              <a className="btn" href="#catalogue-record" style={{ marginTop: 18 }}>Evidence, charts and limits</a>
            </div>
            <div className="b card" style={{ padding: 20 }}>
              <p className="b">Availability, stated plainly</p>
              <p className="sm mu" style={{ marginTop: 8 }}>
                A deterministic numerical producer and a synthetic stress study exist in the repository. The public catalogue nevertheless classifies GF-M50 as a research specification: there is no public run action, no validated empirical credit model and no complete-workload proof.
              </p>
              <Link className="btn sm" href="/explore/models">Back to model catalogue</Link>
            </div>
          </div>
        </div>
      </section>

      <section className="sec alt" aria-labelledby="catalogue-record">
        <div className="wrap stack" style={{ gap: 20 }}>
          <div>
            <h2 id="catalogue-record" className="h2" tabIndex={-1}>What is on record for GF-M50</h2>
            <p style={{ marginTop: 8, maxWidth: "80ch" }}>
              <b>{page.answer.label}.</b> {page.answer.sentence} {page.answer.tests} {page.answer.stored}{" "}
              <Link href={page.other.href}>{page.other.label}</Link>
            </p>
            {page.answer.passed && <p className="sm mu" style={{ marginTop: 8, maxWidth: "80ch" }}>{page.answer.passed}</p>}
          </div>
          <ModelParts page={page} charts={<ModelEvidencePairs evidence={page.evidence} />}>
            <PhoneFold label="Show the research text: scope, waterfall, tests, limitations and regulation">
              <section className="sec alt" aria-labelledby="overview">
                <div className="wrap split">
                  <div className="a">
                    <h2 id="overview" className="h3">What the model is designed to answer</h2>
                    <p style={{ marginTop: 10 }}>
                      A securitisation is a linked collateral-and-liability system. The pool generates interest, scheduled principal, prepayments, defaults and recoveries. Transaction documents determine how those collections pay expenses, note interest, principal, reserves and residual interests. Triggers can change that priority during the life of the deal.
                    </p>
                    <p style={{ marginTop: 10 }}>
                      The model&apos;s core purpose is to make that sequence explicit and reconcile every unit of cash. It should help a structurer or investor identify which tranche absorbs a loss, which test caused a diversion, how much principal remains outstanding and how the projected repayment path changes under a declared stress.
                    </p>
                    <p className="sm mu" style={{ marginTop: 12 }}>
                      This is a cash-flow and structural-risk model specification, not a credit-rating model, a legal interpretation engine or a regulatory-capital calculator.
                    </p>
                  </div>
                  <aside className="b card" aria-label="Model identity">
                    <h2 className="b" style={{ fontSize: 17 }}>Model identity</h2>
                    <dl className="sm" style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "7px 14px", marginTop: 12 }}>
                      <dt className="mu">Catalogue ID</dt><dd className="mono" style={{ margin: 0 }}>GF-M50</dd>
                      <dt className="mu">Producer version</dt><dd className="mono" style={{ margin: 0 }}>securitization-1.1.0</dd>
                      <dt className="mu">Stress declaration</dt><dd className="mono" style={{ margin: 0 }}>GF-M50-SC</dd>
                      <dt className="mu">Day count</dt><dd style={{ margin: 0 }}>Actual / 365 Fixed</dd>
                      <dt className="mu">Currency</dt><dd style={{ margin: 0 }}>One declared currency per run</dd>
                      <dt className="mu">Availability</dt><dd style={{ margin: 0 }}>Research specification</dd>
                    </dl>
                  </aside>
                </div>
              </section>

              <section className="sec" aria-labelledby="capabilities">
                <div className="wrap">
                  <h2 id="capabilities" className="h3">Implemented numerical scope</h2>
                  <p className="mu" style={{ marginTop: 8, maxWidth: 760 }}>
                    These are capabilities present in the versioned producer, not a claim that the public website currently exposes them as a usable product.
                  </p>
                  <div className="g3" style={{ marginTop: 18 }}>
                    {implemented.map((item) => (
                      <article className="card" key={item.title} style={{ padding: 20 }}>
                        <h3 className="b" style={{ fontSize: 16 }}>{item.title}</h3>
                        <p className="sm mu" style={{ marginTop: 8 }}>{item.text}</p>
                      </article>
                    ))}
                  </div>
                </div>
              </section>

              <section className="sec alt" aria-labelledby="pool">
                <div className="wrap">
                  <h2 id="pool" className="h3">Pool inputs and calculation conventions</h2>
                  <div className="split" style={{ marginTop: 16, gap: 24 }}>
                    <div className="a card" style={{ padding: 22 }}>
                      <h3 className="b">1. Explicit dated schedule</h3>
                      <p className="sm mu" style={{ marginTop: 8 }}>
                        The caller supplies dated interest, scheduled principal, prepayment, default and recovery amounts. Dates must advance by 1–366 days. Scheduled principal, prepayment and defaults cannot exceed the opening pool balance. Interest on a zero pool is rejected.
                      </p>
                      <p className="sm mu" style={{ marginTop: 8 }}>
                        Recoveries must refer to an earlier default period. Cumulative recoveries cannot exceed that period&apos;s default amount. Recoveries arriving after the projection horizon are not booked as current-period cash.
                      </p>
                    </div>
                    <div className="b card" style={{ padding: 22 }}>
                      <h3 className="b">2. Constant-rate projection</h3>
                      <p className="sm mu" style={{ marginTop: 8 }}>
                        A deterministic schedule is generated from the opening balance, period count and period length, annual coupon, scheduled-amortisation rate, per-period prepayment and default rates, recovery rate and recovery lag.
                      </p>
                      <p className="sm mu" style={{ marginTop: 8 }}>
                        The rates are caller assumptions, not outputs from a fitted borrower model. The stress runner accepts this projection mode and applies explicit default and prepayment multipliers plus a recovery-rate shock.
                      </p>
                    </div>
                  </div>
                  <div className="card" style={{ marginTop: 16, padding: 22 }}>
                    <h3 className="b">Precision, units and limits</h3>
                    <div className="tw" tabIndex={0} role="region" aria-label="Calculation limits, scrolls sideways on small screens" style={{ marginTop: 12 }}>
                      <table className="tbl">
                        <thead><tr><th scope="col">Item</th><th scope="col">Current producer convention</th></tr></thead>
                        <tbody>
                          <tr><th scope="row">Money</th><td>Integer minor-unit strings; one currency per deal</td></tr>
                          <tr><th scope="row">Rates</th><td>Parts per million (PPM)</td></tr>
                          <tr><th scope="row">Accrual</th><td>Actual / 365 Fixed</td></tr>
                          <tr><th scope="row">Rounding</th><td>Half-even; largest-remainder allocation for pro-rata principal</td></tr>
                          <tr><th scope="row">Projection horizon</th><td>Up to 480 periods</td></tr>
                          <tr><th scope="row">Tranches / triggers</th><td>Up to 12 tranches and 24 triggers</td></tr>
                          <tr><th scope="row">Stress scenarios</th><td>Up to 50 caller-declared scenarios</td></tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </section>

              <section className="sec" aria-labelledby="waterfall">
                <div className="wrap split">
                  <div className="a">
                    <h2 id="waterfall" className="h3">Waterfall and trigger mechanics</h2>
                    <p style={{ marginTop: 10 }}>
                      The current implementation pays senior servicing and trustee fees first, carrying unpaid fees forward. It then pays tranche interest in priority order. A reserve can fund fee or interest shortfalls. If a trigger fails, unpaid junior interest remains in arrears and remaining interest funds are diverted to principal; otherwise excess interest replenishes the reserve to its target.
                    </p>
                    <p style={{ marginTop: 10 }}>
                      Principal is then allocated under the selected version. Sequential mode pays the most senior outstanding class first. Pro-rata mode distributes principal by outstanding tranche balances using largest-remainder rounding; the first failed test permanently locks the remainder of the deal into sequential amortisation.
                    </p>
                    <p style={{ marginTop: 10 }}>
                      After scheduled payments, available cash pays interest arrears, reimburses previously written-down principal in priority order and then flows to residual. If note balances exceed the ending collateral balance, the model writes down notes from junior to senior.
                    </p>
                  </div>
                  <div className="b stack">
                    <div className="card" style={{ padding: 20 }}>
                      <h3 className="b">OC and IC tests</h3>
                      <p className="sm mu" style={{ marginTop: 8 }}>
                        OC compares ending pool balance with the opening balance of the tested tranche plus all senior tranches. IC compares interest remaining after fees with interest due on that same senior set. A ratio equal to its threshold passes.
                      </p>
                    </div>
                    <div className="card" style={{ padding: 20 }}>
                      <h3 className="b">Cumulative net-loss test</h3>
                      <p className="sm mu" style={{ marginTop: 8 }}>
                        Cumulative defaults less cumulative recoveries, divided by original pool balance. This trigger fails only when the ratio is above its threshold; equality passes.
                      </p>
                    </div>
                    <div className="card" style={{ padding: 20 }}>
                      <h3 className="b">Diversion transparency</h3>
                      <p className="sm mu" style={{ marginTop: 8 }}>
                        Each payment date records the test state, ratio inputs, the most senior failed trigger, the amount diverted to principal and the reserve movements. Cash conservation is checked on every date.
                      </p>
                    </div>
                  </div>
                </div>
              </section>

              <section className="sec alt" aria-labelledby="outputs">
                <div className="wrap">
                  <h2 id="outputs" className="h3">Tranche outputs — what each number means</h2>
                  <div className="g3" style={{ marginTop: 16 }}>
                    <div className="card" style={{ padding: 20 }}>
                      <h3 className="b">WAL</h3>
                      <p className="sm mu" style={{ marginTop: 8 }}>Principal-weighted average time to repayment, in years, including principal later reimbursed after a write-down. It is null if no principal is paid or reimbursed.</p>
                    </div>
                    <div className="card" style={{ padding: 20 }}>
                      <h3 className="b">Cash multiple</h3>
                      <p className="sm mu" style={{ marginTop: 8 }}>Interest paid plus principal paid and reimbursed, divided by opening tranche principal. It is a cash multiple, not an annualised return.</p>
                    </div>
                    <div className="card" style={{ padding: 20 }}>
                      <h3 className="b">Realised yield</h3>
                      <p className="sm mu" style={{ marginTop: 8 }}>Optional dated IRR from a supplied settlement date and purchase price. It remains unavailable while principal or interest claims remain outstanding at the horizon. Promised coupon is not realised yield.</p>
                    </div>
                  </div>
                  <p className="sm mu" style={{ marginTop: 14 }}>
                    Period outputs also include collateral balances and collections, fees due and paid, fee arrears, trigger tests, reserve draw / deposit / release, tranche interest and principal, interest arrears, write-downs, reimbursements, residual cash and a zero conservation residual.
                  </p>
                </div>
              </section>

              <section className="sec" aria-labelledby="evidence">
                <div className="wrap split">
                  <div className="a">
                    <h2 id="evidence" className="h3">What has been tested — and what that proves</h2>
                    <p style={{ marginTop: 10 }}>
                      The repository contains hand-reconciled deal fixtures, an independent reference implementation, boundary tests, malformed-input rejection tests and seeded invariant tests. The v1.1 work adds pro-rata allocation, permanent sequential lock after a trigger, cumulative net-loss boundary tests and optional investor-price IRR checks.
                    </p>
                    <p style={{ marginTop: 10 }}>
                      The registered synthetic stress study reports 240 generated deals, 480 base / severe scenario cases, 31,178 payment dates and 1,763,236 compared values. It recorded zero reference mismatches, zero cash-conservation violations, zero priority-check violations and all 10 canaries detected. Its declared stress-study criteria passed.
                    </p>
                    <p style={{ marginTop: 10 }}>
                      That is evidence of numerical consistency over the declared synthetic workload. It is not evidence of predictive accuracy, calibration to real portfolios, legal correctness of a deal waterfall or performance on arbitrary production transaction data. The declaration still marks complete-workload proof as unsupported, and the public inventory therefore remains at research-specification status.
                    </p>
                  </div>
                  <aside className="b card" aria-label="Synthetic stress study" style={{ padding: 20 }}>
                    <p className="eyebrow">Synthetic stress study</p>
                    <div className="g2" style={{ marginTop: 12 }}>
                      <div><p className="mono" style={{ fontSize: 24 }}>240</p><p className="xs mu">generated deals</p></div>
                      <div><p className="mono" style={{ fontSize: 24 }}>480</p><p className="xs mu">scenario cases</p></div>
                      <div><p className="mono" style={{ fontSize: 24 }}>31,178</p><p className="xs mu">payment dates</p></div>
                      <div><p className="mono" style={{ fontSize: 24 }}>0</p><p className="xs mu">reference mismatches</p></div>
                    </div>
                    <div className="prov" style={{ marginTop: 14 }}>
                      <SiteIcon name="info" size={16} />
                      <span>Study criteria passed; complete-workload proof remains unsupported. Synthetic data only.</span>
                    </div>
                  </aside>
                </div>
              </section>

              <section className="sec alt" aria-labelledby="limitations">
                <div className="wrap">
                  <h2 id="limitations" className="h3">Current limitations and work still required</h2>
                  <p className="mu" style={{ marginTop: 8, maxWidth: 760 }}>
                    The following are not part of the current declared producer. They should not be inferred from the model name or the broader securitisation research scope.
                  </p>
                  <ul className="stack" style={{ marginTop: 16, gap: 10, paddingLeft: 20 }}>
                    {gaps.map((gap) => <li key={gap}>{gap}</li>)}
                  </ul>
                  <div className="card" style={{ marginTop: 22, padding: 22 }}>
                    <h3 className="b">Production-readiness gates</h3>
                    <p className="sm mu" style={{ marginTop: 8 }}>
                      Before institutional deployment, the model needs transaction-document-to-waterfall mapping, asset-class-specific pool engines, calibrated and independently validated credit assumptions, out-of-time outcome analysis, broader deal coverage, regulatory-template versioning, controlled user overrides, production API integration and an approved evidence / assurance path.
                    </p>
                  </div>
                </div>
              </section>

              <section className="sec" aria-labelledby="regulation">
                <div className="wrap">
                  <h2 id="regulation" className="h3">Regulatory research and design implications</h2>
                  <p style={{ marginTop: 8, maxWidth: 820 }}>
                    The following sources inform the model&apos;s design requirements and the information institutional investors need to inspect. The current producer does not automate legal interpretation, regulatory filing or compliance certification.
                  </p>
                  <div className="stack" style={{ marginTop: 18, gap: 12 }}>
                    {sources.map((source) => (
                      <article className="card" key={source.title} style={{ padding: 18 }}>
                        <p className="eyebrow">{source.region}</p>
                        <h3 className="b" style={{ marginTop: 4, fontSize: 16 }}>
                          <a href={source.url} target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", minHeight: 44 }}>{source.title}</a>
                        </h3>
                        <p className="sm mu" style={{ marginTop: 6 }}>{source.note}</p>
                      </article>
                    ))}
                  </div>
                  <div className="prov" style={{ marginTop: 18 }}>
                    <SiteIcon name="info" size={16} />
                    <span>
                      Jurisdiction tags and source references are research context only. They do not mean that a transaction, model or user is compliant, STS-eligible or approved by a regulator. The UK PS26/25 dates above are forward-looking as at 7 December 2026 and must be rechecked before implementation.
                    </span>
                  </div>
                </div>
              </section>

              <section className="sec alt" aria-labelledby="governance">
                <div className="wrap split">
                  <div className="a">
                    <h2 id="governance" className="h3">Model governance</h2>
                    <p style={{ marginTop: 10 }}>
                      A production securitisation model needs documented purpose and permitted use, data lineage, versioned assumptions, independent challenge, implementation verification, outcomes analysis, monitoring and clear communication of limitations. Validation should test both the calculation mechanics and the relevance of the pool assumptions to the intended asset class and portfolio.
                    </p>
                    <p className="sm mu" style={{ marginTop: 10 }}>
                      The Federal Reserve&apos;s 2026 interagency model-risk guidance is a useful US supervisory reference for conceptual soundness, validation, monitoring, governance and vendor models.
                    </p>
                  </div>
                  <div className="b card" style={{ padding: 20 }}>
                    <h3 className="b">Use restrictions</h3>
                    <p className="sm mu" style={{ marginTop: 8 }}>
                      Outputs are not a credit rating, investment recommendation, audit opinion, legal opinion, assurance of payment or regulatory capital determination. A user must verify the executed transaction documents, data, assumptions and calculation policy before relying on any result.
                    </p>
                  </div>
                </div>
              </section>
            </PhoneFold>
          </ModelParts>
        </div>
      </section>

      <section className="sec" aria-labelledby="next">
        <div className="wrap card" style={{ padding: 28, display: "flex", flexWrap: "wrap", gap: 18, justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <h2 id="next" className="h3">Need this model for a transaction?</h2>
            <p className="sm mu" style={{ marginTop: 6 }}>Tell GeFi which collateral type, waterfall features and jurisdictional reporting requirements matter to your use case.</p>
          </div>
          <div className="row">
            <Link className="btn p" href="/contact?topic=model">Request this model</Link>
            <Link className="btn" href="/explore/models">Browse all models</Link>
          </div>
        </div>
      </section>
    </>
  );
}
