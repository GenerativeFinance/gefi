import { publicPageMetadata } from "@/lib/site/public-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { SiteIcon } from "@/components/site/icon";

const researchUrl =
  "https://github.com/GenerativeFinance/gefi/blob/main/platform/docs/financial/reversal-detector-research.md";

export const metadata: Metadata = publicPageMetadata("/resources/methods/reversal-detector", {
  title: "Reversal Detector — quantitative research and validation",
  description:
    "GF-M54 event definitions, implemented methodology, academic research, leakage controls and the evidence still required before predictive claims.",
});

const toc = [
  ["definition", "Define a reversal"],
  ["implementation", "What exists today"],
  ["literature", "What research says"],
  ["validation", "How to validate it"],
  ["release", "Evidence and release gates"],
  ["sources", "Sources"],
] as const;

export default function ReversalDetectorResearchPage() {
  return (
    <article className="sec" style={{ paddingTop: 48 }} aria-labelledby="reversal-research-title">
      <div className="wrap split" style={{ gap: 56 }}>
        <div className="a read">
          <nav aria-label="Breadcrumb" className="sm">
            <Link href="/resources">Resources</Link> <span className="mu">/</span>{" "}
            <span>Methods</span> <span className="mu">/</span>{" "}
            <span aria-current="page">Reversal Detector</span>
          </nav>
          <p className="eyebrow" style={{ marginTop: 24 }}>Quantitative research · GF-M54</p>
          <h1 id="reversal-research-title" className="h2" style={{ marginTop: 8 }}>
            Researching market tops, bottoms and reversals
          </h1>
          <p className="sm mu" style={{ marginTop: 12 }}>
            Published 7 December 2026 · Reversal Detector v1.0.0 · research specification
          </p>
          <p className="lead" style={{ marginTop: 24 }}>
            A turning point is obvious only after the market has moved away from it. This research
            note separates retrospective labels from information available in real time, explains
            what GF-M54 currently computes, and sets out the evidence needed before it can claim
            predictive or investment value.
          </p>
          <div className="prov inf" style={{ marginTop: 22 }}>
            <SiteIcon name="info" size={16} />
            <span>
              <b>GF-M54 does not currently generate reversal predictions.</b> Its bounded numerical
              module evaluates caller-supplied probabilities on synthetic or caller-provided data.
              The full experiment is not run; no real-market accuracy or trading performance is
              established. <Link href="/explore/models/reversal-detector">Check model availability</Link>.
            </span>
          </div>

          <nav className="card" aria-label="On this page" style={{ marginTop: 24, padding: 18 }}>
            <p className="sm b">On this page</p>
            <ol className="sm" style={{ marginTop: 8, paddingLeft: 20, display: "grid", gap: 6 }}>
              {toc.map(([id, label], i) => <li key={id}><a href={"#" + id}>{label}</a></li>)}
            </ol>
          </nav>

          <section id="definition" aria-labelledby="definition-title" style={{ marginTop: 38 }}>
            <h2 id="definition-title" className="h3">1. Define the event before choosing the model</h2>
            <p style={{ marginTop: 12 }}>
              A local extremum, a directional-change event, a structural break in returns and a
              profitable contrarian trade are not the same target. The definition determines what
              the model is allowed to learn and when the outcome becomes knowable.
            </p>
            <p style={{ marginTop: 12 }}>
              GF-M54 labels a top when price makes a strict new high over a prior window and,
              within a declared horizon, subsequently falls by a minimum percentage without first
              making a higher close. Bottoms are defined symmetrically. Each label records both
              the turning bar and the later confirmation bar. The event is not observable at the
              turning bar; it becomes knowable only at confirmation.
            </p>
            <p style={{ marginTop: 12 }}>
              This distinction is fundamental. A historical chart can mark the turning bar, but a
              realistic signal must be evaluated and traded only after the confirmation or after
              whatever earlier evidence the predictive model genuinely had at its decision time.
            </p>
          </section>

          <section id="implementation" aria-labelledby="implementation-title" style={{ marginTop: 38 }}>
            <h2 id="implementation-title" className="h3">2. What exists in GF-M54 today</h2>
            <p style={{ marginTop: 12 }}>
              The current quant-engine implementation creates confirmed event labels, calculates
              four price-only features, checks whether those features change when future bars are
              removed, purges overlapping training/test target windows, and evaluates supplied
              direction/probability signals. The four features are lookback return, distance from
              the rolling high, distance from the rolling low and change in half-window momentum.
            </p>
            <div className="card" style={{ marginTop: 16, padding: 18 }}>
              <p className="sm b">Implemented versus proposed</p>
              <div className="stack" style={{ marginTop: 10, gap: 10 }}>
                <div><span className="st run">Implemented</span><p className="sm" style={{ marginTop: 5 }}>Future-confirmed labels, price-only features, truncation leakage check, chronological partitions, purge/embargo and supplied-signal evaluation.</p></div>
                <div><span className="st spec">Not implemented</span><p className="sm" style={{ marginTop: 5 }}>A trained classifier, generated probabilities, inferred regimes, volume exhaustion, oscillator divergence, climax/candlestick recognition or live market-data integration.</p></div>
              </div>
            </div>
            <p style={{ marginTop: 12 }}>
              The retained reference receipt is a synthetic numerical conformance study: seven
              test methods passed, while the receipt explicitly records <code>experimentStatus: not_run</code>.
              A hand-worked 18-bar example checks label confirmation, purging, a caller-supplied
              signal and simple trade arithmetic. It is not an empirical backtest.
            </p>
            <p style={{ marginTop: 12 }}>
              The catalogue schema marks GF-M54 as planned, with no input schema, output schema or
              production capabilities. Legacy accuracy and demo-series values are not supported
              by this evidence and should not be presented as measured model performance.
            </p>
          </section>

          <section id="literature" aria-labelledby="literature-title" style={{ marginTop: 38 }}>
            <h2 id="literature-title" className="h3">3. What the research literature says</h2>
            <p style={{ marginTop: 12 }}>
              Directional-change research studies event-time sampling and machine-learning
              estimates of trend reversals in FX markets. Online peak/trough methods study
              statistically significant changes in rolling-regression slopes. Deep-learning work
              has combined online change-point detection with momentum models, suggesting that
              reversal information may work best as a regime-aware overlay rather than a signal
              to fade every strong move.
            </p>
            <p style={{ marginTop: 12 }}>
              Recent cross-sectional research finds that changes in the mean, variance and
              distribution of stock returns are persistent. Those structural changes matter for
              recalibration, but a regime break is not itself a prediction of a local top or
              bottom. Results in the literature are asset-, horizon- and protocol-dependent;
              none validates GF-M54.
            </p>
            <p className="sm" style={{ marginTop: 12 }}>
              Key studies: <a href="https://doi.org/10.1016/j.eswa.2021.114645">directional-change ML in FX</a>;
              {" "}<a href="https://doi.org/10.1002/sam.11411">online peak/trough detection</a>;
              {" "}<a href="https://doi.org/10.3905/jfds.2022.1.085">slow momentum with fast reversion</a>;
              {" "}<a href="https://doi.org/10.1016/j.chaos.2019.109559">LSTM reversal-point features</a>;
              {" "}<a href="https://doi.org/10.1007/s10479-026-07075-3">2026 stock-return changepoints</a>.
            </p>
          </section>

          <section id="validation" aria-labelledby="validation-title" style={{ marginTop: 38 }}>
            <h2 id="validation-title" className="h3">4. How it should be validated</h2>
            <ol style={{ marginTop: 12, paddingLeft: 22, display: "flex", flexDirection: "column", gap: 10 }}>
              <li><b>Freeze the target.</b> Specify assets, bar frequency, reversal size, horizon, invalidation and event availability before testing.</li>
              <li><b>Use point-in-time data.</b> Retain timestamps, raw executable prices, corporate actions, delisted instruments, historical universe membership and source lineage.</li>
              <li><b>Compare transparent baselines.</b> Rolling slope-change tests, moving-average rules, volatility-scaled directional changes, online change-point alarms and logistic regression should precede deep models.</li>
              <li><b>Walk forward.</b> Tune only within past data, calibrate on a later validation window and evaluate on a strictly later holdout. Purge overlapping event windows and apply an embargo.</li>
              <li><b>Measure probability and timing.</b> Report precision, recall, PR-AUC, Brier/log loss, calibration, false alarms, lead/lag, detection delay and abstention rates.</li>
              <li><b>Measure trading utility separately.</b> Use next-executable prices and include spread, fees, slippage, market impact, borrow/funding and partial fills. Report net returns, drawdown, turnover and capacity.</li>
              <li><b>Test stability.</b> Segment by instrument, direction, trend/volatility regime, liquidity, year and event type. Report uncertainty and multiple-testing controls.</li>
            </ol>
            <p style={{ marginTop: 12 }}>
              Backtest overfitting is a material risk when many feature sets, thresholds and
              horizons are explored. Record the search budget and consider a probability-of-
              backtest-overfitting assessment. A single best historical Sharpe ratio is not a
              release criterion.
            </p>
          </section>

          <section id="release" aria-labelledby="release-title" style={{ marginTop: 38 }}>
            <h2 id="release-title" className="h3">5. Evidence and release gates</h2>
            <div className="tw" tabIndex={0} role="region" aria-label="GF-M54 release gate table, scrolls horizontally on smaller screens" style={{ marginTop: 12 }}>
              <table className="tbl">
                <thead><tr><th scope="col">Gate</th><th scope="col">Evidence required</th><th scope="col">Status</th></tr></thead>
                <tbody>
                  <tr><th scope="row">Numerical implementation</th><td>Deterministic labels, feature checks, validation and controlled errors</td><td><span className="st run">Synthetic tests passed</span></td></tr>
                  <tr><th scope="row">Data readiness</th><td>Licensed point-in-time data, lineage and survivorship-complete universe</td><td><span className="st spec">Not evidenced</span></td></tr>
                  <tr><th scope="row">Predictive experiment</th><td>Preregistered training, walk-forward holdouts and calibrated probabilities</td><td><span className="st spec">Not run</span></td></tr>
                  <tr><th scope="row">Economic utility</th><td>Executable fills, realistic costs and net-of-cost stress tests</td><td><span className="st spec">Not run</span></td></tr>
                  <tr><th scope="row">Production authorization</th><td>Independent review, output contract and operational controls</td><td><span className="st spec">Not authorized</span></td></tr>
                </tbody>
              </table>
            </div>
            <div className="prov" style={{ marginTop: 16 }}>
              <SiteIcon name="info" size={16} />
              <span>
                Until predictive and economic gates are passed, describe GF-M54 as a research
                specification for studying confirmed market tops and bottoms. Do not claim
                measured accuracy, generated predictions or investment performance.
              </span>
            </div>
          </section>

          <section id="sources" aria-labelledby="sources-title" style={{ marginTop: 38 }}>
            <h2 id="sources-title" className="h3">6. Sources and reproducibility</h2>
            <ul style={{ marginTop: 12, paddingLeft: 22, display: "flex", flexDirection: "column", gap: 8 }}>
              <li><a href="https://doi.org/10.1016/j.eswa.2021.114645">Adegboye &amp; Kampouridis (2021), directional-change ML</a></li>
              <li><a href="https://doi.org/10.1002/sam.11411">Bramante et al. (2019), online peaks and troughs</a></li>
              <li><a href="https://doi.org/10.3905/jfds.2022.1.085">Wood et al. (2022), momentum and change-point detection</a></li>
              <li><a href="https://doi.org/10.1016/j.chaos.2019.109559">U et al. (2020), LSTM reversal-point features</a></li>
              <li><a href="https://doi.org/10.1007/s10479-026-07075-3">Lleo et al. (2026), stock-return changepoints</a></li>
              <li><a href="https://doi.org/10.21314/jcf.2016.322">Bailey et al. (2017), probability of backtest overfitting</a></li>
              <li><a href="https://doi.org/10.1093/rfs/hhv059">Harvey, Liu &amp; Zhu (2016), multiple testing in asset pricing</a></li>
            </ul>
            <p className="sm" style={{ marginTop: 14 }}>
              The full quantitative dossier, including event definitions, implementation
              crosswalk, model alternatives, data contract, evaluation protocol, risks and
              complete references, is available in the{" "}
              <a href={researchUrl}>GF-M54 research dossier on GitHub</a>.
            </p>
          </section>

          <div className="row" style={{ marginTop: 36, gap: 12, flexWrap: "wrap" }}>
            <Link className="btn p" href="/explore/models/reversal-detector">Model status</Link>
            <Link className="btn" href="/resources">All resources</Link>
          </div>
        </div>
        <aside className="b stack">
          <div className="card" style={{ padding: 20 }}>
            <h2 className="b" style={{ fontSize: 17 }}>Research status</h2>
            <dl className="sm" style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "8px 12px", marginTop: 12 }}>
              <dt className="mu">Model</dt><dd style={{ margin: 0 }}>GF-M54</dd>
              <dt className="mu">Version</dt><dd style={{ margin: 0 }}>1.0.0</dd>
              <dt className="mu">Reference</dt><dd style={{ margin: 0 }}>4 synthetic cases</dd>
              <dt className="mu">Test methods</dt><dd style={{ margin: 0 }}>7 passed</dd>
              <dt className="mu">Full experiment</dt><dd style={{ margin: 0 }}>Not run</dd>
              <dt className="mu">Availability</dt><dd style={{ margin: 0 }}>Research specification</dd>
            </dl>
          </div>
          <div className="prov">
            <SiteIcon name="lock" size={16} />
            <span>This article collects no market or personal data. <Link href="/privacy">Privacy overview</Link>.</span>
          </div>
        </aside>
      </div>
    </article>
  );
}
