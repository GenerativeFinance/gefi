import { z } from "zod";
import { Digest, Timestamp } from "./common";
import {
  HORIZON_MONTHS, INPUT_IDS, PERSONAL_DATA_CLASS, PERSONAL_ENGINE, RUN_VERSION_LIMIT, RunId, RunSummary, SixInputs, WORKSPACE_NAME,
} from "./personal-workspace";

/** My workspace (#1256): stored private report drafts and erasing a run. The shapes the API and the web client agree on.
 * A stored report is a record of choices: which saved run version it cites, with that version's result digest, and
 * which fixed parts it has. It holds no figure and no free text. The document is rebuilt by the service from the saved
 * run each time it is exported, so erasing the run removes every figure from its reports as well.
 * Owner's answers of 25 Dec 2026 (counsel has not reviewed any of them): reports are stored for the "Only you" audience
 * only (answer 4); a person may erase a saved run, with figures removed and ids and digests kept (answer 5); a report
 * for a named project audience stays unavailable (answer 7). Nothing here stores or returns an email, an identity
 * subject or the hosting organization id: every object is strict. */

/** RPT-0001: the number of a report inside one workspace. Every version of the report shares it. One spelling, as RunId. */
export const ReportId = z.string().regex(/^RPT-(?:(?!0000)[0-9]{4}|[1-9][0-9]{4,8})$/);
export const displayReportId = (reportNumber: number) => {
  if (!Number.isSafeInteger(reportNumber) || reportNumber < 1 || reportNumber > 999_999_999) throw new RangeError("report_number_out_of_range");
  return `RPT-${String(reportNumber).padStart(4, "0")}`;
};
const Version = z.number().int().positive().max(1_000_000);
const RecordId = z.uuid();

/** The parts of a report. Fixed choices in a fixed order; the web page shows the same five (lib/m8/personal-report.ts). */
export const REPORT_CONTENT_IDS = ["answer", "inputs", "monthly", "difference", "limits"] as const;
export type ReportContentId = (typeof REPORT_CONTENT_IDS)[number];
/** Always part of a report. */
export const REQUIRED_REPORT_CONTENT_IDS: readonly ReportContentId[] = ["answer", "limits"];
/** The chosen parts in their fixed order, always with the required ones. Anything that is not a fixed choice is dropped. */
export const reportContents = (chosen: readonly string[]): ReportContentId[] =>
  REPORT_CONTENT_IDS.filter(id => REQUIRED_REPORT_CONTENT_IDS.includes(id) || chosen.includes(id));
/** Exactly that form: fixed ids, fixed order, none twice, the required ones present. */
export const ReportContents = z.array(z.enum(REPORT_CONTENT_IDS)).min(REQUIRED_REPORT_CONTENT_IDS.length).max(REPORT_CONTENT_IDS.length)
  .refine(list => { const normal = reportContents(list); return normal.length === list.length && normal.every((id, index) => id === list[index]); },
    "contents_not_in_fixed_form");

/** The owner's own checks. All four, in this order; they are not an independent review. */
export const SELF_CHECK_IDS = ["source", "figures", "synthetic", "unreviewed"] as const;
export const SelfChecks = z.tuple([z.literal("source"), z.literal("figures"), z.literal("synthetic"), z.literal("unreviewed")]);

/** The one audience a report can be stored for. A project audience needs stored, independently reviewed reports. */
export const STORED_REPORT_AUDIENCE = "only_you";
export const STORED_REPORT_STATE = "private_draft";
export const STORED_REPORT_REVIEW = "not_independently_reviewed";

const Source = z.strictObject({ runId: RunId, version: Version });
const withoutDifferenceForVersionOne = (request: { source: { version: number }; contents: readonly string[] }) =>
  request.source.version > 1 || !request.contents.includes("difference");

/** What the browser may send to store a draft: the run version it cites and the fixed parts. No figure, no title, no note. */
export const CreateReportRequest = z.strictObject({ source: Source, contents: ReportContents, audience: z.literal(STORED_REPORT_AUDIENCE) })
  .refine(withoutDifferenceForVersionOne, "first_version_has_no_version_before_it");
export type CreateReportRequest = z.infer<typeof CreateReportRequest>;
/** A new version of a stored report. `basedOn` must name its latest version. */
export const NewReportVersionRequest = z.strictObject({ basedOn: Version, source: Source, contents: ReportContents, audience: z.literal(STORED_REPORT_AUDIENCE) })
  .refine(withoutDifferenceForVersionOne, "first_version_has_no_version_before_it");
export type NewReportVersionRequest = z.infer<typeof NewReportVersionRequest>;
export const SelfCheckRequest = z.strictObject({ checks: SelfChecks });
export type SelfCheckRequest = z.infer<typeof SelfCheckRequest>;
/** The request names what is erased. Nothing else can be chosen: every version of the run loses its figures. It also names
 * the latest version the person was shown, so a version saved meanwhile is never erased unseen (`version_conflict`). */
export const EraseRunRequest = z.strictObject({ erase: z.literal("figures_of_every_version"), latestVersion: Version });
export type EraseRunRequest = z.infer<typeof EraseRunRequest>;

/** Why a stored report version cannot be exported now. */
export const REPORT_EXPORT_BLOCKS = ["run_erased", "run_not_reproduced", "self_check_required"] as const;
export type ReportExportBlock = (typeof REPORT_EXPORT_BLOCKS)[number];

/** One stored version of a report. A version is never rewritten; a change is a new version. It holds no figure. */
export const ReportVersionView = z.strictObject({
  displayId: ReportId,
  version: Version,
  recordId: RecordId,
  state: z.literal(STORED_REPORT_STATE),
  audience: z.literal(STORED_REPORT_AUDIENCE),
  dataClass: z.literal(PERSONAL_DATA_CLASS),
  review: z.literal(STORED_REPORT_REVIEW),
  /** The saved run version the report cites, with the result digest that version carried when the report was stored. */
  source: z.strictObject({ runId: RunId, version: Version, recordId: RecordId, resultDigest: Digest, erased: z.boolean() }),
  contents: ReportContents,
  /** The server's time for the save. */
  savedAt: Timestamp,
  previousVersion: Version.nullable(),
  /** The owner's own checks for this exact version, once recorded. */
  selfCheck: z.strictObject({ checkedAt: Timestamp, checks: SelfChecks }).nullable(),
  export: z.discriminatedUnion("available", [
    z.strictObject({ available: z.literal(true) }),
    z.strictObject({ available: z.literal(false), reason: z.enum(REPORT_EXPORT_BLOCKS) }),
  ]),
}).refine(report => (report.version === 1) === (report.previousVersion === null) && (report.previousVersion === null || report.previousVersion < report.version),
  "previous_version_does_not_match_version");
export type ReportVersionView = z.infer<typeof ReportVersionView>;

/** The most report versions one workspace keeps. */
export const REPORT_VERSION_LIMIT = 200;
export const ReportList = z.strictObject({ reports: z.array(ReportVersionView).max(REPORT_VERSION_LIMIT) });
export type ReportList = z.infer<typeof ReportList>;

/** What is left of an erased run: its number, and for each version its ids, digests and the time its figures were removed. */
export const RunErasure = z.strictObject({
  displayId: RunId,
  erased: z.literal(true),
  versions: z.array(z.strictObject({ version: Version, recordId: RecordId, inputDigest: Digest, resultDigest: Digest, erasedAt: Timestamp })).min(1).max(RUN_VERSION_LIMIT),
});
export type RunErasure = z.infer<typeof RunErasure>;

/** What the owner did in My workspace, newest first. Ids, numbers and times only: no figure, digest or choice. */
export const PERSONAL_ACTIVITY_LIMIT = 100;
const ActivityOf = <K extends string>(kind: K, id: typeof RunId | typeof ReportId) => z.strictObject({ kind: z.literal(kind), at: Timestamp, displayId: id, version: Version });
export const PersonalActivityEvent = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("workspace_created"), at: Timestamp }),
  ActivityOf("run_saved", RunId), ActivityOf("run_erased", RunId),
  ActivityOf("report_saved", ReportId), ActivityOf("report_self_checked", ReportId),
]);
export type PersonalActivityEvent = z.infer<typeof PersonalActivityEvent>;
/** `total` counts every event, also those before the listed ones. */
export const PersonalActivity = z.strictObject({ total: z.number().int().min(0), events: z.array(PersonalActivityEvent).max(PERSONAL_ACTIVITY_LIMIT) })
  .refine(list => list.events.length === Math.min(list.total, PERSONAL_ACTIVITY_LIMIT), "events_do_not_match_total");
export type PersonalActivity = z.infer<typeof PersonalActivity>;

/** The refusals of the report and erasure routes that the workspace contract does not already list. The body is `{ error: code }`. */
export const REPORT_ERRORS = {
  /** No self-check is recorded for this exact report version. */
  self_check_required: 409,
  /** Calculating the stored inputs of the cited run again did not give the stored result. */
  run_not_reproduced: 409,
  /** A report is stored and exported for "Only you" and for no other audience. */
  audience_unavailable: 409,
  /** The new version would cite the same run version with the same parts as the latest one. */
  unchanged_report: 409,
  report_limit_reached: 409,
} as const;
export type ReportErrorCode = keyof typeof REPORT_ERRORS;

// ---------- The exported document ----------

export const REPORT_EXPORT_SCHEMA = "gefi.personal-report-export/1";
/** Written in every exported document. None of the three is a pass. */
export const REPORT_EXPORT_LABELS = {
  private: "Private. For its owner only (audience: Only you). Sharing through GeFi is not available.",
  synthetic: "Synthetic data only. Every figure comes from six example inputs; none is a real company figure.",
  review: "Not independently reviewed. The owner recorded their own checks. Nobody else has checked this report and no proof is attached.",
} as const;
export const REPORT_EXPORT_METHOD_AND_LIMITS: readonly string[] = [
  "The six-input example multiplies and adds six numbers over 24 months, Jan 2027 to Dec 2028. It checks the arithmetic. It does not predict future performance.",
  "It is not the research model and carries no research pass.",
  "Runway is the number of full months before the first month-end with cash below zero. A null runway means no month-end below zero inside the 24 months; it is not a promise beyond them.",
  "Every figure is synthetic. No money, order or payment is involved.",
  "The service calculated every figure in this document again from the stored inputs when the document was made, and the result matched the stored digests.",
];
export const REPORT_EXPORT_NOT_RECONCILED = "Warning: in this record closing cash does not equal opening cash plus the monthly net cash flow.";
/** Why a chosen part is left out of a document. */
export const REPORT_OMISSIONS = {
  no_earlier_version: "The cited version is the first version of its run, so there is no version before it.",
  earlier_version_erased: "The figures of the version before the cited one were erased, so the change is left out.",
  earlier_version_not_reproduced: "The version before the cited one did not reproduce when the service calculated it again, so the change is left out.",
} as const;

/** The document the service rebuilds from the stored inputs of the cited run. Figures are unrounded. */
export const ReportExport = z.strictObject({
  schema: z.literal(REPORT_EXPORT_SCHEMA),
  reportKind: z.literal("private report"),
  state: z.literal(STORED_REPORT_STATE),
  audience: z.literal(STORED_REPORT_AUDIENCE),
  dataClass: z.literal(PERSONAL_DATA_CLASS),
  review: z.literal(STORED_REPORT_REVIEW),
  sharing: z.literal("unavailable"),
  labels: z.strictObject({ private: z.literal(REPORT_EXPORT_LABELS.private), synthetic: z.literal(REPORT_EXPORT_LABELS.synthetic), review: z.literal(REPORT_EXPORT_LABELS.review) }),
  report: z.strictObject({ displayId: ReportId, version: Version, recordId: RecordId, savedAt: Timestamp, previousVersion: Version.nullable() }),
  source: z.strictObject({
    workspace: z.literal(WORKSPACE_NAME), displayId: RunId, version: Version, recordId: RecordId, engine: z.literal(PERSONAL_ENGINE),
    /** The service's time for the save of the run version. */
    savedAt: Timestamp,
    inputDigest: Digest, resultDigest: Digest,
    /** The service calculated the stored inputs again for this document and got the stored result. */
    recalculated: z.literal(true),
  }),
  /** The parts in this document. */
  contents: ReportContents,
  /** Parts that were chosen and left out, each with the reason. */
  omitted: z.array(z.strictObject({ id: z.enum(REPORT_CONTENT_IDS), reason: z.enum(Object.values(REPORT_OMISSIONS) as [string, ...string[]]) })).max(REPORT_CONTENT_IDS.length),
  answer: RunSummary,
  inputs: SixInputs.optional(),
  /** Month-end cash, calculated by the service from the stored inputs. */
  monthly: z.array(z.strictObject({ month: z.number().int().min(1).max(HORIZON_MONTHS), label: z.string().regex(/^[A-Z][a-z]{2} 202[78]$/), cash: z.number() })).length(HORIZON_MONTHS).optional(),
  difference: z.strictObject({
    fromVersion: Version, fromRecordId: RecordId,
    inputs: z.array(z.strictObject({ id: z.enum(INPUT_IDS), earlier: z.number(), later: z.number() })).max(INPUT_IDS.length),
    earlier: RunSummary,
    closingCashChange: z.number(),
  }).optional(),
  methodAndLimits: z.array(z.string().min(1).max(400)).min(1).max(12),
  selfCheck: z.strictObject({ by: z.literal("owner"), checkedAt: Timestamp, checks: SelfChecks }),
});
export type ReportExport = z.infer<typeof ReportExport>;
