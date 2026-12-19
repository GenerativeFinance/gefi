// G05 · Developer work (#94): the calculations and checks behind the board's screens.
// Every figure here is worked out from demo fixtures; nothing is read from or sent to a service.
import type { BoardField, ScreenKey } from "./developer-board-types.ts";

/* ---------- Months and the backtest window (G05-S05) ---------- */

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const MONTH = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4})$/;

/** "Jan 2023" → a month index (year × 12 + month), or null when it is not "Mon YYYY". */
export function parseMonth(text: string): number | null {
  const match = MONTH.exec(text.trim());
  if (!match) return null;
  return Number(match[2]) * 12 + MONTHS.indexOf(match[1] as (typeof MONTHS)[number]);
}

export function formatMonth(index: number): string {
  return `${MONTHS[((index % 12) + 12) % 12]} ${Math.floor(index / 12)}`;
}

/** Months from a to b inclusive. */
export function monthsBetween(a: number, b: number): number {
  return b - a + 1;
}

/** The months the pinned dataset version DS-0102 v3 covers (demo manifest). */
export const DS_0102_V3 = { start: parseMonth("Jan 2023")!, end: parseMonth("Jun 2026")! };

/** As of the demo clock (1 Dec 2026), a loan month's 12-month outcome has ended for originations up to Nov 2025. */
export function maturedThrough(asOf: string): number {
  const index = parseMonth(asOf);
  if (index === null) throw new Error(`Not a month: ${asOf}`);
  return index - 13;
}
export const AS_OF = "Dec 2026";

export type WindowField = "ts" | "te" | "vs" | "ve" | "hs" | "he";
export type BacktestWindow = Record<WindowField, string>;
export const WINDOW_FIELDS: readonly WindowField[] = ["ts", "te", "vs", "ve", "hs", "he"];

export const WINDOW_PRESETS: Record<string, BacktestWindow> = {
  "Full coverage · Jan 2023 – Jun 2026 (42 months)": { ts: "Jan 2023", te: "Dec 2024", vs: "Jan 2025", ve: "Jun 2025", hs: "Jul 2025", he: "Jun 2026" },
  "Last 36 months · Jul 2023 – Jun 2026": { ts: "Jul 2023", te: "Dec 2024", vs: "Jan 2025", ve: "Jun 2025", hs: "Jul 2025", he: "Jun 2026" },
  "Matured labels only · Jan 2023 – Nov 2025 (35 months)": { ts: "Jan 2023", te: "Dec 2024", vs: "Jan 2025", ve: "Jun 2025", hs: "Jul 2025", he: "Nov 2025" },
};

export interface WindowCounts {
  training: number; validation: number; heldOut: number; total: number;
  matured: { training: number; validation: number; heldOut: number; total: number };
}

export type WindowCheck =
  | { kind: "ok"; counts: WindowCounts }
  | { kind: "invalid"; field: WindowField }
  | { kind: "outside"; field: WindowField; corrected: string; monthsOutside: number }
  | { kind: "overlap"; field: "hs"; corrected: string; overlapMonths: number }
  | { kind: "order"; field: WindowField };

function maturedIn(start: number, end: number, through: number): number {
  return Math.max(0, Math.min(end, through) - start + 1);
}

/**
 * Check a window against the pinned version's coverage, then across fields:
 * training end < validation start ≤ validation end < held-out start ≤ held-out end.
 * The first month outside coverage is corrected to the nearest covered month; a held-out start inside
 * training or validation is corrected to the month after validation ends. Nothing else is changed.
 */
export function checkWindow(window: BacktestWindow, coverage = DS_0102_V3, asOf = AS_OF): WindowCheck {
  const m = {} as Record<WindowField, number>;
  for (const field of WINDOW_FIELDS) {
    const index = parseMonth(window[field]);
    if (index === null) return { kind: "invalid", field };
    m[field] = index;
  }
  for (const field of WINDOW_FIELDS) {
    if (m[field] < coverage.start)
      return { kind: "outside", field, corrected: formatMonth(coverage.start), monthsOutside: coverage.start - m[field] };
    if (m[field] > coverage.end)
      return { kind: "outside", field, corrected: formatMonth(coverage.end), monthsOutside: m[field] - coverage.end };
  }
  if (m.te < m.ts) return { kind: "order", field: "te" };
  if (m.vs <= m.te) return { kind: "order", field: "vs" };
  if (m.ve < m.vs) return { kind: "order", field: "ve" };
  if (m.hs <= m.ve) {
    const corrected = m.ve + 1;
    // Held-out months that training would also fit on (validation overlap is refused by the same rule).
    const overlapMonths = Math.max(0, Math.min(m.he, m.te) - Math.max(m.hs, m.ts) + 1);
    return { kind: "overlap", field: "hs", corrected: formatMonth(corrected), overlapMonths };
  }
  if (m.he < m.hs) return { kind: "order", field: "he" };
  const through = maturedThrough(asOf);
  const training = monthsBetween(m.ts, m.te), validation = monthsBetween(m.vs, m.ve), heldOut = monthsBetween(m.hs, m.he);
  const matured = {
    training: maturedIn(m.ts, m.te, through),
    validation: maturedIn(m.vs, m.ve, through),
    heldOut: maturedIn(m.hs, m.he, through),
    total: 0,
  };
  matured.total = matured.training + matured.validation + matured.heldOut;
  return { kind: "ok", counts: { training, validation, heldOut, total: training + validation + heldOut, matured } };
}

/** "Jan – Jun 2025" within one year, "Jul 2023 – Dec 2024" across years, "Jan 2025" for one month. */
export function monthRange(start: number, end: number): string {
  if (start === end) return formatMonth(start);
  const [a, b] = [formatMonth(start), formatMonth(end)];
  return Math.floor(start / 12) === Math.floor(end / 12) ? `${a.slice(0, 3)} – ${b}` : `${a} – ${b}`;
}

export const LAST_36_PRESET = "Last 36 months · Jul 2023 – Jun 2026";

/**
 * The two window tiles for a checked window, worked out from its months (same wording as the spec's tiles):
 * "42 months · training Jan 2023 – Dec 2024 (24) + …" and "Training 24 of 24 · … · held-out 5 of 12 (Jul – Nov 2025) · …".
 * A held-out comparison is possible only when every held-out month has a matured 12-month outcome.
 */
export function windowTiles(window: BacktestWindow, asOf = AS_OF): [string, string][] | null {
  const check = checkWindow(window, DS_0102_V3, asOf);
  if (check.kind !== "ok") return null;
  const m = Object.fromEntries(WINDOW_FIELDS.map((field) => [field, parseMonth(window[field])!])) as Record<WindowField, number>;
  const { counts } = check;
  const through = maturedThrough(asOf);
  const heldMatured = counts.matured.heldOut;
  const heldRange = heldMatured > 0 && heldMatured < counts.heldOut ? ` (${monthRange(m.hs, Math.min(m.he, through))})` : "";
  const comparison = heldMatured === counts.heldOut
    ? "comparison possible"
    : `comparison not possible until ${formatMonth(m.he + 12)}`;
  return [
    ["MDL-0012 window", `${counts.total} months · training ${monthRange(m.ts, m.te)} (${counts.training}) + validation ${monthRange(m.vs, m.ve)} (${counts.validation}) + held-out ${monthRange(m.hs, m.he)} (${counts.heldOut})`],
    ["Labels matured by part", `Training ${counts.matured.training} of ${counts.training} · validation ${counts.matured.validation} of ${counts.validation} · held-out ${heldMatured} of ${counts.heldOut}${heldRange} · ${comparison}`],
    ["Labels matured in window", `${counts.matured.total} of ${counts.total} months`],
  ];
}

/** Which preset a window equals, or "Custom". */
export function presetOf(window: BacktestWindow): string {
  for (const [name, preset] of Object.entries(WINDOW_PRESETS))
    if (WINDOW_FIELDS.every((field) => preset[field] === window[field])) return name;
  return "Custom";
}

/* ---------- Numbers and percentages ---------- */

const integer = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export function formatInteger(value: number): string {
  return integer.format(value);
}

/** part ÷ whole as a percentage to 1 decimal, e.g. 11 ÷ 12 → "91.7%". */
export function percent(part: number, whole: number, decimals = 1): string {
  if (whole === 0) throw new Error("A share of nothing is not defined");
  return `${(Math.round((part / whole) * 100 * 10 ** decimals) / 10 ** decimals).toFixed(decimals)}%`;
}

/* ---------- Dataset coverage per month (G05-S05 chart) ---------- */

export interface CoverageSummary {
  requested: number; covered: number; missing: string[]; coveredShare: string;
  totalRows: number; meanPerCoveredMonth: string;
}

/** A null month is missing (no file); 0 is a measured zero and counts as covered. */
export function coverageSummary(labels: string[], values: (number | null)[]): CoverageSummary {
  if (labels.length !== values.length) throw new Error("Each month needs one value");
  const covered = values.filter((value): value is number => value !== null);
  const totalRows = covered.reduce((sum, value) => sum + value, 0);
  return {
    requested: values.length,
    covered: covered.length,
    missing: labels.filter((_, index) => values[index] === null),
    coveredShare: percent(covered.length, values.length),
    totalRows,
    meanPerCoveredMonth: covered.length ? (totalRows / covered.length).toFixed(1) : "—",
  };
}

/* ---------- Training jobs (G05-S07, G05-S08) ---------- */

export interface JobEvent { time: string; attempt: string; stage: string }

function seconds(time: string): number {
  const [h, m, s] = time.split(":").map(Number);
  return h * 3600 + m * 60 + s;
}

/**
 * Seconds in each stage: the next event's time − the stage's first event. Consecutive events of the same stage and
 * attempt belong to one stage. A stage still running has no value (null), never 0.
 */
export function stageDurations(events: JobEvent[]): { stage: string; attempt: string; seconds: number | null }[] {
  const stages: { stage: string; attempt: string; start: number }[] = [];
  for (const event of events) {
    const last = stages[stages.length - 1];
    if (last && last.stage === event.stage && last.attempt === event.attempt) continue;
    stages.push({ stage: event.stage, attempt: event.attempt, start: seconds(event.time) });
  }
  return stages.map((stage, index) => ({
    stage: stage.stage,
    attempt: stage.attempt,
    seconds: index + 1 < stages.length ? stages[index + 1].start - stage.start : null,
  }));
}

/** "Within ceiling · 6.7%", "Over by n <unit>" or "Not measured" (null is never shown as 0). */
export function againstCeiling(measured: number | null, ceiling: number, unit = ""): string {
  if (measured === null) return "Not measured";
  if (measured > ceiling) return `Over by ${formatInteger(measured - ceiling)}${unit ? ` ${unit}` : ""}`;
  return `Within ceiling · ${percent(measured, ceiling)}`;
}

/** Recorded costMicros ÷ 1,000,000, to 3 decimals. No currency is recorded, so no symbol. */
export function costUnits(micros: number | null): string {
  return micros === null ? "Not measured" : `${(micros / 1_000_000).toFixed(3)} units`;
}

/** Sum over recorded values only, saying how many jobs it covers. */
export function recordedTotal(values: (number | null)[]): { total: number; jobs: number } {
  const recorded = values.filter((value): value is number => value !== null);
  return { total: recorded.reduce((sum, value) => sum + value, 0), jobs: recorded.length };
}

export function jobsLabel(count: number): string {
  return `${count} ${count === 1 ? "job" : "jobs"}`;
}

/* ---------- Local export with no receipt (G05-S01) ---------- */

export interface ExportRecord { type: string; id: string; project: string; status: string }

/** The developer's records as listed on G05-S01 (demo fixtures, read at the demo clock). */
export const DEVELOPER_RECORDS: (ExportRecord & { version?: string; draft?: boolean })[] = [
  { type: "project", id: "PRJ-011", project: "PRJ-011", status: "SME Credit Pilot · current grant" },
  { type: "model version", id: "MDL-0012 v0.6", project: "PRJ-011", status: "draft · owned", version: "v0.6", draft: true },
  { type: "model version", id: "MDL-0012 v0.5", project: "PRJ-011", status: "deployed · approved with conditions", version: "v0.5" },
  { type: "model version", id: "MDL-0012 v0.4", project: "PRJ-011", status: "rejected", version: "v0.4" },
  { type: "model version", id: "MDL-0012 v0.3", project: "PRJ-011", status: "superseded", version: "v0.3" },
  { type: "training job", id: "JOB-0409", project: "PRJ-011", status: "completed · OUT-0409", version: "v0.6" },
  { type: "training job", id: "JOB-0410", project: "PRJ-011", status: "failed · resource limit", version: "v0.6" },
  { type: "training job", id: "JOB-0411", project: "PRJ-011", status: "canceled", version: "v0.6" },
  { type: "training job", id: "JOB-0412", project: "PRJ-011", status: "evaluating · attempt 2 of 2", version: "v0.6" },
  { type: "training job", id: "JOB-0413", project: "PRJ-011", status: "queued · position 1 of 2", version: "v0.6" },
  { type: "training job", id: "JOB-0414", project: "PRJ-011", status: "queued · position 2 of 2", version: "v0.6" },
  { type: "deployment", id: "DEP-009", project: "PRJ-011", status: "Paper · degraded freshness · MDL-0012 v0.5", version: "v0.5" },
  { type: "project", id: "PRJ-014", project: "PRJ-014", status: "Atlas Runway Plan · current grant" },
  { type: "model version", id: "MDL-0007 v1.3", project: "PRJ-014", status: "assigned to me", version: "v1.3" },
  { type: "assignment", id: "TSK-0044", project: "PRJ-014", status: "open · check the opex growth source" },
];

export const EXPORT_READ_AT = "2026-12-01T12:01:00Z";

export interface ExportScope { projects: string; versions: string; format: string }
export interface ExportFile { fileName: string; mime: string; content: string; counts: Record<string, number> }

function projectsIn(choice: string): string[] {
  if (choice.startsWith("PRJ-011 and PRJ-014")) return ["PRJ-011", "PRJ-014"];
  if (choice.startsWith("PRJ-014")) return ["PRJ-014"];
  return ["PRJ-011"];
}

function csvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * The file a local export holds: records and IDs only, never dataset rows. The file says it is a demo, that it was
 * saved on this device and that no receipt exists. `kept` marks an export made from the kept (offline) list.
 */
export function buildExport(scope: ExportScope, kept = false): ExportFile {
  const projects = projectsIn(scope.projects);
  const selectedOnly = scope.versions.startsWith("Selected version only");
  const nonDraftOnly = scope.versions.startsWith("Non-draft");
  const records = DEVELOPER_RECORDS.filter((record) => {
    if (!projects.includes(record.project)) return false;
    if (record.type === "project" || record.type === "assignment") return true;
    if (selectedOnly) return record.project === "PRJ-011" ? record.version === "v0.6" : record.type === "model version";
    if (nonDraftOnly) return !record.draft && !(record.type === "training job" && record.version === "v0.6");
    return true;
  }).map(({ type, id, project, status }) => ({ type, id, project, status }));
  const counts: Record<string, number> = {};
  for (const record of records) counts[record.type] = (counts[record.type] ?? 0) + 1;
  const json = scope.format.startsWith("JSON");
  const versionPart = selectedOnly ? (projects.includes("PRJ-011") ? "MDL-0012-v0.6" : "MDL-0007-v1.3") : nonDraftOnly ? "non-draft-versions" : "all-versions";
  const fileName = `gefi-developer-work-${projects.join("-")}-${versionPart}-2026-12-01.${json ? "json" : "csv"}`;
  const notice = "Demo fixture records. Made in this browser and saved on this device. GeFi keeps no record of this export: there is no receipt, and nobody else is told. Dataset rows are never included (DS-0102 v3 is compute-only).";
  const readAt = kept ? `${EXPORT_READ_AT} (kept list read before going offline; may be out of date)` : EXPORT_READ_AT;
  if (json) {
    return {
      fileName, mime: "application/json", counts,
      content: JSON.stringify({ notice, readAt, scope: { projects, versions: scope.versions }, datasetRows: "not included", records }, null, 2) + "\n",
    };
  }
  const lines = [`# ${notice}`, `# read at ${readAt}`, "type,id,project,status,read_at"];
  for (const record of records) lines.push([record.type, record.id, record.project, record.status, EXPORT_READ_AT].map(csvCell).join(","));
  return { fileName, mime: "text/csv", counts, content: lines.join("\n") + "\n" };
}

/* ---------- Forms: field checks and the state each submission leads to ---------- */

export type FormValues = Record<string, string>;
export type FieldErrors = Record<string, string>;

/** Each value must match its field pattern; the field's hint is its error message. */
export function fieldErrors(fields: BoardField[], values: FormValues): FieldErrors {
  const errors: FieldErrors = {};
  for (const [id, , hint, , pattern] of fields) {
    if (!new RegExp(pattern).test(values[id] ?? "")) errors[id] = hint;
  }
  return errors;
}

export type FormOutcome =
  | { kind: "errors"; errors: FieldErrors; state?: string; values?: FormValues }
  | { kind: "state"; state: string; saved: boolean; values?: FormValues };

/**
 * What a submission on a screen leads to. Cross-field refusals the spec shows as states (a deterministic model, a
 * dataset not permitted for training, approving your own version, an incompatible dataset) are returned as that
 * state; everything else is checked field by field. A valid form leads to the screen's saved state, which on every
 * screen is a draft kept in this browser or a local file: nothing is sent.
 */
export function formOutcome(screen: ScreenKey, fields: BoardField[], values: FormValues, savedState: string): FormOutcome {
  if (screen === "submit") {
    if ((values.mv ?? "").startsWith("MDL-0007")) return { kind: "state", state: "notrainable", saved: false };
    if ((values.ds ?? "").startsWith("DS-0111")) return { kind: "state", state: "refused", saved: false };
  }
  if (screen === "build" && (values.data ?? "").startsWith("DS-0111")) {
    const errors = fieldErrors(fields, values);
    if (!Object.keys(errors).length) return { kind: "state", state: "incompatible", saved: false };
  }
  if (screen === "approve" && (values.who ?? "").startsWith("Kenji Mori")) return { kind: "state", state: "self", saved: false };
  if (screen === "coverage") {
    const window = Object.fromEntries(WINDOW_FIELDS.map((field) => [field, values[field] ?? ""])) as BacktestWindow;
    const check = checkWindow(window);
    if (check.kind === "outside" || check.kind === "overlap") {
      const corrected = { ...values, [check.field]: check.corrected, wp: "Custom" };
      return { kind: "errors", state: check.kind, values: corrected, errors: { [check.field]: windowMessage(check) } };
    }
    if (check.kind === "invalid" || check.kind === "order") {
      const hint = fields.find(([id]) => id === check.field)?.[2] ?? "Check this month";
      return { kind: "errors", errors: { [check.field]: check.kind === "order" ? windowOrderMessage(check.field) : hint } };
    }
  }
  const errors = fieldErrors(fields, values);
  if (Object.keys(errors).length) return { kind: "errors", errors };
  // A checked window equal to the Last 36 months preset is the spec's "Preset applied" state.
  if (screen === "coverage" && presetOf(Object.fromEntries(WINDOW_FIELDS.map((field) => [field, values[field] ?? ""])) as BacktestWindow) === LAST_36_PRESET)
    return { kind: "state", state: "preset", saved: true };
  return { kind: "state", state: savedState, saved: true };
}

export function windowMessage(check: Extract<WindowCheck, { kind: "outside" | "overlap" }>): string {
  if (check.kind === "outside")
    return `${check.monthsOutside} ${check.monthsOutside === 1 ? "month has" : "months have"} no data in DS-0102 v3 (Jan 2023 – Jun 2026). Filled in as ${check.corrected}, the nearest covered month; your other months are kept.`;
  return `Held-out start must come after validation ends. Filled in as ${check.corrected}, the month after validation ends; held-out end is kept.`;
}

function windowOrderMessage(field: WindowField): string {
  return {
    ts: "Training start must come before training end.",
    te: "Training end must not come before training start.",
    vs: "Validation start must come after training ends.",
    ve: "Validation end must not come before validation start.",
    hs: "Held-out start must come after validation ends.",
    he: "Held-out end must not come before held-out start.",
  }[field];
}
