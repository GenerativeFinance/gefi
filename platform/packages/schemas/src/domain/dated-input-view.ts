// #1538: which dated rows an analyst could have known at a declared cutoff, and why every other row was left out.
// evaluation/dated_input_view.py implements the same rule; both are held to dated-input-view-vectors.v1.json.
// Pure selection over caller-supplied rows: it persists nothing, grants no source rights and starts no run.
import { bytesDigest, canonical } from "./common";

export const DATED_INPUT_VIEW = "dated-input-view-v1";

export type DatedRow = {
  deliveryId: string; entityId: string; period: string; revisionId: string; correctionOf: string | null;
  kind: "value" | "retraction"; value: string | null; unit: string;
  eventAt: string; publishedAt: string; retrievedAt: string; timeZone: string; transformationVersion: string;
};
export type Membership = { entityId: string; from: string; to: string | null; toKnownAt: string | null };
export type DatedInputRequest = {
  purpose: "input" | "target"; cutoff: string; maxAgeDays: number;
  calendar: { id: string; closed: string[] }; universe: Membership[]; periods: string[]; rows: DatedRow[];
};
export type Exclusion = "duplicate_delivery" | "outside_universe" | "period_not_requested" | "published_after_cutoff"
  | "retrieved_after_cutoff" | "retracted" | "retraction_notice" | "superseded";
export type Missing = "market_closed" | "retracted" | "available_after_cutoff" | "not_delivered";
export type DatedInputView = {
  view: typeof DATED_INPUT_VIEW; purpose: "input" | "target"; cutoff: string; calendarId: string;
  selected: { entityId: string; period: string; revisionId: string; value: string; unit: string; rowSha256: string }[];
  excluded: { deliveryId: string; reason: Exclusion }[];
  missing: { entityId: string; period: string; reason: Missing }[];
  stale: { entityId: string; latestPeriod: string | null }[];
  viewSha256: string;
};

export class DatedInputError extends Error {
  constructor(readonly code: string, readonly field: string) { super(`${code}: ${field}`); }
}
const fail = (code: string, field: string): never => { throw new DatedInputError(code, field); };

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const DECIMAL = /^-?(0|[1-9][0-9]{0,30})(\.[0-9]{1,18})?$/;
const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const INSTANT = /^([0-9]{4}-[0-9]{2}-[0-9]{2})T([01][0-9]|2[0-3]):([0-5][0-9]):([0-5][0-9])(Z|[+-](0[0-9]|1[0-4]):[0-5][0-9])$/;
const ROW_KEYS = ["correctionOf", "deliveryId", "entityId", "eventAt", "kind", "period", "publishedAt", "retrievedAt", "revisionId",
  "timeZone", "transformationVersion", "unit", "value"];
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function keys(value: unknown, expected: string[], field: string) {
  if (value === null || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).sort().join() !== [...expected].sort().join()) fail("INPUT_FIELDS", field);
}
const id = (value: unknown, field: string) => typeof value === "string" && ID.test(value) ? value : fail("INVALID_IDENTITY", field);
function day(value: unknown, field: string): string {
  if (typeof value !== "string" || !DAY.test(value)) return fail("INVALID_DATE", field);
  const date = new Date(`${value}T00:00:00Z`);
  return value >= "0001-01-01" && !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : fail("INVALID_DATE", field);
}
/** Seconds since the epoch. An explicit offset is required, so no reader has to guess a local time. */
function instant(value: unknown, field: string): number {
  const parts = typeof value === "string" ? INSTANT.exec(value) : null;
  if (!parts) return fail("INVALID_INSTANT", field);
  day(parts[1], field);
  return Date.parse(value as string) / 1000;
}
const zones = new Map<string, Intl.DateTimeFormat>();
function zoneOffset(zone: string, seconds: number, field: string): number {
  let format = zones.get(zone);
  if (!format) {
    if (!/^[A-Z][A-Za-z_]+(\/[A-Z][A-Za-z_]+)+$|^UTC$/.test(zone)) fail("INVALID_TIME_ZONE", field);
    try {
      format = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit" });
    } catch { return fail("INVALID_TIME_ZONE", field); }
    zones.set(zone, format);
  }
  const p = Object.fromEntries(format.formatToParts(new Date(seconds * 1000)).map(x => [x.type, x.value]));
  return Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!) / 1000 - seconds;
}
/** The written offset must be the zone's own offset at that instant: this refuses a clock reading daylight saving skipped. */
function zoned(value: unknown, zone: string, field: string): number {
  const seconds = instant(value, field), text = value as string;
  const sign = text.endsWith("Z") ? 0 : text[19] === "-" ? -1 : 1;
  const written = sign === 0 ? 0 : sign * (+text.slice(20, 22) * 3600 + +text.slice(23, 25) * 60);
  if (sign !== 0 && written !== zoneOffset(zone, seconds, field)) fail("OFFSET_ZONE_MISMATCH", field);
  if (sign === 0) zoneOffset(zone, seconds, field);
  return seconds;
}

type Known = { row: DatedRow; published: number; retrieved: number };

function parseRow(row: DatedRow): Known {
  keys(row, ROW_KEYS, "row");
  id(row.deliveryId, "deliveryId"); id(row.entityId, "entityId"); id(row.revisionId, "revisionId");
  id(row.unit, "unit"); id(row.transformationVersion, "transformationVersion"); day(row.period, "period");
  if (row.correctionOf !== null) id(row.correctionOf, "correctionOf");
  if (typeof row.timeZone !== "string") fail("INVALID_TIME_ZONE", "timeZone");
  if (row.kind === "value") {
    if (typeof row.value !== "string" || !DECIMAL.test(row.value)) fail("INVALID_VALUE", "value");
    if (row.correctionOf === row.revisionId) fail("CORRECTION_CYCLE", "correctionOf");
  } else if (row.kind === "retraction") {
    if (row.value !== null) fail("INVALID_VALUE", "value");
    if (row.correctionOf === null) fail("RETRACTION_TARGET_REQUIRED", "correctionOf");
  } else fail("INVALID_KIND", "kind");
  zoned(row.eventAt, row.timeZone, "eventAt");
  const published = zoned(row.publishedAt, row.timeZone, "publishedAt"), retrieved = instant(row.retrievedAt, "retrievedAt");
  if (retrieved < published) fail("RETRIEVED_BEFORE_PUBLISHED", "retrievedAt");
  return { row, published, retrieved };
}

/** Refuse one row that breaks a rule of its own, before it is compared with any other. */
export function checkDatedRow(row: DatedRow): void { parseRow(row); }

const content = ({ row }: Known) => canonical({ ...row, deliveryId: null, retrievedAt: null });

/** Select one revision per entity and period, using only what was published and held here by the cutoff. */
export async function datedInputView(request: DatedInputRequest): Promise<DatedInputView> {
  keys(request, ["purpose", "cutoff", "maxAgeDays", "calendar", "universe", "periods", "rows"], "request");
  if (request.purpose !== "input" && request.purpose !== "target") fail("INVALID_PURPOSE", "purpose");
  const cutoff = instant(request.cutoff, "cutoff");
  if (!Number.isInteger(request.maxAgeDays) || request.maxAgeDays < 0 || request.maxAgeDays > 3660) fail("INVALID_INTEGER", "maxAgeDays");
  keys(request.calendar, ["id", "closed"], "calendar");
  id(request.calendar.id, "calendar.id");
  if (!Array.isArray(request.calendar.closed)) fail("INVALID_ARRAY", "calendar.closed");
  if (!Array.isArray(request.periods)) fail("INVALID_ARRAY", "periods");
  if (!Array.isArray(request.universe)) fail("INVALID_ARRAY", "universe");
  if (!Array.isArray(request.rows)) fail("INVALID_ARRAY", "rows");
  const closed = new Set(request.calendar.closed.map(d => day(d, "calendar.closed")));
  const periods = [...new Set(request.periods.map(d => day(d, "periods")))].sort(byText);
  if (periods.length !== request.periods.length || !periods.length) fail("DUPLICATE_OR_EMPTY", "periods");
  const universe = new Map<string, { from: string; to: string | null }>();
  for (const m of request.universe) {
    keys(m, ["entityId", "from", "to", "toKnownAt"], "universe");
    if (universe.has(id(m.entityId, "universe.entityId"))) fail("DUPLICATE_OR_EMPTY", "universe");
    day(m.from, "universe.from");
    if ((m.to === null) !== (m.toKnownAt === null)) fail("INPUT_FIELDS", "universe.toKnownAt");
    if (m.to !== null && day(m.to, "universe.to") <= m.from) fail("DATE_RANGE", "universe.to");
    // An exit announced after the cutoff was not known, so the entity is still a member in this view.
    universe.set(m.entityId, { from: m.from, to: m.to !== null && instant(m.toKnownAt, "universe.toKnownAt") <= cutoff ? m.to : null });
  }
  const member = (entity: string, period: string) => {
    const m = universe.get(entity);
    return !!m && m.from <= period && (m.to === null || period < m.to);
  };

  const parsed = request.rows.map(parseRow);
  if (new Set(parsed.map(k => k.row.deliveryId)).size !== parsed.length) fail("DUPLICATE_OR_EMPTY", "deliveryId");
  parsed.sort((a, b) => a.retrieved - b.retrieved || byText(a.row.deliveryId, b.row.deliveryId));
  const excluded: DatedInputView["excluded"] = [], first = new Map<string, Known>();
  const exclude = (k: Known, reason: Exclusion) => { excluded.push({ deliveryId: k.row.deliveryId, reason }); };
  for (const k of parsed) {
    const earlier = first.get(k.row.revisionId);
    if (!earlier) first.set(k.row.revisionId, k);
    else if (content(earlier) !== content(k)) fail("REVISION_CONFLICT", "revisionId");
    else exclude(k, "duplicate_delivery");
  }
  for (const k of first.values()) {
    const target = k.row.correctionOf === null ? undefined : first.get(k.row.correctionOf);
    if (!target) continue;
    if (target.row.entityId !== k.row.entityId || target.row.period !== k.row.period) fail("CORRECTION_KEY_MISMATCH", "correctionOf");
    if (target.row.kind === "retraction") fail("CORRECTION_OF_RETRACTION", "correctionOf");
    if (k.published <= target.published) fail("CORRECTION_NOT_LATER", "publishedAt");
  }

  const available = (k: Known) => k.published <= cutoff && k.retrieved <= cutoff;
  const retracted = new Set([...first.values()].filter(k => k.row.kind === "retraction" && available(k)).map(k => k.row.correctionOf!));
  const groups = new Map<string, { live: Known[]; late: boolean; retracted: boolean }>();
  for (const k of first.values()) {
    const { entityId, period, kind, revisionId } = k.row;
    if (!periods.includes(period)) { exclude(k, "period_not_requested"); continue; }
    if (!member(entityId, period)) { exclude(k, "outside_universe"); continue; }
    const key = `${entityId} ${period}`, group = groups.get(key) ?? { live: [], late: false, retracted: false };
    groups.set(key, group);
    if (!available(k)) { exclude(k, k.published > cutoff ? "published_after_cutoff" : "retrieved_after_cutoff"); if (kind === "value") group.late = true; }
    else if (kind === "retraction") exclude(k, "retraction_notice");
    else if (retracted.has(revisionId)) { exclude(k, "retracted"); group.retracted = true; }
    else group.live.push(k);
  }

  const selected: DatedInputView["selected"] = [], missing: DatedInputView["missing"] = [], stale: DatedInputView["stale"] = [];
  const oldest = new Date((Math.floor(cutoff / 86400) - request.maxAgeDays) * 86400_000).toISOString().slice(0, 10);
  for (const entityId of [...universe.keys()].sort(byText)) {
    let latestPeriod: string | null = null;
    for (const period of periods) {
      if (!member(entityId, period)) continue;
      const group = groups.get(`${entityId} ${period}`), live = (group?.live ?? []).sort((a, b) => b.published - a.published);
      if (live.length > 1 && live[0]!.published === live[1]!.published) fail("AMBIGUOUS_REVISION_ORDER", "publishedAt");
      const chosen = live[0];
      for (const k of live.slice(1)) exclude(k, "superseded");
      if (chosen) {
        latestPeriod = period;
        const rowSha256 = await bytesDigest(new TextEncoder().encode(canonical(chosen.row)));
        selected.push({ entityId, period, revisionId: chosen.row.revisionId, value: chosen.row.value!, unit: chosen.row.unit, rowSha256 });
      } else missing.push({ entityId, period, reason: closed.has(period) ? "market_closed" : group?.retracted ? "retracted"
        : group?.late ? "available_after_cutoff" : "not_delivered" });
    }
    if (latestPeriod === null || latestPeriod < oldest) stale.push({ entityId, latestPeriod });
  }
  excluded.sort((a, b) => byText(a.deliveryId, b.deliveryId));
  const view = { view: DATED_INPUT_VIEW, purpose: request.purpose, cutoff: new Date(cutoff * 1000).toISOString().replace(".000Z", "Z"),
    calendarId: request.calendar.id, selected, excluded, missing, stale } as const;
  return { ...view, viewSha256: await bytesDigest(new TextEncoder().encode(canonical(view))) };
}
