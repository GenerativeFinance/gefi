"use client";

import { useEffect, useRef, useState } from "react";
import { CONTROLLED_PAIR_SHA256, CONTROLLED_PAIR_SOURCE, monthlyClosingQuantiles, receiptsReduction, verifyControlledPair, type ControlledPair } from "@/lib/m8/scenario-controlled-comparison";
import { scenarioMoney } from "@/lib/m8/scenario-reference";

type Read = { kind: "loading" } | { kind: "failed"; message: string } | { kind: "ready"; pair: ControlledPair };
export function ScenarioControlledComparison() {
  const [read, setRead] = useState<Read>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [pathIndex, setPathIndex] = useState(0);
  const [swapped, setSwapped] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const failure = useRef<HTMLParagraphElement>(null);
  const pending = useRef(false);
  useEffect(() => {
    const abort = new AbortController(); pending.current = true; setRead({ kind: "loading" });
    void (async () => {
      try {
        const response = await fetch("/scenario-stress-worked-pair.json", { cache: "no-store", signal: abort.signal });
        if (!response.ok) throw new Error("Recorded stress comparison could not be loaded.");
        const pair = await verifyControlledPair(new Uint8Array(await response.arrayBuffer()));
        if (!abort.signal.aborted) setRead({ kind: "ready", pair });
      } catch (error) {
        if (!abort.signal.aborted) setRead({ kind: "failed", message: error instanceof Error ? error.message : "Recorded comparison unavailable." });
      } finally { if (!abort.signal.aborted) pending.current = false; }
    })();
    return () => abort.abort();
  }, [attempt]);
  useEffect(() => {
    if (read.kind === "failed") failure.current?.focus();
    else if (read.kind === "ready" && attempt > 0) heading.current?.focus();
  }, [read, attempt]);

  const pair = read.kind === "ready" ? read.pair : null;
  const base = pair ? pair.variants[swapped ? "normal" : "stress"] : null;
  const comparison = pair ? pair.variants[swapped ? "stress" : "normal"] : null;
  const baseName = swapped ? "No stress" : "Stress every month";
  const comparisonName = swapped ? "Stress every month" : "No stress";
  return <section className="card col" style={{ minWidth: 0, maxWidth: "100%" }} aria-labelledby="controlled-pair-title" id="controlled-stress-comparison">
    <h2 className="b" id="controlled-pair-title" tabIndex={-1} ref={heading}>One changed assumption · recorded synthetic comparison</h2>
    <p className="sm">Same cashflow-generator-1.3.1, invented 60-month unit-test history through December 2024, January–June 2025 horizon, 40 paths and seed 7. Only the six future stress flags change. This is a computed worked example, not a registered holdout run, real history or future forecast.</p>
    <p className="xs mu">These two recorded outputs are independent of your configuration request above and the separate 1.3.0 registered study. Editing a request does not recalculate this comparison. New generation and private export remain unavailable.</p>
    {read.kind === "loading" && <p role="status">Loading the recorded matched pair. Comparison values are withheld.</p>}
    {read.kind === "failed" && <p role="alert" ref={failure} tabIndex={-1} className="call bad sm" style={{ overflowWrap: "anywhere" }}>{read.message} Both outputs, charts and download are withheld; no fallback pair was selected.</p>}
    {read.kind !== "ready" && <button className="btn" type="button" aria-disabled={read.kind === "loading"} onClick={() => { if (!pending.current) { pending.current = true; setAttempt(n => n + 1); } }}>Retry recorded stress comparison</button>}
    {pair && base && comparison && <>
      <p className="sm"><b>{receiptsReduction(pair)} lower mean six-month receipts under stress</b>, rounded to one decimal percentage point. This is a response of the fitted synthetic fixture to its stress flag, not a probability, calibrated real-world estimate or investment recommendation. The history is deliberately regular; its narrow path spread does not establish predictive accuracy.</p>
      <div className="row"><span className="sm">Base: <b>{baseName}</b> · Comparison: <b>{comparisonName}</b></span><button className="btn" type="button" onClick={() => setSwapped(v => !v)}>Swap recorded stress comparison</button></div>
      <p className="sm" role="status">Median cumulative operating net difference, <b>base minus comparison</b>: {scenarioMoney(BigInt(base.output.cumulativeNetMinorQuantiles["0.5"]) - BigInt(comparison.output.cumulativeNetMinorQuantiles["0.5"]))}. Subtracted in exact integer minor units before display; this metric excludes opening cash.</p>
      <div className="tw" role="region" tabIndex={0} aria-label="Controlled stress comparison quantiles" style={{ minWidth: 0, width: "100%", maxWidth: "100%" }}><table className="tbl sm"><caption>January–June 2025 cumulative operating net · USD · nearest-rank quantiles, 40 paths per condition</caption><thead><tr><th scope="col">Role / condition</th><th scope="col">p5 USD</th><th scope="col">p50 USD</th><th scope="col">p95 USD</th><th scope="col">Cash crossings</th></tr></thead><tbody>{[{ role: "Base", label: baseName, item: base }, { role: "Comparison", label: comparisonName, item: comparison }].map(row => <tr key={row.role}><th scope="row" style={{ whiteSpace: "normal" }}>{row.role} · {row.label}</th>{(["0.05", "0.5", "0.95"] as const).map(q => <td key={q}>{scenarioMoney(row.item.output.cumulativeNetMinorQuantiles[q])}</td>)}<td>{row.item.output.projectedZeroCash.pathsCrossing} of 40 retained synthetic paths</td></tr>)}</tbody></table></div>
      <MonthlyPair pair={pair} />
      <label className="col sm">Paired trajectory to inspect<select className="btn" value={pathIndex} onChange={event => setPathIndex(Number(event.target.value))}>{Array.from({ length: 40 }, (_, i) => <option key={i} value={i}>Path {i + 1} · same recorded draw index, both conditions</option>)}</select></label>
      <div className="tw" role="region" tabIndex={0} aria-label="Exact paired synthetic cash paths" style={{ minWidth: 0, width: "100%", maxWidth: "100%" }}><table className="tbl sm"><caption>Path {pathIndex + 1} · exact USD · previous cash + receipts − payments = closing cash, each condition separately</caption><thead><tr><th scope="col">Month</th><th scope="col">No-stress receipts</th><th scope="col">No-stress payments</th><th scope="col">No-stress closing</th><th scope="col">Stress receipts</th><th scope="col">Stress payments</th><th scope="col">Stress closing</th></tr></thead><tbody>{pair.variants.normal.output.horizonMonths.map((m, i) => <tr key={m}><th scope="row" style={{ position: "sticky", left: 0, background: "var(--s1)" }}>{m}</th>{(["normal", "stress"] as const).flatMap(condition => (["receiptsMinor", "paymentsMinor", "closingCashMinor"] as const).map(field => <td key={`${condition}-${field}`}>{scenarioMoney(pair.variants[condition].output.paths[pathIndex][field][i])}</td>))}</tr>)}</tbody></table></div>
      <details><summary>Matched inputs, output identities and execution provenance</summary><dl className="kvs sm"><dt>Source</dt><dd className="any">{pair.id} · <a href={`https://github.com/GenerativeFinance/gefi/blob/${CONTROLLED_PAIR_SOURCE}/platform/services/quant-engine/tests/test_cashflow_generator.py`}>Existing synthetic unit-test fixture</a></dd><dt>Only changed field</dt><dd>condition: six false flags → six true flags. Identical complete history, opening 50,000.00 USD, currency, method, horizon, sample count and seed.</dd><dt>Normal configuration / output SHA-256</dt><dd className="any">{pair.variants.normal.output.configurationSha256}<br />{pair.variants.normal.outputSha256}</dd><dt>Stress configuration / output SHA-256</dt><dd className="any">{pair.variants.stress.output.configurationSha256}<br />{pair.variants.stress.outputSha256}</dd><dt>Shared history / file SHA-256</dt><dd className="any">{pair.sharedHistorySha256}<br />{CONTROLLED_PAIR_SHA256}</dd><dt>Actual producer runtime</dt><dd>{pair.runtime.implementation} {pair.runtime.python} · {pair.runtime.system} / {pair.runtime.machine}, reported by the supplied worked-evidence producer.</dd><dt>Scope</dt><dd>computationStatus: computed; experimentStatus: not_run. caller_declared_not_registry_verified; unsupported_complete_workload. No workload proof, privacy or hardware assurance.</dd><dt>Static runway</dt><dd>Unbounded under the last-observed-month burn definition, not unlimited funding or this generated cash trajectory.</dd></dl><ul className="sm">{pair.variants.normal.output.limitations.map(text => <li key={text}>{text}</li>)}</ul></details>
      <a className="btn" href="/scenario-stress-worked-pair.json" download="gefi-eng28-synthetic-stress-pair.json">Download the recorded synthetic worked pair</a>
      <p className="xs mu">Public invented unit-test history and both recorded outputs with provenance; no customer data, new request result or extra license grant. Existing repository publication terms apply. The admitted study snapshot&apos;s private/raw/derived-artifact rights are not inferred from this separate public fixture.</p>
    </>}
  </section>;
}

function MonthlyPair({ pair }: { pair: ControlledPair }) {
  const normal = monthlyClosingQuantiles(pair.variants.normal.output), stress = monthlyClosingQuantiles(pair.variants.stress.output);
  const all = [...normal, ...stress].flatMap(row => [row.p5, row.p50, row.p95]);
  const safe = all.every(v => v >= -BigInt(Number.MAX_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER));
  const lo = Math.min(0, ...all.map(Number)), hi = Math.max(1, ...all.map(Number));
  const x = (i: number) => 70 + i * 104;
  const y = (value: bigint) => 185 - (Number(value) - lo) / (hi - lo) * 160;
  const points = (rows: typeof normal, field: "p5" | "p50" | "p95") => rows.map((r, i) => `${x(i)},${y(r[field])}`).join(" ");
  return <>
    {safe ? <figure><div className="tw" role="region" tabIndex={0} aria-label="Controlled synthetic closing-cash quantile chart"><svg viewBox="0 0 640 230" width="100%" style={{ minWidth: 640, display: "block" }} role="img" aria-label="Matched normal and stressed synthetic closing-cash monthly p5 to p95 bands and p50 lines; exact USD values follow in a table.">{[{ rows: normal, color: "var(--prit)", dash: undefined }, { rows: stress, color: "var(--wa)", dash: "8 4" }].map((series, i) => <g key={i}><polygon points={`${points(series.rows, "p5")} ${[...series.rows].map((row, index) => `${x(index)},${y(row.p95)}`).reverse().join(" ")}`} fill={series.color} opacity=".15" /><polyline points={points(series.rows, "p50")} fill="none" stroke={series.color} strokeWidth="2.5" strokeDasharray={series.dash} /></g>)}<text x="10" y="14" fill="var(--mu)" fontSize="12">Closing cash · USD · common axis starts at zero</text><text x="12" y="185" fill="var(--mu)" fontSize="12">0</text>{normal.map((row, i) => <text key={row.month} x={x(i)} y="215" textAnchor="middle" fill="var(--mu)" fontSize="12">{row.month}</text>)}</svg></div><figcaption className="xs mu">No stress: solid purple median; stress: dashed yellow median. Shading is each 40-path sample&apos;s nearest-rank p5–p95, not a calibrated future coverage interval. Narrow bands may be visually indistinguishable; use the exact table. Chart scrolls horizontally; it does not shrink its labels.</figcaption></figure> : <p>Chart coordinates unavailable at this amount scale; exact table retained.</p>}
    <div className="tw" role="region" tabIndex={0} aria-label="Monthly matched-condition closing cash"><table className="tbl sm"><caption>Monthly closing cash · USD · full 40-path populations, each condition separately</caption><thead><tr><th scope="col">Month</th><th scope="col">Normal p5</th><th scope="col">Normal p50</th><th scope="col">Normal p95</th><th scope="col">Stress p5</th><th scope="col">Stress p50</th><th scope="col">Stress p95</th></tr></thead><tbody>{normal.map((row, i) => <tr key={row.month}><th scope="row" style={{ position: "sticky", left: 0, background: "var(--s1)" }}>{row.month}</th>{[row.p5, row.p50, row.p95, stress[i].p5, stress[i].p50, stress[i].p95].map((v, j) => <td key={j}>{scenarioMoney(v)}</td>)}</tr>)}</tbody></table></div>
  </>;
}
