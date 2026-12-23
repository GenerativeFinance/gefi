"use client";

import { stateOf, type BoardScreen, type Definition } from "@/lib/m8/g07-board";
import {
  BoardActions, BoardDefinitions, BoardHeading, BoardNav, BoardStateBanner, BoardStateIndex, BoardTable, HeldPanel,
} from "./g07-board";

/**
 * G07-S12 / S13 / S14 · Gated decision concepts. Each screen explains a held commercial function,
 * who decides it and what it needs. The held action is rendered but inert (aria-disabled, no
 * handler that does anything, no request). The screen's other states are explanations, so all
 * of them are produced here and none needs a service.
 */
export function HeldDecisionPage({ screen, defs, requested, here, nav, reason }: {
  screen: BoardScreen; defs: readonly Definition[]; requested: string; here: string; nav: string; reason: string;
}) {
  const live = screen.states.map((s) => s.key);
  const current = live.includes(requested) ? stateOf(screen, requested) : screen.states[0];
  return (
    <div className="col">
      <BoardNav current={nav} />
      <BoardHeading screen={screen} chips={<span className="chip wa">Held · owner decision</span>} />
      <BoardStateBanner state={current} demo={false} here={here} live={live} />
      <BoardTable label={screen.tableLabel ?? "Elements"} cols={screen.cols ?? []} rows={screen.rows ?? []} minW={screen.minW} testId="held-elements" />
      {screen.gate && <HeldPanel gate={screen.gate} reason={reason} />}
      <BoardActions actions={screen.actions ?? []} />
      <BoardStateIndex screen={screen} live={live} here={here} current={current.key} explanations />
      <BoardDefinitions defs={defs} />
    </div>
  );
}
