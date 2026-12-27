// Reads the recorded grant eligibility replay (#1569) for the funding page. Nothing is calculated here beyond checking
// that the recorded parts agree with each other. The records come from platform/evaluation/grant_eligibility_view.py,
// which runs the reference code on invented notices and a fixture profile. It is not a shortlist and not a stored project.
import { createHash } from "node:crypto";
import { z } from "zod";
import observed from "./grant-eligibility-observed.json" with { type: "json" };
import { NOTICE_SOURCES, NOTICE_STATES, ageText, utcText } from "./grant-notice-view.ts";
import { formatMinor } from "./report-format.ts";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const utc = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
const whole = z.string().regex(/^(0|[1-9]\d*)$/);
const blob = z.object({ json: z.string(), sha256: digest }).strict();
const record = z.object({ id: z.string().min(1), label: z.string().min(1), input: blob, outcome: blob }).strict();
const source = z.enum(["grants_gov", "eu_funding_tenders"]);

/** Three different words, so unknown never reads as a refusal and the difference does not depend on colour. */
export const OUTCOME_WORDS = { met: "Met", unmet: "Not met", unknown: "Unknown" } as const;
const outcomeName = z.enum(["met", "unmet", "unknown"]);

/** A notice that is not open and current is not assessed at all. */
const SOURCE_STATES = { ...NOTICE_STATES, superseded_notice: { word: "Replaced", text: "The notice has a newer revision than the one asked about, so the earlier assessment is withheld." } } as const;
type SourceState = keyof typeof SOURCE_STATES;
const sourceState = z.enum(Object.keys(SOURCE_STATES) as [SourceState, ...SourceState[]]);

/** The reference's own reason sentences, shown word for word. A sentence not listed here fails the build. */
const REASON_OUTCOMES = {
  "Required notice or profile fact is missing.": "unknown",
  "The profile value is listed in the notice.": "met",
  "The profile value is outside the listed scope.": "unmet",
  "Currency or minor-unit scale is missing.": "unknown",
  "Currency or minor-unit scale differs and no reviewed conversion is supplied.": "unknown",
  "Currency and minor-unit scale agree.": "met",
  "The notice does not give a matching requirement.": "unknown",
  "The notice explicitly requires zero matching funds.": "met",
  "A compatible positive budget and matching amount are required.": "unknown",
  "The stated matching amount exceeds the stated budget.": "unknown",
  "The stated matching amount is below the notice minimum.": "unmet",
  "The stated matching amount meets the notice minimum.": "met",
} as const;
type Reason = keyof typeof REASON_OUTCOMES;
export const ELIGIBILITY_REASONS = Object.keys(REASON_OUTCOMES) as [Reason, ...Reason[]];
const EXCLUSION = "The profile value is outside the listed scope.";

const NOTICE_FIELDS = {
  geography: "Where applicants may be",
  applicantTypes: "Who may apply",
  "award.currency+minorDigits": "Currency of the award",
  matchingBps: "Matching funds required",
} as const;
type NoticeField = keyof typeof NOTICE_FIELDS;
const PROFILE_FIELDS: Record<string, string> = {
  geography: "geography", applicant_type: "applicantType", currency: "currency", minor_digits: "minorDigits", budget_minor: "budgetMinor", matching_minor: "matchingMinor",
};

const ref = z.object({ source, noticeId: z.string().min(1), revision: z.string().min(1) }).strict();
const profile = z.object({
  projectId: z.string().min(1), revision: z.string().min(1), geography: z.string().nullable(), applicantType: z.string().nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/).nullable(), minorDigits: z.number().int().min(0).max(4).nullable(), budgetMinor: whole.nullable(), matchingMinor: whole.nullable(),
}).strict();
const caseInput = z.object({ atStep: z.string().min(1), asOf: utc, maximumAgeSeconds: z.number().int().positive(), notice: ref, profile }).strict();
const condition = z.object({
  noticeField: z.enum(Object.keys(NOTICE_FIELDS) as [NoticeField, ...NoticeField[]]), profileFields: z.array(z.string()).min(1),
  outcome: outcomeName, reason: z.enum(ELIGIBILITY_REASONS),
}).strict();
const assessment = z.object({ notice: ref, projectId: z.string(), profileRevision: z.string(), sourceState, outcome: outcomeName, conditions: z.array(condition) }).strict();
const found = z.array(z.object({
  source, noticeId: z.string(), revision: z.string(), sponsor: z.string().nullable(), closesText: z.string().nullable(), closesInstantUtc: utc.nullable(), state: sourceState,
}).strict());
const discoveryInput = z.object({ atStep: z.string(), asOf: utc, maximumAgeSeconds: z.number().int().positive() }).strict();
const pinnedFile = z.object({ path: z.string(), sha256: digest }).strict();
const reportSchema = z.object({
  schema: z.literal("gefi.grant-eligibility-view.v1"), scope: z.literal("public_synthetic_reference_only"),
  producers: z.array(pinnedFile.extend({ sourceRevision: z.string().regex(/^[a-f0-9]{40}$/) }).strict()).min(1), plan: pinnedFile, noticePlan: pinnedFile,
  settings: z.object({ maximumAgeSeconds: z.number().int().positive() }).strict(), cases: z.array(record).min(1), discovery: z.array(record).min(1),
}).strict();

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
function unpack(value: { json: string; sha256: string }): unknown {
  if (sha(value.json) !== value.sha256) throw new Error("A recorded case does not match its digest.");
  return JSON.parse(value.json);
}
const disagree = (): never => { throw new Error("The recorded eligibility cases do not agree with each other."); };
const missing = "Not given in the profile";

function profileFacts(value: z.infer<typeof profile>) {
  const money = (minor: string | null) => (minor === null ? missing : value.currency === null || value.minorDigits === null ? `${minor} in the smallest unit, currency not given` : formatMinor(minor, value.minorDigits, value.currency));
  return [
    { name: "geography", label: "Where the applicant is", value: value.geography ?? missing },
    { name: "applicantType", label: "Kind of applicant", value: value.applicantType ?? missing },
    { name: "currency", label: "Currency", value: value.currency === null ? missing : `${value.currency}${value.minorDigits === null ? "" : `, ${value.minorDigits} decimal places`}` },
    { name: "budgetMinor", label: "Budget", value: money(value.budgetMinor) },
    { name: "matchingMinor", label: "Matching funds available", value: money(value.matchingMinor) },
  ];
}

export function decodeGrantEligibility(raw: unknown) {
  const report = reportSchema.parse(raw);
  const ids = new Set<string>();
  const cases = report.cases.map((item) => {
    if (ids.has(item.id)) disagree();
    ids.add(item.id);
    const input = caseInput.parse(unpack(item.input));
    const result = assessment.parse(unpack(item.outcome));
    if (JSON.stringify(result.notice) !== JSON.stringify(input.notice) || result.projectId !== input.profile.projectId || result.profileRevision !== input.profile.revision) disagree();
    if (input.maximumAgeSeconds !== report.settings.maximumAgeSeconds) disagree();
    const assessed = result.sourceState === "current_open_notice";
    // Not open and current: no condition is assessed and the answer is unknown. Otherwise all four are, and the overall
    // answer is "not met" if any is not met, else "unknown" if any is unknown, else "met".
    if (assessed !== (result.conditions.length === 4) || (!assessed && (result.conditions.length !== 0 || result.outcome !== "unknown"))) disagree();
    if (new Set(result.conditions.map((row) => row.noticeField)).size !== result.conditions.length) disagree();
    // Each sentence of the reference goes with one answer only; a sentence beside another answer is not the reference's output.
    if (result.conditions.some((row) => REASON_OUTCOMES[row.reason] !== row.outcome)) disagree();
    const outcomes = result.conditions.map((row) => row.outcome);
    if (assessed && result.outcome !== (outcomes.includes("unmet") ? "unmet" : outcomes.includes("unknown") ? "unknown" : "met")) disagree();
    return {
      id: item.id, label: item.label, inputSha256: item.input.sha256, outcomeSha256: item.outcome.sha256,
      notice: `${result.notice.noticeId}, revision ${result.notice.revision}`, source: NOTICE_SOURCES[result.notice.source],
      profile: `${result.projectId}, revision ${result.profileRevision}`, askedAt: utcText(input.asOf), assessed,
      answer: assessed ? OUTCOME_WORDS[result.outcome] : `Not assessed: ${SOURCE_STATES[result.sourceState].word.toLowerCase()}`,
      state: SOURCE_STATES[result.sourceState],
      facts: profileFacts(input.profile),
      conditions: result.conditions.map((row) => ({
        key: `${item.id}-${row.noticeField}`, field: NOTICE_FIELDS[row.noticeField], noticeField: row.noticeField,
        profileFields: row.profileFields.map((name) => PROFILE_FIELDS[name] ?? disagree()).join(", "),
        word: OUTCOME_WORDS[row.outcome], exclusion: row.outcome === "unmet" && row.reason === EXCLUSION, reason: row.reason,
      })),
    };
  });
  const discovery = report.discovery.map((item) => {
    const input = discoveryInput.parse(unpack(item.input));
    const rows = found.parse(unpack(item.outcome));
    // The stated order must be what the record shows: closing moment, then source, then notice ID; no moment sorts last.
    const key = (row: (typeof rows)[number]) => [row.closesInstantUtc ?? "9999", row.source, row.noticeId] as const;
    rows.forEach((row, index) => {
      if (index === 0) return;
      const a = key(rows[index - 1]), b = key(row);
      const order = a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] < b[2];
      if (!order) disagree();
    });
    return { id: item.id, label: item.label, askedAt: utcText(input.asOf), inputSha256: item.input.sha256, outcomeSha256: item.outcome.sha256,
      rows: rows.map((row, index) => ({
        key: `${item.id}-${row.source}-${row.noticeId}`, position: index + 1, noticeId: row.noticeId, revision: row.revision, source: NOTICE_SOURCES[row.source],
        closes: row.closesInstantUtc !== null ? utcText(row.closesInstantUtc) : row.closesText !== null ? `No closing moment: the notice gives only ${row.closesText}` : "No closing date given by the notice",
        state: SOURCE_STATES[row.state].word,
      })) };
  });
  return { cases, discovery, maximumAge: ageText(report.settings.maximumAgeSeconds), producers: report.producers, plan: report.plan, noticePlan: report.noticePlan };
}
export type GrantEligibilityView = ReturnType<typeof decodeGrantEligibility>;

export function readGrantEligibility(raw: unknown = observed) {
  try { return { kind: "ready" as const, value: decodeGrantEligibility(raw) }; }
  catch (error) {
    const message = error instanceof z.ZodError || !(error instanceof Error) ? "The recorded eligibility replay could not be read." : error.message;
    return { kind: "unavailable" as const, message };
  }
}

/** Shown as plain text with a reason, never as a control. */
export const ELIGIBILITY_UNAVAILABLE_ACTIONS = [
  { name: "Save a shortlist or a search", reason: "Unavailable. This page shows an example. A project keeps its own under Funding needs and applications." },
  { name: "Assign a question, add a note, record a decision or set a due date", reason: "Unavailable. In a project it is done under Funding needs and applications." },
  { name: "Compare a call with the project's funding gap", reason: "Unavailable. A project compares its calls with a stored calculation under Funding needs and applications." },
  { name: "Convert between currencies", reason: "Unavailable. No exchange-rate policy is decided, so another currency stays unknown." },
  { name: "Apply", reason: "Unavailable. This page submits nothing and contacts no funder." },
] as const;
