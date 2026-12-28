import Link from "next/link";
import { Fragment } from "react";
import { Shell } from "@/components/m8/shell";
import { monthLabel } from "@/lib/m8/report-format";
import { rankingBacktest as result } from "@/lib/m8/retained-ranking-backtest";
import styles from "./ranking-backtest.module.css";

export const metadata = { title: "Retained ranking backtest — GeFi" };

const bp = (ratio: number) => (ratio * 10_000).toFixed(1);
/** A figure that can be below zero, with a true minus sign: −63.8. */
const signed = (ratio: number) => bp(ratio).replace("-", "−");
/** A difference, always with its sign: +102.7 or −63.8. */
const change = (ratio: number) => (ratio > 0 ? "+" : "") + signed(ratio);
const share = (fraction: number) => (fraction * 100).toFixed(0) + "%";
const month = (id: string) => monthLabel(id + "-01");
const AHEAD = { model: "Model", comparator: "Comparator", neither: "Neither" } as const;
const title = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

type Window = (typeof result.windows)[number];
type Leg = Window["model"];
const LEG_ROWS: [string, (leg: Leg) => string][] = [
  ["Net spread", (leg) => signed(leg.netSpread) + " bp"],
  ["Spread before cost", (leg) => signed(leg.grossSpread) + " bp"],
  ["Modeled trading cost", (leg) => bp(leg.cost) + " bp"],
  ["Top group replaced", (leg) => share(leg.topTurnover)],
  ["Bottom group replaced", (leg) => share(leg.bottomTurnover)],
  ["Rank correlation with the outcome", (leg) => leg.rankCorrelation.toFixed(3).replace("-", "−")],
];

// The chart shares one scale: the widest difference on each side of zero.
const low = Math.min(0, ...result.windows.map((window) => window.difference));
const high = Math.max(0, ...result.windows.map((window) => window.difference));
const span = high - low || 1;
const percent = (value: number) => ((value / span) * 100).toFixed(2) + "%";
const zero = percent(-low);

export default function RankingBacktestPage() {
  const { development, final } = result.attempts;
  const { modelAhead, modelBehind, modelNetLoss } = result.windowSummary;
  const comparatorName = result.comparator.name.toLowerCase();
  return (
    <Shell active="eval" crumbs={["Evaluation", "Ranking backtest"]} axes={[
      { icon: "db", label: "Data", value: "Public synthetic fixtures" },
      { icon: "cpu", label: "Compute", value: "Recorded outputs" },
      { icon: "shield", label: "Verification", value: "No proof" },
      { icon: "flag", label: "Environment", value: "Research" },
    ]}>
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
          <p>This page reads a recorded study. You cannot set up, run or compare your own backtest here.</p>
        </section>

        <section className="card" aria-labelledby="ranking-attempts">
          <h2 id="ranking-attempts">Attempts</h2>
          <p>
            The study was run twice, as registered: once on development windows and once on final windows.
            The development attempt was inconclusive, because its interval includes zero.
          </p>
          <div className={styles.scroll} tabIndex={0} role="region" aria-label="Attempts of this study">
            <table className={styles.windows}>
              <caption>Both attempts, each on its own synthetic firms and dates</caption>
              <thead><tr>
                <th scope="col">Attempt</th><th scope="col">Result</th><th scope="col" className={styles.num}>Windows</th>
                <th scope="col" className={styles.num}>Paired net advantage, bp</th><th scope="col" className={styles.num}>{result.advantage.confidence * 100}% interval, bp</th>
              </tr></thead>
              <tbody>
                <tr>
                  <th scope="row">Development attempt 1</th><td>{title(development.status)}</td><td className={styles.num}>{development.windows}</td>
                  <td className={styles.num}>{change(development.advantage.value)}</td>
                  <td className={styles.num}>{signed(development.advantage.low)} to {change(development.advantage.high)}</td>
                </tr>
                <tr>
                  <th scope="row">Final attempt 1</th><td>{title(final.status)}</td><td className={styles.num}>{final.windows}</td>
                  <td className={styles.num}>{change(result.advantage.value)}</td>
                  <td className={styles.num}>{change(result.advantage.low)} to {change(result.advantage.high)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p>
            Development used {result.development.windows} separate windows from <time>{result.development.start}</time> through <time>{result.development.end}</time>.
            {" "}The two attempts are not added together or averaged: they use different synthetic firms and different dates.
          </p>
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
          <p data-testid="ranking-window-summary">
            In the final attempt the model was ahead of the {comparatorName} comparator in {modelAhead} of {result.windows.length} windows and behind in {modelBehind}.
            {modelNetLoss.length > 0 && <> Ahead does not mean a gain: the model&apos;s own net spread was below zero in {modelNetLoss.map(month).join(" and ")}.</>}
          </p>
          <p>
            Every window scored {result.names.scored} of {result.names.eligible} eligible names. {result.names.partialFactorData} of them had only part of its factor data.
          </p>
          <figure className={styles.chart}>
            <figcaption id="ranking-chart-caption">
              Model net spread minus comparator net spread, in basis points, for each final window. A bar to the right of the line means the model was ahead; a bar to the left means it was behind.
              Each row goes to its line in the table below, which holds the same figures.
            </figcaption>
            <ol aria-labelledby="ranking-chart-caption">{result.windows.map((window) => (
              <li key={window.id}>
                <a href={`#window-${window.id}`} className={styles.bar}>
                  <span>{month(window.id)}</span>
                  <span className={styles.track} aria-hidden="true">
                    <i className={styles.zero} style={{ left: zero }} />
                    <i className={window.difference < 0 ? styles.behind : styles.ahead}
                      style={{ left: percent(Math.min(window.difference, 0) - low), width: percent(Math.abs(window.difference)) }} />
                  </span>
                  <span className={styles.value}>{change(window.difference)} bp · {window.ahead === "model" ? "ahead" : window.ahead === "comparator" ? "behind" : "level"}</span>
                </a>
              </li>
            ))}</ol>
          </figure>
          <div className={styles.scroll} tabIndex={0} role="region" aria-label="Final windows table">
            <table className={styles.windows}>
              <caption>Final windows: net decile spread of the model and the comparator. Each window name goes to its evidence.</caption>
              <thead><tr>
                <th scope="col">Window</th><th scope="col" className={styles.num}>Model, bp</th><th scope="col" className={styles.num}>Comparator, bp</th>
                <th scope="col" className={styles.num}>Difference, bp</th><th scope="col">Ahead</th>
              </tr></thead>
              <tbody>{result.windows.map((window) => (
                <tr key={window.id}>
                  <th scope="row"><a id={`window-${window.id}`} href={`#evidence-${window.id}`} className={styles.target}>{month(window.id)}</a></th>
                  <td className={styles.num}>{signed(window.model.netSpread)}</td>
                  <td className={styles.num}>{signed(window.comparator.netSpread)}</td>
                  <td className={styles.num}>{change(window.difference)}</td>
                  <td>{AHEAD[window.ahead]}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p>
            The report gives no interval for a single window, so none is drawn here. Only the average difference has a {result.advantage.confidence * 100}% interval,
            and that interval is exploratory on a small declared sample.
          </p>
          <h3 id="ranking-limits">Limits stated in the report</h3>
          <ul aria-labelledby="ranking-limits" className={styles.list}>{result.limitations.map((item) => <li key={item}>{item}</li>)}</ul>
        </section>

        <section className="card" aria-labelledby="ranking-window-evidence">
          <h2 id="ranking-window-evidence">Evidence for each window</h2>
          <p>Open a window to see its dates, costs, turnover, exclusions and digests. All figures come from the final report.</p>
          {result.windows.map((window) => (
            <details key={window.id} className={styles.evidence}>
              <summary id={`evidence-${window.id}`}>{month(window.id)}: {window.ahead === "neither" ? "level" : `${AHEAD[window.ahead].toLowerCase()} ahead by ${bp(Math.abs(window.difference))} bp`}</summary>
              <dl className={styles.facts}>
                <dt>Filing cutoff</dt><dd><time>{window.cutoff}</time></dd>
                <dt>Outcome dates</dt><dd><time>{window.start}</time> to <time>{window.end}</time></dd>
                <dt>Left out as published after the cutoff</dt><dd>{window.tooNewExcluded.toLocaleString("en-US")} observations</dd>
                <dt>Left out as older than {result.maxFilingAgeDays} days</dt><dd>{window.tooOldExcluded.toLocaleString("en-US")} observations</dd>
              </dl>
              <div className={styles.scroll} tabIndex={0} role="region" aria-label={`${month(window.id)} model and comparator`}>
                <table className={styles.windows}>
                  <caption>{month(window.id)}: model and comparator</caption>
                  <thead><tr><th scope="col">Measure</th><th scope="col" className={styles.num}>Model</th><th scope="col" className={styles.num}>Comparator</th></tr></thead>
                  <tbody>{LEG_ROWS.map(([label, read]) => (
                    <tr key={label}><th scope="row">{label}</th><td className={styles.num}>{read(window.model)}</td><td className={styles.num}>{read(window.comparator)}</td></tr>
                  ))}</tbody>
                </table>
              </div>
              <dl className={styles.facts}>
                <dt>Model ranks and sources, SHA-256</dt><dd><code>{window.model.rankAndSourceSha256}</code></dd>
                <dt>Comparator ranks and sources, SHA-256</dt><dd><code>{window.comparator.rankAndSourceSha256}</code></dd>
              </dl>
              <p><a href={`#window-${window.id}`} className={styles.target}>Back to {month(window.id)} in the table</a></p>
            </details>
          ))}
        </section>

        <section className="card" aria-labelledby="ranking-sensitivity">
          <h2 id="ranking-sensitivity">Sensitivity checks in the same study</h2>
          <p>The report also scored two other ways of preparing the same factors on the same final windows. They are not a ranking and were not the registered comparison.</p>
          <dl className={styles.facts}>{result.sensitivity.map((item) => (
            <Fragment key={item.name}><dt>{item.name}</dt><dd>{signed(item.netSpread)} bp mean net decile spread</dd></Fragment>
          ))}</dl>
        </section>

        <section className="card" aria-labelledby="ranking-evidence">
          <h2 id="ranking-evidence">Retained evidence</h2>
          <dl className={styles.facts}>
            <dt>Experiment and attempt</dt><dd>{result.experiment} / {result.attempt}</dd>
            <dt><a href={result.reportUrl}>Exact final report</a></dt><dd>SHA-256 <code>{result.reportSha256}</code></dd>
            <dt><a href={development.url}>Exact development report</a></dt><dd>SHA-256 <code>{development.sha256}</code></dd>
            <dt><a href={result.protocolUrl}>Registered protocol</a></dt><dd>{result.protocol} · SHA-256 <code>{result.protocolSha256}</code></dd>
          </dl>
        </section>
      </div>
    </Shell>
  );
}
