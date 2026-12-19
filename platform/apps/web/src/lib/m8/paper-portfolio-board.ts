// G04 · Investor paper portfolio board: the screen, state and fixture data of the G04 design specification
// (platform/docs/design/g01-g10/g04-portfolio.md, data/g04.json), trimmed to what the pages render.
// Every record is a fictional demo fixture (Northwind Analytics (demo) / Paper portfolio PF-01).
// Pure helpers only; the screen data itself is read on the server through paper-portfolio-board-data.ts.

export type RowMeta = { act?: string; to?: string; ctx?: string; st?: string; alias?: string };
export type BoardRow = (string | RowMeta)[];
export type BoardCard = { title: string; tag?: string; tone?: string; rows?: [string, string][]; act?: string; to?: string; st?: string; off?: string };
export type BoardChart = {
  title: string; unit?: string; period?: string; suffix?: string; decimals?: number; signed?: boolean; mark?: number;
  labels: string[]; series: { name: string; values: (number | null)[] }[]; note?: string;
};
export type BoardTable = { title: string; cols: string[]; rows: string[][]; minW?: string };
export type BoardGate = { title: string; text: string; owner: string; needs: string; until: string; options?: string[]; cta: string };
/** [id, label, hint, default, pattern, options?] */
export type BoardField = [string, string, string, string, string, string[]?];
export type BoardState = {
  key: string; label: string; tone: string; title: string; text: string; task?: string; cta?: string; to?: string; toSt?: string; next?: string;
  chip?: string; ctx?: string; ctxHere?: string; kv?: [string, string][]; rows?: BoardRow[]; cards?: BoardCard[]; chart?: BoardChart;
  noKv?: boolean; noRows?: boolean; noCards?: boolean; noChart?: boolean;
};
export type BoardScreen = {
  id: string; h1: string; lede: string; ctx: string; chip?: string; kv?: [string, string][]; search?: string; unit?: string;
  tableLabel?: string; minW?: string; cols?: string[]; rows?: BoardRow[]; cardsTitle?: string; cards?: BoardCard[]; tables?: BoardTable[];
  chart?: BoardChart; fields?: BoardField[]; submit?: string; saved?: string; formHint?: string; savedState?: string; gate?: BoardGate;
  states: BoardState[]; actions?: [string, string, string?, string?][];
};
export type ScreenKey = "overview" | "watchlist" | "journal" | "orders" | "performance" | "attribution" | "risk" | "allocations"
  | "drift" | "override" | "receipt" | "bots" | "execution" | "licence" | "insights";

/** The routes each screen lives at. Drift, override and review are steps of the /portfolio rebalance (#pf-steps). */
export const SCREEN_ROUTES: Record<ScreenKey, string> = {
  overview: "/portfolio", watchlist: "/portfolio/watchlist", journal: "/portfolio/transactions", orders: "/portfolio/orders",
  performance: "/portfolio/performance", attribution: "/portfolio/performance/attribution", risk: "/portfolio/risk",
  allocations: "/portfolio/allocations", insights: "/portfolio/insights", bots: "/portfolio/bots", execution: "/portfolio/live",
  licence: "/portfolio/allocations", drift: "/portfolio", override: "/portfolio", receipt: "/portfolio",
};
/** Query parameter that selects a labelled demo state on the screen's route. */
export const STATE_PARAMS: Record<ScreenKey, string> = {
  overview: "state", watchlist: "state", journal: "state", orders: "state", performance: "state", attribution: "state", risk: "state",
  allocations: "state", insights: "state", bots: "state", execution: "state", licence: "licence", drift: "drift", override: "override", receipt: "receipt",
};
const ANCHORS: Partial<Record<ScreenKey, string>> = { licence: "pf-licence", drift: "pf-steps", override: "pf-steps", receipt: "pf-steps" };

/** Link to a screen, optionally in a named state; a holding's journal link carries its symbol as the search. */
export function hrefFor(to: string, st?: string, ctx?: string): string {
  const key = (to in SCREEN_ROUTES ? to : "overview") as ScreenKey;
  const params = new URLSearchParams();
  if (st) params.set(STATE_PARAMS[key], st);
  // The override and review steps share /portfolio with the drift preview: without a state, name the step.
  else if (key === "override" || key === "receipt") params.set("step", key);
  const symbol = ctx?.match(/showing ([A-Z]{1,5}) entries/)?.[1];
  if (key === "journal" && symbol) params.set("q", symbol);
  const query = params.toString();
  const anchor = ANCHORS[key];
  return `${SCREEN_ROUTES[key]}${query ? `?${query}` : ""}${anchor ? `#${anchor}` : ""}`;
}

/** A known state key, or the screen's first (default) state. */
export function pickState(screen: BoardScreen, raw: string | string[] | undefined | null): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return screen.states.find(s => s.key === value)?.key ?? screen.states[0].key;
}

/** What a state shows: its own kv/rows/cards/chart override the screen's, and no* flags hide them. */
export function resolveState(screen: BoardScreen, key: string) {
  const state = screen.states.find(s => s.key === key) ?? screen.states[0];
  return {
    state,
    kv: state.kv ?? (state.noKv ? null : screen.kv ?? null),
    rows: state.rows ?? (state.noRows ? null : screen.rows ?? null),
    cards: state.cards ?? (state.noCards ? null : screen.cards ?? null),
    chart: state.chart ?? (state.noChart ? null : screen.chart ?? null),
    ctx: state.ctxHere ?? state.ctx ?? screen.ctx,
    chip: state.chip ?? screen.chip ?? "Demo fixture",
  };
}

export function splitRow(row: BoardRow) {
  const meta = (row.find(c => typeof c === "object") ?? {}) as RowMeta;
  const cells = row.filter((c): c is string => typeof c === "string");
  return { head: cells[0], cells: cells.slice(1), meta };
}

/** Case-insensitive search over every cell and the row's alias words. Blank matches everything. */
export function filterRows(rows: readonly BoardRow[], query: string): BoardRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...rows];
  return rows.filter(r => r.some(c => typeof c === "string" ? c.toLowerCase().includes(q) : (c.alias ?? "").toLowerCase().includes(q)));
}

/** Count line: "2 of 6 symbols" (+ match text). */
export function countMessage(shown: number, total: number, unit = "items", query = "") {
  return `${shown} of ${total} ${unit}${query.trim() ? ` match “${query.trim()}”` : ""}`;
}

/** Field rules from the design; returns the message of each invalid field, in field order. */
export function validateFields(fields: readonly BoardField[], values: Record<string, string>) {
  return fields.flatMap(([id, , hint, def, pattern, options]) => {
    const value = values[id] ?? def;
    const ok = options ? options.includes(value) : new RegExp(pattern, "u").test(value);
    return ok ? [] : [{ id, message: hint }];
  });
}

/** Chart value text: true minus, sign when the chart is signed, fixed decimals, unit suffix; a missing value says so. */
export function chartValue(chart: Pick<BoardChart, "decimals" | "suffix" | "signed">, v: number | null | undefined) {
  if (v === null || v === undefined) return "Missing";
  const dec = chart.decimals ?? 0;
  const text = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  return `${v < 0 ? "\u2212" : chart.signed && v > 0 ? "+" : ""}${text}${chart.suffix ?? ""}`;
}

/** Tone of a state, for the panel and its live-region politeness. */
export function stateTone(tone: string): "ok" | "warn" | "bad" | "info" | "wait" {
  return (["ok", "warn", "bad", "info", "wait"].includes(tone) ? tone : "info") as "ok" | "warn" | "bad" | "info" | "wait";
}
