/**
 * G10 (#96, #112): shared components and accessible states. The reference pages under /design-system (and
 * /learn/keyboard-and-touch) render the published G10 board data (g10-reference-data.ts) through these helpers.
 * Every number here is either copied from the board or recalculated from ASM-0007 v4 with runCashFlow, and the
 * unit tests check that both agree. Nothing here sends a request or stores anything outside this tab.
 */
import { ASM_0007_V4, runCashFlow, runwayMonths, type Period } from "./fixtures.ts";
import { serviceRecovery, type ServiceRecovery } from "./service-recovery.ts";

export type G10Tone = "info" | "warn" | "bad" | "ok" | "wait" | "off";
export type G10ScreenKey = "index" | "outcome" | "exact" | "scope" | "rows" | "navigation" | "errors" | "retry" | "sharing"
  | "held" | "paths" | "motion" | "matrix" | "validation";
export type G10RowAction = { act?: string; to?: string; st?: string; alias?: string; ctx?: string };
export type G10Cell = string | G10RowAction;
export type G10Card = { title: string; tag: string; tone: G10Tone; rows: [string, string][]; act?: string; to?: string; st?: string; ctx?: string; off?: string };
export type G10Series = { name: string; values: (number | null)[] };
export type G10Chart = { title: string; unit: string; period: string; signed?: boolean; mark?: number; labels: string[]; series: G10Series[]; note: string };
export type G10Table = { title: string; cols: string[]; rows: string[][]; minW?: string };
export type G10State = {
  key: string; label: string; tone: G10Tone; title: string; text: string; task?: string; cta: string;
  to?: string; toSt?: string; next?: string; chip?: string; ctx?: string; ctxHere?: string; identity?: string;
  kv?: [string, string][]; rows?: G10Cell[][]; cards?: G10Card[]; chart?: G10Chart;
  noKv?: boolean; noRows?: boolean; noCards?: boolean; noChart?: boolean;
};
export type G10Gate = { title: string; text: string; owner: string; needs: string; until: string; options: string[]; cta: string };
export type G10Field = [key: string, label: string, hint: string, sample: string, pattern: string];
export type G10Screen = {
  id: string; kind: string; route: string; issues: string; h1: string; lede: string; ctx: string; chip: string;
  kv?: [string, string][]; search?: string; unit?: string; cols?: string[]; tableLabel?: string; rows?: G10Cell[][];
  cards?: G10Card[]; cardsTitle?: string; chart?: G10Chart; states: G10State[]; actions: [string, string][];
  fields?: G10Field[]; formHint?: string; saved?: string; submit?: string; gate?: G10Gate; tables?: G10Table[];
  defs?: [string, string, string][];
};

/** Where each part lives. The spec proposes sections of /design-system and /learn; each part gets its own page. */
export const G10_ROUTES: Record<G10ScreenKey, string> = {
  index: "/design-system",
  outcome: "/design-system/outcome-summary",
  exact: "/design-system/exact-values",
  scope: "/design-system/scope-and-provenance",
  rows: "/design-system/row-actions",
  navigation: "/design-system/navigation",
  errors: "/design-system/error-summary",
  retry: "/design-system/retry",
  sharing: "/design-system/sharing-method",
  held: "/design-system/held-decision",
  paths: "/learn/keyboard-and-touch",
  motion: "/design-system/motion",
  matrix: "/design-system/states",
  validation: "/design-system/checks",
};

export function isScreenKey(value: string | undefined): value is G10ScreenKey {
  return value !== undefined && Object.hasOwn(G10_ROUTES, value);
}

/** Link to a part, optionally in one named state. Unknown targets fall back to the component list. */
export function screenHref(key: string | undefined, state?: string): string {
  const base = isScreenKey(key) ? G10_ROUTES[key] : G10_ROUTES.index;
  return state ? `${base}?state=${encodeURIComponent(state)}` : base;
}

/**
 * States that describe a service answer GeFi cannot produce today (no grant service, no saved workspace, no
 * review-note service). They stay reachable so the wording can be reviewed, and say that they are examples.
 */
export const EXAMPLE_ONLY_STATES: Readonly<Partial<Record<G10ScreenKey, readonly string[]>>> = {
  scope: ["authorized"],
  retry: ["latest", "savedlatest", "notrecorded", "recovered", "reloaded"],
  sharing: ["pending", "revoked", "expired"],
  matrix: ["pending", "confirmed", "recovered", "revoked"],
};

export function isExampleOnly(screen: G10ScreenKey, state: string): boolean {
  return EXAMPLE_ONLY_STATES[screen]?.includes(state) ?? false;
}

/** The state asked for in ?state=, or the first (default) state. `known` is false for an unknown key. */
export function selectState(screen: Pick<G10Screen, "states">, requested: string | undefined): { state: G10State; known: boolean } {
  const match = requested ? screen.states.find((s) => s.key === requested) : undefined;
  return { state: match ?? screen.states[0], known: !requested || Boolean(match) };
}

export type G10Frame = {
  ctx: string; chip: string; identity: string | null;
  kv: [string, string][] | null; rows: G10Cell[][] | null; cards: G10Card[] | null; chart: G10Chart | null;
};

/** What one state shows: its own context, tiles, rows, cards and chart, or the screen's, or nothing. */
export function frameOf(screen: G10Screen, state: G10State): G10Frame {
  return {
    ctx: state.ctxHere ?? screen.ctx,
    chip: state.chip ?? screen.chip,
    identity: state.identity ?? null,
    kv: state.noKv ? null : state.kv ?? screen.kv ?? null,
    rows: state.noRows ? null : state.rows ?? screen.rows ?? null,
    cards: state.noCards ? null : state.cards ?? screen.cards ?? null,
    chart: state.noChart ? null : state.chart ?? screen.chart ?? null,
  };
}

export function rowAction(row: G10Cell[]): G10RowAction | null {
  const last = row[row.length - 1];
  return typeof last === "object" ? last : null;
}

export function rowText(row: G10Cell[]): string[] {
  return row.filter((cell): cell is string => typeof cell === "string");
}

const words = (text: string) => text.toLocaleLowerCase("en-GB").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").split(/\s+/).filter(Boolean);

/** Every typed word must appear in the row's text or its task words. Local only: no request is made. */
export function rowMatches(row: G10Cell[], query: string): boolean {
  const typed = words(query);
  if (!typed.length) return true;
  const haystack = [...rowText(row), rowAction(row)?.alias ?? "", rowAction(row)?.act ?? ""].join(" ").toLocaleLowerCase("en-GB");
  return typed.every((word) => haystack.includes(word));
}

export function filterRows(rows: readonly G10Cell[][], query: string): G10Cell[][] {
  return rows.filter((row) => rowMatches(row, query));
}

/** “3 runs”, “1 run”, “13 components”. */
export function countLabel(count: number, unit: string): string {
  return `${count} ${count === 1 ? unit.replace(/s$/, "") : unit}`;
}

// ---------- Numbers ----------

const MINUS = "\u2212";

/** Whole dollars with thousands separators and a true minus sign; `plus` adds “+” to positive values. */
export function wholeDollars(value: number, { plus = false } = {}): string {
  const rounded = Math.round(value);
  const digits = Math.abs(rounded).toLocaleString("en-US");
  if (rounded < 0) return `${MINUS}${digits}`;
  return plus && rounded > 0 ? `+${digits}` : digits;
}

/** A value that may be missing: “—” plus a reason, never 0. */
export function valueOrDash(value: number | null | undefined, reason: string, options?: { plus?: boolean }): string {
  return value === null || value === undefined || !Number.isFinite(value) ? `— · ${reason}` : wholeDollars(value, options);
}

export type RunwayInputs = { openingCash: number; growth: number; margin: number; opex: number };
export const SAMPLE_INPUTS: RunwayInputs = { openingCash: 5_400_000, growth: 0.06, margin: 0.72, opex: 400_000 };
export const CUSTOM_INPUTS: RunwayInputs = { ...SAMPLE_INPUTS, growth: 0.03 };

export type RunwayFigures = {
  periods: Period[];
  /** Full months at or above zero; null means none below zero through Dec 2028 (“24+ months”). */
  runway: number | null;
  runwayText: string;
  firstBelowZero: { label: string; cash: number } | null;
  closing: number;
};

/** MDL-0007 v1.3 on ASM-0007 v4 with the four editable inputs; revenue month 1 and opex growth stay as recorded. */
export function runwayFigures(inputs: RunwayInputs): RunwayFigures {
  const periods = runCashFlow(ASM_0007_V4, { "A-01": inputs.openingCash, "A-03": inputs.growth, "A-04": inputs.margin, "A-05": inputs.opex });
  const runway = runwayMonths(periods);
  const first = periods.find((p) => p.cash < 0);
  return {
    periods,
    runway,
    runwayText: runway === null ? `${periods.length}+ months` : `${runway} month${runway === 1 ? "" : "s"}`,
    firstBelowZero: first ? { label: first.label, cash: first.cash } : null,
    closing: periods[periods.length - 1].cash,
  };
}

/** Months as the board names them: “Sep 2028” → “September 2028”. */
export function longMonth(label: string): string {
  const names: Record<string, string> = { Jan: "January", Feb: "February", Mar: "March", Apr: "April", May: "May", Jun: "June", Jul: "July", Aug: "August", Sep: "September", Oct: "October", Nov: "November", Dec: "December" };
  const [month, year] = label.split(" ");
  return `${names[month] ?? month} ${year}`;
}

/** The polite announcement after a calculation (G10-S07 status message). */
export function resultSentence(figures: RunwayFigures): string {
  const first = figures.firstBelowZero
    ? `the first month below zero is ${longMonth(figures.firstBelowZero.label)} at ${wholeDollars(figures.firstBelowZero.cash)}`
    : "cash does not go below zero through December 2028";
  return `Calculated in this tab: runway ${figures.runwayText}; ${first}. Not saved.`;
}

// ---------- Form (G10-S07) ----------

export type FieldKey = "open" | "growth" | "margin" | "opex";
export type FieldError = { key: FieldKey; label: string; message: string };

/** Validates in form order. Messages are the field hints: the valid range and an example, never only “invalid”. */
export function validateInputs(fields: readonly G10Field[], values: Record<string, string>): FieldError[] {
  return fields.flatMap(([key, label, hint, , pattern]) => {
    const raw = (values[key] ?? "").trim();
    return new RegExp(pattern).test(raw) ? [] : [{ key: key as FieldKey, label, message: hint }];
  });
}

/** Typed text to model inputs; call only after validateInputs returned no errors. */
export function parseInputs(values: Record<string, string>): RunwayInputs {
  const dollars = (text: string) => Number(text.replaceAll(",", ""));
  const percent = (text: string) => Number(text.replace("\u2212", "-")) / 100;
  return { openingCash: dollars(values.open), growth: percent(values.growth), margin: percent(values.margin), opex: dollars(values.opex) };
}

export function errorSummaryHeading(count: number): string {
  return `${count} field${count === 1 ? " needs" : "s need"} attention`;
}

// ---------- Chart (G10-S03) ----------

/** One shared linear scale for every displayed value, always including zero. Missing values are skipped. */
export function sharedScale(series: readonly G10Series[]): { min: number; max: number } {
  const values = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  if (!values.length) return { min: 0, max: 0 };
  return { min: Math.min(0, ...values), max: Math.max(0, ...values) };
}

/** “Showing exact values table, 12 months, 3 runs.” */
export function viewAnnouncement(view: "chart" | "table", chart: G10Chart): string {
  const runs = countLabel(chart.series.length, "runs");
  return view === "table" ? `Showing exact values table, ${chart.labels.length} months, ${runs}.` : `Showing chart, ${chart.labels.length} months, ${runs}.`;
}

// ---------- Retry (G10-S08) ----------

/** The merged GF-P14 recovery state for each failure state of the review-note example; null for the others. */
export function recoveryForState(state: string): ServiceRecovery | null {
  switch (state) {
    case "unavailable": return serviceRecovery({ status: 503, operation: "write", idempotent: true, retryAfter: "10" });
    case "denied": return serviceRecovery({ status: 403, operation: "write" });
    case "signin": return serviceRecovery({ status: 401, operation: "write" });
    case "conflict": return serviceRecovery({ status: 409, operation: "write" });
    case "limited": return serviceRecovery({ status: 429, operation: "write", retryAfter: "30" });
    case "unknown": return serviceRecovery({ status: 503, operation: "write", idempotent: false, retryAfter: "10" });
    case "offline": return serviceRecovery({ status: null, operation: "write", online: false });
    default: return null;
  }
}

// ---------- Held decision (G10-S10) ----------

/** Announced when the held action is pressed; nothing else happens. */
export function heldActionMessage(gate: Pick<G10Gate, "cta">): string {
  return `${gate.cta} is not available: needs an owner decision. Nothing was sent.`;
}
