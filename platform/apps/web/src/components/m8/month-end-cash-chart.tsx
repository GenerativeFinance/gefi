"use client";
import { useEffect, useId, useState } from "react";
import { axisTicks, labelledPoints } from "@/lib/m8/chart-axis";
import { usd } from "@/lib/m8/fixtures";
import type { RunSnapshot } from "@/lib/m8/model-workspace";
import { runName } from "@/lib/m8/run-name";
import { ChartKey, useChartWidth, ValueLines } from "./chart-parts";
import { RunLabel } from "./run-label";

const H = 264, L = 60, T = 14, B = 230;
// A printed report sets darker --series-* colours for white paper (m8.css).
const STYLES = [
  { stroke: "var(--series-1, #8B7CFF)", dash: undefined },
  { stroke: "var(--series-2, #4CC38A)", dash: "6 4" },
  { stroke: "var(--series-3, #F2A93B)", dash: "2 4" },
  { stroke: "var(--series-4, #E26D8F)", dash: "8 3 2 3" },
] as const;
const PRESSED = { background: "var(--pris)", borderColor: "var(--prit)" };

/**
 * G02-S09 / G02-S10: month-end cash for up to three runs as lines, with an "Exact values table"
 * toggle that carries the same series (month as row header, one column per run). The title states
 * quantity, unit, period and source runs; the first month below zero of each run is ringed and named
 * in the key. Below 400 px the table is shown by default; the Chart button remains.
 */
export function MonthEndCashChart({
  series,
  valuesBelow = false,
}: {
  series: readonly { run: RunSnapshot; role: string }[];
  /** The section around the chart lists the same monthly values, so the chart is always shown, as a figure of that section, without a toggle. */
  valuesBelow?: boolean;
}) {
  const [tableChosen, setTable] = useState(false);
  const table = tableChosen && !valuesBelow;
  const Box = valuesBelow ? "figure" : "section";
  const [region, W] = useChartWidth(240);
  const R = W - 38; // The last month fits also with the text spacing a reader may set.
  const uid = useId().replace(/:/g, "");
  useEffect(() => {
    if (window.matchMedia("(max-width: 399px)").matches) setTable(true);
  }, []);
  const periods = series[0].run.periods;
  const last = periods.at(-1)!;
  const lines = series.map((s, i) => ({ ...s, ...STYLES[i % STYLES.length], below: s.run.periods.findIndex((p) => p.cash < 0) }));
  const ticks = axisTicks(series.flatMap((s) => s.run.periods.map((p) => p.cash)));
  const lo = ticks[0];
  const y = (v: number) => B - ((v - lo) / (ticks.at(-1)! - lo || 1)) * (B - T);
  const x = (i: number) => L + ((R - L) * i) / Math.max(periods.length - 1, 1);
  const period = `${periods[0].label}–${last.label}`;
  const title = `Month-end cash, USD · ${period} · ${series.map((s) => runName(s.run)).join(" · ")}`;
  const firstBelow = (i: number) => (i < 0 ? "never below zero" : `first below zero ${periods[i].label}`);
  const describe = lines
    .map((s) => `${s.role} ${runName(s.run)} closes ${last.label} at ${usd(s.run.periods.at(-1)!.cash)} USD, ${firstBelow(s.below)}`)
    .join("; ");
  return (
    <Box className="col" aria-labelledby={`chart-h-${uid}`} style={{ minWidth: 0, maxWidth: 860 }}>
      <div className="row">
        <h3 className="b sm" id={`chart-h-${uid}`}>{title}</h3>
        {!valuesBelow && (
          <>
            <span className="sp" />
            <button type="button" className="btn s" style={table ? undefined : PRESSED} aria-pressed={!table} onClick={() => setTable(false)}>
              Chart
            </button>
            <button type="button" className="btn s" style={table ? PRESSED : undefined} aria-pressed={table} onClick={() => setTable(true)} aria-controls={`chart-table-${uid}`}>
              Exact values table
            </button>
          </>
        )}
      </div>
      <div ref={region} className="tw" role="region" tabIndex={0} aria-labelledby={`chart-h-${uid}`} hidden={table} style={{ minWidth: 0 }}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ display: "block" }} role="img"
          aria-label={`Month-end cash, USD, ${periods[0].label} to ${last.label}: ${describe}.`}>
          <ValueLines ticks={ticks} y={y} left={L} right={R} />
          {labelledPoints(periods.length, R - L, 72).map((i) => (
            <g key={periods[i].month}>
              <line x1={x(i)} x2={x(i)} y1={B} y2={B + 5} stroke="currentColor" strokeOpacity="0.6" />
              <text x={x(i)} y={H - 12} textAnchor="middle" fontSize="12" fill="currentColor">{periods[i].label}</text>
            </g>
          ))}
          {lines.map((s) => (
            <polyline key={s.run.id} fill="none" stroke={s.stroke} strokeWidth="2.5" strokeDasharray={s.dash}
              points={s.run.periods.map((p, j) => `${x(j).toFixed(1)},${y(p.cash).toFixed(1)}`).join(" ")} />
          ))}
          {lines.filter((s) => s.below >= 0).map((s) => (
            <circle key={s.run.id} cx={x(s.below)} cy={y(s.run.periods[s.below].cash)} r="7" fill="none" stroke={s.stroke} strokeWidth="2.5" />
          ))}
        </svg>
      </div>
      {!table && <ChartKey items={lines.map((s) => ({
        id: s.run.id,
        mark: <line x1="0" x2="24" y1="6" y2="6" stroke={s.stroke} strokeWidth="2.5" strokeDasharray={s.dash} />,
        text: <>{s.role} · <RunLabel run={s.run} /> · {firstBelow(s.below)}{s.below >= 0 && " (ringed)"}</>,
      }))} />}
      {!valuesBelow && <div className="tw" role="region" tabIndex={0} aria-labelledby={`chart-cap-${uid}`} id={`chart-table-${uid}`} hidden={!table}>
        <table className="tbl fit">
          <caption id={`chart-cap-${uid}`}>Month-end cash, USD · {period} · exact values</caption>
          <thead>
            <tr>
              <th scope="col">Month</th>
              {series.map((s) => (
                <th scope="col" className="r" key={s.run.id}>
                  {s.role} · <RunLabel run={s.run} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {periods.map((p, i) => (
              <tr key={p.month}>
                <th scope="row">{p.label}</th>
                {series.map((s) => (
                  <td className="num r" key={s.run.id}>{usd(s.run.periods[i].cash)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
    </Box>
  );
}
