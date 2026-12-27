"use client";
// G04-S06 (#1545): the attribution page with its allocation, selection and interaction split under the holding table.
import { effectsForState, type AttributionEffects } from "@/lib/m8/paper-attribution-effects";
import { formatPp } from "@/lib/m8/paper-portfolio-tools";
import type { BoardScreen } from "@/lib/m8/paper-portfolio-board";
import { BoardTableView, PaperBoardScreen, useBoardState, type BoardNavItem } from "./paper-board-screen";
import styles from "./paper-board.module.css";

export function PaperAttributionPage({ screen, initialState, nav }: { screen: BoardScreen; initialState: string; nav: BoardNavItem[] }) {
  const [key, setKey] = useBoardState(screen, initialState, "state");
  return <PaperBoardScreen screen={screen} screenKey="attribution" stateKey={key} onStateChange={setKey} nav={nav}
    afterCards={<EffectsSection state={key} />} />;
}

function EffectsSection({ state }: { state: string }) {
  const view = effectsForState(state);
  if (!view) return null;
  return <section className="col" aria-labelledby="pf-effects-h" data-testid="attribution-effects">
    <h2 className="b" id="pf-effects-h">Why the return differs from the benchmark</h2>
    {view.kind === "withheld"
      ? <div className={`${styles.status} ${styles.warn}`}>
        <h3>{view.label}</h3>
        <p>{view.reason} Allocation, selection and interaction are not shown as zero.</p>
      </div>
      : <EffectTables effects={view.effects} retained={view.retained} />}
  </section>;
}

function EffectTables({ effects: e, retained }: { effects: AttributionEffects; retained: boolean }) {
  const percent = (fraction: number) => `${formatPp(fraction)}%`;
  const weight = (fraction: number) => `${(fraction * 100).toFixed(2)}%`;
  return <>
    <p className={styles.bar}><span className="chip ol">Demo data</span> November 2026 · Brinson-Fachler by group{retained && <span className="chip wa">Retained copy · not refreshed</span>}</p>
    <p className="sm">PF-01 returned {percent(e.ret)} and BM-01 returned {percent(e.benchRet)}. This table splits the difference into three effects.</p>
    <BoardTableView label="Allocation, selection and interaction, November 2026" minW="560px" cols={["Effect", "Points (pp)", "What it measures"]} rows={[
      ["Allocation", formatPp(e.allocation), "Holding more or less in each group than BM-01"],
      ["Selection", formatPp(e.selection), "How each group did against the same group in BM-01"],
      ["Interaction", formatPp(e.interaction), "Both together: a different weight in a group that did better or worse"],
      ["Rounding", formatPp(e.rounding), "Left over because each effect is shown to two decimals"],
      ["Difference from BM-01", formatPp(e.active), "The four rows above add up to this"],
    ]} />
    <BoardTableView label="Effects by group, November 2026" minW="820px" cols={["Group", "PF-01 weight", "BM-01 weight", "PF-01 return", "BM-01 return", "Allocation (pp)", "Selection (pp)", "Interaction (pp)"]}
      rows={e.groups.map(g => [g.name, weight(g.weight), weight(g.benchWeight), percent(g.ret), percent(g.benchRet), formatPp(g.allocation), formatPp(g.selection), formatPp(g.interaction)])} />
    <p className="sm mu">Shares are VTI, MSFT, AAPL, NVDA and GOOGL, compared with VTI. Bonds and cash are BND and cash, compared with BND. This grouping is a choice made for this demo. BM-01 holds no cash, so the effect of holding cash is counted inside bonds and cash.</p>
    <p className="sm mu">These figures differ from “Active contribution” in the holding table because the method differs. That table multiplies each holding’s active weight by its own return. Both reach the same difference from BM-01. Cells are rounded one by one, so group figures can differ from the effect totals by 0.01.</p>
  </>;
}
