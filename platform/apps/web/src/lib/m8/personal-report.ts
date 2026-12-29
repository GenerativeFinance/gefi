// My workspace (#1256): a private report made from one saved run. Nothing here is stored and nothing here is sent:
// the report is rebuilt in the browser from a run version the service returned, and it leaves the page only as a
// file the owner downloads or a page the owner prints. It is unreviewed, it is for the owner only, and sharing it
// through GeFi is not available. This module makes no request; the page reads the run through personal-workspace.ts.
// Where a deployment keeps drafts, a draft is a record of choices kept through personal-stored-report.ts. The helpers
// at the end of this file only compare and select those choices; the report itself is still rebuilt here each time.
import {
  HORIZON_MONTHS, INPUT_IDS, NOTICE_VERSION, PERSONAL_DATA_CLASS, PERSONAL_ENGINE, RunVersionView as RunVersionShape, monthLabel,
} from "@gefi/schemas/domain/personal-workspace";
import {
  INPUT_LABELS, NOTICE_TEXT, PERSONAL_ROUTE, firstNegativeText, inputText, runwayText, sameResult, usdAmount,
  versionDifference, type RunVersionView,
} from "./personal-workspace.ts";

export const REPORT_SCHEMA = "gefi.personal-report/1";
export const REPORT_KIND = "private report";
export const REPORT_STATE = "private draft";
export const REPORT_REVIEW = "unreviewed (self-checked by the owner)";
export const REPORT_SHARING = "unavailable";
export const REPORT_AUDIENCE = "Only you";
/** Said on the page and written in the file. The report is never called saved. */
export const NOT_STORED_TEXT = "This report is not stored on the server. It is rebuilt in this browser from the saved run each time, and it leaves this page only as a file you download or a page you print.";
export const PROJECT_AUDIENCE_LABEL = "A project audience";
export const PROJECT_AUDIENCE_REASON = "Sharing with a project needs a stored report and an independent reviewer. That is not available yet.";
export const NOT_REPRODUCED_REASON = "When the service calculated the stored inputs of this version again, it did not get the stored result. A report cannot be made from a record that does not reproduce.";
export const STALE_REASON = "The choices above changed after this preview was made. The preview is out of date and cannot be downloaded or printed. Preview again.";

/** The address of the report view. A run and version in it only preselect; they are checked against the list. */
export function reportHref(runId?: string, version?: number) {
  const run = runId === undefined ? "" : `&run=${encodeURIComponent(runId)}${version === undefined ? "" : `&v=${version}`}`;
  return `${PERSONAL_ROUTE}?view=report${run}`;
}

// ---------- Contents: fixed choices, no free text ----------

export const CONTENT_CHOICES = [
  { id: "answer", name: "The answer", detail: "Runway, first month below zero and cash at the end of Dec 2028, as the service stored them.", required: true },
  { id: "inputs", name: "The six stored inputs", detail: "Each input with its unit, exactly as stored.", required: false },
  { id: "monthly", name: "Month-end cash, 24 months", detail: "Calculated in this browser from the stored inputs. The service stores the answer, not the monthly table.", required: false },
  { id: "difference", name: "What changed from the version before", detail: "The inputs that differ and both results. Only for version 2 and later.", required: false },
  { id: "limits", name: "Method and limits", detail: "What the example does and what it does not show.", required: true },
] as const;
export type ContentId = (typeof CONTENT_CHOICES)[number]["id"];
export const DEFAULT_CONTENTS: readonly ContentId[] = ["answer", "inputs", "limits"];

/** The chosen parts in their fixed order, always with the required ones. Anything that is not a fixed choice is dropped. */
export function normalContents(chosen: readonly string[]): ContentId[] {
  return CONTENT_CHOICES.filter((choice) => choice.required || chosen.includes(choice.id)).map((choice) => choice.id);
}

// ---------- The owner's own checks ----------

export const SELF_CHECKS = [
  { id: "source", text: "The run and version named as the source are the ones I chose." },
  { id: "figures", text: "I compared every figure in this report with the saved run beside it." },
  { id: "synthetic", text: "The figures are synthetic. This report holds no real company figures." },
  { id: "unreviewed", text: "This report is unreviewed. Nobody other than me has checked it, and it is for me only." },
] as const;
export type SelfCheckId = (typeof SELF_CHECKS)[number]["id"];

export const METHOD_AND_LIMITS: readonly string[] = [
  "The six-input example multiplies and adds six numbers over 24 months, Jan 2027 to Dec 2028. It checks the arithmetic. It does not predict future performance.",
  "It is not the research model and carries no research pass.",
  "Runway is the number of full months before the first month-end with cash below zero. \u201c24+\u201d means no month-end below zero inside the 24 months; it is not a promise beyond them.",
  "Every figure is synthetic. No money, order or payment is involved.",
  "Nobody other than the owner has checked this report. No proof is attached.",
];

// ---------- The report ----------

export type MonthRow = { month: number; label: string; cash: number };
type Label = { label: string; value: string; detail: string };
export type ReportFigure = {
  id: "runway" | "first-negative" | "closing-cash";
  name: string;
  /** As shown: rounded only here. */
  text: string;
  /** As stored, unrounded. null means the service stored "none inside the 24 months". */
  exact: number | string | null;
  unit: string;
  /** The run record and field this figure was copied from. */
  source: string;
};
export type PersonalReport = {
  schema: typeof REPORT_SCHEMA;
  reportKind: typeof REPORT_KIND;
  state: typeof REPORT_STATE;
  review: typeof REPORT_REVIEW;
  sharingAuthorization: typeof REPORT_SHARING;
  audience: typeof REPORT_AUDIENCE;
  storage: string;
  dataClass: typeof PERSONAL_DATA_CLASS;
  noticeVersion: typeof NOTICE_VERSION;
  notice: string;
  title: string;
  /** This browser's clock, not the service's. */
  preparedAt: string;
  source: {
    workspace: "My workspace";
    displayId: string;
    version: number;
    recordId: string;
    inputDigest: string;
    resultDigest: string;
    engine: typeof PERSONAL_ENGINE;
    /** The service's time for the save. */
    savedAt: string;
    previousVersion: number | null;
    reproducedWhenRead: true;
  };
  labels: Label[];
  contents: ContentId[];
  /** Parts that were chosen and left out, each with the reason. */
  omitted: { id: ContentId; reason: string }[];
  figures: ReportFigure[];
  inputs?: { id: string; name: string; unit: string; text: string; exact: number; source: string }[];
  monthly?: { origin: string; unit: "USD"; rows: MonthRow[] };
  difference?: {
    fromVersion: number;
    fromRecordId: string;
    inputs: { id: string; name: string; earlier: string; later: string }[];
    results: { name: string; earlier: string; later: string }[];
    closingCashChange: number;
  };
  methodAndLimits: string[];
  selfChecks: { id: SelfCheckId; text: string; ticked: boolean }[];
};

/** The four labels, kept apart. None of them is a pass. */
export function reportLabels(): Label[] {
  return [
    { label: "Data origin", value: "Synthetic", detail: "Six example inputs typed by the owner. Synthetic data only." },
    { label: "Computation", value: `${PERSONAL_ENGINE} \u00b7 recalculated by the server`, detail: "The six-input demo example. The service calculated the stored inputs again when this report was previewed and got the stored result." },
    { label: "Verification", value: "Unreviewed", detail: "Self-checked by the owner only. No independent check was made and no proof is attached." },
    { label: "Financial environment", value: "Example only", detail: "No money, order or payment is involved." },
  ];
}

export type BuildInput = {
  /** The chosen version, as the service returned it for this preview. */
  record: unknown;
  /** The version before it, from the service's list, for the "what changed" part. */
  earlier?: unknown;
  contents: readonly string[];
  /** Month-end cash calculated in this browser from the stored inputs, for the monthly part. */
  monthly?: readonly MonthRow[];
  /** This browser's clock. */
  preparedAt: Date;
};
export type BuildResult = { ok: true; report: PersonalReport } | { ok: false; code: "unreadable_record" | "not_reproduced"; reason: string };

function monthlyProblem(rows: readonly MonthRow[] | undefined, record: RunVersionView): string | null {
  if (!rows) return "The monthly table was not calculated in this browser.";
  if (rows.length !== HORIZON_MONTHS || rows.some((row, i) => row.month !== i + 1 || row.label !== monthLabel(i + 1) || !Number.isFinite(row.cash)))
    return "The monthly table calculated in this browser does not cover the 24 months.";
  const first = rows.find((row) => row.cash < 0) ?? null;
  const tab = { runwayMonths: first ? first.month - 1 : null, firstNegativeLabel: first?.label ?? null, closingCash: rows[rows.length - 1].cash };
  return sameResult(tab, record.summary) ? null
    : "The monthly table calculated in this browser does not give the result the service stored, so it is left out.";
}

/**
 * The report for one saved version. It is built only from a record that reads as the service's run version and that
 * the service reproduced; anything else gives a reason and no report. Every figure is copied from the record.
 */
export function buildPersonalReport(input: BuildInput): BuildResult {
  const parsed = RunVersionShape.safeParse(input.record);
  if (!parsed.success) return { ok: false, code: "unreadable_record", reason: "This is not a run version the service returned, so no report is made from it." };
  const record: RunVersionView = parsed.data;
  if (record.reproduced !== true) return { ok: false, code: "not_reproduced", reason: NOT_REPRODUCED_REASON };

  const name = `${record.displayId} v${record.version}`;
  const wanted = normalContents(input.contents);
  const omitted: PersonalReport["omitted"] = [];
  const report: PersonalReport = {
    schema: REPORT_SCHEMA,
    reportKind: REPORT_KIND,
    state: REPORT_STATE,
    review: REPORT_REVIEW,
    sharingAuthorization: REPORT_SHARING,
    audience: REPORT_AUDIENCE,
    storage: "Not stored on the server. Rebuilt in the browser from the saved run.",
    dataClass: PERSONAL_DATA_CLASS,
    noticeVersion: NOTICE_VERSION,
    notice: NOTICE_TEXT,
    title: `Private report \u00b7 runway example \u00b7 ${name}`,
    preparedAt: input.preparedAt.toISOString(),
    source: {
      workspace: "My workspace",
      displayId: record.displayId,
      version: record.version,
      recordId: record.recordId,
      inputDigest: record.inputDigest,
      resultDigest: record.resultDigest,
      engine: record.engine,
      savedAt: record.savedAt,
      previousVersion: record.previousVersion,
      reproducedWhenRead: true,
    },
    labels: reportLabels(),
    contents: [],
    omitted,
    figures: [
      { id: "runway", name: "Runway", text: runwayText(record.summary.runwayMonths), exact: record.summary.runwayMonths, unit: "full months", source: `${name} \u00b7 summary.runwayMonths` },
      { id: "first-negative", name: "First month below zero", text: firstNegativeText(record.summary.firstNegativeLabel), exact: record.summary.firstNegativeLabel, unit: "month", source: `${name} \u00b7 summary.firstNegativeLabel` },
      { id: "closing-cash", name: "Cash, end of Dec 2028", text: usdAmount(record.summary.closingCash), exact: record.summary.closingCash, unit: "USD", source: `${name} \u00b7 summary.closingCash` },
    ],
    methodAndLimits: [...METHOD_AND_LIMITS],
    selfChecks: SELF_CHECKS.map((check) => ({ ...check, ticked: false })),
  };
  if (!record.summary.reconciles) report.methodAndLimits.push("Warning: in this record closing cash does not equal opening cash plus the monthly net cash flow.");

  for (const id of wanted) {
    if (id === "inputs") {
      report.inputs = INPUT_IDS.map((key) => ({
        id: key, name: INPUT_LABELS[key].name, unit: INPUT_LABELS[key].unit, text: inputText(key, record.inputs[key]), exact: record.inputs[key], source: `${name} \u00b7 inputs.${key}`,
      }));
    } else if (id === "monthly") {
      const problem = monthlyProblem(input.monthly, record);
      if (problem) { omitted.push({ id, reason: problem }); continue; }
      report.monthly = {
        origin: `Calculated in the browser from the stored inputs of ${name}. Not part of the service's record. Its result equals the stored result at display precision.`,
        unit: "USD",
        rows: input.monthly!.map((row) => ({ month: row.month, label: row.label, cash: row.cash })),
      };
    } else if (id === "difference") {
      const before = input.earlier === undefined ? null : RunVersionShape.safeParse(input.earlier);
      if (record.previousVersion === null) { omitted.push({ id, reason: `${name} is the first version, so there is no version before it.` }); continue; }
      if (!before?.success || before.data.displayId !== record.displayId || before.data.version !== record.previousVersion) {
        omitted.push({ id, reason: `${record.displayId} v${record.previousVersion} was not read from the service, so the change is left out.` });
        continue;
      }
      const earlier = before.data;
      // The earlier version's figures enter the report too, so it must reproduce as well.
      if (earlier.reproduced !== true) {
        omitted.push({ id, reason: `${earlier.displayId} v${earlier.version} did not reproduce when the service calculated it again, so the change is left out.` });
        continue;
      }
      const change = versionDifference(earlier, record);
      report.difference = {
        fromVersion: earlier.version,
        fromRecordId: earlier.recordId,
        inputs: change.inputs,
        results: [
          { name: "Runway", earlier: runwayText(earlier.summary.runwayMonths), later: runwayText(record.summary.runwayMonths) },
          { name: "First month below zero", earlier: firstNegativeText(earlier.summary.firstNegativeLabel), later: firstNegativeText(record.summary.firstNegativeLabel) },
          { name: "Cash, end of Dec 2028", earlier: usdAmount(earlier.summary.closingCash), later: usdAmount(record.summary.closingCash) },
        ],
        closingCashChange: change.closingChange,
      };
    }
    report.contents.push(id);
  }
  return { ok: true, report };
}

// ---------- Stale previews and the export gate ----------

export type Selection = { runId: string; version: number; contents: readonly string[] };

/** One text for "what was chosen". A preview made for another key is stale. */
export function selectionKey(selection: Selection) {
  return `${selection.runId}/v${selection.version}/${normalContents(selection.contents).join("+")}`;
}

export type Preview = { key: string; report: PersonalReport };

/**
 * The preview after any choice was changed: it matches no selection any more, so it stays stale even when the
 * earlier choice is made again. Only a new preview, read again from the service, opens the export.
 */
export function superseded(preview: Preview | null): Preview | null {
  return preview ? { ...preview, key: "" } : null;
}
export type ExportState =
  | { allowed: true }
  | { allowed: false; code: "no_preview" | "stale" | "checks"; reason: string };

/**
 * Whether the previewed report may be downloaded or printed now: only a preview of exactly what is chosen, with
 * every one of the owner's checks ticked. A choice made after the preview blocks it until it is previewed again.
 */
export function exportState(preview: Preview | null, selection: Selection | null, ticked: readonly string[]): ExportState {
  if (!preview) return { allowed: false, code: "no_preview", reason: "Preview the report first. Nothing can be downloaded or printed before the review step." };
  const source = preview.report.source;
  if (!selection || selectionKey(selection) !== preview.key || selection.runId !== source.displayId || selection.version !== source.version)
    return { allowed: false, code: "stale", reason: STALE_REASON };
  const missing = SELF_CHECKS.filter((check) => !ticked.includes(check.id));
  if (missing.length) return { allowed: false, code: "checks", reason: `Tick every check in the review step first. ${missing.length} of ${SELF_CHECKS.length} ${missing.length === 1 ? "is" : "are"} not ticked.` };
  return { allowed: true };
}

/** The file: the previewed report with the owner's ticks recorded. Refused with a reason whenever the gate is closed. */
export function exportFile(preview: Preview | null, selection: Selection | null, ticked: readonly string[]):
  { ok: true; name: string; text: string } | { ok: false; reason: string } {
  const state = exportState(preview, selection, ticked);
  if (!state.allowed) return { ok: false, reason: state.reason };
  const report: PersonalReport = { ...preview!.report, selfChecks: SELF_CHECKS.map((check) => ({ ...check, ticked: true })) };
  return { ok: true, name: `gefi-private-report-${report.source.displayId}-v${report.source.version}.json`, text: `${JSON.stringify(report, null, 2)}\n` };
}

/** The run and version to start with: the one the address names when the service's lists hold it, else none. */
export function preselected(address: { runId: string; version: number | null } | null, runs: readonly Pick<RunVersionView, "displayId">[]) {
  return address && runs.some((run) => run.displayId === address.runId) ? address : null;
}

// ---------- Stored drafts: the choices only ----------

/** A stored draft, as far as this module needs it: the saved run version it cites and its parts. It holds no figure. */
export type DraftChoices = { source: { runId: string; version: number; erased: boolean }; contents: readonly string[] };

/** Whether what is chosen now is exactly what a stored draft holds: the same run, the same version and the same parts. */
export function sameChoices(draft: DraftChoices, selection: Selection | null): boolean {
  return selection !== null && draft.source.runId === selection.runId && draft.source.version === selection.version
    && normalContents(draft.contents).join("+") === normalContents(selection.contents).join("+");
}

export type Reopened = { ok: true; runId: string; version: number; contents: ContentId[] } | { ok: false; reason: string };

/**
 * The choices of a stored draft, for the page to select. Reopening only selects: the report is still rebuilt from the
 * run as the service returns it at the preview. A draft whose run is not in the service's list cannot be reopened.
 */
export function reopenChoices(draft: DraftChoices, runs: readonly Pick<RunVersionView, "displayId">[]): Reopened {
  const { runId, version, erased } = draft.source;
  if (erased) return { ok: false, reason: `The figures of ${runId} were erased, so there is nothing to rebuild this draft from.` };
  if (!runs.some((run) => run.displayId === runId)) return { ok: false, reason: `${runId} is not in your saved runs, so this draft cannot be reopened.` };
  return { ok: true, runId, version, contents: normalContents(draft.contents) };
}

/** The names of a draft's parts, in their fixed order. */
export const partNames = (contents: readonly string[]): string[] => CONTENT_CHOICES.filter((choice) => contents.includes(choice.id)).map((choice) => choice.name);

/**
 * Said in place of NOT_STORED_TEXT where the deployment keeps drafts. A draft is a record of choices; the report with
 * its figures is still rebuilt in the browser and still leaves the page only as a file or a printed page.
 */
export const DRAFTS_KEPT_TEXT = "A draft of this report can be kept in My workspace as a record of your choices. The report with its figures is rebuilt in this browser from the saved run each time, and it leaves this page only as a file you download or a page you print.";

/**
 * What the page says once a download started. The file is always made in the browser. Only where no draft can be kept
 * in My workspace does it add that no report is stored there.
 */
export function downloadNote(fileName: string, draftsKept: boolean): string {
  const made = `Download started: ${fileName}. The file was made in this browser.`;
  return draftsKept ? `${made} The download sent nothing to the service.` : `${made} Nothing was sent to the service and no report is stored there.`;
}
