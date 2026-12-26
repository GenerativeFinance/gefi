"use client";

import { useEffect, useId, useState } from "react";
import styles from "./g10-reference.module.css";
import { sharedScale, viewAnnouncement, wholeDollars, type G10Chart } from "@/lib/m8/g10-components";

const COLOURS = ["#6D5BFF", "#7CB4FF", "#FBBF24"];
const W = 720, H = 300, LEFT = 86, RIGHT = 12, TOP = 16, BOTTOM = 34;

/**
 * G10-S03 (#96, #99): one chart and its exact values table, one press apart and equal in rank. Both read the same
 * series on one shared scale. A missing month is a gap marked “?” in the chart and “— missing” in the table; it is
 * never drawn as zero. The reading sentence is always shown, whichever view is open.
 */
export function ExactValues({ chart }: { chart: G10Chart }) {
  const id = useId();
  const [view, setView] = useState<"chart" | "table">("chart");
  const [status, setStatus] = useState("");
  useEffect(() => {
    // 320 px: the exact values table is the default view.
    if (window.matchMedia("(max-width: 360px)").matches) setView("table");
  }, []);
  const choose = (next: "chart" | "table") => { setView(next); setStatus(viewAnnouncement(next, chart)); };
  const { min, max } = sharedScale(chart.series);
  const span = max - min || 1;
  const y = (value: number) => TOP + ((max - value) / span) * (H - TOP - BOTTOM);
  const group = (W - LEFT - RIGHT) / chart.labels.length;
  const bar = (group * 0.78) / chart.series.length;
  const zero = y(0);
  const short = (label: string) => label.split(" ")[0];
  return <section className="col" style={{ gap: "10px" }} aria-labelledby={`${id}-title`} data-g10-exact>
    <h2 id={`${id}-title`} style={{ fontSize: "16px" }}>{chart.title}</h2>
    <p id={`${id}-reading`} className="sm" data-g10-reading>{chart.note}</p>
    <div className={styles.switch} role="group" aria-label="View">
      <button type="button" className={`btn ${styles.target}`} aria-pressed={view === "chart"} onClick={() => choose("chart")}>Chart</button>
      <button type="button" className={`btn ${styles.target}`} aria-pressed={view === "table"} onClick={() => choose("table")}>Exact values table</button>
    </div>
    <p className="sm mu" role="status" aria-live="polite" data-g10-view-status>{status}</p>
    <ul className={styles.legend} aria-label="Runs shown">
      {chart.series.map((series, index) => <li key={series.name}><span aria-hidden="true" style={{ background: COLOURS[index] }} />{series.name}</li>)}
    </ul>
    {view === "chart" ? <div className={styles.region} role="region" tabIndex={0} aria-label="Chart, scrolls if needed"><svg className={styles.chart} style={{ minWidth: W }} viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={`${id}-title`} aria-describedby={`${id}-reading`} data-g10-chart>
      {[max, 0, min].filter((v, i, all) => all.indexOf(v) === i).map((value) => <g key={value}>
        <line x1={LEFT} x2={W - RIGHT} y1={y(value)} y2={y(value)} stroke={value === 0 ? "#A3AAC2" : "#262C45"} strokeWidth={value === 0 ? 1.5 : 1} />
        <text x={LEFT - 6} y={y(value) + 4} textAnchor="end" fontSize="12" fill="#A3AAC2">{wholeDollars(value, { plus: true })}</text>
      </g>)}
      {chart.labels.map((label, m) => {
        const x0 = LEFT + m * group + group * 0.11;
        return <g key={label} data-month={label}>
          {chart.series.map((series, s) => {
            const value = series.values[m];
            const x = x0 + s * bar;
            if (value === null) return <text key={series.name} x={x + bar / 2} y={zero - 4} textAnchor="middle" fontSize="12" fill="#FBBF24" data-missing={series.name}>?</text>;
            const top = Math.min(y(value), zero), height = Math.max(Math.abs(y(value) - zero), 1);
            return <rect key={series.name} x={x} y={top} width={Math.max(bar - 1, 1)} height={height} fill={COLOURS[s]} data-series={series.name} data-value={value} />;
          })}
          {chart.mark === m && chart.series[0]?.values[m] != null && <circle cx={x0 + bar / 2} cy={y(chart.series[0].values[m]!)} r={Math.max(bar, 7)} fill="none" stroke="#F1F3FC" strokeWidth="2" data-mark={label} />}
          <text x={LEFT + m * group + group / 2} y={H - 12} textAnchor="middle" fontSize="12" fill="#A3AAC2">{short(label)}</text>
        </g>;
      })}
    </svg></div> : <div className={styles.region} role="region" tabIndex={0} aria-label="Exact values table, scrolls if needed">
      <table data-g10-values>
        <caption>{chart.title} · {chart.unit} · {chart.labels[0]} to {chart.labels[chart.labels.length - 1]}</caption>
        <thead><tr><th scope="col">{chart.period}</th>{chart.series.map((series) => <th key={series.name} scope="col" className={styles.num}>{series.name}</th>)}</tr></thead>
        <tbody>{chart.labels.map((label, m) => <tr key={label} data-mark={chart.mark === m || undefined}>
          <th scope="row">{label}{chart.mark === m ? ` · first below zero for ${chart.series[0]?.name}` : ""}</th>
          {chart.series.map((series) => {
            const value = series.values[m];
            return <td key={series.name} className={styles.num} data-value={value ?? "missing"}>{value === null ? "— missing" : wholeDollars(value, { plus: true })}</td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>}
  </section>;
}
