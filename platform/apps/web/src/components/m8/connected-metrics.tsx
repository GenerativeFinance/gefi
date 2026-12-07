"use client";

import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import {
  chartBars,
  connectedResult,
  exactRepresentation,
  METRIC_SPECS,
  METRIC_STATES,
  amountText,
  moneyText,
  parseGrowth,
  RATE_INPUTS,
  rateText,
  rateWithUnit,
  SOURCE_LABEL,
} from "@/lib/m8/metric-display";
import { percentText } from "@/lib/m8/model-workspace";

const BASELINE_GROWTH = RATE_INPUTS.find((a) => a.id === "A-03")!.value;

/**
 * Connected example for the component sheet (#96): one baseline cash result drives the rate
 * display, the metric cards, the chart and its table. Editing growth recalculates in the browser.
 */
export function ConnectedMetrics() {
  const [draft, setDraft] = useState(percentText(BASELINE_GROWTH));
  const [growth, setGrowth] = useState(BASELINE_GROWTH);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("Showing the baseline: 6.00% monthly revenue growth.");
  const input = useRef<HTMLInputElement>(null);
  const ids = { field: useId(), hint: useId(), err: useId(), chart: useId(), chartDesc: useId() };
  const result = useMemo(() => connectedResult(growth), [growth]);
  const chart = useMemo(() => chartBars(result.rows), [result]);
  const exact = exactRepresentation(growth);

  const apply = (event: FormEvent) => {
    event.preventDefault();
    const entry = parseGrowth(draft);
    if (!entry.ok) {
      setError(entry.error);
      input.current?.focus();
      return;
    }
    setError(null);
    setGrowth(entry.fraction);
    const next = connectedResult(entry.fraction);
    setStatus(`Recalculated with ${rateText(entry.fraction)} monthly revenue growth (stored ${entry.fraction}). Closing cash ${next.closing}; runway ${next.runway}.`);
  };
  const reset = () => {
    setDraft(percentText(BASELINE_GROWTH));
    setGrowth(BASELINE_GROWTH);
    setError(null);
    setStatus("Back to the baseline: 6.00% monthly revenue growth.");
  };

  return (
    <section className="card" aria-labelledby="h-connected" data-testid="connected-metrics">
      <div className="ch">
        <h3 id="h-connected">Connected example · baseline cash result</h3>
        <span className="chip sim">Simulated in this browser</span>
      </div>
      <p className="sm mu">Source: {SOURCE_LABEL}. Every figure below comes from one result object, so the cards, chart and table cannot disagree.</p>

      <div className="g2" style={{ marginTop: "12px", alignItems: "start" }}>
        <div className="col" style={{ gap: "8px" }}>
          <h4 className="sec">Rates · stored as fractions, shown as percentages</h4>
          <div className="tw" tabIndex={0} role="region" aria-label="Rate inputs, stored and displayed">
            <table className="tbl fit" data-testid="rate-table">
              <caption className="xs mu" style={{ captionSide: "bottom", textAlign: "left", padding: "8px 12px" }}>Rate inputs of ASM-0007 v4: stored fraction and displayed percentage</caption>
              <thead><tr><th scope="col">Input</th><th scope="col" className="r">Displayed</th><th scope="col" className="r">Stored</th></tr></thead>
              <tbody>
                {RATE_INPUTS.map((a) => {
                  const value = a.id === "A-03" ? growth : a.value;
                  return (
                    <tr key={a.id} data-rate={a.id}>
                      <th scope="row" style={{ fontWeight: 400, whiteSpace: "normal" }}><span className="mono xs mu">{a.id}</span> {a.name}</th>
                      <td className="r" data-displayed>{rateWithUnit(value, a.unit)}</td>
                      <td className="r mono" data-stored>{String(value)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <form className="col" style={{ gap: "8px" }} onSubmit={apply} noValidate aria-label="Edit monthly revenue growth">
          <h4 className="sec">Analyst edit</h4>
          <label htmlFor={ids.field} className="sm b">Revenue growth (A-03), % per month</label>
          <span id={ids.hint} className="xs mu">Type percentage points: 3 means 3% per month and is stored as 0.03.</span>
          <div className="row" style={{ gap: "8px" }}>
            <input
              ref={input}
              id={ids.field}
              className="btn"
              inputMode="decimal"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-describedby={error ? `${ids.hint} ${ids.err}` : ids.hint}
              aria-invalid={error ? true : undefined}
              style={{ width: "8em" }}
            />
            <button className="btn p" type="submit">Recalculate</button>
            <button className="btn" type="button" onClick={reset}>Reset to baseline</button>
          </div>
          {error && <p id={ids.err} className="sm bad-t" role="alert" data-testid="growth-error">{error}</p>}
          <p className="sm" role="status" data-testid="growth-status">{status}</p>
          <details data-testid="exact-representation">
            <summary className="sm">Inspect the exact representation</summary>
            <dl className="kvs xs" style={{ marginTop: "8px" }}>
              <dt>Stored value</dt><dd className="mono" data-exact="stored">{exact.stored}</dd>
              <dt>Percentage points</dt><dd className="mono">{exact.percentagePoints}</dd>
              <dt>Nearest binary64</dt><dd className="mono" data-exact="binary64">{exact.binary64}</dd>
              <dt>As exported</dt><dd className="mono" style={{ wordBreak: "break-all" }}>{exact.json}</dd>
              <dt>Rounding</dt><dd>Display rounds to 2 decimal places of percent. The calculation uses the stored value unrounded.</dd>
            </dl>
          </details>
        </form>
      </div>

      <div className="g3" style={{ marginTop: "16px" }} data-testid="connected-kpis">
        {([["closing", result.closing], ["runway", result.runway], ["low", result.low]] as const).map(([key, value]) => {
          const spec = METRIC_SPECS[key];
          return (
            <div key={key} className="kpi" data-metric={key}>
              <div className="kl">{spec.label} · {rateText(growth)} growth</div>
              <div className="kv">{value}</div>
              <div className="ks">{spec.unit} · {spec.period} · {spec.id}</div>
              <details className="xs" style={{ marginTop: "6px" }}>
                <summary>Metric definition</summary>
                <dl className="kvs xs" style={{ marginTop: "6px" }}>
                  <dt>Represents</dt><dd>{spec.represents}</dd>
                  <dt>Precision</dt><dd>{spec.precision}</dd>
                  <dt>Source</dt><dd>{SOURCE_LABEL}</dd>
                </dl>
              </details>
            </div>
          );
        })}
      </div>

      <figure style={{ margin: "16px 0 0" }}>
        <svg
          viewBox="0 0 720 220"
          width="100%"
          role="img"
          aria-labelledby={ids.chart}
          aria-describedby={ids.chartDesc}
          data-testid="cash-chart"
          style={{ display: "block", maxHeight: "240px" }}
          preserveAspectRatio="none"
        >
          <title id={ids.chart}>{`Month-end cash, ${result.rows[0].label} to ${result.rows[result.rows.length - 1].label}, at ${rateText(growth)} monthly revenue growth`}</title>
          <desc id={ids.chartDesc}>{`Closing cash ${result.closing}. ${result.belowZero ? `Cash first goes below zero in ${result.belowZero}.` : "Cash stays at or above zero in every month."} The table below lists every value.`}</desc>
          {chart.bars.map((b) => (
            <rect key={b.label} x={b.x} y={b.y} width={b.width} height={b.height} rx={1.5} fill={b.negative ? "var(--bad)" : "var(--pri)"} data-month={b.label} data-value={moneyText(b.value)} />
          ))}
          <line x1={0} x2={720} y1={chart.zeroY} y2={chart.zeroY} stroke="var(--mu)" strokeWidth={1} />
        </svg>
        <figcaption className="xs mu row" style={{ gap: "14px", marginTop: "6px" }}>
          <span><span aria-hidden="true" style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: "var(--pri)", marginRight: 6 }} />Month-end cash at or above zero</span>
          <span><span aria-hidden="true" style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: "var(--bad)", marginRight: 6 }} />Below zero</span>
          <span>Line: zero. USD, whole dollars.</span>
        </figcaption>
      </figure>

      <details style={{ marginTop: "10px" }} data-testid="cash-table">
        <summary className="sm">Table of the same values (24 months)</summary>
        <div className="tw" tabIndex={0} role="region" aria-label="Month-end cash table, scrolls if needed" style={{ marginTop: "8px", maxHeight: "360px", overflowY: "auto" }}>
          <table className="tbl fit">
            <caption className="xs mu" style={{ captionSide: "bottom", textAlign: "left", padding: "8px 12px" }}>Net cash flow and month-end cash, USD whole dollars, at {rateText(growth)} monthly revenue growth</caption>
            <thead><tr><th scope="col">Month</th><th scope="col" className="r">Net cash flow, USD</th><th scope="col" className="r">Month-end cash, USD</th></tr></thead>
            <tbody>
              {result.rows.map((r) => (
                <tr key={r.label} data-month={r.label}>
                  <th scope="row" style={{ fontWeight: 400 }}>{r.label}</th>
                  <td className="r mono">{amountText(r.net)}</td>
                  <td className="r mono" data-value={moneyText(r.cash)}>{amountText(r.cash)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <h4 className="sec" style={{ marginTop: "18px" }}>Metric states</h4>
      <p className="xs mu">Zero is a measured value. Missing, failed and restricted never show 0 or a bare unit; stale shows the value with its cause.</p>
      <div className="g3" style={{ marginTop: "8px" }} data-testid="metric-states">
        {METRIC_STATES.map((s) => (
          <div key={s.state} className="kpi" data-state={s.state}>
            <div className="kl row" style={{ justifyContent: "space-between", gap: "6px" }}><span>Closing cash</span><span className={`chip ${s.tone}`}>{s.label}</span></div>
            <div className="kv">{s.value}</div>
            <div className="ks">{s.note}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
