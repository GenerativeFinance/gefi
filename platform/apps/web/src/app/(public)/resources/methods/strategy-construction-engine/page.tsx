import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";

export const metadata: Metadata = publicPageMetadata("/resources/methods/strategy-construction-engine", {
  title: "Strategy Construction Engine — GF-M75 research and validation",
  description: "The quantitative foundations, current producer scope, synthetic evidence, portfolio-risk and transaction-cost limitations, and validation roadmap for GeFi's Strategy Construction Engine.",
});

const sections = [
  ["scope", "What is implemented"],
  ["math", "Portfolio mathematics"],
  ["costs", "Costs and implementation"],
  ["validation", "Evidence and validation"],
  ["controls", "Governance and controls"],
  ["sources", "Sources"],
] as const;

export default function StrategyConstructionResearchPage() {
  return (
    <article className="sec" style={{ paddingTop: 48 }} aria-labelledby="strategy-research-title">
      <div className="wrap split" style={{ gap: 56 }}>
        <div className="a read">
          <nav aria-label="Breadcrumb" className="sm">
            <Link href="/resources">Resources</Link> <span className="mu">/</span>{" "}
            <Link href="/resources">Methods</Link> <span className="mu">/</span>{" "}
            <span aria-current="page">Strategy Construction Engine</span>
          </nav>
          <p className="eyebrow" style={{ marginTop: 24 }}>Research method · GF-M75</p>
          <h1 id="strategy-research-title" className="h2" style={{ marginTop: 8 }}>
            From trading signals to constrained portfolio proposals
          </h1>
          <p className="sm mu" style={{ marginTop: 12 }}>
            Published 8 December 2026 · deterministic reference methods · investment experiment not run
          </p>
          <p className="lead" style={{ marginTop: 24 }}>
            A signal does not determine a portfolio by itself. Position sizing depends on risk estimates,
            existing holdings, exposure limits, liquidity, transaction costs and lot sizes. This dossier
            explains GeFi&apos;s declared implementation, what its tests establish, and what remains
            unvalidated before investment use.
          </p>
          <div className="prov inf" style={{ marginTop: 22 }}>
            <SiteIcon name="info" size={16} />
            <span>
              <b>Research specification, not an investment recommendation.</b> Synthetic numerical
              references pass their published tests; no real-market alpha, performance, calibrated
              forecast, customer runner or order execution is established.{" "}
              <Link href="/explore/models/strategy-construction-engine">Check the model&apos;s availability</Link>.
            </span>
          </div>

          <section aria-labelledby="scope" style={{ marginTop: 38 }}>
            <h2 id="scope" className="h3">1. What is implemented</h2>
            <p style={{ marginTop: 12 }}>
              GF-M75 is the research identity for the Strategy Construction Engine. Its reference
              pipeline converts caller-supplied dated signal scores, annualised volatility inputs,
              portfolio holdings, prices, lot sizes, exposure constraints and declared cost assumptions
              into provisional position proposals. Signal generation, risk estimation, construction,
              sizing, execution and later performance measurement are separate stages.
            </p>
            <h3 className="b" style={{ marginTop: 18 }}>Base constructor: strategy-construction-1.0.0</h3>
            <p style={{ marginTop: 8 }}>
              The base producer validates signal age and horizon, calculates score-to-volatility
              scaling for eligible assets, clips per-asset bounds, applies proportional gross scaling,
              rounds toward zero to whole lots, reports residual cash and computes costs on final
              trades. It decomposes a declared objective into signal-alpha, diagonal variance-penalty
              and cost/NAV terms.
            </p>
            <p style={{ marginTop: 8 }}>
              The base constraint step is a deterministic clip-then-scale heuristic, not a general
              joint portfolio optimiser. Its risk penalty is diagonal-only and omits cross-asset
              covariance. A feasible result within this reference path is not proof of global
              optimality.
            </p>
            <h3 className="b" style={{ marginTop: 18 }}>Nonlinear costs: strategy-nonlinear-costs-1.0.0</h3>
            <p style={{ marginTop: 8 }}>
              A separate producer adds declared piecewise marginal-cost tiers and power-law impact
              with exponents 1.5 or 2. Its lot search is separable by asset between current holdings
              and baseline targets. It is not a joint multi-asset optimiser; rejection does not prove
              global infeasibility outside the declared search domain.
            </p>
            <h3 className="b" style={{ marginTop: 18 }}>Joint lots: separately bounded engineering extension</h3>
            <p style={{ marginTop: 8 }}>
              A distinct implementation under review describes exact enumeration for 1–3 assets and
              at most 20,000 hold-or-lot combinations, with supplied covariance, liquidity, exposure,
              turnover and post-cost cash constraints. This finite research extension must not be
              conflated with the base or separable nonlinear-cost producer.
            </p>
            <p style={{ marginTop: 12 }}>
              The accepted numerical interfaces use one supplied currency, money in exact rational
              minor units, signed share quantities, explicit decision dates and signal horizons.
              Missing, stale or incompatible signals are retained as exclusions rather than silently
              converted to zero.
            </p>
          </section>

          <section aria-labelledby="math" style={{ marginTop: 40 }}>
            <h2 id="math" className="h3">2. Portfolio mathematics</h2>
            <p style={{ marginTop: 12 }}>
              Classical mean-variance selection trades off expected return against portfolio variance:
            </p>
            <div className="card" style={{ marginTop: 14, padding: 20, background: "#FAFBFF" }}>
              <p className="mono sm">max w: μᵀw − (λ / 2) wᵀΣw</p>
              <p className="mono sm" style={{ marginTop: 8 }}>subject to: 1ᵀw = 1, lᵢ ≤ wᵢ ≤ uᵢ, Aw ≤ b</p>
              <p className="xs mu" style={{ marginTop: 10 }}>
                μ denotes expected returns, Σ the covariance matrix, and λ risk aversion.
                This general framework is not the objective currently implemented by GF-M75.
              </p>
            </div>
            <p style={{ marginTop: 12 }}>
              The base GF-M75 producer uses caller-declared scores and a diagonal volatility penalty:
            </p>
            <div className="card" style={{ marginTop: 14, padding: 20, background: "#FAFBFF" }}>
              <p className="mono sm">σ²ₚ ≈ Σᵢ wᵢ²σᵢ²</p>
              <p className="mono sm" style={{ marginTop: 8 }}>Full covariance: σ²ₚ = wᵀΣw</p>
              <p className="xs mu" style={{ marginTop: 10 }}>
                The diagonal approximation omits correlation terms and cannot represent full
                diversification or covariance concentration effects.
              </p>
            </div>
            <p style={{ marginTop: 12 }}>
              A supplied score is not automatically an expected return. It may be a rank, classifier
              margin, forecast or arbitrary caller value. Before interpreting score magnitude as
              expected excess return, define its target, horizon, units, point-in-time availability,
              calibration and out-of-sample stability.
            </p>
            <p style={{ marginTop: 12 }}>
              Shrinkage covariance estimators, including Ledoit–Wolf, are candidates for a future
              full-covariance research path because sample covariance can be noisy and ill-conditioned.
              They are not a capability claim for the present base producer.
            </p>
          </section>

          <section aria-labelledby="costs" style={{ marginTop: 40 }}>
            <h2 id="costs" className="h3">3. Costs, turnover and implementation</h2>
            <p style={{ marginTop: 12 }}>
              A stylised proportional-plus-impact cost model is:
            </p>
            <div className="card" style={{ marginTop: 14, padding: 20, background: "#FAFBFF" }}>
              <p className="mono sm">Cᵢ(qᵢ) = |qᵢ| pᵢ rᵢ + ηᵢ pᵢ |qᵢ| (|qᵢ| / ADVᵢ)^(α−1)</p>
              <p className="xs mu" style={{ marginTop: 10 }}>
                q is signed trade quantity, p price, r proportional cost rate, ADV average daily
                volume, and η/α declared impact parameters. This is a model form, not a universal
                cost law or an observed execution fee.
              </p>
            </div>
            <p style={{ marginTop: 12 }}>
              Execution costs depend on venue, spread, volatility, urgency, order type, participation,
              intraday liquidity, market impact, financing, borrow and taxes. GeFi&apos;s reference
              inputs are caller-declared; the producer does not calibrate them against real fills.
              A declared cost estimate is therefore not a verified realised cost.
            </p>
            <p style={{ marginTop: 12 }}>
              For one-way turnover, the declaration uses Σ|trade notional| / (2 × NAV). Always
              disclose the convention: other sources omit the factor of two or use buys only.
              Whole-lot rounding can leave residual cash or breach limits; recheck the final rounded
              positions, not just continuous target weights.
            </p>
            <p style={{ marginTop: 12 }}>
              The model produces proposals only. Execution requires a separate authorised OMS/EMS
              process with order permissions, fills, partial fills, cancellation handling, market
              access, margin and operational controls. GeFi does not route or execute trades from
              this model.
            </p>
          </section>

          <section aria-labelledby="validation" style={{ marginTop: 40 }}>
            <h2 id="validation" className="h3">4. Evidence and validation</h2>
            <p style={{ marginTop: 12 }}>
              The recorded public synthetic numerical reference includes 12 passing base-constructor
              tests and 13 passing nonlinear-cost tests. They cover hand calculations, bounds,
              signal exclusions, lot rounding, exact cash identity, cost calculations, determinism,
              objective decomposition and explicit refusal cases.
            </p>
            <div className="prov" style={{ marginTop: 14 }}>
              <SiteIcon name="info" size={16} />
              <span>
                The observed artifacts explicitly set the registered investment experiment to
                <b> not run</b>, complete-workload proof to unsupported, source identity to
                caller-declared rather than registry-verified, and execution to not executed by
                a separate authorised system. A synthetic test pass is arithmetic conformance,
                not live investment-performance validation.
              </span>
            </div>
            <h3 className="b" style={{ marginTop: 18 }}>Required empirical study</h3>
            <p style={{ marginTop: 8 }}>
              A valid investment evaluation must be preregistered before inspecting the holdout.
              It should compare no-trade/current holdings, equal-weight (1/N), volatility-weighted
              and simple signal baselines with the base, nonlinear-cost and joint-lot variants on
              the same point-in-time universe and constraints.
            </p>
            <p style={{ marginTop: 8 }}>
              Use chronological train/development/validation/test periods, purge overlapping
              horizons, preserve delisted assets, group related issuers or portfolios where leakage
              is possible, and log every trial. Report net and gross outcomes separately, after-cost
              return or utility, drawdown, turnover, capacity, risk calibration, constraint breaches,
              cash residuals and cost attribution with dependence-aware uncertainty intervals.
            </p>
            <p style={{ marginTop: 8 }}>
              Stress wider spreads, higher impact, lower ADV, gaps, volatility spikes, correlation
              shocks, stale inputs, delayed execution, unavailable borrow and liquidity dry-ups.
              Acceptance thresholds must be agreed before the study; none are invented in this
              research note.
            </p>
          </section>

          <section aria-labelledby="controls" style={{ marginTop: 40 }}>
            <h2 id="controls" className="h3">5. Governance and controls before real use</h2>
            <p style={{ marginTop: 12 }}>
              Every signal, risk input, price, holding and cost assumption needs owner-scoped
              provenance, permitted-use rights, source timestamp, model/declaration version and
              reproducible evidence. Caller-declared IDs are not proof of registry admission or
              market-data licensing. Portfolio information is sensitive and requires access,
              purpose, retention and audit controls.
            </p>
            <p style={{ marginTop: 12 }}>
              A production run should bind canonical input and output hashes, producer/dependency
              hashes, schema versions, authorisation receipts, warnings, exclusions and assurance
              state. It should independently recalculate cash identity, costs, turnover and all
              constraints on final rounded positions.
            </p>
            <p style={{ marginTop: 12 }}>
              US adviser marketing rules, EU MiFID II suitability and algorithmic-governance
              requirements, and GIPS performance rules may apply depending on service, entity and
              client. Hypothetical/synthetic results must not be represented as realised client
              performance; this dossier is technical research, not legal advice.
            </p>
          </section>

          <section aria-labelledby="sources" style={{ marginTop: 40 }}>
            <h2 id="sources" className="h3">6. Methods and primary sources</h2>
            <p style={{ marginTop: 12 }}>
              The dossier contains the full implementation audit, data contract, risk analysis,
              system architecture, release gates and source register. Selected foundational sources:
            </p>
            <ul style={{ marginTop: 12, paddingLeft: 22, display: "flex", flexDirection: "column", gap: 8 }}>
              <li><a href="https://doi.org/10.1111/j.1540-6261.1952.tb01525.x">Markowitz (1952), Portfolio Selection</a></li>
              <li><a href="https://doi.org/10.1093/rfs/hhm075">DeMiguel, Garlappi & Uppal (2009), Optimal Versus Naive Diversification</a></li>
              <li><a href="https://doi.org/10.1016/S0047-259X(03)00096-4">Ledoit & Wolf (2004), covariance shrinkage</a></li>
              <li><a href="https://doi.org/10.21314/JOR.2001.041">Almgren & Chriss (2001), optimal execution</a></li>
              <li><a href="https://doi.org/10.1007/s10479-006-0145-1">Lobo, Fazel & Boyd (2007), transaction-cost portfolio optimisation</a></li>
              <li><a href="https://doi.org/10.21314/jcf.2016.322">Bailey et al. (2017), probability of backtest overfitting</a></li>
              <li><a href="https://www.sec.gov/resources-small-businesses/small-business-compliance-guides/investment-adviser-marketing">SEC Investment Adviser Marketing Compliance Guide</a></li>
              <li><a href="https://www.esma.europa.eu/sites/default/files/2023-04/ESMA35-43-3172_Guidelines_on_certain_aspects_of_the_MiFID_II_suitability_requirements.pdf">ESMA MiFID II suitability guidelines</a></li>
              <li><a href="https://www.gipsstandards.org/standards/gips-standards-for-firms/gips-standards-handbook-for-firms/">GIPS Standards Handbook for Firms</a></li>
            </ul>
            <p className="sm" style={{ marginTop: 18 }}>
              <Link href="https://github.com/GenerativeFinance/gefi/blob/main/platform/docs/financial/gf-m75-strategy-construction-engine-research.md">
                Open the full GF-M75 research dossier in the repository
              </Link>
            </p>
            <div className="prov" style={{ marginTop: 24 }}>
              <SiteIcon name="lock" size={16} />
              <span>
                No portfolio data is collected by this article. It does not run a strategy,
                calculate a personalised allocation or submit orders.
              </span>
            </div>
          </section>
        </div>
        <aside className="b" style={{ flexBasis: 280, maxWidth: 320 }}>
          <div className="card" style={{ padding: 18 }}>
            <p className="b sm">On this page</p>
            <ol className="sm" style={{ marginTop: 10, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 7 }}>
              {sections.map(([id, label]) => <li key={id}><a href={"#" + id}>{label}</a></li>)}
            </ol>
          </div>
          <div className="card" style={{ padding: 18, marginTop: 16 }}>
            <p className="b sm">Related</p>
            <Link className="sm" href="/explore/models/strategy-construction-engine" style={{ display: "block", marginTop: 10 }}>Strategy Construction Engine model</Link>
            <Link className="sm" href="/resources" style={{ display: "block", marginTop: 8 }}>All resources</Link>
            <Link className="sm" href="/privacy" style={{ display: "block", marginTop: 8 }}>Privacy overview</Link>
          </div>
        </aside>
      </div>
    </article>
  );
}
