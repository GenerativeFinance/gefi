// G05 · Developer work (#94): read the board fixture and work out what one state shows.
// Server-side only: the pages pass a single screen to the client view, so the whole fixture never ships to the browser.
import board from "./developer-board.json" with { type: "json" };
import type { BoardCard, BoardChart, BoardScreen, BoardState, BoardTable, Pair, Row, ScreenKey } from "./developer-board-types.ts";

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
  tables: BoardTable[];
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
    tables: stateTables(screen, state),
  };
}

/** JOB-0412's failure on its last attempt, as the exhausted state states it (12:02:05 UTC, in Evaluating). */
const JOB_0412_FAILED = ["12:02:05", "2", "Failed", "Failed in Evaluating on the last attempt · no output receipt · no lease"];

/**
 * The ledgers (screen.tables) follow the state as well. The canvas engine could not scope them, and the spec's
 * "prototype limit" notes say what the product does instead: hide the handoff ledger when there is no session or no
 * grant (S01), hide JOB-0412's ledgers when no job exists (S07), keep the event log to the state's as-of time, and
 * withhold the fixed-illustration values under stale telemetry (S13). A loading read shows no ledger (S05).
 */
export function stateTables(screen: BoardScreen, state: BoardState): BoardTable[] {
  const tables = screen.tables ?? [];
  const hide: Record<string, string[]> = { "G05-S01": ["signedout", "denied"], "G05-S07": ["empty"], "G05-S05": ["loading"] };
  if (hide[screen.id]?.includes(state.key)) return [];
  if (screen.id === "G05-S07" && (state.key === "retry" || state.key === "exhausted")) {
    return tables.map((table, index) => {
      if (index !== 0) return table;
      // Times share one day and are zero-padded, so text order is time order.
      if (state.key === "retry") return { ...table, rows: table.rows.filter(([time]) => time <= "12:01:03") };
      return { ...table, rows: [...table.rows, JOB_0412_FAILED] };
    });
  }
  if (screen.id === "G05-S13" && state.key === "withheld") {
    return tables.map((table, index) => index !== 0 ? table : {
      ...table,
      rows: table.rows.map(([metric, value, limit]) => [metric, value.startsWith("Unknown") ? value : "Withheld", limit]),
    });
  }
  return tables;
}

/** The screen without the parts a state may replace; the client view gets those from stateView. */
export function screenForClient(screen: BoardScreen): Omit<BoardScreen, "kv" | "cards" | "rows" | "chart" | "tables"> {
  const rest: Partial<BoardScreen> = { ...screen };
  delete rest.kv; delete rest.cards; delete rest.rows; delete rest.chart; delete rest.tables;
  return rest as Omit<BoardScreen, "kv" | "cards" | "rows" | "chart" | "tables">;
}
