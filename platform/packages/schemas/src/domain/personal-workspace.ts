import { z } from "zod";
import { Digest, Timestamp } from "./common";

/** My workspace (#1256): the shapes the API, the web client and the fake owner used by the browser check agree on.
 * A personal workspace belongs to one verified identity and to no organization. It holds synthetic figures only.
 * Nothing here stores or returns an email, an identity subject or the hosting organization id: every object is
 * strict, so a response that carried one would fail this contract. See docs/personal-workspace.md. */

/** The six-input demo example. It is not the research model and carries no research pass. */
export const PERSONAL_ENGINE = "example-runway-1";
/** Must equal PILOT_NOTICE.version in apps/web/src/lib/pilot-notice.ts. The test reads that file and compares. */
export const NOTICE_VERSION = "pilot-notice-1";
export const PERSONAL_DATA_CLASS = "synthetic";
export const WORKSPACE_NAME = "My workspace";
/** Months the example covers, Jan 2027 to Dec 2028. */
export const HORIZON_MONTHS = 24;

/** The same limits as the public calculator (apps/web/src/lib/m8/model-workspace.ts, readRunwayInput).
 * Rates are fractions: 0.06 is 6% a month. */
/** Negative zero is refused: the calculator sends 0, and two spellings of one number must not reach a digest. */
const plain = (value: number) => !Object.is(value, -0);
const Usd = z.number().min(0).max(1e12).refine(plain, "negative_zero");
const Growth = z.number().gt(-1).max(1).refine(plain, "negative_zero");
export const INPUT_IDS = ["A-01", "A-02", "A-03", "A-04", "A-05", "A-06"] as const;
/** Six numbers and nothing else: no label, no note, no file. z.number() refuses NaN and both infinities. */
export const SixInputs = z.strictObject({
  /** Opening cash, USD. */
  "A-01": Usd,
  /** Revenue in the first month, USD. */
  "A-02": Usd,
  /** Revenue growth a month. */
  "A-03": Growth,
  /** Gross margin, share of revenue. */
  "A-04": z.number().min(0).max(1).refine(plain, "negative_zero"),
  /** Operating expenses in the first month, USD. */
  "A-05": Usd,
  /** Expense growth a month. */
  "A-06": Growth,
});
export type SixInputs = z.infer<typeof SixInputs>;

/** RUN-0001: the number of a run inside one workspace. Every version of the run shares it. One run has one
 * spelling: four digits padded with zeros, or five to nine digits with no leading zero. RUN-0000 is no saved run. */
export const RunId = z.string().regex(/^RUN-(?:(?!0000)[0-9]{4}|[1-9][0-9]{4,8})$/);
export const displayRunId = (runNumber: number) => {
  if (!Number.isSafeInteger(runNumber) || runNumber < 1 || runNumber > 999_999_999) throw new RangeError("run_number_out_of_range");
  return `RUN-${String(runNumber).padStart(4, "0")}`;
};
const Version = z.number().int().positive().max(1_000_000);
const RecordId = z.uuid();

export const CreateWorkspaceRequest = z.strictObject({ noticeVersion: z.literal(NOTICE_VERSION) });
export type CreateWorkspaceRequest = z.infer<typeof CreateWorkspaceRequest>;

/** What the browser may send to save a run. There is no result field: the server calculates and stores its own. */
export const SaveRunRequest = z.strictObject({
  engine: z.literal(PERSONAL_ENGINE),
  inputs: SixInputs,
  dataClass: z.literal(PERSONAL_DATA_CLASS),
  noticeVersion: z.literal(NOTICE_VERSION),
  /** The person ticked the box that names what is copied and where. */
  consent: z.strictObject({ copies: z.literal("six_inputs"), destination: z.literal("my_workspace") }),
  /** Present when this save is a new version of an existing run. It must name the latest version. */
  basedOn: z.strictObject({ runId: RunId, version: Version }).optional(),
});
export type SaveRunRequest = z.infer<typeof SaveRunRequest>;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
/** "Jan 2027" for month 1, "Dec 2028" for month 24. The same rule as `exampleRunwayPeriodLabel` in @gefi/calc. */
export const monthLabel = (month: number) => `${MONTHS[(month - 1) % 12]} ${2027 + Math.floor((month - 1) / 12)}`;
const MonthLabel = z.string().regex(/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) 202[78]$/);
/** The answer of the example, unrounded. The same fields as the summary of `exampleRunway` in @gefi/calc. `runwayMonths` null means no month-end below zero inside the period ("24+"). */
export const RunSummary = z.strictObject({
  horizonMonths: z.literal(HORIZON_MONTHS),
  runwayMonths: z.number().int().min(0).max(HORIZON_MONTHS - 1).nullable(),
  /** 1 is Jan 2027. */
  firstNegativeMonth: z.number().int().min(1).max(HORIZON_MONTHS).nullable(),
  /** "Nov 2028". Made by the engine from the month number; never typed by a person. */
  firstNegativeLabel: MonthLabel.nullable(),
  closingLabel: z.literal(monthLabel(HORIZON_MONTHS)),
  closingCash: z.number(),
  /** Closing cash equals opening cash plus the sum of net cash flow, within half a dollar. */
  reconciles: z.boolean(),
}).refine(summary => summary.firstNegativeMonth === null ? summary.runwayMonths === null : summary.runwayMonths === summary.firstNegativeMonth - 1,
  "runway_does_not_match_first_negative_month")
  .refine(summary => summary.firstNegativeLabel === (summary.firstNegativeMonth === null ? null : monthLabel(summary.firstNegativeMonth)),
    "label_does_not_match_first_negative_month");
export type RunSummary = z.infer<typeof RunSummary>;

export const WorkspaceView = z.strictObject({
  workspaceId: RecordId,
  name: z.literal(WORKSPACE_NAME),
  /** Shown as "Only you". No other value exists: a personal workspace has no members and no grants. */
  visibility: z.literal("only_you"),
  dataClass: z.literal(PERSONAL_DATA_CLASS),
  /** The notice version recorded when the workspace was made. It may be older than the current one; it is never free text. */
  noticeVersion: z.string().regex(/^pilot-notice-[1-9][0-9]{0,5}$/),
  createdAt: Timestamp,
});
export type WorkspaceView = z.infer<typeof WorkspaceView>;

/** One saved version of a run. A version is never rewritten; a change is a new version. */
export const RunVersionView = z.strictObject({
  displayId: RunId,
  version: Version,
  recordId: RecordId,
  engine: z.literal(PERSONAL_ENGINE),
  dataClass: z.literal(PERSONAL_DATA_CLASS),
  /** The server's time for the save. */
  savedAt: Timestamp,
  inputs: SixInputs,
  summary: RunSummary,
  inputDigest: Digest,
  resultDigest: Digest,
  previousVersion: Version.nullable(),
  /** Whether calculating again from the stored inputs gave the stored result when this view was made. */
  reproduced: z.boolean(),
}).refine(run => (run.version === 1) === (run.previousVersion === null) && (run.previousVersion === null || run.previousVersion < run.version),
  "previous_version_does_not_match_version");
export type RunVersionView = z.infer<typeof RunVersionView>;

/** The most versions one workspace keeps. */
export const RUN_VERSION_LIMIT = 200;
export const RunList = z.strictObject({ runs: z.array(RunVersionView).max(RUN_VERSION_LIMIT) });
export type RunList = z.infer<typeof RunList>;

/** Every refusal of the personal routes, with its HTTP status. The body is `{ error: code }`. */
export const PERSONAL_ERRORS = {
  /** The deployment runs in demo mode, where nothing private is stored. */
  authenticated_mode_required: 409,
  /** The deployment has no durable store for personal workspaces. */
  personal_workspace_unavailable: 503,
  /** The store refused or failed for this one request. Nothing was stored, and the same request may work later. */
  personal_store_failed: 503,
  /** The deployment has not switched personal workspaces on, or runs in production mode. */
  personal_workspace_not_offered: 403,
  workspace_limit_reached: 403,
  session_required: 401,
  session_revoked: 401,
  /** Also the answer for another person's record, so an id cannot be probed. */
  not_found: 404,
  idempotency_conflict: 409,
  version_conflict: 409,
  unchanged_inputs: 409,
  notice_required: 409,
  run_limit_reached: 409,
  /** The run's figures were erased; its ids and digests remain. It gets no new version, and no report of it can be rebuilt. */
  run_erased: 409,
  /** The request names another workspace, or another person's mark, than the signed-in person's: someone else signed in with this browser. Nothing was read or changed. */
  workspace_changed: 409,
} as const;
export type PersonalErrorCode = keyof typeof PERSONAL_ERRORS;
export const PersonalErrorCode = z.enum(Object.keys(PERSONAL_ERRORS) as [PersonalErrorCode, ...PersonalErrorCode[]]);
export const PersonalError = z.strictObject({ error: PersonalErrorCode });
export type PersonalError = z.infer<typeof PersonalError>;
/** The answer to "which workspace is mine?" for a person who has none yet. `visitor` is an opaque mark of that person. A page
 * has no workspace id to name before the workspace is made, so it names the mark: two people can use one browser, and a request
 * that names another person's mark is refused with `workspace_changed`. */
export const FirstVisit = z.strictObject({ error: z.literal("not_found"), visitor: Digest });
export type FirstVisit = z.infer<typeof FirstVisit>;
/** The refusals that mean "this deployment does not offer saving". A client shows them as unavailable, never as saved. */
export const NOT_OFFERED_CODES: readonly PersonalErrorCode[] = ["authenticated_mode_required", "personal_workspace_unavailable", "personal_workspace_not_offered", "workspace_limit_reached"];
