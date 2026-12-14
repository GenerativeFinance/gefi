import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";

export const metadata: Metadata = publicPageMetadata("/resources/methods/credit-oracle", {
  title: "Credit Oracle — model research and validation",
  description: "How a 12-month default probability is estimated, what GeFi's synthetic credit study found, and why the model is not yet fit for underwriting.",
});

const toc = [
  ["meaning", "What the estimate means"],
  ["study", "What the study found"],
  ["evaluation", "How to test it"],
  ["loss", "PD and expected loss"],
  ["controls", "Controls before real use"],
  ["sources", "Methods and primary sources"],
] as const;

export default function CreditOracleResearchPage() {
  return (
    <article className="sec" style={{ paddingTop: 48 }} aria-labelledby="credit-research-title">
      <div className="wrap split" style={{ gap: 56 }}>
        <div className="a read">
          <nav aria-label="Breadcrumb" className="sm">
            <Link href="/resources">Resources</Link> <span className="mu">/</span>{" "}
            <Link href="/resources">Methods</Link> <span className="mu">/</span>{" "}
            <span aria-current="page">Credit Oracle</span>
          </nav>
          <p className="eyebrow" style={{ marginTop: 24 }}>Research method · GF-M06</p>
          <h1 id="credit-research-title" className="h2" style={{ marginTop: 8 }}>
            How to evaluate a credit default model
          </h1>
          <p className="sm mu" style={{ marginTop: 12 }}>
            Published 7 December 2026 · 12-month default probability · sample only
          </p>
          <p className="lead" style={{ marginTop: 24 }}>
            A credit score is only useful when a predicted default probability agrees with what happens
            to comparable borrowers. Here is the method, the available synthetic evidence and the work
            still needed before a model could support real lending.
          </p>
          <div className="prov inf" style={{ marginTop: 22 }}>
            <SiteIcon name="info" size={16} />
            <span>
              <b>No working underwriting model is offered here.</b> Credit Oracle has a fictional sample
              evaluation and a numerical research prototype. There is no production partner-lender dataset,
              accepted lending approval or demonstrated real-world model accuracy.{" "}
              <Link href="/explore/models/credit-oracle">Check the model&apos;s availability</Link>.
            </span>
          </div>

          <section aria-labelledby="meaning" style={{ marginTop: 38 }}>
            <h2 id="meaning" className="h3">1. What the estimate means</h2>
            <p style={{ marginTop: 12 }}>
              The proposed output is the probability that a specified borrower or facility experiences
              a consistently defined default within 12 months of a credit decision, using only information
              actually available by that decision. It is not an approval, interest-rate quote or prediction
              of when default will occur.
            </p>
            <div className="card" style={{ marginTop: 16, padding: 20, background: "#FAFBFF" }}>
              <p className="sm b">Research scorecard equation</p>
              <p className="mono sm" style={{ marginTop: 8, overflowWrap: "anywhere" }}>
                z = intercept + Σ(coefficient × decision-time feature)
              </p>
              <p className="mono sm" style={{ marginTop: 5 }}>PD(12 months) = 1 / (1 + exp(−z))</p>
              <p className="xs mu" style={{ marginTop: 10 }}>
                A transparent equation does not, by itself, establish a calibrated probability.
              </p>
            </div>
            <p style={{ marginTop: 12 }}>
              The existing Python code can fit a penalized logistic scorecard to eligible matured
              labels, compute a PD and flag missing data or cases for review. Its positive log-odds
              contributions relative to reference values are <b>not</b> SHAP explanations, causal
              attributions or legally validated adverse-action notices.
            </p>
          </section>

          <section aria-labelledby="study" style={{ marginTop: 40 }}>
            <h2 id="study" className="h3">2. What the synthetic study found</h2>
            <p style={{ marginTop: 12 }}>
              The retained preregistered experiment uses 29,400 <b>synthetically generated consumer
              instalment loans</b> from ten simulated lenders. Dates from 2027 onward are
              part of the simulation, not observations of future real borrowers. The population
              is not validation evidence for real-world SME lending.
            </p>
            <p style={{ marginTop: 12 }}>
              The most revealing check examined loans assigned an 8–12% PD. Their mean predicted
              PD was 9.8%, but observed default frequencies changed across time and lenders:
            </p>
            <figure className="card" style={{ marginTop: 18, padding: 18 }}>
              <figcaption className="sm b">Synthetic loans predicted near 10% PD</figcaption>
              <div className="tw" tabIndex={0} role="region" aria-label="Credit calibration table, scrolls horizontally on smaller screens" style={{ marginTop: 12 }}>
                <table className="tbl" style={{ fontSize: 15 }}>
                  <thead><tr><th scope="col">Test population</th><th scope="col" className="r">Loans</th><th scope="col" className="r">Mean PD</th><th scope="col" className="r">Observed</th></tr></thead>
                  <tbody>
                    <tr><th scope="row" style={{ fontWeight: 500 }}>Training lenders, training period</th><td className="r num">3,224</td><td className="r num">9.8%</td><td className="r num">9.2%</td></tr>
                    <tr><th scope="row" style={{ fontWeight: 500 }}>Training lenders, later originations</th><td className="r num">1,626</td><td className="r num">9.8%</td><td className="r num"><b>13.8%</b></td></tr>
                    <tr><th scope="row" style={{ fontWeight: 500 }}>Held-out lenders, training period</th><td className="r num">1,316</td><td className="r num">9.8%</td><td className="r num">11.3%</td></tr>
                    <tr><th scope="row" style={{ fontWeight: 500 }}>Held-out lenders, later originations</th><td className="r num">676</td><td className="r num">9.8%</td><td className="r num">14.6%</td></tr>
                  </tbody>
                </table>
              </div>
              <p className="xs mu" style={{ marginTop: 10 }}>
                Source: GF-M06 retained synthetic calibration study, final attempt 1. These are
                within-band counts, not the full evaluation populations.
              </p>
            </figure>
            <div className="prov" style={{ marginTop: 14 }}>
              <SiteIcon name="info" size={16} />
              <span>
                The registered later-origination calibration difference was +4.0 percentage points
                (95% interval +2.4 to +5.8). That interval crosses the prespecified ±3-point
                boundary. The registered outcome is <b>inconclusive</b>, not passed or failed.
              </span>
            </div>
            <p style={{ marginTop: 14 }}>
              The scorecard improved on a constant-prevalence baseline in synthetic Brier score
              and average precision, but better risk ranking does not fix underestimated PD.
              Model performance on real SMEs remains unknown.
            </p>
          </section>

          <section aria-labelledby="evaluation" style={{ marginTop: 40 }}>
            <h2 id="evaluation" className="h3">3. How a real model must be tested</h2>
            <ol style={{ marginTop: 12, paddingLeft: 22, display: "flex", flexDirection: "column", gap: 11 }}>
              <li><b>Register the outcome.</b> Define default, cure, prepayment, servicing transfer and a complete 12-month observation window before examining holdouts.</li>
              <li><b>Freeze point-in-time inputs.</b> Financial statements, loan histories and economic data must have been available before the decision date.</li>
              <li><b>Separate time and entities.</b> Keep distinct in-sample, later-vintage, unseen-lender and combined unseen-lender/later-vintage tests; group repeat borrowers.</li>
              <li><b>Measure ranking and calibration.</b> Report AP with default prevalence, ROC-AUC, Brier/log loss, calibration bands and uncertainty across lenders and sectors.</li>
              <li><b>Preserve denominators.</b> Exclude or explicitly handle immature/censored outcomes; count every exclusion, missing value and data-rights failure.</li>
              <li><b>Validate decisions separately.</b> Human policy review, fairness, adverse-action reason fidelity and overrides need independent checks.</li>
            </ol>
            <p style={{ marginTop: 12 }}>
              All current model-study results are from synthetic data. Approval would require
              independent validation using rights-cleared, representative, matured real cohorts.
            </p>
          </section>

          <section aria-labelledby="loss" style={{ marginTop: 40 }}>
            <h2 id="loss" className="h3">4. From PD to expected loss</h2>
            <p style={{ marginTop: 12 }}>
              A simplified risk estimate multiplies probability of default (PD), loss given default
              (LGD) and exposure at default (EAD). The current prototype labels LGD and EAD
              as supplied assumptions or estimates, not independently validated predictions.
            </p>
            <div className="card" style={{ marginTop: 14, padding: 20, background: "#FAFBFF" }}>
              <p className="mono sm">Illustrative loss = PD × LGD × EAD</p>
              <p className="mono sm" style={{ marginTop: 6 }}>10% × 40% × $100,000 = $4,000</p>
              <p className="xs mu" style={{ marginTop: 8 }}>
                Hypothetical arithmetic, not a GeFi credit result or lending quote.
              </p>
            </div>
            <p style={{ marginTop: 12 }}>
              Actual accounting expected credit loss also depends on exposure profiles,
              discounting, timing, recoveries, scenarios and accounting rules. Under IFRS 9,
              12-month ECL concerns lifetime cash shortfalls from defaults possible in the next
              12 months—not merely cash losses occurring in that year. Stage 2 and Stage 3
              generally require lifetime ECL. U.S. CECL is a different framework.
            </p>
          </section>

          <section aria-labelledby="controls" style={{ marginTop: 40 }}>
            <h2 id="controls" className="h3">5. Controls before real lending use</h2>
            <p style={{ marginTop: 12 }}>
              There is no demonstrated live federation of 14 partner lenders, production
              differential-privacy guarantee, real-data SME calibration, regulatory model
              approval or validated adverse-action notice engine. Collaborative training is
              a proposed research track. Gradients are not automatically anonymous.
            </p>
            <p style={{ marginTop: 12 }}>
              The minimum release gates are documented data rights; secure source handling;
              timestamped features and mature labels; lender-separated and out-of-time results;
              independent calibration and fairness review; applicable legal notices; a human
              decision owner; monitoring, rollback and an auditable approval record.
            </p>
            <p style={{ marginTop: 12 }}>
              The EU AI Act&apos;s listed creditworthiness high-risk use case concerns
              <b> natural persons</b>, not automatically every incorporated SME.
              Sole proprietors and natural-person guarantors still require careful scoping.
              U.S. ECOA/Regulation B and relevant UK requirements must be assessed for each
              real applicant, lender and product.
            </p>
          </section>

          <section aria-labelledby="sources" style={{ marginTop: 40 }}>
            <h2 id="sources" className="h3">6. Methods, sources and evidence</h2>
            <p style={{ marginTop: 12 }}>
              The technical dossier documents formulas, model alternatives, data contracts,
              nine proposed experiments, monitoring and source links. The frozen original
              study remains the authority for numerical evidence and its registered conclusion.
            </p>
            <ul style={{ marginTop: 12, paddingLeft: 22, display: "flex", flexDirection: "column", gap: 8 }}>
              <li><a href="https://github.com/GenerativeFinance/gefi/blob/main/platform/docs/financial/credit-oracle-research.md">Full Credit Oracle research dossier</a></li>
              <li><a href="https://github.com/GenerativeFinance/gefi/blob/main/platform/evaluation/GFM06-CREDIT-CALIBRATION.md">GF-M06 registered synthetic calibration study</a></li>
              <li><a href="https://www.consumerfinance.gov/rules-policy/regulations/1002/9/">CFPB Regulation B: adverse-action reasons</a></li>
              <li><a href="https://www.federalreserve.gov/supervisionreg/srletters/SR2602.htm">Federal Reserve SR 26-2: model risk guidance</a></li>
              <li><a href="https://eur-lex.europa.eu/eli/reg/2024/1689">EU AI Act and Annex III</a></li>
              <li><a href="https://www.bankofengland.co.uk/prudential-regulation/publication/2023/may/model-risk-management-principles-for-banks-ss">Bank of England PRA SS1/23</a></li>
            </ul>
            <div className="prov" style={{ marginTop: 24 }}>
              <SiteIcon name="lock" size={16} />
              <span>
                This article collects no private borrower data and does not produce an
                underwriting, accounting or legal decision.
              </span>
            </div>
          </section>
        </div>
        <aside className="b" style={{ flexBasis: 280, maxWidth: 320 }}>
          <div className="card" style={{ padding: 18 }}>
            <p className="b sm">On this page</p>
            <ol className="sm" style={{ marginTop: 10, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 7 }}>
              {toc.map(([id, label]) => <li key={id}><a href={"#" + id}>{label}</a></li>)}
            </ol>
          </div>
          <div className="card" style={{ padding: 18, marginTop: 16 }}>
            <p className="b sm">Related</p>
            <Link className="sm" href="/explore/models/credit-oracle" style={{ display: "block", marginTop: 10 }}>Credit Oracle model status</Link>
            <Link className="sm" href="/resources" style={{ display: "block", marginTop: 8 }}>All resources</Link>
            <Link className="sm" href="/privacy" style={{ display: "block", marginTop: 8 }}>Privacy overview</Link>
          </div>
        </aside>
      </div>
    </article>
  );
}
