"use client";

import { useId, useState } from "react";
import { axisTicks, labelledPoints } from "@/lib/m8/chart-axis";
import { ChartKey, useChartWidth, ValueLines } from "./chart-parts";

const HEIGHT = 264, LEFT = 64, TOP = 14, BOTTOM = 230;
const STYLES = [
  { stroke: "var(--series-1, #8B7CFF)", dash: undefined }, { stroke: "var(--series-2, #4CC38A)", dash: "6 4" },
  { stroke: "var(--series-3, #F2A93B)", dash: "2 4" }, { stroke: "var(--series-4, #E26D8F)", dash: "8 3 2 3" },
] as const;
export const MAX_LINES = STYLES.length;
/** `text` is the value as the table shows it. `plot` only places the point and is null where the model gave no value. */
export type ChartLine = { name: string; points: { x: string; plot: number | null; text: string }[] };

/** Lines over one shared axis, or bars from zero for dated payments, which have no value between two dates. A missing value leaves a gap. The exact values are in the table that the caller shows below. */
export function ModelRunChart({ title, unit, lines, payments = false }: { title: string; unit: string; lines: ChartLine[]; payments?: boolean }) {
  const [region, width] = useChartWidth(280), id = useId(), [at, setAt] = useState<number | null>(null);
  const labels = [...new Set(lines.flatMap(line => line.points.map(point => point.x)))];
  if (labels.every(label => /^-?\d+$/.test(label))) labels.sort((a, b) => Number(a) - Number(b)); else labels.sort();
  const drawn = lines.slice(0, MAX_LINES).map((line, index) => ({ ...line, ...STYLES[index]!, by: new Map(line.points.map(point => [point.x, point])) }));
  const values = drawn.flatMap(line => line.points.flatMap(point => point.plot === null ? [] : [point.plot]));
  if (!labels.length || !values.length) return <p className="text-sm">There is no value to draw for this choice.</p>;
  const right = width - 40, ticks = axisTicks(values), low = ticks[0]!, high = ticks.at(-1)!;
  const x = (index: number) => LEFT + (payments ? 24 : 0) + (right - LEFT - (payments ? 48 : 0)) * index / Math.max(labels.length - 1, 1);
  const y = (value: number) => BOTTOM - (value - low) / (high - low || 1) * (BOTTOM - TOP);
  const segments = (line: (typeof drawn)[number]) => {
    const parts: string[][] = [[]];
    labels.forEach((label, index) => {
      const plot = line.by.get(label)?.plot;
      if (plot === null || plot === undefined) parts.push([]); else parts.at(-1)!.push(`${x(index).toFixed(1)},${y(plot).toFixed(1)}`);
    });
    return parts.filter(part => part.length);
  };
  const edge = (line: (typeof drawn)[number]) => { const known = labels.map(label => line.by.get(label)).filter(point => point && point.plot !== null); return [known[0], known.at(-1)]; };
  const describe = drawn.map(line => { const [first, last] = edge(line); return first && last ? `${line.name}: ${first.text} at ${first.x}, ${last.text} at ${last.x}` : `${line.name}: no values`; }).join("; ");
  const move = (clientX: number, box: DOMRect) => setAt(Math.min(labels.length - 1, Math.max(0, Math.round((clientX - box.left - LEFT) / ((right - LEFT) / Math.max(labels.length - 1, 1))))));
  return <figure className="min-w-0 space-y-2" aria-labelledby={`${id}-title`}>
    <figcaption id={`${id}-title`} className="text-sm font-semibold">{title}{unit && <span className="font-normal text-slate-400"> · {unit}</span>}</figcaption>
    <div ref={region} className="overflow-x-auto" role="region" tabIndex={0} aria-label={`${title}, chart`}>
      <svg viewBox={`0 0 ${width} ${HEIGHT}`} width={width} height={HEIGHT} role="img" aria-label={`${title}${unit ? `, ${unit}` : ""}. ${describe}.`} style={{ display: "block" }}
        onPointerMove={event => move(event.clientX, event.currentTarget.getBoundingClientRect())} onPointerLeave={() => setAt(null)}>
        <ValueLines ticks={ticks} y={y} left={LEFT} right={right} />
        {labelledPoints(labels.length, right - LEFT, 84).map(index => <g key={labels[index]}>
          <line x1={x(index)} x2={x(index)} y1={BOTTOM} y2={BOTTOM + 5} stroke="currentColor" strokeOpacity="0.6" />
          <text x={x(index)} y={HEIGHT - 12} textAnchor="middle" fontSize="12" fill="currentColor">{labels[index]}</text>
        </g>)}
        {at !== null && <line x1={x(at)} x2={x(at)} y1={TOP} y2={BOTTOM} stroke="currentColor" strokeOpacity="0.5" />}
        {payments ? drawn.map((line, index) => labels.map((label, place) => { const plot = line.by.get(label)?.plot, left = x(place) + (index - drawn.length / 2) * 10 + 1;
          return plot === null || plot === undefined ? null : <rect key={`${line.name}-${label}`} x={left} width="8" y={Math.min(y(plot), y(0))} height={Math.max(Math.abs(y(plot) - y(0)), 1)} fill={line.stroke} />; }))
          : drawn.map(line => segments(line).map((points, index) => points.length === 1
          ? <circle key={`${line.name}-${index}`} cx={points[0]!.split(",")[0]} cy={points[0]!.split(",")[1]} r="4" fill={line.stroke} />
          : <polyline key={`${line.name}-${index}`} fill="none" stroke={line.stroke} strokeWidth="2.5" strokeDasharray={line.dash} points={points.join(" ")} />))}
      </svg>
    </div>
    <p className="min-h-5 break-words text-xs text-slate-300" aria-hidden="true">{at === null ? "Point at the chart to read one place." : `${labels[at]} · ${drawn.map(line => `${line.name}: ${line.by.get(labels[at]!)?.text ?? "No value"}`).join(" · ")}`}</p>
    {drawn.length > 1 && <ChartKey items={drawn.map(line => ({ id: line.name, text: line.name,
      mark: <line x1="0" x2="24" y1="6" y2="6" stroke={line.stroke} strokeWidth="2.5" strokeDasharray={line.dash} /> }))} />}
  </figure>;
}
