"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { axisTicks } from "@/lib/m8/chart-axis";
import {
  CONTROLLED_PAIR_SHA256, CONTROLLED_PAIR_SOURCE, PAIR_QUERY, monthlyClosingQuantiles,
  readPairSelection, receiptsReduction, verifyControlledPair, type ControlledPair, type PairCondition,
} from "@/lib/m8/scenario-controlled-comparison";
import { scenarioMoney } from "@/lib/m8/scenario-reference";
import { ChartKey, ValueLines } from "./chart-parts";
import { EXACT_PATHS_ID, ScenarioTailView } from "./scenario-tail-view";

type Read = { kind: "loading" } | { kind: "failed"; message: string } | { kind: "ready"; pair: ControlledPair };
type Run = { role: "Base" | "Comparison"; condition: PairCondition; item: ControlledPair["variants"][PairCondition] };
type Runs = readonly [Run, Run];
const conditionName = { normal: "No stress", stress: "Stress every month" } as const;
const runName = (run: Run) => `${run.role} · ${conditionName[run.condition]}`;
const quantileFields = ["p5", "p50", "p95"] as const;

export function ScenarioControlledComparison() {
  const selection = readPairSelection(useSearchParams());
  const canRead = selection.kind === "ready";
  const [read, setRead] = useState<Read>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const failure = useRef<HTMLParagraphElement>(null);
  const pending = useRef(false);
  useEffect(() => {
    if (!canRead) return;
    const abort = new AbortController();
    pending.current = true;
    setRead({ kind: "loading" });
    void (async () => {
      try {
        const response = await fetch("/scenario-stress-worked-pair.json", { cache: "no-store", signal: abort.signal });
        if (!response.ok) throw new Error("Recorded stress comparison could not be loaded.");
        const pair = await verifyControlledPair(new Uint8Array(await response.arrayBuffer()));
        if (!abort.signal.aborted) setRead({ kind: "ready", pair });
      } catch (error) {
        if (!abort.signal.aborted) setRead({ kind: "failed", message: error instanceof Error ? error.message : "Recorded comparison unavailable." });
      } finally {
        if (!abort.signal.aborted) pending.current = false;
      }
    })();
    return () => abort.abort();
  }, [canRead, attempt]);
  useEffect(() => {
    if (!canRead || read.kind === "failed") failure.current?.focus();
    else if (read.kind === "ready" && attempt > 0) heading.current?.focus();
  }, [canRead, read, attempt]);

  function swap() {
    if (selection.kind !== "ready") return;
    const url = new URL(window.location.href);
    url.searchParams.set(PAIR_QUERY.base, selection.comparison);
    url.searchParams.set(PAIR_QUERY.comparison, selection.base);
    window.history.pushState(null, "", url);
  }

  function choosePath(path: string) {
    const url = new URL(window.location.href);
    if (path === "1") url.searchParams.delete(PAIR_QUERY.path);
    else url.searchParams.set(PAIR_QUERY.path, path);
    window.history.replaceState(null, "", url);
  }

  function restoreSelection() {
    const url = new URL(window.location.href);
    Object.values(PAIR_QUERY).forEach(key => url.searchParams.delete(key));
    window.history.pushState(null, "", url);
    heading.current?.focus();
  }

  return <section className="card col" style={{ minWidth: 0, maxWidth: "100%" }} aria-labelledby="controlled-pair-title" id="controlled-stress-comparison">
    <h3 className="b" id="controlled-pair-title" tabIndex={-1} ref={heading}>One changed assumption · recorded synthetic comparison</h3>
    <p className="sm">Same cashflow-generator-1.3.1, invented 60-month unit-test history through December 2024, January–June 2025 horizon, 40 paths and seed 7. Only the six future stress flags change. This is a computed worked example, not a registered holdout run, real history or future forecast.</p>
    <p className="xs mu">These two recorded outputs are independent of your configuration request above and the separate 1.3.0 registered study. Editing a request does not recalculate this comparison. New generation and private export remain unavailable.</p>
    {selection.kind !== "ready" ? <>
      <p role="alert" ref={failure} tabIndex={-1} className="call bad sm">{selection.message} Both outputs and the download are withheld.</p>
      <button className="btn" type="button" onClick={restoreSelection}>Restore the recorded matched pair</button>
    </> : <>
      {read.kind === "loading" && <p role="status">Loading the recorded matched pair. Comparison values are withheld.</p>}
      {read.kind === "failed" && <p role="alert" ref={failure} tabIndex={-1} className="call bad sm" style={{ overflowWrap: "anywhere" }}>
        {read.message} Both outputs, charts and download are withheld; no fallback pair was selected.
      </p>}
      {read.kind !== "ready" && <button className="btn" type="button" aria-disabled={read.kind === "loading"} onClick={() => {
        if (!pending.current) { pending.current = true; setAttempt(n => n + 1); }
      }}>Retry recorded stress comparison</button>}
      {read.kind === "ready" && <ComparisonBody pair={read.pair} runs={[
        { role: "Base", condition: selection.base, item: read.pair.variants[selection.base] },
        { role: "Comparison", condition: selection.comparison, item: read.pair.variants[selection.comparison] },
      ]} path={selection.path} swap={swap} choosePath={choosePath} />}
    </>}
  </section>;
}

function ComparisonBody({ pair, runs, path, swap, choosePath }: {
  pair: ControlledPair; runs: Runs; path: number; swap: () => void; choosePath: (path: string) => void;
}) {
  const [base, comparison] = runs;
  const inputs = base.item.input;
  return <>
    <p className="sm"><b>{receiptsReduction(pair)} lower mean six-month receipts under stress</b>, rounded to one decimal percentage point. This is a response of the fitted synthetic fixture to its stress flag, not a probability, calibrated real-world estimate or investment recommendation. The history is deliberately regular; its narrow path spread does not establish predictive accuracy.</p>
    <div className="row">
      <span className="sm">Base: <b>{conditionName[base.condition]}</b> · Comparison: <b>{conditionName[comparison.condition]}</b></span>
      <button className="btn" type="button" onClick={swap}>Swap recorded stress comparison</button>
    </div>
    <p className="sm" role="status">Median cumulative operating net difference, <b>base minus comparison</b>: {scenarioMoney(
      BigInt(base.item.output.cumulativeNetMinorQuantiles["0.5"]) - BigInt(comparison.item.output.cumulativeNetMinorQuantiles["0.5"])
    )}. Subtracted in exact integer minor units before display; this metric excludes opening cash.</p>
    <div className="tw" role="region" tabIndex={0} aria-label="Controlled stress comparison quantiles" style={{ minWidth: 0, width: "100%", maxWidth: "100%" }}>
      <table className="tbl sm">
        <caption>January–June 2025 cumulative operating net · USD · nearest-rank quantiles, 40 paths per condition</caption>
        <thead><tr>
          <th scope="col">Role / condition</th><th scope="col" className="r">p5 USD</th><th scope="col" className="r">p50 USD</th>
          <th scope="col" className="r">p95 USD</th><th scope="col">Cash crossings</th>
        </tr></thead>
        <tbody>{runs.map(run => <tr key={run.role}>
          <th scope="row" style={{ whiteSpace: "normal" }}>{runName(run)}</th>
          {(["0.05", "0.5", "0.95"] as const).map(q => <td key={q} className="num r">{scenarioMoney(run.item.output.cumulativeNetMinorQuantiles[q])}</td>)}
          <td>{run.item.output.projectedZeroCash.pathsCrossing} of 40 retained synthetic paths</td>
        </tr>)}</tbody>
      </table>
    </div>
    <MonthlyPair runs={runs} />
    <ScenarioTailView runs={runs.map(run => ({ label: runName(run), output: run.item.output }))} onInspect={choosePath} />
    <label className="col sm">Paired trajectory to inspect
      <select className="btn" value={path} onChange={event => choosePath(event.target.value)}>
        {Array.from({ length: 40 }, (_, i) => <option key={i} value={i + 1}>Path {i + 1} · same recorded draw index, both conditions</option>)}
      </select>
    </label>
    <div className="tw" role="region" tabIndex={0} id={EXACT_PATHS_ID} aria-label="Exact paired synthetic cash paths" style={{ minWidth: 0, width: "100%", maxWidth: "100%" }}>
      <table className="tbl sm">
        <caption>Path {path} · exact USD · previous cash + receipts − payments = closing cash, each condition separately</caption>
        <colgroup span={1} />{runs.map(run => <colgroup key={run.role} span={3} />)}
        <thead>
          <tr><th scope="col" rowSpan={2}>Month</th>{runs.map(run => <th key={run.role} scope="colgroup" colSpan={3}>{runName(run)}</th>)}</tr>
          <tr>{runs.flatMap(run => ["Receipts", "Payments", "Closing"].map(label => <th key={`${run.role}-${label}`} scope="col" className="r">{label}</th>))}</tr>
        </thead>
        <tbody>{base.item.output.horizonMonths.map((month, i) => <tr key={month}>
          <th scope="row" style={{ position: "sticky", left: 0, background: "var(--s1)" }}>{month}</th>
          {runs.flatMap(run => (["receiptsMinor", "paymentsMinor", "closingCashMinor"] as const).map(field =>
            <td key={`${run.role}-${field}`} className="num r">{scenarioMoney(run.item.output.paths[path - 1][field][i])}</td>))}
        </tr>)}</tbody>
      </table>
    </div>
    <details>
      <summary>Matched inputs, output identities and execution provenance</summary>
      <dl className="kvs sm">
        <dt>Source</dt><dd className="any">{pair.id} · <a href={`https://github.com/GenerativeFinance/gefi/blob/${CONTROLLED_PAIR_SOURCE}/platform/services/quant-engine/tests/test_cashflow_generator.py`}>Existing synthetic unit-test fixture</a></dd>
        <dt>Shared inputs</dt><dd>
          {inputs.history.length} history months · {inputs.origin} origin · {inputs.method} · {inputs.paths} paths per condition · seed {inputs.seed} · opening cash {scenarioMoney(inputs.openingCashMinor)}
        </dd>
        {runs.map(run => <div className="contents" key={run.role}>
          <dt>{runName(run)} · assumptions and digests</dt>
          <dd className="any">
            Stress flags: {run.item.input.condition.map(String).join(", ")}<br />
            Configuration SHA-256 <code>{run.item.output.configurationSha256}</code><br />
            Output SHA-256 <code>{run.item.outputSha256}</code>
          </dd>
        </div>)}
        <dt>Shared history / file SHA-256</dt><dd className="any">{pair.sharedHistorySha256}<br />{CONTROLLED_PAIR_SHA256}</dd>
        <dt>Actual producer runtime</dt><dd>{pair.runtime.implementation} {pair.runtime.python} · {pair.runtime.system} / {pair.runtime.machine}, reported by the supplied worked-evidence producer.</dd>
        <dt>Scope</dt><dd>computationStatus: computed; experimentStatus: not_run. caller_declared_not_registry_verified; unsupported_complete_workload. No workload proof, privacy or hardware assurance.</dd>
        <dt>Static runway</dt><dd>Unbounded under the last-observed-month burn definition, not unlimited funding or this generated cash trajectory.</dd>
      </dl>
      <ul className="sm">{pair.variants.normal.output.limitations.map(text => <li key={text}>{text}</li>)}</ul>
    </details>
    <a className="btn" href="/scenario-stress-worked-pair.json" download="gefi-eng28-synthetic-stress-pair.json">Download the recorded synthetic worked pair</a>
    <p className="xs mu">Public invented unit-test history and both recorded outputs with provenance; no customer data, new request result or extra license grant. Existing repository publication terms apply. The admitted study snapshot&apos;s private/raw/derived-artifact rights are not inferred from this separate public fixture.</p>
  </>;
}

function MonthlyPair({ runs }: { runs: Runs }) {
  const series = runs.map(run => ({
    run,
    rows: monthlyClosingQuantiles(run.item.output),
    color: run.condition === "stress" ? "var(--wa)" : "var(--prit)",
    dash: run.condition === "stress" ? "8 4" : undefined,
  }));
  const [base, comparison] = series;
  const all = series.flatMap(s => s.rows.flatMap(row => [row.p5, row.p50, row.p95]));
  const safe = all.every(value => value >= -BigInt(Number.MAX_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER));
  const lo = Math.min(0, ...all.map(Number));
  const hi = Math.max(1, ...all.map(Number));
  const x = (i: number) => 70 + i * 104;
  const y = (minor: bigint | number) => 185 - (Number(minor) - lo) / (hi - lo) * 160;
  // The drawing keeps the highest value at its top edge, so only the round values inside it get a line.
  const ticks = axisTicks([lo / 100, hi / 100]).filter(usd => usd * 100 >= lo && usd * 100 <= hi);
  const points = (rows: typeof base.rows, field: typeof quantileFields[number]) => rows.map((row, i) => `${x(i)},${y(row[field])}`).join(" ");
  return <>
    {safe ? <figure className="col" style={{ margin: 0 }}>
      <p className="sm b">Month-end closing cash, USD · January–June 2025 · 40 recorded paths per condition</p>
      <div className="tw" role="region" tabIndex={0} aria-label="Controlled synthetic closing-cash quantile chart" style={{ maxWidth: 860 }}>
        <svg viewBox="0 0 640 230" width="100%" style={{ minWidth: 640, display: "block" }} role="img"
          aria-label={`Monthly closing cash in USD. ${runName(base.run)} and ${runName(comparison.run)}. Exact quantiles follow in the table.`}>
          <ValueLines ticks={ticks} y={usd => y(usd * 100)} left={60} right={600} />
          {series.map(({ run, rows, color, dash }) => <g key={run.role} data-condition={run.condition} aria-label={runName(run)}>
            <polygon points={`${points(rows, "p5")} ${rows.map((row, i) => `${x(i)},${y(row.p95)}`).reverse().join(" ")}`} fill={color} opacity=".15" />
            <polyline points={points(rows, "p50")} fill="none" stroke={color} strokeWidth="2.5" strokeDasharray={dash} />
          </g>)}
          {base.rows.map((row, i) => <text key={row.month} x={x(i)} y="215" textAnchor="middle" fill="currentColor" fontSize="12">{row.month}</text>)}
        </svg>
      </div>
      <ChartKey items={series.map(({ run, color, dash }) => ({
        id: run.role,
        mark: <line x1="0" x2="24" y1="6" y2="6" stroke={color} strokeWidth="2.5" strokeDasharray={dash} />,
        text: `${runName(run)}, median`,
      }))} />
      <figcaption className="sm mu">
        Shading shows each 40-path sample&apos;s nearest-rank p5–p95. Narrow bands may be visually indistinguishable. The chart scrolls horizontally, and exact values follow below.
      </figcaption>
    </figure> : <p>Chart coordinates unavailable at this amount scale. The exact table is available below.</p>}
    <div className="tw" role="region" tabIndex={0} aria-label="Monthly matched-condition closing cash">
      <table className="tbl sm">
        <caption>Monthly closing cash · USD · full 40-path populations, each condition separately</caption>
        <colgroup span={1} />{runs.map(run => <colgroup key={run.role} span={3} />)}
        <thead>
          <tr><th scope="col" rowSpan={2}>Month</th>{runs.map(run => <th key={run.role} scope="colgroup" colSpan={3}>{runName(run)}</th>)}</tr>
          <tr>{runs.flatMap(run => quantileFields.map(q => <th key={`${run.role}-${q}`} scope="col" className="r">{q}</th>))}</tr>
        </thead>
        <tbody>{base.rows.map((row, i) => <tr key={row.month}>
          <th scope="row" style={{ position: "sticky", left: 0, background: "var(--s1)" }}>{row.month}</th>
          {series.flatMap(({ run, rows }) => quantileFields.map(q =>
            <td key={`${run.role}-${q}`} className="num r">{scenarioMoney(rows[i][q])}</td>))}
        </tr>)}</tbody>
      </table>
    </div>
  </>;
}
