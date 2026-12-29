/**
 * Board G07 · Marketplace and provider value (#106, #100, #96, #107, #109).
 *
 * Pure logic for the screens the G07 specification adds around the existing marketplace
 * (platform/docs/design/g01-g10/g07-marketplace.md). Every figure here is derived from the six
 * demo descriptors in model-workspace.ts, the listing facts in marketplace.ts, the listing
 * versions in listing-publication.ts, or from the fictional provider fixture below. Nothing
 * here talks to a service: there is no member-profile, preference, entitlement, usage-ledger,
 * agreement or payout service, and the pages say so.
 */
import { MODELS, type ModelRecord } from "./model-workspace.ts";
import { facetValues, marketListing } from "./marketplace.ts";
import { VERSIONS, type ModelVersion } from "./listing-publication.ts";
import { addDays, DEMO_TODAY, type Licence } from "./demo-licence.ts";

export const PROJECT_NAMES: Readonly<Record<string, string>> = {
  "PRJ-014": "Atlas Runway Plan",
  "PRJ-011": "SME Credit Pilot",
  "PRJ-016": "Synthetic Ledger Study",
};

export const projectLabel = (id: string) => `${id} ${PROJECT_NAMES[id] ?? ""}`.trim();

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-07" → "7 Dec 2026", the one date format this board prints. */
export function dayText(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** Whole days from a to b (b − a), both ISO calendar dates in UTC. */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

const isIsoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

/* ------------------------------------------------------------------ G07-S04 / S05 developers */

export type Developer = Readonly<{
  slug: string;
  name: string;
  familyName: string;
  projects: readonly string[];
  tasks: readonly string[];
  models: readonly ModelRecord[];
  evaluated: readonly string[];
  runnable: readonly string[];
}>;

/** Search aliases recorded on the G07 board for each developer (G01 synonym pattern). */
const ALIASES: Readonly<Record<string, string>> = {
  "Ana Ribeiro": "runway cash loan narrative deterministic workspace owner",
  "Priya Nair": "dcf valuation scenario generative revenue data owner",
  "Kenji Mori": "credit default classifier predictive lending lst-0031",
};

export const slugOf = (name: string) => name.toLocaleLowerCase("en-US").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * Members named as owner on a demo descriptor, grouped by owner and ordered alphabetically by
 * family name. Nothing is ranked; no rating, subscriber count or badge exists.
 */
export function developers(): Developer[] {
  const owners = [...new Set(MODELS.map((m) => m.owner))];
  return owners
    .map((name) => {
      const models = MODELS.filter((m) => m.owner === name);
      return {
        slug: slugOf(name),
        name,
        familyName: name.split(" ").at(-1) ?? name,
        projects: [...new Set(models.map((m) => m.project))].sort(),
        tasks: [...new Set(models.map((m) => marketListing(m.id).task))].sort((a, b) => a.localeCompare(b, "en-US")),
        models,
        evaluated: models.filter((m) => marketListing(m.id).evaluation).map((m) => m.id),
        runnable: models.filter((m) => m.capability === "local_fixture").map((m) => m.id),
      };
    })
    .sort((a, b) => a.familyName.localeCompare(b.familyName, "en-US"));
}

function developerText(d: Developer): string {
  return [
    d.name,
    ...d.projects.map(projectLabel),
    ...d.tasks,
    ...d.models.flatMap((m) => [m.id, m.name, marketListing(m.id).family]),
    ALIASES[d.name] ?? "",
  ].join(" ").toLocaleLowerCase("en-US");
}

/** Every word must match a name, project, task, model or alias. */
export function searchDevelopers(query: string, list: readonly Developer[] = developers()): Developer[] {
  const words = query.trim().toLocaleLowerCase("en-US").split(/\s+/).filter(Boolean);
  if (!words.length) return [...list];
  return list.filter((d) => {
    const text = developerText(d);
    return words.every((word) => text.includes(word));
  });
}

export function developerBySlug(slug: string): Developer | null {
  return developers().find((d) => d.slug === slug) ?? null;
}

export type VersionFacts = Readonly<{
  version: ModelVersion;
  listing: "Listed version" | "Earlier version" | "Not publishable";
  ownEvaluation: boolean;
  reviewed: boolean;
}>;

/** The listing's versions, newest first, with the facts the profile counts. */
export function profileVersions(listedVersion = "0.5"): VersionFacts[] {
  return [...VERSIONS]
    .sort((a, b) => b.registered.localeCompare(a.registered))
    .map((version) => {
      const ownEvaluation = version.evaluation?.evaluates === version.version;
      const reviewed = !!version.review;
      const listing = version.version === listedVersion
        ? "Listed version"
        : !ownEvaluation && !reviewed ? "Not publishable" : "Earlier version";
      return { version, listing, ownEvaluation, reviewed };
    });
}

/* ------------------------------------------------------------------ G07-S06 / S07 preferences */

export type Preferences = Readonly<{
  name: string;
  task: string;
  domain: string;
  runtime: string;
  project: string;
}>;

export const NO_PREFERENCE = "No preference";
export const ANY_DOMAIN = "Any";
export const ANY_RUNTIME = "Any runtime";
export const RUNNABLE_ONLY = "Only models that can run here";
export const CURRENT_PROJECT = "PRJ-014";

export const TASK_OPTIONS: readonly string[] = [NO_PREFERENCE, ...facetValues("task")];
export const DOMAIN_OPTIONS: readonly string[] = [ANY_DOMAIN, ...facetValues("domain")];
export const RUNTIME_OPTIONS: readonly string[] = [ANY_RUNTIME, RUNNABLE_ONLY];
export const YES_NO: readonly string[] = ["Yes", "No"];

/** The starting state for everyone, and the state after "Clear preferences". */
export const CLEARED_PREFERENCES: Preferences = { name: "", task: NO_PREFERENCE, domain: ANY_DOMAIN, runtime: ANY_RUNTIME, project: "No" };

export type FieldError = Readonly<{ field: string; message: string }>;

const PREFERENCE_NAME = /^[A-Za-z0-9].{0,38}[A-Za-z0-9]$/;

export function validatePreferences(p: Preferences): FieldError[] {
  const errors: FieldError[] = [];
  if (!PREFERENCE_NAME.test(p.name)) {
    errors.push({ field: "pname", message: "Enter a name of 2 to 40 characters that starts and ends with a letter or digit, for example “Runway planning”." });
  }
  if (!TASK_OPTIONS.includes(p.task)) errors.push({ field: "ptask", message: "Choose one task, or “No preference”." });
  if (!DOMAIN_OPTIONS.includes(p.domain)) errors.push({ field: "pdomain", message: "Choose one business area, or “Any”." });
  if (!RUNTIME_OPTIONS.includes(p.runtime)) errors.push({ field: "prun", message: "Choose whether to hide models that cannot run here." });
  if (!YES_NO.includes(p.project)) errors.push({ field: "pproj", message: "Choose Yes or No." });
  return errors;
}

export type RuleId = "R1" | "R2" | "R3";

/** A choice of "No preference", "Any" or "No" creates no rule. The runtime choice is a filter, not a rule. */
export function activeRules(p: Preferences): RuleId[] {
  const rules: RuleId[] = [];
  if (p.task !== NO_PREFERENCE) rules.push("R1");
  if (p.domain !== ANY_DOMAIN) rules.push("R2");
  if (p.project === "Yes") rules.push("R3");
  return rules;
}

export type RuleCheck = Readonly<{ rule: RuleId; active: boolean; matched: boolean; value: string; wanted: string }>;

export function ruleChecks(p: Preferences, record: ModelRecord): RuleCheck[] {
  const listing = marketListing(record.id);
  const rules = activeRules(p);
  return [
    { rule: "R1", active: rules.includes("R1"), matched: rules.includes("R1") && listing.task === p.task, value: listing.task, wanted: p.task },
    { rule: "R2", active: rules.includes("R2"), matched: rules.includes("R2") && listing.domain === p.domain, value: listing.domain, wanted: p.domain },
    { rule: "R3", active: rules.includes("R3"), matched: rules.includes("R3") && record.project === CURRENT_PROJECT, value: record.project, wanted: CURRENT_PROJECT },
  ];
}

export type SuggestionRow = Readonly<{ record: ModelRecord; checks: RuleCheck[]; matched: number; runtimeHidden: boolean }>;

export type Suggestions = Readonly<{
  rulesActive: number;
  /** Every descriptor, in suggestion order (matched first, then ID order). */
  rows: SuggestionRow[];
  suggested: SuggestionRow[];
  leftByRuntime: ModelRecord[];
  totalMatched: number;
  columnSums: Record<RuleId, number>;
}>;

/**
 * Order: rules matched, highest first; ties by model ID ascending. No weights, ratings,
 * popularity or price are used. A model with 0 matched rules, or hidden by the runtime filter,
 * is not suggested but stays in Browse all.
 */
export function suggest(p: Preferences): Suggestions {
  const rulesActive = activeRules(p).length;
  const rows = MODELS.map((record) => {
    const checks = ruleChecks(p, record);
    return {
      record,
      checks,
      matched: checks.filter((c) => c.matched).length,
      runtimeHidden: p.runtime === RUNNABLE_ONLY && record.capability !== "local_fixture",
    };
  }).sort((a, b) => b.matched - a.matched || a.record.id.localeCompare(b.record.id));
  const suggested = rows.filter((row) => !row.runtimeHidden && row.matched >= 1);
  const columnSums = { R1: 0, R2: 0, R3: 0 } as Record<RuleId, number>;
  for (const row of rows) for (const check of row.checks) if (check.matched) columnSums[check.rule] += 1;
  return {
    rulesActive,
    rows,
    suggested,
    leftByRuntime: rows.filter((row) => !row.runtimeHidden).map((row) => row.record),
    totalMatched: rows.reduce((sum, row) => sum + row.matched, 0),
    columnSums,
  };
}

const RULE_TEXT: Record<RuleId, (c: RuleCheck) => string> = {
  R1: (c) => `Task is ${c.value}`,
  R2: (c) => `business area is ${c.value}`,
  R3: () => `belongs to ${CURRENT_PROJECT}`,
};

/** "Why it is here" and "Did not match" lines, generated from the rules only. */
export function suggestionReasons(row: SuggestionRow): { why: string; missed: string } {
  const sentence = (checks: RuleCheck[], missed: boolean) => checks
    .map((c) => (missed && c.rule === "R3" ? `belongs to ${c.value}` : missed && c.rule !== "R3" ? `${RULE_TEXT[c.rule](c)}, not ${c.wanted}` : RULE_TEXT[c.rule](c)))
    .join(" · ");
  const why = sentence(row.checks.filter((c) => c.matched), false);
  const missed = sentence(row.checks.filter((c) => c.active && !c.matched), true);
  const cap = (text: string) => (text ? text[0].toUpperCase() + text.slice(1) : text);
  return { why: cap(why), missed: cap(missed) };
}

/* ------------------------------------------------------------------ G07-S08 entitlement request */

export type RequestForm = Readonly<{ use: string; project: string; days: string; note: string }>;

export const USE_OPTIONS: readonly string[] = ["Internal research", "Internal research for a review or report"];
export const REQUEST_PROJECTS: readonly string[] = ["PRJ-014 Atlas Runway Plan"];
export const EMPTY_REQUEST: RequestForm = { use: "", project: "", days: "", note: "" };

const REQUEST_DAYS = /^([1-9]|1[0-4])$/;
const REQUEST_NOTE = /^(?=[\s\S]*\S[\s\S]*\S[\s\S]*\S)[\s\S]{10,280}$/;

export function validateRequest(form: RequestForm): FieldError[] {
  const errors: FieldError[] = [];
  if (!USE_OPTIONS.includes(form.use)) errors.push({ field: "ruse", message: "Choose one intended use." });
  if (!REQUEST_PROJECTS.includes(form.project)) errors.push({ field: "rproj", message: "Choose the project that will use the model." });
  if (!REQUEST_DAYS.test(form.days.trim())) {
    errors.push({ field: "rdays", message: "Enter a whole number of days from 1 to 14. A demo trial lasts at most 14 days." });
  }
  if (!REQUEST_NOTE.test(form.note)) {
    errors.push({ field: "rnote", message: "Enter 10 to 280 characters, at least 3 of them not spaces, saying what you will use the model for." });
  }
  return errors;
}

/** The source refusal: one demo entitlement per model (ENT-DEMO-0012 for MDL-0012). */
export function requestRefusal(modelId: string): string | null {
  const entitlement = marketListing(modelId).entitlement;
  if (entitlement.state !== "expired") return null;
  return `This workspace already used a demo entitlement for ${modelId} (${entitlement.id}, ended ${dayText(entitlementEndIso(entitlement.ended))}). A new trial is not offered; ask the publisher about terms.`;
}

/** The marketplace fixture prints "Nov 30, 2026"; this board prints one format. */
export function entitlementEndIso(text: string): string {
  const match = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/.exec(text);
  if (!match) return text;
  const month = MONTHS.indexOf(match[1]) + 1;
  return `${match[3]}-${String(month).padStart(2, "0")}-${match[2].padStart(2, "0")}`;
}

export const requestSignature = (modelId: string, version: string, form: RequestForm) =>
  `${modelId}@${version}|${form.project}`;

/* ------------------------------------------------------------------ G07-S09 entitlements */

export type EntitlementSplit = Readonly<{ inForce: number; paused: number; expired: number; none: number }>;

/**
 * The six descriptors by entitlement state on the demo date. A model with no licence record
 * in this tab reads from the marketplace fixture (ENT-DEMO-0012 expired, the rest none).
 */
export function entitlementSplit(licences: Readonly<Record<string, Licence>>): EntitlementSplit {
  const split = { inForce: 0, paused: 0, expired: 0, none: 0 };
  for (const record of MODELS) {
    const licence = licences[record.id];
    const state = licence?.state ?? "none";
    if (state === "trial" || state === "canceled_at_period_end") split.inForce += 1;
    else if (state === "paused") split.paused += 1;
    else if (state === "expired" || marketListing(record.id).entitlement.state === "expired") split.expired += 1;
    else split.none += 1;
  }
  return split;
}

/** Days left = end − demo date, never below 0. */
export function daysLeft(end: string, today = DEMO_TODAY): number {
  return Math.max(0, daysBetween(today, end));
}

/** Usable days = (end − start) − days paused, where each pause runs from its pause to its resume date. */
export function usableDays(start: string, end: string, pauses: ReadonlyArray<{ from: string; to: string }>): number {
  const paused = pauses.reduce((sum, p) => sum + Math.max(0, daysBetween(p.from, p.to)), 0);
  return daysBetween(start, end) - paused;
}

export const trialEnd = (start: string, days = 14) => addDays(start, days);

/* ------------------------------------------------------------------ G07-S10 adoption */

export const LEDGER_FIRST_DAY = "2026-12-02";
export const LEDGER_AS_OF_DAY = "2026-12-10";
export const LEDGER_AS_OF = "10 Dec 2026 13:40 UTC";

export type GrantId = "GRT-0044" | "GRT-0045" | "GRT-0046";

export const GRANTS: ReadonlyArray<{ id: GrantId; method: string; recipient: string; lastUse: string | null }> = [
  { id: "GRT-0044", method: "Direct read inside the workspace", recipient: "Ana Ribeiro, Tomás Vidal (PRJ-014)", lastUse: "10 Dec 2026 13:40" },
  { id: "GRT-0045", method: "Aggregate / derived outputs only", recipient: "PRJ-014 members", lastUse: "10 Dec 2026 11:05" },
  { id: "GRT-0046", method: "Aggregate / derived outputs only", recipient: "Mei Tanaka (reviewer, PRJ-014)", lastUse: null },
];

/** Demo fixture: permitted uses per UTC day on DS-0131 SNP-0031, as designed on G03 and G07. */
export const DAILY_USES: ReadonlyArray<{ day: string } & Record<GrantId, number>> = [
  { day: "2026-12-02", "GRT-0044": 2, "GRT-0045": 1, "GRT-0046": 0 },
  { day: "2026-12-03", "GRT-0044": 3, "GRT-0045": 1, "GRT-0046": 0 },
  { day: "2026-12-04", "GRT-0044": 2, "GRT-0045": 0, "GRT-0046": 0 },
  { day: "2026-12-05", "GRT-0044": 0, "GRT-0045": 0, "GRT-0046": 0 },
  { day: "2026-12-06", "GRT-0044": 0, "GRT-0045": 0, "GRT-0046": 0 },
  { day: "2026-12-07", "GRT-0044": 2, "GRT-0045": 1, "GRT-0046": 0 },
  { day: "2026-12-08", "GRT-0044": 1, "GRT-0045": 1, "GRT-0046": 0 },
  { day: "2026-12-09", "GRT-0044": 2, "GRT-0045": 1, "GRT-0046": 0 },
  { day: "2026-12-10", "GRT-0044": 2, "GRT-0045": 1, "GRT-0046": 0 },
];

/** Refused requests: answered "refused", never counted as uses. */
export const REFUSED_REQUESTS: ReadonlyArray<{ id: string; day: string; reason: string }> = [
  { id: "REQ-0051", day: "2026-12-05", reason: "the terms do not permit export" },
  { id: "REQ-0052", day: "2026-12-08", reason: "training not permitted" },
];

export const PERIOD_ERROR = "Choose dates from 2 Dec 2026, with the end on or after the start";
export const PERIOD_AFTER_AS_OF = "Usage is counted up to 10 Dec 2026 13:40 UTC; choose an end on or before 10 Dec 2026";

export type Period = Readonly<{ from: string; to: string }>;

export function validatePeriod(p: Period): string | null {
  if (!isIsoDate(p.from) || !isIsoDate(p.to)) return PERIOD_ERROR;
  if (p.from < LEDGER_FIRST_DAY || p.to < p.from) return PERIOD_ERROR;
  if (p.to > LEDGER_AS_OF_DAY) return PERIOD_AFTER_AS_OF;
  return null;
}

/** A statement may start before the first recorded day. */
export const statementPeriodOk = (p: Period) => isIsoDate(p.from) && isIsoDate(p.to) && p.from <= p.to && p.to <= LEDGER_AS_OF_DAY;

export type DayUsage = Readonly<{ day: string; missing: boolean } & Record<GrantId, number | null> & { total: number | null }>;

export type PeriodUsage = Readonly<{
  days: DayUsage[];
  byGrant: Record<GrantId, number>;
  /** Sum of the days that were returned. */
  total: number;
  /** True when one or more days are missing: the total is then a lower bound ("at least"). */
  atLeast: boolean;
  missingDays: string[];
  refused: typeof REFUSED_REQUESTS;
  grantsUsed: number;
}>;

/** Usage for a period. Missing days are never counted as 0; they make the total "at least". */
export function periodUsage(p: Period, missing: readonly string[] = []): PeriodUsage {
  const inPeriod = DAILY_USES.filter((d) => d.day >= p.from && d.day <= p.to);
  const ids = GRANTS.map((g) => g.id);
  const days: DayUsage[] = inPeriod.map((d) => {
    const isMissing = missing.includes(d.day);
    return {
      day: d.day,
      missing: isMissing,
      "GRT-0044": isMissing ? null : d["GRT-0044"],
      "GRT-0045": isMissing ? null : d["GRT-0045"],
      "GRT-0046": isMissing ? null : d["GRT-0046"],
      total: isMissing ? null : ids.reduce((sum, id) => sum + d[id], 0),
    };
  });
  const byGrant = Object.fromEntries(ids.map((id) => [id, days.reduce((sum, d) => sum + (d[id] ?? 0), 0)])) as Record<GrantId, number>;
  const total = ids.reduce((sum, id) => sum + byGrant[id], 0);
  const missingDays = days.filter((d) => d.missing).map((d) => d.day);
  return {
    days,
    byGrant,
    total,
    atLeast: missingDays.length > 0,
    missingDays,
    refused: REFUSED_REQUESTS.filter((r) => r.day >= p.from && r.day <= p.to),
    grantsUsed: ids.filter((id) => byGrant[id] > 0).length,
  };
}

/**
 * Last permitted use under a grant inside the period. Only the as-of day carries a time in the
 * fixture; earlier days give the date alone. Missing days are skipped, so the answer is the last
 * day the ledger returned with a use. Null when the grant had no use in the period.
 */
export function lastUseInPeriod(id: GrantId, p: Period, missing: readonly string[] = []): string | null {
  const last = DAILY_USES.filter((d) => d.day >= p.from && d.day <= p.to && !missing.includes(d.day) && d[id] > 0).at(-1);
  if (!last) return null;
  const recorded = GRANTS.find((g) => g.id === id)?.lastUse;
  if (last.day === LEDGER_AS_OF_DAY && recorded) return recorded;
  return `${dayText(last.day)} · time not in the demo fixture`;
}

/** "10 Dec 2026 13:40" → "2026-12-10"; null when the text does not start with a D MMM YYYY date. */
export function isoFromDayText(text: string): string | null {
  const match = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})/.exec(text);
  if (!match) return null;
  const month = MONTHS.indexOf(match[2]) + 1;
  if (!month) return null;
  return `${match[3]}-${String(month).padStart(2, "0")}-${match[1].padStart(2, "0")}`;
}

/** Percent with one decimal; "Unavailable" when the denominator is unknown or zero. */
export function percent1(numerator: number, denominator: number): string {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return "Unavailable";
  return `${(Math.round((numerator / denominator) * 1000) / 10).toFixed(1)}%`;
}

/** Service months present in SNP-0031 with their issued invoices. */
export const SERVICE_MONTHS: ReadonlyArray<{ month: string; invoices: number }> = [
  { month: "2026-06", invoices: 198 },
  { month: "2026-07", invoices: 204 },
  { month: "2026-08", invoices: 211 },
  { month: "2026-09", invoices: 219 },
  { month: "2026-10", invoices: 224 },
  { month: "2026-11", invoices: 228 },
];

function monthsInWindow(from: string, to: string): string[] {
  const months: string[] = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    months.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return months;
}

/** Coverage = service months present ÷ months in the window. Absent months read "Missing", not 0. */
export function coverage(fromMonth = "2026-06", toMonth = "2026-11") {
  const window = monthsInWindow(fromMonth, toMonth);
  const present = window.filter((month) => SERVICE_MONTHS.some((s) => s.month === month));
  return {
    months: window.length,
    present: present.length,
    missing: window.length - present.length,
    share: percent1(present.length, window.length),
    invoices: SERVICE_MONTHS.filter((s) => present.includes(s.month)).reduce((sum, s) => sum + s.invoices, 0),
  };
}

/* ------------------------------------------------------------------ G07-S11 statement */

export const UNAVAILABLE_RATE = "Unavailable · no approved price";
export const UNAVAILABLE_PAID = "Unavailable · payouts not implemented";

/** Cents to a two-decimal amount; negative values use a true minus sign. */
export function money2(cents: number): string {
  const sign = cents < 0 ? "−" : "";
  const abs = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(abs / 100).toLocaleString("en-US")}.${String(abs % 100).padStart(2, "0")}`;
}

export type IllustrationLine = Readonly<{ grant: GrantId; uses: number; gross: number; fee: number; net: number; paid: number; outstanding: number }>;

/**
 * Illustration only: what a line would accrue at a rate (cents per use) and a fee percentage.
 * Neither is an approved term. Paid is 0 in the illustration because a payout service would
 * have answered with no payout; today no payout service exists, so the real statement says
 * "Unavailable".
 */
export function illustration(usage: Pick<PeriodUsage, "byGrant">, rateCents = 50, feePercent = 20) {
  const lines: IllustrationLine[] = GRANTS.map(({ id }) => {
    const uses = usage.byGrant[id];
    const gross = uses * rateCents;
    const fee = Math.round((gross * feePercent) / 100);
    const net = gross - fee;
    return { grant: id, uses, gross, fee, net, paid: 0, outstanding: net };
  });
  const sum = (key: keyof Omit<IllustrationLine, "grant">) => lines.reduce((total, line) => total + line[key], 0);
  return {
    lines,
    total: { uses: sum("uses"), gross: sum("gross"), fee: sum("fee"), net: sum("net"), paid: sum("paid"), outstanding: sum("outstanding") },
  };
}

export type StatementKind = "open" | "incomplete" | "none";

/** No statement exists for a period that ends before DS-0131 was registered (2 Dec 2026). */
export function statementKind(p: Period, missing: readonly string[] = []): StatementKind {
  if (p.to < LEDGER_FIRST_DAY) return "none";
  return missing.some((day) => day >= p.from && day <= p.to) ? "incomplete" : "open";
}

/** Recorded events − refused requests = permitted uses = sum of statement lines. */
export function reconciliation(usage: PeriodUsage) {
  const lines = GRANTS.map(({ id }) => usage.byGrant[id]);
  const statement = lines.reduce((a, b) => a + b, 0);
  return {
    events: usage.total + usage.refused.length,
    refused: usage.refused.length,
    permitted: usage.total,
    lines,
    statement,
    difference: usage.total - statement,
    complete: !usage.atLeast,
  };
}

/** CSV of exactly the statement on screen; file name carries the period and its state. */
export function statementCsv(p: Period, usage: PeriodUsage): { name: string; body: string } {
  const rows = [
    ["Line", "Dataset version", "Usage in period", "Rate", "Accrued (USD)", "Paid (USD)", "Status"],
    ...GRANTS.map(({ id }) => [id, "DS-0131 · SNP-0031", String(usage.byGrant[id]), UNAVAILABLE_RATE, "Unavailable", UNAVAILABLE_PAID,
      usage.byGrant[id] > 0 ? "Usage recorded · not priced" : "Active grant · unused"]),
    ["Total", "DS-0131 · SNP-0031", String(usage.total), "Unavailable", "Unavailable", "Unavailable", `Open · usage only · not final · as of ${LEDGER_AS_OF}`],
  ];
  const quote = (cell: string) => `"${cell.replaceAll('"', '""')}"`;
  return {
    name: `statement-PRV-0007-DS-0131-${p.from}-to-${p.to}-usage-only-not-final-demo.csv`,
    body: rows.map((row) => row.map(quote).join(",")).join("\n") + "\n",
  };
}
