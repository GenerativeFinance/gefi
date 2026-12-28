import { runFor, RUNS } from "@/lib/site/runway-example";

/**
 * Month-end cash of the three sample scenarios, on the landing page and in the worked example. Drawn from the same
 * rows as their tables. The lines stretch with the page; the axis and the note are page text, so a phone shows them
 * at the same size as a wide screen.
 */
const TICKS = [6, 4, 2, 0, -2]; // USD millions, top to bottom
const [TOP, BOTTOM] = [TICKS[0], TICKS[TICKS.length - 1]];
const LINES = {
  light: { baseline: "#4F3FE0", downside: "#B45309", upside: "#1D4ED8", grid: "#E2E5F0", zero: "#7180AC" },
  dark: { baseline: "#B3AAFF", downside: "#E8A33D", upside: "#7CB4FF", grid: "#262C45", zero: "#4A5170" },
};
const DASHES = { baseline: undefined, downside: "6 4", upside: "2 4" };

const months = RUNS[0].periods;
const x = (index: number) => (index / (months.length - 1)) * 100;
const y = (millions: number) => ((TOP - millions) / (TOP - BOTTOM)) * 100;
const at = (index: number, cash: number) => `${x(index).toFixed(2)},${y(cash / 1e6).toFixed(2)}`;

export function SampleCashChart({ theme, label, describedBy }: { theme: keyof typeof LINES; label: string; describedBy?: string }) {
  const colour = LINES[theme];
  const short = runFor("downside").firstNegative!;
  return (
    <div className="sc">
      <div className="sc-y" aria-hidden="true">
        {TICKS.map((v) => <span key={v} style={{ top: `${y(v)}%` }}>{v < 0 ? "−" : ""}${Math.abs(v)}M</span>)}
      </div>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={label} aria-describedby={describedBy} fill="none" strokeWidth="2.5" strokeLinejoin="round">
        {TICKS.map((v) => <path key={v} d={`M0,${y(v)}H100`} stroke={v === 0 ? colour.zero : colour.grid} strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
        {RUNS.map((run) => (
          <path key={run.key} d={`M${run.periods.map((p, i) => at(i, p.cash)).join("L")}`} stroke={colour[run.key]} strokeDasharray={DASHES[run.key]} vectorEffect="non-scaling-stroke" />
        ))}
        <path d={`M${at(short.month - 1, short.cash)}h.01`} stroke={colour.downside} strokeWidth="10" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <p className="sc-note" style={{ color: colour.downside }}>Downside: cash below zero, {short.label}</p>
      <div className="sc-x" aria-hidden="true">
        <span>{months[0].label}</span><span className="rc-mid" style={{ left: `${x(11)}%` }}>{months[11].label}</span><span>{months[months.length - 1].label}</span>
      </div>
    </div>
  );
}
