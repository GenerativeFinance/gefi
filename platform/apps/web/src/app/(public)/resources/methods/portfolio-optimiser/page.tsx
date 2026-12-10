import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = publicPageMetadata("/resources/methods/portfolio-optimiser", {
  title: "Portfolio Optimiser — research and validation",
  description: "GF-M02 methodology, synthetic held-out results, implementation limits and the research needed before real-portfolio use.",
});

export default function PortfolioOptimiserResearchPage() {
  return (
    <article className="sec" style={{ paddingTop: 48 }} aria-labelledby="portfolio-research-title">
      <div className="wrap" style={{ maxWidth: 900 }}>
        <nav className="sm" aria-label="Breadcrumb">
          <Link href="/explore/models">Models</Link> <span className="mu">/</span>{" "}
          <Link href="/explore/models/portfolio-optimiser">Portfolio Optimiser</Link> <span className="mu">/</span>{" "}
          Research
        </nav>
        <h1 id="portfolio-research-title" className="h1" style={{ marginTop: 20 }}>Portfolio Optimiser: research &amp; validation</h1>
        <p className="lead" style={{ marginTop: 14 }}>
          GF-M02 has a completed synthetic minimum-variance experiment. The evidence supports a bounded numerical
          result, not a production portfolio service or a claim of investment outperformance.
        </p>
        <div className="prov inf" style={{ marginTop: 24 }}>
          <b>Research result · synthetic data only</b>
          <span>Mean held-out variance reduction of 16.02% versus equal weight across 40 synthetic four-asset universes;
            95% universe-bootstrap interval 8.66%–23.76%. The optimiser was better in 26 of 40 universes.</span>
        </div>
        <section className="stack" style={{ marginTop: 36, gap: 18 }}>
          <h2 className="h3">What is implemented</h2>
          <p>
            The current Python producer solves fully invested, long-only minimum-variance or supplied-return
            mean-variance problems for 1–4 uniquely aligned assets in one currency. It validates exact decimal
            inputs, covariance symmetry and positive semidefiniteness, dates, units and asset identity. Constraints
            include per-asset bounds, up to two overlapping group caps, and optional one-way turnover limits.
          </p>
          <p>
            The solver enumerates active faces and uses exact rational arithmetic. It returns exact rational weights,
            objective and risk quantities, constraint slack and an approximate volatility. It does not round weights
            to executable lots or produce orders.
          </p>
          <h2 className="h3">What the experiment found</h2>
          <ul>
            <li>Mean variance reduction: 16.02%; 95% interval: 8.66%–23.76%.</li>
            <li>26 of 40 universes had lower realised variance than equal weight; 14 did not.</li>
            <li>Mean realised annualised volatility: 18.16% for the optimiser and 20.15% for equal weight.</li>
            <li>Mean maximum asset weight: 62.47%; mean one-way turnover per rebalance: 6.79%.</li>
            <li>All registered numerical, feasibility, refusal and leakage checks passed.</li>
          </ul>
          <h2 className="h3">What this does not establish</h2>
          <p>
            The experiment uses synthetic data generated from a declared four-asset process. It tests minimum
            variance only. It does not test mean-return forecasts, Black–Litterman, risk parity, real market data,
            transaction costs, taxes, larger universes, federated institutional data or investment returns.
            Complete-workload proof is unsupported and proof-required runs are blocked.
          </p>
          <p>
            In particular, variance reduction is a risk metric, not CAGR uplift, alpha, Sharpe improvement or
            investment performance. The result must not be generalised to client portfolios or real markets.
          </p>
          <h2 className="h3">Research references</h2>
          <ul>
            <li><a href="https://doi.org/10.2307/2975974">Markowitz (1952), Portfolio Selection</a></li>
            <li><a href="https://doi.org/10.2469/faj.v48.n5.28">Black &amp; Litterman (1992), Global Portfolio Optimization</a></li>
            <li><a href="https://doi.org/10.3905/jpm.2010.36.4.060">Maillard, Roncalli &amp; Teiletche (2010), Risk Contributions Portfolios</a></li>
            <li><a href="https://ledoit.net/honey_abstract.htm">Ledoit &amp; Wolf (2004), Covariance Shrinkage</a></li>
            <li><a href="https://doi.org/10.1016/j.ejor.2013.10.060">Kolm, Tütüncü &amp; Fabozzi (2014), Practical Portfolio Optimisation</a></li>
            <li><a href="https://rpc.cfainstitute.org/-/media/documents/article/rf-brief/investment-model-validation.pdf">CFA Institute Research Foundation, Investment Model Validation</a></li>
          </ul>
          <p className="sm mu">
            The complete research review, including model formulation, evaluation design, federation requirements,
            limitations and reproducibility references, is maintained in the repository documentation.
          </p>
          <p><Link href="/explore/models/portfolio-optimiser">← Back to Portfolio Optimiser</Link></p>
        </section>
      </div>
    </article>
  );
}
