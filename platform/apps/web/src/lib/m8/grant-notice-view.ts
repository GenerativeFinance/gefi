// Reads the recorded grant notice replay (#1567) for the funding page. Nothing is calculated here beyond checking that
// the recorded parts agree with each other. The records come from platform/evaluation/grant_notice_view.py, which runs
// the reference code on invented notices. No issuer was contacted and no notice here is real.
import { createHash } from "node:crypto";
import { z } from "zod";
import observed from "./grant-notice-observed.json" with { type: "json" };
import { formatMinor } from "./report-format.ts";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const revisionId = z.string().regex(/^[a-f0-9]{40}$/);
const utc = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
const whole = z.string().regex(/^(0|[1-9]\d*)$/);
const blob = z.object({ json: z.string(), sha256: digest }).strict();
const record = z.object({ id: z.string().min(1), label: z.string().min(1), input: blob, outcome: blob }).strict();

/** Every freshness answer the reference can give. A new one fails the build until it has words here. */
export const NOTICE_STATES = {
  current_open_notice: { word: "Open and checked", text: "The latest revision is open, was seen in the last complete refresh, and the time asked about falls between its known opening and closing moments." },
  forecast: { word: "Forecast", text: "The issuer has announced it but it is not open, so it cannot be applied to." },
  closed: { word: "Closed", text: "The issuer marks it closed." },
  withdrawn: { word: "Withdrawn", text: "The issuer withdrew it. Earlier revisions are kept." },
  notice_stale: { word: "Not checked recently", text: "The latest revision was not in the most recent complete refresh of its source, or that refresh is older than the allowed age." },
  refresh_incomplete: { word: "Refresh incomplete", text: "The latest refresh of this source did not finish, so the notice cannot be relied on." },
  uncertain_application_window: { word: "Closing moment unknown", text: "The opening or closing time cannot be placed at one moment." },
  invalid_application_window: { word: "Dates do not fit", text: "The notice opens at or after the time it closes." },
  before_open: { word: "Not open yet", text: "The opening moment has not been reached." },
  deadline_elapsed: { word: "Deadline passed", text: "The closing moment has passed." },
  notice_missing: { word: "Not found", text: "No such notice, or its source was never refreshed." },
  refresh_after_cutoff: { word: "Refreshed later", text: "The source was refreshed after the time asked about." },
  wrong_instrument: { word: "Not a call", text: "The notice is a tender, not a call for applications." },
} as const;
export type NoticeState = keyof typeof NOTICE_STATES;
const stateNames = Object.keys(NOTICE_STATES) as [NoticeState, ...NoticeState[]];

/** Why a written date gives no moment. */
export const DATE_UNCERTAINTY = {
  date_missing: "Not given by the notice",
  date_only: "No time given: a date alone sets no moment",
  timezone_missing: "Time zone not given, so no moment is set",
  timezone_offset_conflict: "The offset written does not match the zone, so no moment is set",
  ambiguous_local_time: "This local time happens twice when the clocks go back, so no single moment is set",
  nonexistent_local_time: "This local time is skipped when the clocks go forward, so no moment is set",
  timezone_unknown: "The zone name is not known, so no moment is set",
  date_invalid: "The text is not a date",
} as const;
type Uncertainty = keyof typeof DATE_UNCERTAINTY;
const uncertaintyNames = Object.keys(DATE_UNCERTAINTY) as [Uncertainty, ...Uncertainty[]];

/** Why a refresh is refused whole. */
export const REFRESH_REFUSALS = {
  conflicting_notice_revision: "the same revision name arrived with different content",
  conflicting_refresh: "a second, different response arrived for the same refresh time",
  ambiguous_revision_order: "two revisions carry the same revision time",
  future_notice_revision: "a revision is dated after the refresh that brought it",
  refresh_out_of_order: "the refresh is older than one already applied",
  refresh_limit: "the refresh is larger than the reference accepts",
  refresh_complete: "the refresh does not say whether it finished",
  page_shape: "a page of the refresh is not a list",
} as const;
type Refusal = keyof typeof REFRESH_REFUSALS;
const refusalNames = Object.keys(REFRESH_REFUSALS) as [Refusal, ...Refusal[]];

/** The fixtures are invented rows in the shape of two public sources. Nothing was fetched from either. */
export const NOTICE_SOURCES = { grants_gov: "Grants.gov shape", eu_funding_tenders: "EU Funding & Tenders shape" } as const;
const source = z.enum(["grants_gov", "eu_funding_tenders"]);
export const NOT_GIVEN = "Not given by the notice";

const sourceDate = z.object({ text: z.string().nullable(), zone: z.string().nullable(), instantUtc: utc.nullable(), uncertainty: z.enum(uncertaintyNames).nullable() }).strict();
const notice = z.object({
  source, noticeId: z.string().min(1), revision: z.string().min(1), revisedAtUtc: utc, canonicalUrl: z.string().min(1), sponsor: z.string().nullable(),
  opportunity: z.enum(["call", "tender"]), instrument: z.string().nullable(), status: z.enum(["forecast", "open", "closed", "withdrawn"]),
  geography: z.array(z.string()).nullable(), applicantTypes: z.array(z.string()).nullable(), matchingBps: z.number().int().min(0).max(10000).nullable(),
  award: z.object({ currency: z.string().regex(/^[A-Z]{3}$/).nullable(), minorDigits: z.number().int().min(0).max(4).nullable(), minimumMinor: whole.nullable(), maximumMinor: whole.nullable() }).strict(),
  opens: sourceDate, closes: sourceDate,
}).strict();
const outcome = z.object({
  status: z.enum(["applied", "refused", "assessed"]), code: z.enum(refusalNames).nullable(),
  notices: z.array(z.object({ source, noticeId: z.string(), state: z.enum(stateNames), lastCheckedUtc: utc.nullable(), revisions: z.array(notice).min(1) }).strict()),
  refreshes: z.array(z.object({ source, attemptedAtUtc: utc, lastSuccessUtc: utc.nullable(), complete: z.boolean() }).strict()),
}).strict();
const given = z.object({
  asOf: utc, maximumAgeSeconds: z.number().int().positive(),
  refresh: z.object({ source, attemptedAt: utc, complete: z.boolean(), pages: z.array(z.array(z.object({ id: z.string(), revision: z.string() }).passthrough())).length(1) }).strict().nullable(),
}).strict();
const pinnedFile = z.object({ path: z.string(), sha256: digest }).strict();
const reportSchema = z.object({
  schema: z.literal("gefi.grant-notice-view.v1"), scope: z.literal("public_synthetic_reference_only"),
  producers: z.array(pinnedFile.extend({ sourceRevision: revisionId }).strict()).min(1),
  fixtures: z.array(pinnedFile.extend({ source, fixture: z.literal("invented public-field projection, not an issuer response") }).strict()).length(2),
  plan: pinnedFile, settings: z.object({ maximumAgeSeconds: z.number().int().positive() }).strict(),
  steps: z.array(record).min(1), dates: z.array(record).min(1),
}).strict();

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
function unpack(value: { json: string; sha256: string }): unknown {
  if (sha(value.json) !== value.sha256) throw new Error("A recorded step does not match its digest.");
  return JSON.parse(value.json);
}
const disagree = (): never => { throw new Error("The recorded notice steps do not agree with each other."); };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-11-02T22:00:00Z" → "2 Nov 2026, 22:00 UTC". */
export function utcText(value: string): string {
  const [, y, m, d, hh, mm] = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):\d{2}Z$/.exec(value) ?? disagree();
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}, ${hh}:${mm} UTC`;
}
/** 86400 → "24 hours". */
export function ageText(seconds: number): string {
  if (seconds % 3600 !== 0) return `${seconds} seconds`;
  const hours = seconds / 3600;
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}
/** 2500 basis points → "25%"; 2550 → "25.5%". */
export const bpsText = (bps: number) => `${(bps / 100).toString()}%`;

/** The issuer's own words stay apart from the moment the reference worked out. Neither is ever blank. */
export function dateLines(value: z.infer<typeof sourceDate>) {
  if ((value.instantUtc === null) !== (value.uncertainty !== null)) disagree();
  return {
    written: value.text === null ? NOT_GIVEN : `${value.text} as written in the notice${value.zone ? `, zone ${value.zone}` : ", no zone"}`,
    moment: value.instantUtc !== null ? utcText(value.instantUtc) : value.text === null ? "No moment: no date given" : DATE_UNCERTAINTY[value.uncertainty!],
    known: value.instantUtc !== null,
  };
}
const listed = (values: string[] | null) => (values === null || values.length === 0 ? NOT_GIVEN : values.join(", "));

function noticeView(row: z.infer<typeof notice>) {
  const { award } = row;
  const money = (minor: string | null) => (minor === null || award.currency === null || award.minorDigits === null ? null : formatMinor(minor, award.minorDigits, award.currency));
  const low = money(award.minimumMinor), high = money(award.maximumMinor);
  return {
    revision: row.revision, revised: utcText(row.revisedAtUtc), status: row.status, sponsor: row.sponsor ?? NOT_GIVEN, address: row.canonicalUrl,
    kind: `${row.opportunity === "call" ? "Call for applications" : "Tender"}${row.instrument ? `, ${row.instrument}` : ""}`,
    // Literal terms from the notice. "EEA" stays "EEA": no country list is worked out from it.
    geography: listed(row.geography), applicantTypes: listed(row.applicantTypes),
    matching: row.matchingBps === null ? NOT_GIVEN : `At least ${bpsText(row.matchingBps)} of the budget`,
    award: low && high ? `${low} to ${high}` : low ? `From ${low}; upper limit not given by the notice` : high ? `Up to ${high}; lower limit not given by the notice` : NOT_GIVEN,
    opens: dateLines(row.opens), closes: dateLines(row.closes),
  };
}

export function decodeGrantNotices(raw: unknown) {
  const report = reportSchema.parse(raw);
  let previous: z.infer<typeof outcome> | null = null;
  const ids = new Set<string>();
  const steps = report.steps.map((item) => {
    if (ids.has(item.id)) disagree();
    ids.add(item.id);
    const input = given.parse(unpack(item.input));
    const result = outcome.parse(unpack(item.outcome));
    if (input.maximumAgeSeconds !== report.settings.maximumAgeSeconds) disagree();
    if ((result.status === "refused") !== (result.code !== null) || (result.status === "assessed") !== (input.refresh === null)) disagree();
    for (const row of result.notices) {
      const times = row.revisions.map((revision) => revision.revisedAtUtc);
      if (times.some((time, index) => index > 0 && time <= times[index - 1])) disagree();
      if (row.revisions.some((revision) => revision.source !== row.source || revision.noticeId !== row.noticeId)) disagree();
      // A written date has either one moment or a reason for having none, never both and never neither.
      for (const revision of row.revisions) for (const date of [revision.opens, revision.closes]) if ((date.instantUtc === null) !== (date.uncertainty !== null)) disagree();
      const latest = row.revisions[row.revisions.length - 1];
      // A notice the issuer does not mark open can only be reported under the issuer's own status.
      if (latest.opportunity === "call" && latest.status !== "open" && row.state !== latest.status && row.state !== "refresh_after_cutoff") disagree();
      if (row.state === "current_open_notice" && (latest.status !== "open" || latest.opens.instantUtc === null || latest.closes.instantUtc === null)) disagree();
    }
    // A refused or assess-only step must leave every notice history as the step before left it.
    if (result.status !== "applied" && previous && JSON.stringify(result.notices.map((row) => row.revisions)) !== JSON.stringify(previous.notices.map((row) => row.revisions))) disagree();
    const earlier = previous;
    previous = result;
    const refresh = input.refresh;
    const arrived = refresh === null ? "Nothing arrives. The notices are only asked about again."
      : `${NOTICE_SOURCES[refresh.source]}: ${refresh.complete ? "complete" : "incomplete"} refresh at ${utcText(refresh.attemptedAt)} with ${
        refresh.pages[0].length === 0 ? "no notice" : refresh.pages[0].map((row) => `${row.id} revision ${row.revision}`).join(" and ")}.`;
    return {
      id: item.id, label: item.label, inputSha256: item.input.sha256, outcomeSha256: item.outcome.sha256, askedAt: utcText(input.asOf), arrived,
      result: result.code !== null ? `Refused whole: ${REFRESH_REFUSALS[result.code]}. Nothing changes.` : result.status === "assessed" ? "No change to any notice." : "Applied.",
      refused: result.code !== null,
      notices: result.notices.map((row) => {
        const before = earlier?.notices.find((other) => other.noticeId === row.noticeId && other.source === row.source);
        return { key: `${item.id}-${row.source}-${row.noticeId}`, noticeId: row.noticeId, state: row.state, word: NOTICE_STATES[row.state].word,
          revisions: row.revisions.length, added: row.revisions.length - (before?.revisions.length ?? 0) };
      }),
    };
  });
  const last = previous as z.infer<typeof outcome> | null;
  if (!last || last.notices.length === 0) throw new Error("The replay records no notice.");
  const notices = last.notices.map((row) => {
    const revisions = row.revisions.map(noticeView);
    return { key: `${row.source}-${row.noticeId}`, noticeId: row.noticeId, source: NOTICE_SOURCES[row.source], state: row.state, ...NOTICE_STATES[row.state],
      lastChecked: row.lastCheckedUtc === null ? "Never seen in a complete refresh" : utcText(row.lastCheckedUtc), latest: revisions[revisions.length - 1], revisions };
  });
  const dates = report.dates.map((item) => {
    const input = z.object({ text: z.string().nullable(), zone: z.string().nullable() }).strict().parse(unpack(item.input));
    const result = sourceDate.parse(unpack(item.outcome));
    if (result.text !== input.text || result.zone !== input.zone) disagree();
    return { id: item.id, label: item.label, ...dateLines(result) };
  });
  return { steps, notices, dates, maximumAge: ageText(report.settings.maximumAgeSeconds), producers: report.producers, fixtures: report.fixtures, plan: report.plan };
}
export type GrantNoticeView = ReturnType<typeof decodeGrantNotices>;

export function readGrantNotices(raw: unknown = observed) {
  try { return { kind: "ready" as const, value: decodeGrantNotices(raw) }; }
  catch (error) {
    // Schema and digest failures get one plain sentence; the page never shows part of a record.
    const message = error instanceof z.ZodError || !(error instanceof Error) ? "The recorded notice replay could not be read." : error.message;
    return { kind: "unavailable" as const, message };
  }
}

/** Shown as plain text with a reason, never as a control. */
export const NOTICE_UNAVAILABLE_ACTIONS = [
  { name: "Search live notices", reason: "Unavailable. No live source is connected: no first market is chosen, and neither source's terms, retention, attribution or reuse rules are on file." },
  { name: "Refresh or follow a notice", reason: "Unavailable. Nothing fetches or stores notices, and no scheduled refresh exists." },
  { name: "Export a notice for an application", reason: "Unavailable. No route does this, and the application rules are still in unmerged work." },
] as const;
