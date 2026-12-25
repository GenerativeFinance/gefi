"use client";
import { useEffect, useId, useRef, useState } from "react";
import { usd } from "@/lib/m8/fixtures";
import type { RunSnapshot } from "@/lib/m8/model-workspace";
import { runName } from "@/lib/m8/run-name";
import { RunLabel } from "./run-label";

const H = 240, L = 72, T = 12, B = 212;
// A printed report sets darker --series-* colours for white paper (m8.css).
const STYLES = [
  { stroke: "var(--series-1, #8B7CFF)", dash: undefined },
  { stroke: "var(--series-2, #4CC38A)", dash: "6 4" },
  { stroke: "var(--series-3, #F2A93B)", dash: "2 4" },
  { stroke: "var(--series-4, #E26D8F)", dash: "8 3 2 3" },
] as const;
const axis = (v: number) => {
  const a = Math.abs(v);
  const text = a >= 1e6 ? `${+(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${+(a / 1e3).toFixed(0)}k` : `${a}`;
  return (v < 0 ? "−" : "") + text;
};

/**
 * G02-S09 / G02-S10: month-end cash for up to three runs as lines, with an "Exact values table"
 * toggle that carries the same series (month as row header, one column per run). Below 400 px the
 * table is shown by default; the Chart button remains. On a phone the drawing takes the width it has,
 * so its labels keep their size and no month is cut off.
 */
export function MonthEndCashChart({
  title,
  series,
  valuesBelow = false,
}: {
  title: string;
  series: readonly { run: RunSnapshot; role: string }[];
  /** The section around the chart lists the same monthly values, so the chart is always shown, as a figure of that section, without a toggle. */
  valuesBelow?: boolean;
}) {
  const [tableChosen, setTable] = useState(false);
  const table = tableChosen && !valuesBelow;
  const Box = valuesBelow ? "figure" : "section";
  const box = useRef<HTMLElement>(null);
  const [W, setWidth] = useState(640);
  const R = W - 12;
  const uid = useId().replace(/:/g, "");
  useEffect(() => {
    if (window.matchMedia("(max-width: 399px)").matches) setTable(true);
    setWidth(Math.min(640, Math.max(220, box.current!.clientWidth - 2)));
  }, []);
  const periods = series[0].run.periods;
  const values = [0, ...series.flatMap((s) => s.run.periods.map((p) => p.cash))];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const y = (v: number) => B - ((v - lo) / (hi - lo || 1)) * (B - T);
  const x = (i: number) => L + ((R - L) * i) / Math.max(periods.length - 1, 1);
  const describe = series
    .map((s) => {
      const first = s.run.periods.find((p) => p.cash < 0);
      return `${s.role} ${runName(s.run)} closes ${periods.at(-1)!.label} at ${usd(s.run.periods.at(-1)!.cash)} USD${first ? `, first below zero ${first.label}` : ", never below zero"}`;
    })
    .join("; ");
  return (
    <Box ref={box} className="col" aria-labelledby={`chart-h-${uid}`} style={{ minWidth: 0, maxWidth: 860 }}>
      <div className="row">
        <h3 className="b sm" id={`chart-h-${uid}`}>{title}</h3>
        {!valuesBelow && (
          <>
            <span className="sp" />
            <button type="button" className="btn s" aria-pressed={!table} onClick={() => setTable(false)}>
              Chart
            </button>
            <button type="button" className="btn s" aria-pressed={table} onClick={() => setTable(true)} aria-controls={`chart-table-${uid}`}>
              Exact values table
            </button>
          </>
        )}
      </div>
      <div className="tw" role="region" tabIndex={0} aria-labelledby={`chart-h-${uid}`} hidden={table} style={{ minWidth: 0 }}>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ minWidth: W, display: "block" }} role="img"
          aria-label={`${title}, USD, ${periods[0].label} to ${periods.at(-1)!.label}: ${describe}.`}>
          <line x1={L} x2={R} y1={y(0)} y2={y(0)} stroke="currentColor" strokeOpacity="0.5" />
          <text x={L - 6} y={y(0) + 4} textAnchor="end" fontSize="12" fill="currentColor">0</text>
          <text x={L - 6} y={y(hi) + 10} textAnchor="end" fontSize="12" fill="currentColor">{axis(hi)}</text>
          {lo < 0 && <text x={L - 6} y={y(lo)} textAnchor="end" fontSize="12" fill="currentColor">{axis(lo)}</text>}
          <text x={L} y={H - 6} fontSize="12" fill="currentColor">{periods[0].label}</text>
          <text x={R} y={H - 6} textAnchor="end" fontSize="12" fill="currentColor">{periods.at(-1)!.label}</text>
          {series.map((s, i) => (
            <polyline key={s.run.id} fill="none" stroke={STYLES[i % STYLES.length].stroke} strokeWidth="2.5"
              strokeDasharray={STYLES[i % STYLES.length].dash}
              points={s.run.periods.map((p, j) => `${x(j).toFixed(1)},${y(p.cash).toFixed(1)}`).join(" ")} />
          ))}
        </svg>
      </div>
      {!table && <ul className="row sm" aria-label="Chart key" style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {series.map((s, i) => (
          <li key={s.run.id}>
            <svg width="24" height="8" aria-hidden="true">
              <line x1="0" x2="24" y1="4" y2="4" stroke={STYLES[i % STYLES.length].stroke} strokeWidth="2.5"
                strokeDasharray={STYLES[i % STYLES.length].dash} />
            </svg>{" "}
            {s.role} · <RunLabel run={s.run} />
          </li>
        ))}
      </ul>}
      {!valuesBelow && <div className="tw" role="region" tabIndex={0} aria-labelledby={`chart-cap-${uid}`} id={`chart-table-${uid}`} hidden={!table}>
        <table className="tbl fit">
          <caption id={`chart-cap-${uid}`}>{title} · exact values · USD, month-end</caption>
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
