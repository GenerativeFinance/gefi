import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { rankingBacktest as result } from "@/lib/m8/retained-ranking-backtest";
import styles from "./ranking-backtest.module.css";

export const metadata = { title: "Retained ranking backtest — GeFi" };

const bp = (ratio: number) => (ratio * 10_000).toFixed(1);

export default function RankingBacktestPage() {
  return (
    <Shell active="eval" crumbs={["Evaluation", "Ranking backtest"]}>
      <div className="ph">
        <div>
          <h1>Multifactor ranking backtest</h1>
          <p>Public synthetic walk-forward study · {result.model} · {result.modelVersion}</p>
        </div>
        <div className="acts"><Link className="btn" href="/evaluation">Back to evaluation</Link></div>
      </div>
      <div className={styles.detail}>
        <section className="card" aria-labelledby="ranking-outcome">
          <h2 id="ranking-outcome">Final held-out outcome</h2>
          <p><strong className={styles.status}>{result.status}</strong> · {result.scoredWindows} of {result.declaredWindows} windows scored · {result.firms} synthetic firms</p>
          <dl className={styles.facts}>
            <dt>{result.primary.name}</dt><dd>{bp(result.primary.netSpread)} bp mean net decile spread</dd>
            <dt>{result.comparator.name} comparator</dt><dd>{bp(result.comparator.netSpread)} bp mean net decile spread</dd>
            <dt>Paired net advantage</dt>
            <dd>{bp(result.advantage.value)} bp · {result.advantage.confidence * 100}% interval {bp(result.advantage.low)} to {bp(result.advantage.high)} bp</dd>
          </dl>
          <p>The pass applies to the retained synthetic study. Market performance was unmeasured.</p>
        </section>

        <section className="card" aria-labelledby="ranking-assumptions">
          <h2 id="ranking-assumptions">Comparator and assumptions</h2>
          <dl className={styles.facts}>
            <dt>Comparator conditions</dt><dd>{result.comparator.rule}</dd>
            <dt>Modeled trading cost</dt>
            <dd>{bp(result.costPerLegReplacement)} bp times each leg&apos;s replaced fraction, with a full initial build on both legs.</dd>
            <dt>Market impact and borrow rates</dt>
            <dd>Unavailable in this report. Net spreads exclude impact, borrow, financing, exit, taxes and capacity costs.</dd>
            <dt>Information cutoff</dt>
            <dd>Eligible filings were published by the rebalance date and at most {result.maxFilingAgeDays} days old.</dd>
          </dl>
        </section>

        <section className="card" aria-labelledby="ranking-windows">
          <h2 id="ranking-windows">Study windows</h2>
          <p>
            Development used {result.development.windows} separate windows from <time>{result.development.start}</time> through <time>{result.development.end}</time>.
            {" "}The report below is the final attempt.
          </p>
          <table className={styles.windows}>
            <caption>Final synthetic rebalance and outcome dates</caption>
            <thead><tr><th scope="col">Filing cutoff</th><th scope="col">Outcome start</th><th scope="col">Outcome end</th></tr></thead>
            <tbody>{result.windows.map((window) => (
              <tr key={window.id}>
                <th scope="row"><time>{window.cutoff}</time></th>
                <td><time>{window.start}</time></td>
                <td><time>{window.end}</time></td>
              </tr>
            ))}</tbody>
          </table>
        </section>

        <section className="card" aria-labelledby="ranking-evidence">
          <h2 id="ranking-evidence">Retained evidence</h2>
          <dl className={styles.facts}>
            <dt>Experiment and attempt</dt><dd>{result.experiment} / {result.attempt}</dd>
            <dt><a href={result.reportUrl}>Exact final report</a></dt><dd>SHA-256 <code>{result.reportSha256}</code></dd>
            <dt><a href={result.protocolUrl}>Registered protocol</a></dt><dd>{result.protocol} · SHA-256 <code>{result.protocolSha256}</code></dd>
          </dl>
        </section>
      </div>
    </Shell>
  );
}
