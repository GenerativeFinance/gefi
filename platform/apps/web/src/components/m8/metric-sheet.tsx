"use client";
import { useMemo, useState } from "react";
import { ASM_0007_V4 } from "@/lib/m8/fixtures";
import { initialRuns, parsePercent } from "@/lib/m8/model-workspace";
import {
  STATE_LABEL,
  assumptionSpec,
  closingCashSpec,
  displayMetric,
  quarterEndCash,
  type MetricSpec,
  type Reading,
} from "@/lib/m8/metric-display";
import styles from "./metric-sheet.module.css";

const SOURCE = "ASM-0007 v4";
const RATES = ["A-03", "A-04", "A-06"] as const;

function MetricCard({ testid, spec, reading }: { testid: string; spec: MetricSpec; reading: Reading }) {
  const d = displayMetric(spec, reading);
  const tone = d.state === "failed" || d.state === "restricted" ? " bad" : d.state === "stale" ? " wa" : d.state === "missing" ? "" : " ok";
  return (
    <div className="kpi col" data-testid={testid} data-state={d.state} style={{ gap: 6, background: "#0B0E1A" }}>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <span className="kl">{spec.label}</span>
        <span className={`chip${tone}`}>{STATE_LABEL[d.state]}</span>
      </div>
      <div className="kv mono" data-testid={`${testid}-value`}>{d.text}</div>
      <div className="ks">{d.scope}</div>
      <p className="xs mu">{d.reason ?? d.rounding}</p>
    </div>
  );
}

/** #96: one display contract for rates, money and states, shown on the baseline cash calculation. */
export function MetricSheet() {
  const run = useMemo(() => initialRuns().find((r) => r.id === "RUN-2291")!, []);
  const downside = useMemo(() => initialRuns().find((r) => r.id === "RUN-2292")!, []);
  const rows = useMemo(() => quarterEndCash(run.periods, run.id), [run]);
  const [entry, setEntry] = useState("3");
  const parsed = parsePercent(entry);
  const valid = Number.isFinite(parsed);
  const growthSpec = assumptionSpec(ASM_0007_V4.find((a) => a.id === "A-03")!, "Local edit · not saved");
  const edited = valid ? displayMetric(growthSpec, { state: "measured", value: parsed }) : null;

  const top = Math.max(0, ...rows.map((r) => r.value));
  const bottom = Math.min(0, ...rows.map((r) => r.value));
  const span = top - bottom || 1;
  const W = 640, H = 220, pad = 28, bar = (W - pad * 2) / rows.length;
  const y = (v: number) => pad + ((top - v) / span) * (H - pad * 2);

  return (
    <section className="card col" aria-labelledby="h-metric" style={{ gap: 16 }} data-testid="metric-sheet">
      <div className="ch"><h3 id="h-metric">Financial metrics: one display contract</h3></div>
      <p className="sm mu">
        Every metric declares its representation, unit or currency, period, display precision and source. The same
        formatter serves the workspace, review packet and report export. Rounding is for display only and is
        described next to the value.
      </p>

      <div className="tw" role="region" tabIndex={0} aria-labelledby="cap-rates">
        <table className={`tbl ${styles.stack}`}>
          <caption id="cap-rates">Baseline rate inputs from {SOURCE}: stored value and what every view shows</caption>
          <thead>
            <tr><th scope="col">Input</th><th scope="col">Stored value</th><th scope="col">Shown</th><th scope="col">Period</th><th scope="col">Precision</th></tr>
          </thead>
          <tbody>
            {RATES.map((id) => {
              const a = ASM_0007_V4.find((x) => x.id === id)!;
              const spec = assumptionSpec(a, SOURCE);
              const d = displayMetric(spec, { state: "measured", value: a.value });
              return (
                <tr key={id} data-testid={`rate-${id}`}>
                  <th scope="row">{id} {a.name}</th>
                  <td data-label="Stored value" className="mono">{d.exact}</td>
                  <td data-label="Shown" className="mono">{d.text}</td>
                  <td data-label="Period">{spec.period}</td>
                  <td data-label="Precision">{spec.precision} decimal places of a percent</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className={styles.pair}>
        <div className="col" style={{ gap: 6 }}>
          <h4 className="sm b">Analyst: edit a rate</h4>
          <label className="sm b" htmlFor="metric-edit">A-03 Revenue growth (% per month)</label>
          <p className="xs mu" id="metric-edit-hint">Enter percentage points, for example 3 or 2.5. It is stored as a fraction.</p>
          {!valid && <p className="xs bad-t" id="metric-edit-error">Enter a number of percentage points, such as 3 or 2.5.</p>}
          <input
            id="metric-edit"
            className="btn"
            inputMode="decimal"
            value={entry}
            aria-invalid={!valid}
            aria-describedby={`metric-edit-hint${valid ? "" : " metric-edit-error"}`}
            onChange={(e) => setEntry(e.target.value)}
          />
          <p className="sm" role="status" data-testid="metric-edit-result">
            {edited ? <>Shown as <b className="mono">{edited.text}</b>; stored as <span className="mono">{edited.exact}</span>.</> : "Nothing stored until the entry is a number."}
          </p>
        </div>
        <div className="col" style={{ gap: 6 }}>
          <h4 className="sm b">Engineer: inspect the exact representation</h4>
          <details data-testid="metric-inspect">
            <summary className="sm">Exact stored value for A-03</summary>
            <pre className="mono xs" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: "8px 0 0" }}>
              {JSON.stringify({ id: "A-03", unit: "%/month", representation: "fraction", value: valid ? parsed : null }, null, 2)}
            </pre>
            {edited && <p className="xs mu">{edited.rounding}</p>}
          </details>
        </div>
      </div>

      <div className="col" style={{ gap: 8 }}>
        <h4 className="sm b">Value states</h4>
        <div className={styles.cards}>
          <MetricCard testid="metric-measured" spec={closingCashSpec(run.id)} reading={{ state: "measured", value: run.periods.at(-1)!.cash }} />
          <MetricCard
            testid="metric-zero"
            spec={assumptionSpec(ASM_0007_V4.find((a) => a.id === "A-06")!, "Flat-cost scenario (demo)")}
            reading={{ state: "measured", value: 0 }}
          />
          <MetricCard
            testid="metric-stale"
            spec={closingCashSpec(downside.id)}
            reading={{ state: "stale", value: downside.periods.at(-1)!.cash, reason: "A-03 was edited after this run. Rerun to refresh; the value shown is the recorded one." }}
          />
          <MetricCard testid="metric-missing" spec={closingCashSpec("RUN-2293")} reading={{ state: "missing", reason: "No run exists for this scenario yet. Nothing is shown in its place." }} />
          <MetricCard testid="metric-failed" spec={closingCashSpec("RUN-2294")} reading={{ state: "failed", reason: "The calculation failed: A-02 was missing. No value was produced." }} />
          <MetricCard
            testid="metric-restricted"
            spec={{ ...closingCashSpec("RUN-3107"), source: "SME Credit Pilot · RUN-3107" }}
            reading={{ state: "restricted", reason: "Restricted to SME Credit Pilot members. The value is withheld, not zero." }}
          />
        </div>
      </div>

      <figure className="col" style={{ gap: 8, margin: 0 }} data-testid="metric-chart">
        <figcaption className="sm b" id="metric-chart-cap">Closing cash at each quarter end · {run.id} · USD</figcaption>
        <svg viewBox={`0 0 ${W} ${H}`} className={styles.chart} role="img" aria-labelledby="metric-chart-cap metric-chart-desc">
          <desc id="metric-chart-desc">
            Bar chart of the {rows.length} values in the table below, from {rows[0].label} ({rows[0].text}) to {rows.at(-1)!.label} ({rows.at(-1)!.text}).
          </desc>
          <line x1={pad} x2={W - pad} y1={y(0)} y2={y(0)} stroke="#353D60" />
          {rows.map((r, i) => {
            const top0 = Math.min(y(r.value), y(0));
            return (
              <g key={r.label} data-label={r.label} data-value={r.value}>
                <rect x={pad + i * bar + 6} y={top0} width={bar - 12} height={Math.abs(y(r.value) - y(0))} fill="#6D5BFF" rx={3} />
                <text x={pad + i * bar + bar / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="#A3AAC2">{r.label}</text>
              </g>
            );
          })}
        </svg>
        <div className="tw" role="region" tabIndex={0} aria-labelledby="cap-chart-table">
          <table className={`tbl ${styles.stack}`}>
            <caption id="cap-chart-table">The same values as a table</caption>
            <thead><tr><th scope="col">Quarter end</th><th scope="col">Closing cash</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} data-testid="metric-chart-row" data-value={r.value}>
                  <th scope="row">{r.label}</th>
                  <td className="mono" data-label="Closing cash">{r.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </figure>
      <p className="xs mu">
        Kinds of evidence stay separate: a reconciliation, a statistical evaluation, a human decision and a data
        permission each keep their own badge and type. A formatted metric is none of them.
      </p>
    </section>
  );
}
