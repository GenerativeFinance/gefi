import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";

export const metadata: Metadata = publicPageMetadata(
  "/resources/methods/real-options-valuation",
  {
    title: "Real Options Valuation — GF-M20 research method",
    description:
      "Research guide to real-options valuation: managerial flexibility, CRR binomial pricing, risk-neutral assumptions, exercise policies, numerical evidence and model limitations.",
  },
);

/** Research education only; GF-M20 is not a user-runnable model. */
export default function RealOptionsValuationResearchPage() {
  return (
    <article className="sec" style={{ paddingTop: "48px" }} aria-labelledby="method-title">
      <div className="wrap split" style={{ gap: "48px" }}>
        <div className="a read">
          <nav aria-label="Breadcrumb" className="sm">
            <Link href="/resources">Resources</Link><span className="mu"> / </span>
            <Link href="/explore/models/real-options-valuation">Real Options Valuation</Link>
          </nav>
          <h1 id="method-title" className="h2" style={{ marginTop: "14px" }}>
            Real Options Valuation: pricing managerial flexibility
          </h1>
          <p className="sm mu" style={{ marginTop: "10px" }}>Research method · GF-M20 · 7 December 2026</p>
          <p className="lead" style={{ marginTop: "24px" }}>
            A project is not always a one-time, irreversible choice. Management may
            be able to wait for information, expand after good news, or abandon
            when conditions deteriorate. Real-options analysis values those
            decision rights alongside the underlying project — while keeping the
            value of the project and the value of flexibility distinct.
          </p>
          <div className="prov inf" style={{ marginTop: "22px" }}>
            <SiteIcon name="info" size={16} />
            <span><b>Research specification; not currently runnable.</b> GF-M20 has a
            deterministic Cox–Ross–Rubinstein (CRR) binomial implementation and
            partial synthetic numerical reference tests. Project volatility and
            the traded-asset spanning assumption are not calibrated. The tests
            demonstrate numerical agreement on constructed cases, not predictive
            accuracy, real-world investment utility, or production readiness.</span>
          </div>

          <h2 id="concept" className="h3" style={{ marginTop: "36px" }}>1. What a real option represents</h2>
          <p style={{ marginTop: "10px" }}>
            A real option is a right, not an obligation, to make a future
            investment or operating decision after uncertainty has evolved.
            Myers (1977) connected corporate growth opportunities to call options:
            the firm owns opportunities whose value depends on discretionary
            future investment. Dixit and Pindyck develop the implications of
            uncertainty, irreversibility and the ability to wait.
          </p>
          <p style={{ marginTop: "10px" }}>
            Conventional discounted cash flow (DCF) often evaluates a fixed
            operating plan. Real-options analysis asks how value changes when
            management can adapt that plan. The relevant comparison is not
            option value versus NPV in isolation; it is the value of a flexible
            policy against a clearly specified restricted policy.
          </p>
          <div className="card" style={{ marginTop: "16px", padding: "18px" }}>
            <p className="mono sm">Static project NPV = PV(expected project cash flows) − initial investment</p>
            <p className="mono sm" style={{ marginTop: "8px" }}>Flexible policy value = value under the permitted future decision policy</p>
            <p className="mono sm" style={{ marginTop: "8px" }}>Incremental flexibility = flexible policy value − restricted policy value</p>
          </div>
          <p style={{ marginTop: "10px" }}>
            The restricted policy must be explicit. No expansion, no abandonment
            and invest immediately are different counterfactuals. A comparison
            is meaningful only when both policies use the same underlying
            project, timing, cash-flow definition and pricing assumptions.
          </p>

          <h2 id="actions" className="h3" style={{ marginTop: "36px" }}>2. The three GF-M20 decision rights</h2>
          <h3 className="h4" style={{ marginTop: "18px" }}>Option to delay investment</h3>
          <p style={{ marginTop: "8px" }}>Management may wait and invest only if project value at an allowed exercise date exceeds the investment cost. The call-like payoff is:</p>
          <div className="card" style={{ marginTop: "12px", padding: "16px" }}>
            <p className="mono sm">Delay payoff = max(V − I, 0)</p>
            <p className="sm mu" style={{ marginTop: "8px" }}>V = project value at exercise; I = investment cost. The option excludes the obligation to invest in an unattractive state.</p>
          </div>
          <p style={{ marginTop: "8px" }}>
            Waiting is not free. The model represents foregone interim project
            cash flows through an annual yield parameter. Competitive entry,
            expiring permits, asset deterioration and lost first-mover advantages
            can also make delay costly; these effects need to be captured in the
            yield or a richer model, not ignored.
          </p>
          <h3 className="h4" style={{ marginTop: "18px" }}>Option to expand</h3>
          <p style={{ marginTop: "8px" }}>The firm owns the base project and may pay an incremental cost to scale it. With expansion multiplier m, the incremental exercise payoff is:</p>
          <div className="card" style={{ marginTop: "12px", padding: "16px" }}>
            <p className="mono sm">Expansion payoff = max((m − 1)V − Iₑ, 0)</p>
            <p className="sm mu" style={{ marginTop: "8px" }}>m = expanded project value as a multiple of current project value; Iₑ = incremental expansion cost.</p>
          </div>
          <p style={{ marginTop: "8px" }}>
            GF-M20 reports the base project value separately from the expansion
            option. It does not infer that revenue, costs, working capital and
            risk scale proportionately; the multiplier is an explicit assumption.
          </p>
          <h3 className="h4" style={{ marginTop: "18px" }}>Option to abandon</h3>
          <p style={{ marginTop: "8px" }}>Management may stop the project and realise salvage value. The incremental put-like payoff is:</p>
          <div className="card" style={{ marginTop: "12px", padding: "16px" }}>
            <p className="mono sm">Abandonment payoff = max(A − V, 0)</p>
            <p className="sm mu" style={{ marginTop: "8px" }}>A = recoverable salvage value; V = continuation value at the exercise date.</p>
          </div>
          <p style={{ marginTop: "8px" }}>
            Salvage should be net of shutdown, remediation, decommissioning,
            employee, tax, transaction and contractual costs where relevant.
            Gross resale value is not automatically an executable salvage value.
          </p>

          <h2 id="binomial" className="h3" style={{ marginTop: "36px" }}>3. GF-M20 valuation method: the CRR binomial lattice</h2>
          <p style={{ marginTop: "10px" }}>
            The current producer uses a recombining, single-factor CRR lattice.
            It divides time to expiry T into n equal intervals of length Δt = T/n.
            Under a geometric-Brownian-motion assumption, each step moves project value up or down:
          </p>
          <div className="card" style={{ marginTop: "14px", padding: "18px" }}>
            <p className="mono sm">u = exp(σ√Δt)    d = 1/u</p>
            <p className="mono sm" style={{ marginTop: "8px" }}>p = [exp((r − q)Δt) − d] / (u − d)</p>
            <p className="mono sm" style={{ marginTop: "8px" }}>discount factor = exp(−rΔt)</p>
            <p className="sm mu" style={{ marginTop: "10px" }}>σ = annualised project-value volatility; r = continuously compounded risk-free rate; q = annualised yield / payout rate; p = risk-neutral up weight.</p>
          </div>
          <p style={{ marginTop: "10px" }}>
            The risk-neutral weight is a pricing device, not a forecast of the
            real-world probability of an up move. The CRR recursion discounts
            the expected next-node value at the risk-free rate under the explicit
            assumption that the underlying risk is spanned by traded assets.
            GF-M20 rejects a lattice if p falls outside [0, 1]; it does not clip
            the probability to force a result.
          </p>
          <p style={{ marginTop: "10px" }}>At each node, the flexible policy compares immediate exercise with continuation. For an American-style decision right, backward induction applies:</p>
          <div className="card" style={{ marginTop: "14px", padding: "18px" }}>
            <p className="mono sm">F(t,V) = max(exercise payoff, exp(−rΔt) × Eᵠ[F(t+Δt,V′)])</p>
          </div>
          <p style={{ marginTop: "10px" }}>
            The recursion starts from the terminal payoff and works back to
            today. It exposes the exercise region: states where exercising now
            is worth more than retaining the right to act later.
          </p>

          <h2 id="exercise" className="h3" style={{ marginTop: "36px" }}>4. Exercise timing is a model assumption</h2>
          <p style={{ marginTop: "10px" }}>
            GF-M20 supports two policies. <b>Terminal only</b> permits exercise
            at expiry, corresponding to a European-style right. <b>Every lattice
            step</b> permits exercise at every node, including the valuation
            date, corresponding to an American-style right on the discrete grid.
            Increasing the step count also increases the number of permitted
            exercise dates.
          </p>
          <p style={{ marginTop: "10px" }}>
            A 512-step lattice is not the same as a contract with specified
            quarterly or milestone dates. Irregular exercise dates, blackout
            periods, notice periods, regulatory approvals and contractual
            conditions are not represented. Those require an explicit dated
            schedule or a more general decision tree.
          </p>
          <p style={{ marginTop: "10px" }}>
            At zero volatility, GF-M20 uses a deterministic limit over the
            permitted dates. In the stochastic tree, continuation wins exact
            ties; in the deterministic case, equal-value choices select the
            earliest date. These tie rules make boundary behaviour reproducible.
          </p>

          <h2 id="evidence" className="h3" style={{ marginTop: "36px" }}>5. Worked numerical reference cases</h2>
          <p style={{ marginTop: "10px" }}>
            The frozen synthetic reference protocol includes a one-year,
            at-the-money terminal-only delay option: underlying value 100,
            investment cost 100, risk-free rate 5%, yield 0%, and volatility
            20%. An independently calculated Black–Scholes call value is
            10.4505835722. The CRR lattice approaches that reference as steps increase:
          </p>
          <div className="tw" role="region" tabIndex={0} aria-label="CRR convergence results, scrolls horizontally on small screens" style={{ marginTop: "14px" }}>
            <table className="tbl">
              <caption className="sm" style={{ textAlign: "left", marginBottom: "10px" }}>Synthetic numerical comparison; currency-minor-unit inputs</caption>
              <thead><tr><th scope="col">Steps</th><th scope="col">CRR value</th><th scope="col">Absolute error</th><th scope="col">Pre-registered limit</th></tr></thead>
              <tbody>
                <tr><td>128</td><td>10.434976</td><td>0.015607</td><td>0.030000</td></tr>
                <tr><td>256</td><td>10.442776</td><td>0.007808</td><td>0.015000</td></tr>
                <tr><td>512</td><td>10.446679</td><td>0.003905</td><td>0.008000</td></tr>
              </tbody>
            </table>
          </div>
          <p style={{ marginTop: "10px" }}>
            The 512-step error is below the pre-registered tolerance and
            decreases as the grid is refined. This verifies convergence for
            this controlled case; it does not validate assumptions for a
            particular real asset or investment.
          </p>
          <p style={{ marginTop: "10px" }}>
            Zero-volatility hand checks provide payoff controls. If V = 100,
            expansion multiplier = 2 and incremental cost = 80, the expansion
            payoff is 20. If V = 40 and salvage A = 50, the abandonment payoff
            is 10. These checks test payoff logic, not empirical performance.
          </p>

          <h2 id="outputs" className="h3" style={{ marginTop: "36px" }}>6. Reading outputs without double-counting</h2>
          <p style={{ marginTop: "10px" }}>
            GF-M20 keeps signed static project NPV, option value, flexible
            policy value, restricted policy value and incremental flexibility
            in separate fields. The base project enters differently by action:
          </p>
          <ul style={{ marginTop: "10px" }}>
            <li><b>Delay:</b> option value is the right to invest; the restricted policy is immediate investment if NPV is positive. A terminal-only delay policy excludes initial exercise, so the producer marks the incremental comparison unavailable rather than pretending the policies are comparable.</li>
            <li><b>Expand:</b> existing project value is the restricted baseline; the expansion option is incremental to it.</li>
            <li><b>Abandon:</b> existing project value is the restricted baseline; the salvage put is incremental to it.</li>
          </ul>
          <p style={{ marginTop: "10px" }}>
            Do not add an option value to a baseline that already includes the
            same option. Conversely, do not present an option premium as total
            project value without stating which base policy it supplements.
            For delay, flexible policy value is the investment opportunity
            itself; it is not mechanically static NPV plus an option premium.
          </p>

          <h2 id="calibration" className="h3" style={{ marginTop: "36px" }}>7. Inputs, calibration and model risk</h2>
          <p style={{ marginTop: "10px" }}>
            Inputs include project value, exercise cost or salvage value,
            expiry date, risk-free rate, yield, volatility, action, exercise
            policy and lattice steps. GF-M20 uses ACT/365F time, continuously
            compounded annual rates in parts per million, integer minor-unit
            inputs and approximate binary64 valuation outputs. The output is
            not an accounting or payment ledger amount.
          </p>
          <p style={{ marginTop: "10px" }}>
            Volatility is usually the hardest input. A traded share has an
            observable market-price history; a project generally does not.
            Estimation may require comparable traded assets, market-implied
            information, calibrated cash-flow simulations or a documented
            distribution of project value. A standard deviation of individual
            cash flows is not automatically project-value volatility. The
            estimation window, comparable set, transformation, correlations
            and regime assumptions should be disclosed and stress-tested.
          </p>
          <p style={{ marginTop: "10px" }}>
            Risk-neutral pricing is not automatically justified because a
            project value has been inserted into an option formula. The CRR
            probability assumes a spanned underlying and an arbitrage-consistent
            pricing framework. For non-traded project risk with no credible
            traded twin, the risk-neutral value is conditional on a modelling
            assumption, not an observable market price. Decision-tree,
            certainty-equivalent, utility-based or subjective-probability
            approaches may be more appropriate depending on the decision and
            evidence available.
          </p>
          <p style={{ marginTop: "10px" }}>
            Volatility is not a universal more-is-better lever. In a
            frictionless call-like option with fixed exercise cost, greater
            volatility commonly increases option value. Real projects can
            include interacting costs, constraints, risk aversion, wealth
            effects, changing volatility, competitive responses and multiple
            decisions. Published model-risk work shows conclusions can reverse
            under alternative structures. Sensitivity analysis is a governance
            control, not a substitute for calibration.
          </p>

          <h2 id="methods" className="h3" style={{ marginTop: "36px" }}>8. Method selection and current boundaries</h2>
          <div className="tw" role="region" tabIndex={0} aria-label="Method comparison, scrolls horizontally on small screens" style={{ marginTop: "14px" }}>
            <table className="tbl">
              <thead><tr><th scope="col">Method</th><th scope="col">Useful when</th><th scope="col">Key limitation</th><th scope="col">GF-M20 status</th></tr></thead>
              <tbody>
                <tr><td>Black–Scholes–Merton</td><td>Single-factor, European-style option; useful as benchmark</td><td>Restrictive process and market assumptions; no general early exercise</td><td>Independent reference only; not production method</td></tr>
                <tr><td>CRR binomial lattice</td><td>One-factor option with discrete decision dates and early exercise</td><td>Grid approximation; state-space and factor count grow quickly</td><td>Implemented, bounded to 512 steps</td></tr>
                <tr><td>Least-squares Monte Carlo</td><td>Multifactor, path-dependent and early-exercise problems</td><td>Regression specification, path count and convergence need validation</td><td>Not implemented</td></tr>
                <tr><td>Decision tree / dynamic programming</td><td>Staged projects, milestones and explicit managerial choices</td><td>State-space growth and probability / discount-rate discipline</td><td>Not implemented as a general multi-state tree</td></tr>
              </tbody>
            </table>
          </div>
          <p style={{ marginTop: "10px" }}>
            GF-M20 values one supplied action at a time, one underlying factor
            and one exercise cost. It does not jointly value delay, expansion
            and abandonment, compound or sequential options, switching inputs
            or outputs, multiple correlated uncertainties, jumps, stochastic
            volatility, endogenous competition, taxes, financing constraints
            or arbitrary dated decision schedules. Several isolated premiums
            cannot safely be added: option interactions may be positive or negative.
          </p>
          <p style={{ marginTop: "10px" }}>
            Least-squares Monte Carlo is a credible future candidate when a
            decision requires many factors or path dependence. It combines
            simulated paths, backward dynamic programming and regression to
            estimate continuation value. It should not be advertised as
            available until implemented, benchmarked and governed.
          </p>

          <h2 id="governance" className="h3" style={{ marginTop: "36px" }}>9. Minimum governance checklist</h2>
          <ul style={{ marginTop: "10px" }}>
            <li>Define the decision right, owner, underlying project value, exercise cost, salvage value and contractual expiry.</li>
            <li>Document the restricted counterfactual and ensure flexible and restricted policies are comparable.</li>
            <li>Record source, date, estimation method and uncertainty range for volatility, yield and discount-rate inputs.</li>
            <li>Explain why a traded-twin / spanning assumption is credible; otherwise label pricing as conditional and consider alternative frameworks.</li>
            <li>Specify exercise dates and constraints from the actual contract or investment process.</li>
            <li>Show static NPV, option value, flexible value, restricted value and incremental flexibility separately; prevent double-counting.</li>
            <li>Run sensitivity and stress tests, report lattice convergence and preserve model version, input snapshot and reproducible output.</li>
            <li>Distinguish numerical verification from empirical predictive validity and investment utility.</li>
          </ul>

          <h2 id="references" className="h3" style={{ marginTop: "36px" }}>10. Selected references</h2>
          <ol style={{ marginTop: "10px" }}>
            <li>Myers, S. C. (1977). “Determinants of Corporate Borrowing.” <i>Journal of Financial Economics</i>, 5(2), 147–175. <a href="https://doi.org/10.1016/0304-405X(77)90015-0" target="_blank" rel="noreferrer">DOI / publisher record</a>.</li>
            <li>Dixit, A. K. and Pindyck, R. S. (1994). <i>Investment under Uncertainty</i>. Princeton University Press. <a href="https://press.princeton.edu/books/hardcover/9780691034102/investment-under-uncertainty" target="_blank" rel="noreferrer">Publisher page</a>.</li>
            <li>Cox, J. C., Ross, S. A. and Rubinstein, M. (1979). “Option Pricing: A Simplified Approach.” <i>Journal of Financial Economics</i>, 7(3), 229–263. <a href="https://doi.org/10.1016/0304-405X(79)90015-1" target="_blank" rel="noreferrer">DOI / publisher record</a>.</li>
            <li>Black, F. and Scholes, M. (1973). “The Pricing of Options and Corporate Liabilities.” <i>Journal of Political Economy</i>, 81(3), 637–654. <a href="https://doi.org/10.1086/260062" target="_blank" rel="noreferrer">DOI</a>.</li>
            <li>Longstaff, F. A. and Schwartz, E. S. (2001). “Valuing American Options by Simulation: A Simple Least-Squares Approach.” <i>The Review of Financial Studies</i>, 14(1), 113–147. <a href="https://doi.org/10.1093/rfs/14.1.113" target="_blank" rel="noreferrer">DOI / publisher record</a>.</li>
            <li>Alexander, C. and Chen, X. (2021). “Model Risk in Real Option Valuation.” <i>Annals of Operations Research</i>, 299, 1025–1056. <a href="https://doi.org/10.1007/s10479-019-03273-4" target="_blank" rel="noreferrer">Open-access article</a>.</li>
            <li>European Investment Bank. <i>The Economic Appraisal of Investment Projects at the EIB</i>, section 10.4. <a href="https://www.eib.org/files/publications/thematic/economic_appraisal_of_investment_projects_en.pdf" target="_blank" rel="noreferrer">Guidance PDF</a>.</li>
            <li>ACCA. “Investment appraisal and real options.” <a href="https://www.accaglobal.com/gb/en/student/exam-support-resources/professional-exams-study-resources/p4/technical-articles/investment-appraisal.html" target="_blank" rel="noreferrer">Technical article</a>.</li>
            <li>Trigeorgis, L. (1993). “The Nature of Option Interactions and the Valuation of Investments with Multiple Real Options.” <i>Journal of Financial and Quantitative Analysis</i>. <a href="https://doi.org/10.1017/S0022109000008310" target="_blank" rel="noreferrer">Article record</a>.</li>
          </ol>
          <p className="xs mu" style={{ marginTop: "18px" }}>Educational research only, not investment, legal, tax or accounting advice. Numerical values are synthetic and illustrative.</p>
          <p className="sm" style={{ marginTop: "24px" }}><Link href="/explore/models/real-options-valuation">Return to the GF-M20 model specification</Link></p>
        </div>

        <aside className="b stack">
          <div className="card">
            <h2 className="b" style={{ fontSize: 17 }}>GF-M20 at a glance</h2>
            <dl className="sm" style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "8px 12px", marginTop: 12 }}>
              <dt className="mu">Method</dt><dd style={{ margin: 0 }}>CRR binomial lattice</dd>
              <dt className="mu">Actions</dt><dd style={{ margin: 0 }}>Delay, expand, abandon</dd>
              <dt className="mu">Exercise</dt><dd style={{ margin: 0 }}>Expiry or every lattice step</dd>
              <dt className="mu">Factors</dt><dd style={{ margin: 0 }}>One underlying factor</dd>
              <dt className="mu">Steps</dt><dd style={{ margin: 0 }}>1–512</dd>
              <dt className="mu">Evidence</dt><dd style={{ margin: 0 }}>Partial synthetic numerical checks</dd>
              <dt className="mu">Calibration</dt><dd style={{ margin: 0 }}>Not available</dd>
              <dt className="mu">Run status</dt><dd style={{ margin: 0 }}>Not available to users</dd>
            </dl>
          </div>
          <div className="card">
            <h2 className="b" style={{ fontSize: 17 }}>Primary model artifacts</h2>
            <div className="stack" style={{ gap: 10, marginTop: 12 }}>
              <a href="https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/gefi_quant/real_options.py" target="_blank" rel="noreferrer">GF-M20 implementation</a>
              <a href="https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/declarations/real-options-1.0.0.json" target="_blank" rel="noreferrer">Versioned model declaration</a>
              <a href="https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/REAL-OPTIONS-HANDOFF.md" target="_blank" rel="noreferrer">Engineering handoff and limitations</a>
              <a href="https://github.com/GenerativeFinance/gefi/blob/main/platform/evaluation/gfm_protocols/GF-M20.json" target="_blank" rel="noreferrer">Frozen evaluation protocol</a>
            </div>
          </div>
          <div className="prov"><SiteIcon name="shield" size={16} /><span>Research claims are limited to the implementation and evidence described above. No user project data is required to read this page.</span></div>
        </aside>
      </div>
    </article>
  );
}
