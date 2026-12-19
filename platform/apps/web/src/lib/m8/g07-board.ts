/**
 * Board G07 copy and layout data, taken from the published design specification
 * (platform/docs/design/g01-g10/data/g07.json, board G07, 10 Dec 2026). g07-board.json is that
 * file without its documentation fields (reuse, keyboard, narrow-width and note text). Pages read
 * one screen on the server and pass only that slice to the client.
 *
 * Every state named in the spec is either produced by the page itself ("live") or reachable as
 * a labelled demo state through ?state=<key>; demo states never contact a service.
 */
import board from "./g07-board.json";

export type Pair = readonly [string, string];
export type RowAction = Readonly<{ act: string; to: string; st?: string; ctx?: string; alias?: string; /** Overrides the screen link, for a page that keeps its own period or selection. */ href?: string }>;
export type BoardRow = ReadonlyArray<string | RowAction>;
export type BoardCard = Readonly<{
  title: string; tag?: string; tone?: string; rows?: readonly Pair[]; act?: string; to?: string; st?: string; off?: string;
}>;
export type BoardTable = Readonly<{ title: string; minW?: string; cols: readonly string[]; rows: readonly BoardRow[] }>;
export type BoardChart = Readonly<{
  title: string; unit: string; period: string; decimals: number; labels: readonly string[];
  series: ReadonlyArray<{ name: string; values: ReadonlyArray<number | null> }>; mark?: number; note?: string;
}>;
export type BoardGate = Readonly<{ title: string; text: string; owner: string; needs: string; until: string; options: readonly string[]; cta: string }>;
export type BoardState = Readonly<{
  key: string; label: string; tone: string; title: string; text: string; task: string; cta: string;
  to?: string; toSt?: string; next?: string; ctx?: string; ctxHere?: string; chip?: string; identity?: string;
  kv?: readonly Pair[]; rows?: readonly BoardRow[]; cards?: readonly BoardCard[]; chart?: BoardChart;
  noKv?: boolean; noRows?: boolean; noCards?: boolean; noChart?: boolean;
}>;
export type BoardScreen = Readonly<{
  id: string; h1: string; lede: string; ctx: string; chip: string; identity?: string;
  kv?: readonly Pair[]; cols?: readonly string[]; rows?: readonly BoardRow[]; tableLabel?: string; minW?: string;
  cards?: readonly BoardCard[]; cardsTitle?: string; tables?: readonly BoardTable[]; chart?: BoardChart; gate?: BoardGate;
  search?: string; unit?: string; actions?: ReadonlyArray<readonly string[]>; states: readonly BoardState[];
  fields?: ReadonlyArray<readonly unknown[]>; formHint?: string; submit?: string; saved?: string;
}>;
export type Definition = readonly [string, string, string];

export type ScreenKey =
  | "market" | "detail" | "compare" | "developers" | "profile" | "prefs" | "foryou" | "request"
  | "entitlements" | "adoption" | "statement" | "licensing" | "feeds" | "billing";

const DATA = board as unknown as {
  nav: ReadonlyArray<readonly [ScreenKey, string]>;
  screens: Record<ScreenKey, BoardScreen>;
  screens_defs: Record<ScreenKey, readonly Definition[]>;
};

export const G07_NAV = DATA.nav;

export function g07Screen(key: ScreenKey): BoardScreen {
  return DATA.screens[key];
}

export function g07Definitions(key: ScreenKey): readonly Definition[] {
  return DATA.screens_defs[key];
}

/** Where each screen lives in the app. Proposed routes are built under the routes the spec names. */
const ROUTES: Record<ScreenKey, string> = {
  market: "/marketplace",
  detail: "/marketplace?model=MDL-0007",
  compare: "/marketplace/compare?model=MDL-0012&first=0.5&second=0.6",
  developers: "/marketplace/developers",
  profile: "/marketplace/developers/kenji-mori",
  prefs: "/marketplace/preferences",
  foryou: "/marketplace?view=for-you",
  request: "/marketplace/entitlements/request?model=MDL-0007&version=1.3",
  entitlements: "/marketplace/entitlements",
  adoption: "/data/adoption?dataset=DS-0131@1&from=2026-12-02&to=2026-12-10",
  statement: "/data/statements?provider=PRV-0007&dataset=DS-0131@1&from=2026-12-02&to=2026-12-10",
  licensing: "/marketplace/licences",
  feeds: "/data/feeds",
  billing: "/marketplace/billing",
};

/** Model selected on /marketplace for a detail state that names another model. */
const DETAIL_MODEL: Record<string, string> = {
  expired: "MDL-0012", withdrawn: "MDL-0012", stale: "MDL-0012", notconnected: "MDL-0009",
};

/** Target state that is shown with a different pair of versions on the compare page. */
const COMPARE_PAIR: Record<string, string> = { expiredgrant: "first=0.4&second=0.5", same: "first=0.5&second=0.5" };

/**
 * Link to a screen, optionally in one of its states. Selection-only states (an expired
 * entitlement, a runtime that is not connected) choose the model instead of a demo flag;
 * the detail screen shares /marketplace with the catalogue, so its states use ?detail=.
 */
export function g07Href(to: string, state?: string): string {
  const key = to as ScreenKey;
  const base = ROUTES[key] ?? "/marketplace";
  if (key === "detail") {
    const model = (state && DETAIL_MODEL[state]) || "MDL-0007";
    const flag = state && !["expired", "notconnected", "none"].includes(state) ? `&detail=${state}` : "";
    return `/marketplace?model=${model}${flag}#marketplace-selection`;
  }
  if (key === "compare" && state && COMPARE_PAIR[state]) {
    return `/marketplace/compare?model=MDL-0012&${COMPARE_PAIR[state]}`;
  }
  if (key === "compare" && state === "oneversion") return "/marketplace/compare?model=MDL-0007";
  if (key === "market" && state === "withdrawn") return base;
  if (!state) return base;
  return `${base}${base.includes("?") ? "&" : "?"}state=${encodeURIComponent(state)}`;
}

/** A demo state is one the page cannot produce itself because its service does not exist. */
export function demoState(screen: BoardScreen, requested: string | null | undefined, live: readonly string[]): BoardState | null {
  if (!requested || live.includes(requested)) return null;
  return screen.states.find((state) => state.key === requested) ?? null;
}

export function stateOf(screen: BoardScreen, key: string): BoardState {
  const state = screen.states.find((s) => s.key === key);
  if (!state) throw new Error(`${screen.id} has no state ${key}`);
  return state;
}

/** Read one query parameter from Next's searchParams record. */
export function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}
