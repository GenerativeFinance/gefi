"use client";
import { useEffect, useId, useState } from "react";
import { chartDescription, formatSigned, type Chart } from "@/lib/m8/g08-board";
import styles from "./g08-screen.module.css";

/**
 * A grouped bar chart with an "Exact values table" view carrying the same series. The chart is one image whose
 * text alternative lists every value; the table needs no pointer. Narrow screens (≤ 360 px) open on the table.
 */
export function G08Chart({ chart, level = 2 }: { chart: Chart; level?: 2 | 3 }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const id = useId();
  useEffect(() => {
    if (window.matchMedia("(max-width: 360px)").matches) setView("table");
  }, []);
  const Heading = `h${level}` as const;
  const values = chart.series.flatMap(s => s.values);
  const max = Math.max(0, ...values), min = Math.min(0, ...values);
  const span = max - min || 1;
  const W = 720, H = 240, pad = 24, groupW = (W - pad * 2) / chart.labels.length, barW = Math.max(4, (groupW - 6) / chart.series.length);
  const y = (v: number) => pad + ((max - v) / span) * (H - pad * 2);
  const fmt = (v: number) => formatSigned(v, { plus: chart.signed, decimals: chart.decimals });
  return <section className="card col" aria-labelledby={`${id}-h`}>
    <div className="ch"><Heading id={`${id}-h`} className="b">{chart.title}</Heading>
      <div className="row" role="group" aria-label={`${chart.title}: view`}>
        <button type="button" className="btn s" aria-pressed={view === "chart"} onClick={() => setView("chart")}>Chart</button>
        <button type="button" className="btn s" aria-pressed={view === "table"} onClick={() => setView("table")}>Exact values table</button>
      </div>
    </div>
    {view === "chart" ? <>
      <svg className={styles.chart} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={chartDescription(chart)} preserveAspectRatio="none">
        <line x1={pad} x2={W - pad} y1={y(0)} y2={y(0)} stroke="currentColor" strokeOpacity=".5" />
        {chart.labels.map((label, i) => <g key={label}>
          {chart.series.map((s, j) => {
            const v = s.values[i], top = Math.min(y(v), y(0)), h = Math.max(1, Math.abs(y(v) - y(0)));
            const x = pad + i * groupW + 3 + j * barW;
            return <rect key={s.name} x={x} y={top} width={barW - 2} height={h} className={j === 0 ? styles.s0 : styles.s1}
              strokeWidth={chart.mark === i && j === 0 ? 2 : 0} stroke="currentColor" />;
          })}
        </g>)}
      </svg>
      <p className="row xs mu" aria-hidden="true" style={{ justifyContent: chart.labels.length <= 4 ? "space-around" : "space-between" }}>
        {(chart.labels.length <= 4 ? chart.labels : [chart.labels[0], chart.labels[chart.labels.length - 1]]).map(l => <span key={l}>{l}</span>)}</p>
      <ul className={`row xs ${styles.legend}`} aria-hidden="true">{chart.series.map((s, j) => <li key={s.name}><span className={`${styles.swatch} ${j === 0 ? styles.s0 : styles.s1}`} />{j === 0 ? "First bar" : "Second bar"} · {s.name}</li>)}</ul>
    </> : <div className="tw" role="region" tabIndex={0} aria-label={`${chart.title}: exact values`}>
      <table className="tbl fit"><caption className="sm mu">{chart.title} · {chart.unit}</caption>
        <thead><tr><th scope="col">{chart.period}</th>{chart.series.map(s => <th scope="col" key={s.name}>{s.name}</th>)}</tr></thead>
        <tbody>{chart.labels.map((label, i) => <tr key={label}><th scope="row">{label}</th>{chart.series.map(s => <td key={s.name} className="mono">{fmt(s.values[i])}</td>)}</tr>)}</tbody>
      </table></div>}
    {chart.note && <p className="sm mu">{chart.note}</p>}
  </section>;
}
