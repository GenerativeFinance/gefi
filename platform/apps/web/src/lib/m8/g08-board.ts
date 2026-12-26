// G08 · Reports and collaboration (design board, platform/docs/design/g01-g10/g08-reports.md).
// Pure logic for the board's screens: state selection, ledger search, totals that must add up, schedule run times,
// field validation and which actions would need a service. Nothing here sends, saves, grants or reads a service.
// Every record the screens show is a fictional demo fixture (Northwind Analytics (demo) / Atlas Runway Plan).

import { zonedToUtc } from "./collaboration-drafts.ts";

export type Tone = "ok" | "info" | "warn" | "bad" | "wait" | "off";
export type Pair = readonly [string, string];
export type RowMeta = { act?: string; to?: string; st?: string; ctx?: string; alias?: string };
export type Row = readonly (string | RowMeta)[];
export type Card = { title: string; tag?: string; tone?: Tone; rows?: readonly Pair[]; act?: string; to?: string; st?: string; ctx?: string; off?: string };
export type Table = { title: string; cols: readonly string[]; rows: readonly Row[]; minW?: string };
export type Chart = { title: string; unit: string; period: string; signed?: boolean; decimals: number; mark?: number; labels: readonly string[]; series: readonly { name: string; values: readonly number[] }[]; note?: string };
/** [id, label, hint/error, example, pattern, options?] */
export type Field = readonly [string, string, string, string, string, (readonly string[])?];
export type State = {
  key: string; label: string; tone: Tone; title: string; text: string; task?: string; cta?: string; to?: string; toSt?: string; next?: string;
  kv?: readonly Pair[]; rows?: readonly Row[]; cards?: readonly Card[]; chart?: Chart; chip?: string; ctx?: string; ctxHere?: string; identity?: string;
  noKv?: boolean; noRows?: boolean; noCards?: boolean; noChart?: boolean;
};
export type Screen = {
  id: string; issues: string; kind: string; h1: string; lede: string; ctx?: string; chip?: string; kv?: readonly Pair[];
  cardsTitle?: string; cards?: readonly Card[]; fields?: readonly Field[]; submit?: string; saved?: string; formHint?: string; savedState?: string;
  search?: string; unit?: string; cols?: readonly string[]; tableLabel?: string; minW?: string; rows?: readonly Row[]; tables?: readonly Table[];
  chart?: Chart; states: readonly State[]; defs?: readonly (readonly [string, string, string])[]; actions?: readonly (readonly string[])[];
};

export const SCREEN_KEYS = ["reports", "builder", "saved", "detail", "templates", "audience", "schedule", "delivery", "revoke", "collab", "invites", "assign", "discuss", "reentry"] as const;
export type ScreenKey = (typeof SCREEN_KEYS)[number];

/**
 * Where each screen lives in the app. /reports holds two screens, so the builder uses its own query key.
 * `anchor` is the board of design states. A link that names no state goes to the working page instead: `home`.
 */
const ROUTES: Record<ScreenKey, { path: string; param: string; anchor?: string; home?: string }> = {
  reports: { path: "/reports", param: "state", anchor: "reports-board", home: "" },
  builder: { path: "/reports", param: "build", anchor: "build-states", home: "report-builder" },
  saved: { path: "/reports/saved", param: "state" },
  detail: { path: "/reports/saved/RPT-0021", param: "state" },
  templates: { path: "/reports/templates", param: "state" },
  audience: { path: "/reports/saved/RPT-0021/audience", param: "state" },
  schedule: { path: "/reports/saved/RPT-0021/schedule", param: "state" },
  delivery: { path: "/reports/saved/RPT-0021/deliveries", param: "state" },
  revoke: { path: "/reports/saved/RPT-0021/deliveries/DLV-0104/revoke", param: "state" },
  collab: { path: "/collaboration", param: "state", anchor: "project-board" },
  invites: { path: "/collaboration/invitations", param: "state" },
  assign: { path: "/collaboration/tasks", param: "state" },
  discuss: { path: "/collaboration/discussions/RUN-2292", param: "state" },
  reentry: { path: "/collaboration/return", param: "state" },
};

export const isScreenKey = (value: string | undefined): value is ScreenKey => !!value && (SCREEN_KEYS as readonly string[]).includes(value);
export const stateParam = (screen: ScreenKey) => ROUTES[screen].param;

/** The link for a screen and optional state, following the board's row and state targets. */
export function screenHref(screen: ScreenKey, state?: string): string {
  const route = ROUTES[screen];
  let path = route.path;
  const query = new URLSearchParams();
  if (screen === "detail") query.set("version", state === "superseded" ? "1" : "2");
  if (screen === "revoke" && state === "already") path = "/reports/saved/RPT-0021/deliveries/DLV-0102/revoke";
  if (screen === "reentry") query.set("from", "MSG-0204");
  if (state && !(screen === "revoke" && state === "already")) query.set(route.param, state);
  const qs = query.toString();
  const anchor = state ? route.anchor : route.home ?? route.anchor;
  return `${path}${qs ? `?${qs}` : ""}${anchor ? `#${anchor}` : ""}`;
}

/** The requested state if the screen has it, otherwise the screen's first (default) state. */
export function selectState(screen: Pick<Screen, "states">, requested: string | undefined): State {
  return screen.states.find(s => s.key === requested) ?? screen.states[0];
}

export const rowMeta = (row: Row): RowMeta | undefined => {
  const last = row[row.length - 1];
  return typeof last === "object" ? last : undefined;
};
export const rowCells = (row: Row): string[] => row.filter((cell): cell is string => typeof cell === "string");
/** The record ID a row is about: the first cell up to its first " · ". */
export const rowId = (row: Row) => (rowCells(row)[0] ?? "").split(" · ")[0];

const fold = (text: string) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Case- and accent-insensitive search over every cell plus the row's aliases. */
export function filterRows(rows: readonly Row[], query: string): Row[] {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [...rows];
  return rows.filter(row => {
    const haystack = fold([...rowCells(row), rowMeta(row)?.alias ?? ""].join(" "));
    return terms.every(term => haystack.includes(term));
  });
}
/** "6 of 6 reports", or "0 of 6 reports match" so an empty search differs from an empty list. */
export function resultCount(shown: number, total: number, unit: string, query: string): string {
  return shown === 0 && query.trim() ? `0 of ${total} ${unit} match` : `${shown} of ${total} ${unit}`;
}

// ── Delivery totals ──────────────────────────────────────────────────────────────────────────────────────────
export const OUTCOMES = ["Acknowledged", "Pending", "Failed", "Revoked"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const outcomeOf = (text: string): Outcome | null => OUTCOMES.find(o => text.startsWith(o)) ?? null;

/** Counts per outcome from the Outcome column. A revoked delivery counts once, as revoked, not also as acknowledged. */
export function deliveryTotals(rows: readonly Row[], outcomeColumn: number) {
  const totals: Record<Outcome, number> = { Acknowledged: 0, Pending: 0, Failed: 0, Revoked: 0 };
  for (const row of rows) {
    const outcome = outcomeOf(rowCells(row)[outcomeColumn] ?? "");
    if (outcome) totals[outcome] += 1;
  }
  return { ...totals, all: rows.length };
}

/** Acknowledged ÷ all deliveries, 1 decimal; unavailable (never 0%) when there are no deliveries. */
export function acknowledgedShare(acknowledged: number, all: number): string {
  if (all === 0) return "Unavailable — no deliveries";
  return `${(Math.round((acknowledged / all) * 1000) / 10).toFixed(1)}% (${acknowledged} of ${all})`;
}

// ── Money and numbers ────────────────────────────────────────────────────────────────────────────────────────
const MINUS = "\u2212";
/** Whole dollars with thousands separators, signed with a true minus; "+" only when asked for. */
export function formatSigned(value: number | null | undefined, { plus = false, decimals = 0 }: { plus?: boolean; decimals?: number } = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "\u2014";
  const abs = Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  if (Math.abs(value) < 0.5 * 10 ** -decimals) return abs;
  return value < 0 ? `${MINUS}${abs}` : `${plus ? "+" : ""}${abs}`;
}
/** A stored fraction shown as a whole percent, e.g. 0.06 → "6%". */
export const fractionPercent = (fraction: number) => `${Math.round(fraction * 100)}%`;

/** Comparison minus base, rounded only at the end (src/lib/m8/report-comparison.ts method). */
export const unroundedDifference = (comparison: number, base: number) => Math.round(comparison - base);
/** Difference of the two published whole-dollar closings (method shown on the public model page). */
export const publishedDifference = (comparison: number, base: number) => Math.round(comparison) - Math.round(base);

/** Text alternative for a chart: every value, by label and series. */
export function chartDescription(chart: Pick<Chart, "title" | "labels" | "series" | "signed" | "decimals" | "unit">): string {
  const parts = chart.series.map(series => `${series.name}: ${series.values.map((v, i) => `${chart.labels[i]} ${formatSigned(v, { plus: chart.signed, decimals: chart.decimals })}`).join(", ")}`);
  return `${chart.title} (${chart.unit}). ${parts.join(". ")}.`;
}

// ── Schedule ─────────────────────────────────────────────────────────────────────────────────────────────────
export const SCHEDULE_TIMEZONES = ["UTC", "Europe/Zurich", "Europe/London", "America/New_York", "Asia/Singapore"] as const;
export const CADENCES = ["First Monday of each month", "Every Monday", "First day of each month"] as const;
export type ScheduleInput = { cadence: string; time: string; timezone: string; end: string };
export type ScheduleRun = { n: number; date: string; local: string; utc: string; offset: string };

const pad = (n: number) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
/** "4 Jan 2027 08:00 UTC" */
export const utcLabel = (iso: string) => {
  const t = new Date(iso);
  return `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]} ${t.getUTCFullYear()} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())} UTC`;
};

function zoneAbbreviation(iso: string, timeZone: string) {
  const part = new Intl.DateTimeFormat("en-GB", { timeZone, timeZoneName: "short" }).formatToParts(new Date(iso)).find(p => p.type === "timeZoneName");
  return part?.value ?? timeZone;
}

/** Rule dates strictly after `from` (YYYY-MM-DD) up to `end` inclusive (or `limit` dates when there is no end). */
export function ruleDates(cadence: string, from: string, end: string, limit = 400): string[] {
  const [fy, fm, fd] = from.split("-").map(Number);
  const start = Date.UTC(fy, fm - 1, fd);
  const stop = end ? Date.parse(`${end}T00:00:00Z`) : Infinity;
  const out: string[] = [];
  for (let day = start + 86_400_000; day <= stop && out.length < limit; day += 86_400_000) {
    const t = new Date(day), dow = t.getUTCDay(), dom = t.getUTCDate();
    const hit = cadence === "Every Monday" ? dow === 1 : cadence === "First day of each month" ? dom === 1 : cadence === "First Monday of each month" ? dow === 1 && dom <= 7 : false;
    if (hit) out.push(ymd(t.getUTCFullYear(), t.getUTCMonth(), dom));
    if (!end && day - start > 3 * 366 * 86_400_000) break;
  }
  return out;
}

/** Each run's wall time in the zone and its UTC instant; a wall time skipped by summer time is left out. */
export function scheduleRuns(input: ScheduleInput, from: string, limit = 400): ScheduleRun[] {
  const runs: ScheduleRun[] = [];
  for (const date of ruleDates(input.cadence, from, input.end, limit)) {
    const utc = zonedToUtc(date, input.time, input.timezone, SCHEDULE_TIMEZONES);
    if (!utc) continue;
    const [y, m, d] = date.split("-").map(Number);
    const offsetMin = Math.round((Date.UTC(y, m - 1, d, +input.time.slice(0, 2), +input.time.slice(3, 5)) - Date.parse(utc)) / 60_000);
    const sign = offsetMin < 0 ? MINUS : "+";
    const offset = offsetMin === 0 ? "UTC+0" : `UTC${sign}${Math.abs(offsetMin) / 60}`;
    const dow = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    runs.push({ n: runs.length + 1, date, local: `${dow} ${d} ${MONTHS[m - 1]} ${y} ${input.time} ${input.timezone === "UTC" ? "UTC" : zoneAbbreviation(utc, input.timezone)}`, utc: utcLabel(utc), offset });
  }
  return runs;
}

// ── Field validation ─────────────────────────────────────────────────────────────────────────────────────────
export type Values = Record<string, string>;
export type Errors = Record<string, string>;

const realDate = (value: string) => {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(value);
  if (!m) return false;
  const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return t.getUTCFullYear() === +m[1] && t.getUTCMonth() === +m[2] - 1 && t.getUTCDate() === +m[3];
};

/** The board's fixture clock: the screens describe 10 Dec 2026 11:15 UTC. */
export const BOARD_NOW = "2026-12-10T11:15:00Z";

/**
 * One message per wrong field, in on-screen order, using the field's own pattern and hint. Screen rules on top:
 * named recipients are needed only for that visibility; dates must be real; an invitation expires after now and
 * within 90 days.
 */
export function fieldErrors(screen: ScreenKey, fields: readonly Field[], values: Values): Errors {
  const errors: Errors = {};
  for (const [id, , hint, , pattern] of fields) {
    const value = values[id] ?? "";
    if (screen === "builder" && id === "rcp" && values.vis !== "Named recipients") continue;
    if (!new RegExp(pattern).test(value.trim())) { errors[id] = hint; continue; }
    if (/date|^end$|^due$/.test(id) && value && !realDate(value)) errors[id] = hint;
  }
  if (screen === "invites" && !errors.date && !errors.time && !errors.tz) {
    const utc = zonedToUtc(values.date, values.time, values.tz);
    const now = Date.parse(BOARD_NOW);
    if (!utc) errors.time = `That time does not exist in ${values.tz} on ${values.date}.`;
    else if (Date.parse(utc) <= now || Date.parse(utc) > now + 90 * 86_400_000) errors.date = fields.find(f => f[0] === "date")![2];
  }
  if (screen === "schedule" && !errors.time && !errors.tz && !errors.end && !errors.cad && values.end && scheduleRuns({ cadence: values.cad, time: values.time, timezone: values.tz, end: values.end }, "2026-12-10").length === 0)
    errors.end = "The end date leaves no run after today. Choose a later date or leave it empty.";
  return errors;
}
export const firstError = (fields: readonly Field[], errors: Errors) => fields.find(f => errors[f[0]])?.[0];
export const fieldDefaults = (fields: readonly Field[]): Values => Object.fromEntries(fields.map(f => [f[0], f[3]]));

// ── Actions ──────────────────────────────────────────────────────────────────────────────────────────────────
/** What no service in this build can do for each screen; shown as the reason beside a held control. */
export const SERVICE_REASON: Record<ScreenKey, string> = {
  reports: "No report service is connected in this build.",
  builder: "No report service is connected in this build, so a version cannot be saved or read back. Nothing was sent.",
  saved: "No report service is connected in this build, so the list cannot be read again.",
  detail: "No report service is connected in this build.",
  templates: "No template service is connected in this build, so a workspace template cannot be saved. Nothing was sent.",
  audience: "Granting access is held: no permission service is connected, so no audience can be confirmed. Nobody new can open the report.",
  schedule: "Scheduling and delivery are held: no scheduler or messaging service exists, so nothing can be activated or resumed. Nothing is planned.",
  delivery: "Delivery is held: no delivery service is connected, so nothing can be cancelled, checked or sent.",
  revoke: "No revocation service is connected in this build, so a revocation cannot be requested. Nothing changed.",
  collab: "No project service is connected in this build, so the project cannot be re-read.",
  invites: "Granting access is held: no invitation service exists, so an invitation cannot be submitted or checked. Nothing was sent.",
  assign: "No assignment service exists in this build, so a task cannot be submitted or checked. Nothing was created or sent.",
  discuss: "No discussion service exists in this build, so a message cannot be posted or checked. Nothing was sent.",
  reentry: "Sign-in and the service read-back are not connected on this page, so nothing can be checked here.",
};

/** CTAs that would ask a service to do or read something. They are held: aria-disabled with the reason. */
const SERVICE_CTA = /^(Save |Check |Try again|Confirm |Refresh and review|Reload project|Activate|Resume|Cancel delivery|Submit |Check for|Invite again|Post message|Request revocation|I signed in)/;
export const needsService = (cta: string) => SERVICE_CTA.test(cta);
/** States that happen in this tab without any service; every other state is a labelled demo example. */
const LOCAL_STATES: Partial<Record<ScreenKey, readonly string[]>> = {
  reports: ["selected", "baseline", "local", "expired"],
  builder: ["ready", "localonly", "blocked", "notgenerated", "stale", "datasetfile"],
  templates: ["builtin", "local"],
  audience: ["review", "empty"],
  schedule: ["draft", "nochannel", "none"],
  revoke: ["review"],
  invites: ["editing", "review", "kept", "changed"],
  assign: ["editing", "fielderror", "review", "kept"],
  discuss: ["draft"],
};
export const isLocalState = (screen: ScreenKey, key: string) => key === "offline" || (LOCAL_STATES[screen] ?? []).includes(key);
