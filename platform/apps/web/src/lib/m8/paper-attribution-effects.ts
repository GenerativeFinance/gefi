// G04-S06 (#1545): why PF-01's November 2026 return differs from benchmark BM-01, split into allocation, selection and
// interaction (Brinson-Fachler) over two groups. Pure and deterministic, computed from the same demo journal and
// month-end closes as novemberAttribution. The grouping is a demo choice of this page: PF-01's cash sits with its bond
// fund because BM-01 holds no cash. It is not the output of platform/evaluation/paper_portfolio.py, which keeps cash
// in a group of its own and withholds the split when the benchmark has no such group.
import { MONTH_ENDS, MONTH_END_CLOSES, benchmarkReturns, dayMonthYear, novemberAttribution, positionsAt } from "./paper-portfolio-history.ts";

const START = MONTH_ENDS.length - 2, END = MONTH_ENDS.length - 1;
const BOND = "BND", SHARE_FUND = "VTI";

export type EffectGroup = {
  name: string; weight: number; benchWeight: number; ret: number; benchRet: number;
  allocation: number; selection: number; interaction: number;
};
export type AttributionEffects = {
  ok: true; ret: number; benchRet: number; active: number; groups: EffectGroup[];
  allocation: number; selection: number; interaction: number;
  /** The shown active return less the three shown effects: what rounding each to two decimals leaves over (a fraction). */
  rounding: number;
};
export type EffectsWithheld = { ok: false; reason: string };

/** Hundredths of a percentage point, as shown. Rounds the size, so +x and −x read alike and there is no −0. */
const shown = (fraction: number) => Math.sign(fraction) * Math.round(Number(Math.abs(fraction * 100).toFixed(2)) * 100) || 0;

/** The three effects, or the reason they are withheld. A missing close or benchmark is never read as zero. */
export function attributionEffects({ closes = MONTH_END_CLOSES, benchmark = true }: { closes?: typeof MONTH_END_CLOSES; benchmark?: boolean } = {}): AttributionEffects | EffectsWithheld {
  const held = Object.entries(positionsAt(MONTH_ENDS[START]).shares).filter(([, qty]) => qty).map(([symbol]) => symbol);
  const missing = held.flatMap(symbol => [START, END].filter(i => closes[symbol]?.[i] == null).map(i => `${symbol} has no ${dayMonthYear(MONTH_ENDS[i])} close`));
  if (missing.length) return { ok: false, reason: `${missing.join("; ")}. The split needs a start and an end price for every holding.` };
  if (!benchmark || benchmarkReturns(closes)[END] === null)
    return { ok: false, reason: "The BM-01 benchmark is not supplied. The split compares PF-01 with it group by group." };

  const month = novemberAttribution(closes);
  const fundReturn = (symbol: string) => month.rows.find(r => r.symbol === symbol)!.ret;
  const group = (name: string, rows: typeof month.rows, cashWeight: number, benchWeight: number, benchRet: number): EffectGroup => {
    const weight = rows.reduce((s, r) => s + r.weight, 0) + cashWeight;
    const ret = rows.reduce((s, r) => s + r.contribution, 0) / weight; // Cash earned nothing in the month.
    return { name, weight, benchWeight, ret, benchRet,
      allocation: (weight - benchWeight) * (benchRet - month.benchRet), selection: benchWeight * (ret - benchRet), interaction: (weight - benchWeight) * (ret - benchRet) };
  };
  const groups = [
    group("Shares", month.rows.filter(r => r.symbol !== BOND), 0, 0.8, fundReturn(SHARE_FUND)),
    group("Bonds and cash", month.rows.filter(r => r.symbol === BOND), month.cashWeight, 0.2, fundReturn(BOND)),
  ];
  const sum = (key: "allocation" | "selection" | "interaction") => groups.reduce((s, g) => s + g[key], 0);
  const allocation = sum("allocation"), selection = sum("selection"), interaction = sum("interaction"), active = month.ret - month.benchRet;
  return { ok: true, ret: month.ret, benchRet: month.benchRet, active, groups, allocation, selection, interaction,
    rounding: (shown(active) - shown(allocation) - shown(selection) - shown(interaction)) / 10_000 };
}

/** What the attribution page shows for one of its example states. `null`: nothing, not even that a split exists. */
export type EffectsView = { kind: "figures"; retained: boolean; effects: AttributionEffects } | { kind: "withheld"; label: "Withheld" | "Not calculated for this month"; reason: string } | null;

export function effectsForState(state: string): EffectsView {
  const withheld = (reason: string): EffectsView => ({ kind: "withheld", label: "Withheld", reason });
  const from = (opts: Parameters<typeof attributionEffects>[0], retained = false): EffectsView => {
    const effects = attributionEffects(opts);
    return effects.ok ? { kind: "figures", retained, effects } : withheld(effects.reason);
  };
  switch (state) {
    case "month": return from({});
    case "offline": return from({}, true);
    case "missing": return from({ closes: { ...MONTH_END_CLOSES, NVDA: MONTH_END_CLOSES.NVDA.map((c, i) => i === START ? null : c) } });
    case "nobenchmark": return from({ benchmark: false });
    case "insufficient": return withheld("Only one valuation exists. The split needs a start and an end valuation.");
    case "traded": return { kind: "withheld", label: "Not calculated for this month", reason: "The split is worked out for November 2026 only. September 2026 includes purchases." };
    default: return null;
  }
}
