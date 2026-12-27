"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { BASELINE, usd, type Period } from "@/lib/m8/fixtures";
import { RESULT_KINDS } from "@/lib/m8/result-kind";
import { BASELINE_GROWTH, rateText, usdText } from "@/lib/site/runway-outcome";

/**
 * G02-S03 / G02-S04: month-end cash for the visitor's own result (24 bars) with the RUN-2291 sample
 * baseline as a dashed line. Negative bars are hatched as well as coloured, the first month below
 * zero is ringed and named in the text alternative, and an "Exact values table" toggle carries the
 * same two series. The drawing takes the width of its box at one unit per pixel, so its text has the
 * same size on a phone as on a wide screen.
 */
const H = 280, T = 14, B = 250;
const TEXT = 12;
const MONO = "JetBrains Mono, ui-monospace, monospace";

function step(range: number) {
  const raw = range / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
}
const axis = (v: number) => {
  const a = Math.abs(v);
  const text = a >= 1e6 ? `$${+(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `$${+(a / 1e3).toFixed(0)}k` : `$${a}`;
  return (v < 0 ? "−" : "") + text;
};

export function RunwayCashChart({
  periods,
  title,
  yourLabel = "Your result",
}: {
  periods: readonly Period[];
  title: string;
  yourLabel?: string;
}) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const [W, setW] = useState(640);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => { if (el.clientWidth) setW(el.clientWidth); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [view]);
  const uid = useId().replace(/:/g, "");
  const hatch = `hatch-${uid}`;
  const values = [...periods.map((p) => p.cash), ...BASELINE.map((p) => p.cash), 0];
  const s = step(Math.max(...values) - Math.min(...values) || 1);
  const lo = Math.floor(Math.min(...values) / s) * s;
  const hi = Math.ceil(Math.max(...values) / s) * s;
  const y = (v: number) => B - ((v - lo) / (hi - lo || 1)) * (B - T);
  const ticks: number[] = [];
  for (let v = lo; v <= hi + s / 2; v += s) ticks.push(v);
  // The longest axis amount sets the left margin: 0.6 em for each fixed-width character.
  const L = Math.max(...ticks.map((v) => axis(v).length)) * TEXT * 0.6 + 12;
  const R = W - 4;
  const slot = (R - L) / periods.length;
  const x = (i: number) => L + slot * i + slot / 2;
  const bw = slot * 0.64;
  const first = periods.find((p) => p.cash < 0);
  const firstIndex = first ? periods.indexOf(first) : -1;
  const baselinePath = BASELINE.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.cash).toFixed(1)}`).join(" ");
  const last = periods.at(-1)!;
  const baseLast = BASELINE[BASELINE.length - 1];
  const sample = `Sample baseline at ${rateText(BASELINE_GROWTH)} growth · ${RESULT_KINDS.demo_fixture.tag.toLowerCase()}`;
  const alt =
    `${title}, ${periods[0].label} to ${last.label}: ${yourLabel.toLowerCase()} as bars and the baseline as a dashed line (${sample}). ` +
    (first
      ? `${yourLabel} first goes below zero in ${first.label} at ${usdText(first.cash)}, ringed; bars below zero are hatched. `
      : `${yourLabel} stays at or above zero in every month. `) +
    `Closing cash ${last.label}: ${yourLabel.toLowerCase()} ${usdText(last.cash)}, baseline ${usdText(baseLast.cash)}. Exact values are in the table view.`;

  return (
    <figure className="card" style={{ padding: 20, margin: 0 }} aria-labelledby={`${uid}-t`}>
      <div className="row" style={{ justifyContent: "space-between", gap: 12 }}>
        <p id={`${uid}-t`} className="b sm">{title}</p>
        <div className="seg" role="group" aria-label={`${title}: view`}>
          <button type="button" aria-pressed={view === "chart"} onClick={() => setView("chart")}>Chart</button>
          <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}>Exact values table</button>
        </div>
      </div>
      {view === "chart" ? (
        <>
          <div ref={box} style={{ marginTop: 10 }}>
            <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={alt} style={{ display: "block", overflow: "visible" }}>
              <defs>
                <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width="6" height="6" fill="#B45309" />
                  <line x1="0" y1="0" x2="0" y2="6" stroke="#FDE7C3" strokeWidth="2.5" />
                </pattern>
              </defs>
              {ticks.map((v) => (
                <g key={v}>
                  <line x1={L} x2={R} y1={y(v)} y2={y(v)} stroke={v === 0 ? "#7180AC" : "#E2E5F0"} />
                  <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize={TEXT} fill="#5B6382" fontFamily={MONO}>{axis(v)}</text>
                </g>
              ))}
              {periods.map((p, i) => {
                const top = Math.min(y(p.cash), y(0));
                const h = Math.max(Math.abs(y(p.cash) - y(0)), 1);
                return <rect key={p.month} x={x(i) - bw / 2} y={top} width={bw} height={h} fill={p.cash < 0 ? `url(#${hatch})` : "#4F3FE0"} />;
              })}
              <path d={baselinePath} fill="none" stroke="#5B6382" strokeWidth="2" strokeDasharray="6 4" />
              {first && (
                <circle cx={x(firstIndex)} cy={y(first.cash)} r={Math.max(bw * 0.7, 9)} fill="none" stroke="#0B0E1A" strokeWidth="2" />
              )}
              <text x={L} y={H - 8} textAnchor="start" fontSize={TEXT} fill="#5B6382" fontFamily={MONO}>{periods[0].label}</text>
              <text className="rc-mid" x={x(11)} y={H - 8} textAnchor="middle" fontSize={TEXT} fill="#5B6382" fontFamily={MONO}>{periods[11]?.label}</text>
              <text x={R} y={H - 8} textAnchor="end" fontSize={TEXT} fill="#5B6382" fontFamily={MONO}>{last.label}</text>
            </svg>
          </div>
          <div className="row xs" style={{ gap: 16, marginTop: 6 }}>
            <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}><svg width="14" height="10" aria-hidden="true"><rect width="14" height="10" fill="#4F3FE0" /></svg>{yourLabel}</span>
            <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}><svg width="14" height="10" aria-hidden="true"><rect width="14" height="10" fill={`url(#${hatch})`} /></svg>Below zero (hatched)</span>
            <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}><svg width="22" height="6" aria-hidden="true"><line x1="0" y1="3" x2="22" y2="3" stroke="#5B6382" strokeWidth="2" strokeDasharray="5 3" /></svg>{sample}</span>
            {first && <span>Ringed: {first.label}, first month below zero</span>}
          </div>
        </>
      ) : (
        <div className="tw" role="region" tabIndex={0} aria-label={`${title}, exact values, scrolls sideways on small screens`} style={{ marginTop: 10 }}>
          <table className="tbl rc-t">
            <caption>Month-end cash, USD, {periods[0].label} – {last.label}. The baseline is a {RESULT_KINDS.demo_fixture.tag.toLowerCase()}.</caption>
            <thead>
              <tr>
                <th scope="col">Month</th>
                <th scope="col" className="r">{yourLabel}</th>
                <th scope="col" className="r">Sample baseline</th>
              </tr>
            </thead>
            <tbody>
              {periods.map((p, i) => (
                <tr key={p.month}>
                  <th scope="row" style={{ fontWeight: 500 }}><span style={{ whiteSpace: "nowrap" }}>{p.label}</span>{p === first ? " · first below zero" : ""}</th>
                  <td className="r num">{usd(p.cash)}</td>
                  <td className="r num">{usd(BASELINE[i].cash)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </figure>
  );
}
