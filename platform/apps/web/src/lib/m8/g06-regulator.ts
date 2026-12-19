// G06 · Regulator and reviewer workflow (platform/docs/design/g01-g10/g06-regulator.md).
// Every record is a fictional demo fixture copied from data/g06.json. No review, issue, message, grant or
// filing service exists for these screens, so nothing here records, sends, grants or files anything.
import raw from "./g06-regulator.json";

export type Tone = "ok" | "warn" | "bad" | "info" | "wait" | "off";
export type Pair = [string, string];
export type RowMeta = { act?: string; to?: string; st?: string; ctx?: string; alias?: string };
export type Row = (string | RowMeta)[];
export type Card = { title: string; tag?: string; tone?: Tone; rows?: Pair[]; act?: string; to?: string; st?: string; ctx?: string; off?: string };
export type Chart = { title: string; unit?: string; period?: string; signed?: boolean; mark?: number; decimals?: number; suffix?: string; labels: string[]; series: { name: string; values: (number | null)[] }[]; note?: string };
export type Field = [id: string, label: string, hint: string, def: string, pattern: string, options?: string[]];
export type Gate = { title: string; text: string; owner: string; needs: string; until: string; options: string[]; cta: string };
export type XTable = { title: string; cols: string[]; minW?: string; rows: string[][] };
export type State = {
  key: string; label: string; tone: Tone; title: string; text: string; task: string; cta?: string; to?: string; toSt?: string; next?: string;
  ctxHere?: string; identity?: string; chip?: string; kv?: Pair[]; rows?: Row[]; cards?: Card[]; chart?: Chart;
  noKv?: boolean; noRows?: boolean; noCards?: boolean; noChart?: boolean;
};
export type Screen = {
  id: string; route: string; issues?: string; kind?: string; h1: string; lede: string; ctx: string; chip?: string; identity?: string;
  kv?: Pair[]; cardsTitle?: string; cards?: Card[]; cols?: string[]; rows?: Row[]; tableLabel?: string; minW?: string; search?: string; unit?: string;
  fields?: Field[]; submit?: string; savedState?: string; formHint?: string; chart?: Chart; gate?: Gate; tables?: XTable[];
  states: State[]; defs?: [string, string, string][]; actions?: [label: string, to: string, ctx?: string, st?: string][];
};

export type ScreenKey = "entry" | "queue" | "scope" | "modelaudit" | "dataaudit" | "evidence" | "triage" | "resolution" | "standards" | "comms" | "permissions" | "activity" | "analytics" | "external";

const DATA = raw as unknown as { identity: string; flow: [string, ScreenKey][]; screens: Record<ScreenKey, Screen> };
export const G06_IDENTITY = DATA.identity;
export const G06_FLOW = DATA.flow;
export const G06_SCREENS = DATA.screens;

/** Where each board screen lives in the app. /governance and /admin/activity are existing routes this board extends. */
export const G06_ROUTES: Record<ScreenKey, string> = {
  entry: "/governance",
  queue: "/governance/audits",
  scope: "/governance/audits/new",
  modelaudit: "/governance/audits/AUD-0061",
  dataaudit: "/governance/audits/AUD-0062",
  evidence: "/governance/audits/AUD-0062/evidence",
  triage: "/governance/issues",
  resolution: "/governance/issues/ISS-0032",
  standards: "/governance/standards",
  comms: "/governance/communications",
  permissions: "/governance/roles",
  activity: "/admin/activity",
  analytics: "/governance/analytics",
  external: "/governance/external",
};

/** Screens shown inside an existing page with its own h1: their section anchor. */
export const G06_EMBEDDED: Partial<Record<ScreenKey, string>> = { entry: "g06-review", activity: "g06-review" };

/** Status axes for the G06 pages: everything is a demo fixture and no review service is connected. */
export const G06_AXES = [
  { icon: "db", label: "Data", value: "Demo fixture · fictional records" },
  { icon: "cpu", label: "Compute", value: "Page-local only" },
  { icon: "shield", label: "Verification", value: "No review service connected" },
  { icon: "flag", label: "Environment", value: "Nothing recorded, sent or filed" },
];

export function g06Href(to: string, st?: string): string {
  const key = to as ScreenKey;
  const base = G06_ROUTES[key] ?? "/governance";
  const q = st ? `?state=${encodeURIComponent(st)}` : "";
  const anchor = G06_EMBEDDED[key] ? `#${G06_EMBEDDED[key]}` : "";
  return base + q + anchor;
}

/** The state named in ?state=, or the screen's first (default) state. Repeated or unknown values fall back to the default. */
export function selectState(screen: Screen, requested: string | string[] | undefined): State {
  const key = typeof requested === "string" ? requested : undefined;
  return screen.states.find((s) => s.key === key) ?? screen.states[0];
}

export type View = {
  state: State; isDefault: boolean; ctx: string; chip: string; identity: string;
  kv: Pair[] | null; rows: Row[]; cards: Card[] | null; chart: Chart | null;
};

/** Merge a state's overrides over its screen, exactly as the design board does. Removed parts are null, never zero. */
export function resolveView(screen: Screen, state: State): View {
  return {
    state,
    isDefault: state.key === screen.states[0].key,
    ctx: state.ctxHere ?? screen.ctx,
    chip: state.chip ?? screen.chip ?? "Demo fixture",
    identity: state.identity ?? screen.identity ?? G06_IDENTITY,
    kv: state.kv ?? (state.noKv ? null : screen.kv ?? null),
    rows: state.rows ?? (state.noRows ? [] : screen.rows ?? []),
    cards: state.cards ?? (state.noCards ? null : screen.cards ?? null),
    chart: state.chart ?? (state.noChart ? null : screen.chart ?? null),
  };
}

export const rowMeta = (row: Row): RowMeta => (row.find((x) => typeof x === "object") as RowMeta | undefined) ?? {};
export const rowCells = (row: Row): string[] => row.filter((x): x is string => typeof x === "string");

/** Case-insensitive search over every visible cell and the row's search aliases. */
export function filterRows(rows: Row[], query: string): Row[] {
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((r) => [...rowCells(r), rowMeta(r).alias ?? ""].join(" ").toLowerCase().includes(q));
}

export function searchCount(shown: number, total: number, unit: string, query: string): string {
  return `${shown} of ${total} ${unit}${query.trim() ? ` match “${query.trim()}”` : ""}`;
}

export type FieldValues = Record<string, string>;
export const fieldDefaults = (fields: Field[]): FieldValues => Object.fromEntries(fields.map(([id, , , def]) => [id, def]));

/** Field ids whose value does not match the spec's pattern. */
export function invalidFields(fields: Field[], values: FieldValues): string[] {
  return fields.filter(([id, , , def, pattern]) => !new RegExp(pattern).test(values[id] ?? def)).map(([id]) => id);
}

/**
 * State actions that would record, send or retry a write. No service exists for any of them, so each is shown
 * aria-disabled with this reason; the design's next state stays reachable only as a labelled demo example.
 */
const NO_REVIEW_SERVICE = "No review service is connected to these screens. Nothing is recorded.";
const NO_DELIVERY = "Sending is held: no delivery service exists. Nothing is sent.";
const NO_OUTCOME = "No review service is connected, so there is no outcome to check. Nothing was recorded.";
const NO_RECEIPT = "No delivery service exists, so there is no receipt to check. Nothing was sent or delivered.";
export const HELD_STATE_ACTIONS: Record<string, string> = {
  "scope.review": NO_REVIEW_SERVICE,
  "scope.unknown": NO_REVIEW_SERVICE,
  // In-flight states: checking would lead to "Action recorded" or "Delivered", which no service can confirm.
  "scope.pending": NO_OUTCOME,
  "resolution.recording": NO_OUTCOME,
  "comms.queued": NO_RECEIPT,
  "dataaudit.replied": NO_REVIEW_SERVICE,
  "evidence.failed": NO_DELIVERY,
  "evidence.review": NO_DELIVERY,
  "triage.suggestion": NO_REVIEW_SERVICE,
  "resolution.submitted": NO_REVIEW_SERVICE,
  "resolution.stale": NO_REVIEW_SERVICE,
  "resolution.failed": NO_REVIEW_SERVICE,
  "comms.failed": NO_DELIVERY,
  "comms.review": NO_DELIVERY,
};
export const heldReason = (screen: ScreenKey, state: string): string | null => HELD_STATE_ACTIONS[`${screen}.${state}`] ?? null;

/**
 * The form's buttons. A form whose design submit records something directly (S07 "Record triage for ISS-0034") gets a
 * working local check button and the record button held with a reason; review-first forms keep their submit label.
 */
export function formButtons(screen: Screen): { check: string; held: { label: string; reason: string } | null } {
  const submit = screen.submit ?? "Check";
  if (screen.savedState === "review" || !/^Record\b/.test(submit)) return { check: submit, held: null };
  return { check: submit.replace(/^Record\b/, "Check"), held: { label: submit, reason: NO_REVIEW_SERVICE } };
}

/** Outcome text after a valid form check. Never claims anything was recorded or sent. */
export function formCheckedMessage(screen: Screen): string {
  return screen.savedState === "review"
    ? "Checked in this browser. Nothing has been recorded or sent: the summary is shown in the state panel."
    : "Checked in this browser. Nothing was recorded: no service for this exists yet.";
}

export function formatChartValue(chart: Pick<Chart, "decimals" | "suffix" | "signed">, v: number | null | undefined): string {
  if (v === null || v === undefined) return "— missing";
  const dec = chart.decimals ?? 0;
  const sign = v < 0 ? "−" : chart.signed && v > 0 ? "+" : "";
  return sign + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec }) + (chart.suffix ?? "");
}

/** First label whose value is below zero, or null when the series never goes below zero. */
export function firstBelowZero(chart: Chart, series = 0): string | null {
  const i = chart.series[series]?.values.findIndex((v) => v !== null && v < 0) ?? -1;
  return i >= 0 ? chart.labels[i] : null;
}

// ---- Review workload figures (G06-S02 tiles, G06-S13) computed from the audit and issue fixtures ----

export type AuditRecord = { id: string; type: "Model audit" | "Dataset audit"; opened: string; due: string; closed: string | null; reviewer: string | null };
export type IssueRecord = { id: string; severity: "Critical" | "High" | "Medium" | "Low" | "Not set"; category: string; due: string | null; closed: string | null };

/** Fictional demo fixture: the six audits on the G06 board (UTC dates). */
export const G06_AUDITS: AuditRecord[] = [
  { id: "AUD-0058", type: "Model audit", opened: "2026-10-26", due: "2026-12-02", closed: "2026-12-02", reviewer: "Tomás Weber" },
  { id: "AUD-0060", type: "Dataset audit", opened: "2026-11-01", due: "2026-12-04", closed: null, reviewer: "Leila Haddad" },
  { id: "AUD-0061", type: "Model audit", opened: "2026-12-04", due: "2026-12-17", closed: null, reviewer: "Tomás Weber" },
  { id: "AUD-0062", type: "Dataset audit", opened: "2026-12-04", due: "2026-12-15", closed: null, reviewer: "Leila Haddad" },
  { id: "AUD-0063", type: "Dataset audit", opened: "2026-12-04", due: "2026-12-22", closed: null, reviewer: "Leila Haddad" },
  { id: "AUD-0064", type: "Model audit", opened: "2026-12-04", due: "2027-01-08", closed: null, reviewer: null },
];
/** Fictional demo fixture: the seven issues on the G06 board. */
export const G06_ISSUES: IssueRecord[] = [
  { id: "ISS-0034", severity: "Not set", category: "Not set", due: null, closed: null },
  { id: "ISS-0031", severity: "High", category: "Privacy and data rights", due: "2026-12-15", closed: null },
  { id: "ISS-0030", severity: "High", category: "Privacy and data rights", due: "2026-12-10", closed: null },
  { id: "ISS-0032", severity: "Medium", category: "Disclosure", due: "2026-12-17", closed: null },
  { id: "ISS-0021", severity: "Medium", category: "Disclosure", due: "2026-11-30", closed: null },
  { id: "ISS-0033", severity: "Low", category: "Data quality", due: "2026-12-17", closed: null },
  { id: "ISS-0029", severity: "Critical", category: "Model method", due: null, closed: "2026-11-29" },
];
export const G06_TODAY = "2026-12-10";

const DAY = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / DAY);

export function queueTiles(audits: AuditRecord[], today: string) {
  const open = audits.filter((a) => !a.closed);
  const overdue = open.filter((a) => a.due < today);
  return {
    open: open.length,
    overdue: overdue.map((a) => ({ id: a.id, days: days(a.due, today) })),
    unassigned: open.filter((a) => !a.reviewer).map((a) => a.id),
    dueWithin7: open.filter((a) => a.due >= today && days(today, a.due) <= 7).length,
    closed: audits.length - open.length,
  };
}

/** A share with its numerator and denominator; null when the denominator is zero (never shown as 0%). */
export type Share = { n: number; d: number; pct: number | null };
const share = (n: number, d: number): Share => ({ n, d, pct: d === 0 ? null : Math.round((n / d) * 1000) / 10 });
export const formatShare = (s: Share, of = ""): string => s.pct === null ? "No audits in this period" : `${s.pct.toFixed(1)}% (${s.n} of ${s.d}${of})`;

export const MEDIAN_MIN_OBSERVATIONS = 5;

export function reviewFigures(audits: AuditRecord[], issues: IssueRecord[], window: { start: string; end: string }, today: string) {
  const inWin = (d: string | null) => d !== null && d >= window.start && d <= window.end;
  const opened = audits.filter((a) => inWin(a.opened));
  const closed = audits.filter((a) => inWin(a.closed));
  const openNow = opened.filter((a) => !a.closed || a.closed > today);
  const overdue = openNow.filter((a) => a.due < today);
  const durations = closed.map((a) => days(a.opened, a.closed as string)).sort((x, y) => x - y);
  const median = durations.length >= MEDIAN_MIN_OBSERVATIONS
    ? (durations.length % 2 ? durations[(durations.length - 1) / 2] : (durations[durations.length / 2 - 1] + durations[durations.length / 2]) / 2)
    : null;
  const openIssues = issues.filter((i) => !i.closed);
  return {
    opened: opened.length,
    closed: closed.length,
    completion: share(closed.length, opened.length),
    openOverdue: share(overdue.length, openNow.length),
    median, closedObservations: durations.length,
    criticalOpen: { n: openIssues.filter((i) => i.severity === "Critical").length, d: openIssues.length },
  };
}

export function figuresKv(f: ReturnType<typeof reviewFigures>): Pair[] {
  if (f.opened === 0 && f.closed === 0) return [["Audits opened", "0"], ["Audits closed", "0"], ["Completion", "No audits in this period"], ["Open and overdue", "No audits in this period"], ["Median resolution time", "No closed audits in this period"]];
  return [
    ["Audits opened", String(f.opened)],
    ["Audits closed", String(f.closed)],
    ["Completion", formatShare(f.completion)],
    ["Open and overdue", formatShare(f.openOverdue, " open")],
    ["Median resolution time", f.median === null ? `Insufficient history — ${f.closedObservations} closed audit${f.closedObservations === 1 ? "" : "s"}` : `${f.median} days`],
    ["Open issues at Critical", `${f.criticalOpen.n} of ${f.criticalOpen.d} open`],
  ];
}

export const ISSUE_SEVERITIES: IssueRecord["severity"][] = ["Critical", "High", "Medium", "Low", "Not set"];
/** Proposed draft taxonomy (open decision on the board); "Not set" until a person records it at triage. */
export const ISSUE_CATEGORIES = ["Privacy and data rights", "Security", "Bias and fairness", "Data quality", "Model method", "Disclosure", "Not set"];

/** The S13 "audits and issues" table rows (Total, Closed, Open, Open and overdue), computed from the fixtures. */
export function analyticsRows(audits: AuditRecord[], issues: IssueRecord[], today: string): string[][] {
  const count = <T extends { closed: string | null }>(xs: T[], due: (x: T) => string | null) => {
    const open = xs.filter((x) => !x.closed || x.closed > today);
    return [xs.length, xs.length - open.length, open.length, open.filter((x) => { const d = due(x); return d !== null && d < today; }).length].map(String);
  };
  const auditDue = (a: AuditRecord) => a.due, issueDue = (i: IssueRecord) => i.due;
  return [
    ...(["Model audit", "Dataset audit"] as const).map((t) => [`Audits · ${t}`, ...count(audits.filter((a) => a.type === t), auditDue)]),
    ["Audits · all types", ...count(audits, auditDue)],
    ...ISSUE_SEVERITIES.map((v) => [`Issues by severity · ${v}`, ...count(issues.filter((i) => i.severity === v), issueDue)]),
    ["Issues · all severities", ...count(issues, issueDue)],
    ...ISSUE_CATEGORIES.map((c) => [`Issues by draft category · ${c}`, ...count(issues.filter((i) => i.category === c), issueDue)]),
    ["Issues · all categories", ...count(issues, issueDue)],
  ];
}

export type ExportRole = "internal" | "external";
/** Why "Export these figures" is held in a state that shows no figures because they could not be computed. */
export const EXPORT_UNAVAILABLE = "Figures are unavailable, so there is nothing to export. No file is created.";

/**
 * Whether a local figures file may be created: refused for external reviewers, not offered with no audits, and
 * never created while the figures are unavailable (the page shows none, so a file would invent them).
 */
export function exportDecision(role: ExportRole, f: ReturnType<typeof reviewFigures> | null): "export" | "exportdenied" | "exportnodata" | "unavailable" {
  if (role === "external") return "exportdenied";
  if (f === null) return "unavailable";
  if (f.opened === 0 && f.closed === 0) return "exportnodata";
  return "export";
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
export function figuresCsv(windowLabel: string, kv: Pair[], cols: string[], rows: Row[], defs: [string, string, string][]): string {
  const lines = [[`Audits you can read · window ${windowLabel} · Draft · not filed`], [], ["Figure", "Value"], ...kv, [], cols, ...rows.map(rowCells), [], ["Definition", "Meaning", "Unit"], ...defs];
  return lines.map((l) => l.map(csvCell).join(",")).join("\n") + "\n";
}

/** A local draft audit pack: never evidence of filing. */
export function auditPack(screen: Screen) {
  return {
    label: "Draft · not filed · not acknowledged by any authority",
    fixture: "Fictional demo fixture",
    audit: screen.h1,
    context: screen.ctx,
    summary: screen.kv ?? [],
    checklist: { columns: screen.cols ?? [], rows: (screen.rows ?? []).map(rowCells) },
  };
}
