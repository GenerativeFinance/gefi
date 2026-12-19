// G05 · Developer work (#94): read the board fixture and work out what one state shows.
// Server-side only: the pages pass a single screen to the client view, so the whole fixture never ships to the browser.
import board from "./developer-board.json" with { type: "json" };
import type { BoardCard, BoardChart, BoardScreen, BoardState, Pair, Row, ScreenKey } from "./developer-board-types.ts";

interface Board { identity: string; flow: [string, ScreenKey][]; screens: Record<ScreenKey, BoardScreen> }
const BOARD = board as unknown as Board;

export const BOARD_IDENTITY = BOARD.identity;

export function getScreen(key: ScreenKey): BoardScreen {
  return BOARD.screens[key];
}

/** The requested state, or the screen's first state when none (or an unknown one) is asked for. */
export function resolveState(screen: BoardScreen, requested: unknown): { state: BoardState; unknown: boolean } {
  const wanted = typeof requested === "string" ? requested : undefined;
  const found = wanted ? screen.states.find((state) => state.key === wanted) : undefined;
  return { state: found ?? screen.states[0], unknown: wanted !== undefined && !found };
}

export interface StateView {
  ctx: string;
  chip: string;
  identity: string;
  kv: Pair[];
  cards: BoardCard[];
  rows: Row[];
  chart: BoardChart | null;
}

/** Merge a state's overrides over the screen ("frame by state" in the spec). */
export function stateView(screen: BoardScreen, state: BoardState): StateView {
  return {
    ctx: state.ctxHere ?? screen.ctx,
    chip: state.chip ?? screen.chip,
    identity: state.identity ?? screen.identity ?? BOARD.identity,
    kv: state.noKv ? [] : state.kv ?? screen.kv,
    cards: state.noCards ? [] : state.cards ?? screen.cards ?? [],
    rows: state.noRows ? [] : state.rows ?? screen.rows ?? [],
    chart: state.noChart ? null : state.chart ?? screen.chart ?? null,
  };
}

/** The screen without the parts a state may replace; the client view gets those from stateView. */
export function screenForClient(screen: BoardScreen): Omit<BoardScreen, "kv" | "cards" | "rows" | "chart"> {
  const rest: Partial<BoardScreen> = { ...screen };
  delete rest.kv; delete rest.cards; delete rest.rows; delete rest.chart;
  return rest as Omit<BoardScreen, "kv" | "cards" | "rows" | "chart">;
}
