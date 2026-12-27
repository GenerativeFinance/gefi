"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { axisLabels } from "@/lib/m8/chart-axis";

/**
 * The width a chart's scroll region offers, at least `min`. Drawn at that real size, the labels of a chart keep
 * their 12 px on every screen; below `min` the region scrolls sideways. Paper is wider than a phone, so a chart is
 * printed from at least 640 px; m8.css fits it to the sheet.
 */
export function useChartWidth(min: number) {
  const region = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const fitScreen = () => {
      const offered = region.current?.clientWidth;
      if (offered) setWidth(Math.max(min, offered)); // A hidden region offers nothing; the last width stays.
    };
    const fitPaper = () => flushSync(() => setWidth((screen) => Math.max(640, screen)));
    const observer = new ResizeObserver(fitScreen);
    observer.observe(region.current!);
    window.addEventListener("beforeprint", fitPaper);
    window.addEventListener("afterprint", fitScreen);
    return () => {
      observer.disconnect();
      window.removeEventListener("beforeprint", fitPaper);
      window.removeEventListener("afterprint", fitScreen);
    };
  }, [min]);
  return [region, width] as const;
}

/** Horizontal gridlines with their value at the left end. The zero line is the strongest. */
export function ValueLines({ ticks, unit, y, left, right }: {
  ticks: readonly number[]; unit?: string; y: (value: number) => number; left: number; right: number;
}) {
  const labels = axisLabels(ticks, unit);
  return <g fontSize="12" fill="currentColor">
    {ticks.map((value, i) => <g key={value}>
      <line x1={left} x2={right} y1={y(value)} y2={y(value)} stroke="currentColor" strokeOpacity={value ? 0.2 : 0.6} />
      <text x={left - 8} y={y(value) + 4} textAnchor="end">{labels[i]}</text>
    </g>)}
  </g>;
}

/** The key under a chart: every mark beside the words for it. */
export function ChartKey({ items }: { items: readonly { id: string; mark: ReactNode; text: ReactNode }[] }) {
  return <ul className="row sm" aria-label="Chart key" style={{ listStyle: "none", padding: 0, margin: 0, gap: "4px 20px" }}>
    {items.map((item) => <li key={item.id} className="row" style={{ flexWrap: "nowrap" }}>
      <svg width="24" height="12" aria-hidden="true" style={{ flex: "none" }}>{item.mark}</svg>
      <span>{item.text}</span>
    </li>)}
  </ul>;
}
