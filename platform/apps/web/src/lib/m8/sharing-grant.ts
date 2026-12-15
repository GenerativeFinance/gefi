// G03-S10 "Who may use it, for what, until when" (#100, #85): a draft direct-read grant for DS-0131 Billing export.
//
// No sharing-grant contract and no project membership read exist in the web app. The form checks a draft against
// the recorded terms of the bundled Billing export example (POL-0131 v1) and a labelled member fixture, and keeps
// the draft in this browser. Nothing here creates a grant, a grant ID or any access. Dates and lengths are worked
// out from the fields, never typed in.
import { PROJECT } from "./fixtures.ts";
import {
  BILLING_FIELDS, BILLING_POLICY, GRANTS, GRANT_FIELD_SUBSET, PROVIDER_READ_AT, SHARING_CONTEXT, activeGrants, dayLabel,
  withheldFields, type Grant,
} from "./provider-sharing.ts";

/** The single demo clock for G03: the date the provider fixture was read. */
export const GRANT_TODAY = PROVIDER_READ_AT.slice(0, 10);
/** Exclusive end of the recorded terms (access stops at 00:00 UTC on this date). */
export const TERMS_END = BILLING_POLICY.expiresAt.slice(0, 10);
export const GRANT_METHOD = "direct-read";
export const GRANT_STORAGE_KEY = `gefi.g03.grant-draft.${SHARING_CONTEXT.datasetRef}`;
export const NOTE_MAX = 200;

/** Current members of PRJ-014 for this fixture (no membership read is connected). */
export const PROJECT_MEMBERS: readonly string[] = [PROJECT.owner, "Tomás Vidal"];
/** "Recipient left" example: the member list after Tomás Vidal left PRJ-014. */
export const MEMBERS_AFTER_CHANGE: readonly string[] = [PROJECT.owner];

export type GrantPurpose = { value: string; label: string; summary: string };
export const GRANT_PURPOSES: readonly GrantPurpose[] = [
  { value: "evaluation", label: "Evaluation: cash-flow runway planning with MDL-0007 v1.3", summary: "evaluation, cash-flow runway planning with MDL-0007 v1.3" },
  { value: "derived_artifact", label: "Derived artifacts: runway results and reports from MDL-0007 v1.3", summary: "derived artifacts, runway results and reports from MDL-0007 v1.3" },
  { value: "training", label: `Training (not permitted by ${SHARING_CONTEXT.policyLabel})`, summary: "training" },
];
export const purposePermitted = (value: string) => BILLING_POLICY.permittedUses.includes(value);

export const BILLING_FIELD_COUNT = BILLING_FIELDS.length;
/** Fields offered to a direct-read recipient: the schema minus the fields marked sensitive in this browser. */
export const OFFERED_FIELDS: readonly string[] = BILLING_FIELDS.filter((f) => !withheldFields().includes(f));
export const FIELD_CHOICES = {
  all: OFFERED_FIELDS,
  subset: GRANT_FIELD_SUBSET.filter((f) => OFFERED_FIELDS.includes(f)),
} as const;
export type FieldChoice = keyof typeof FIELD_CHOICES;

export type GrantDraft = {
  recipients: string[];
  purpose: string;
  fields: FieldChoice;
  start: string;
  expiry: string;
  note: string;
};
/** A draft as kept in this browser: rechecked is false when it was saved while offline. */
export type StoredGrantDraft = GrantDraft & { method: string; dataset: string; rechecked: boolean };

export const DEFAULT_EXPIRY = "2027-03-31";
export const DEFAULT_DRAFT: GrantDraft = {
  recipients: [...PROJECT_MEMBERS], purpose: "evaluation", fields: "all", start: GRANT_TODAY, expiry: DEFAULT_EXPIRY, note: "",
};

const DAY = 86_400_000;
const toTime = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
/** Whole UTC days from start to end, end excluded: 2026-12-10 → 2027-03-31 = 111. */
export function utcDays(start: string, end: string): number {
  return Math.round((toTime(end) - toTime(start)) / DAY);
}
export function addDays(iso: string, days: number): string {
  return new Date(toTime(iso) + days * DAY).toISOString().slice(0, 10);
}
/** A YYYY-MM-DD string that names a real calendar date (2027-02-29 does not). */
export function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const t = toTime(value);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === value;
}

/** "A", "A and B", "A, B and C". */
export function nameList(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export const LAST_START = addDays(TERMS_END, -1);
/** Longest possible grant from today: terms end − today. */
export const longestGrantDays = (today: string = GRANT_TODAY) => utcDays(today, TERMS_END);

export type GrantFieldName = "recipient" | "purpose" | "fields" | "start" | "expiry" | "note";
export const GRANT_FIELD_LABELS: Readonly<Record<GrantFieldName, string>> = {
  recipient: "Recipient", purpose: "Purpose", fields: "Fields", start: "Access starts", expiry: "Access ends", note: "Note to the recipient",
};
export type GrantCheck = {
  errors: Partial<Record<GrantFieldName, string>>;
  /** The designed state the problem belongs to, when it has one. */
  state: "purposeno" | "toolong" | "conflict" | null;
  conflict: Grant | null;
};
export type GrantContext = { today?: string; members?: readonly string[]; grants?: readonly Grant[]; now?: string };

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** An active direct-read grant that already gives these recipients the same purpose and fields for at least as long. */
export function coveringGrant(draft: GrantDraft, grants: readonly Grant[] = GRANTS, now: string = PROVIDER_READ_AT): Grant | null {
  return activeGrants(grants, SHARING_CONTEXT.snapshotId, now).find((g) =>
    g.method === GRANT_METHOD && g.purpose === draft.purpose && !!g.fields && sameSet(g.fields, FIELD_CHOICES[draft.fields])
    && sameSet(g.recipients, draft.recipients)
    && Date.parse(g.start) <= toTime(draft.start) && toTime(draft.expiry) <= Date.parse(g.expiry)) ?? null;
}

const DATE_FORMAT = "Enter a real date written YYYY-MM-DD";

/** Checks a draft against the recorded terms, the member list and the active grants. Empty errors and no conflict means it can be kept. */
export function checkGrant(draft: GrantDraft, ctx: GrantContext = {}): GrantCheck {
  const today = ctx.today ?? GRANT_TODAY;
  const members = ctx.members ?? PROJECT_MEMBERS;
  const errors: GrantCheck["errors"] = {};
  let state: GrantCheck["state"] = null;

  const strangers = draft.recipients.filter((r) => !members.includes(r));
  if (!draft.recipients.length) errors.recipient = `Choose at least one member of ${PROJECT.id}.`;
  else if (strangers.length) errors.recipient = `${nameList(strangers)} ${strangers.length === 1 ? "is" : "are"} not a current member of ${PROJECT.id}.`;

  if (!draft.purpose) errors.purpose = "Choose a purpose the recorded terms permit.";
  else if (!GRANT_PURPOSES.some((p) => p.value === draft.purpose)) errors.purpose = "Choose one of the listed purposes.";
  else if (!purposePermitted(draft.purpose)) {
    const name = GRANT_PURPOSES.find((p) => p.value === draft.purpose)!.summary;
    errors.purpose = `${name[0].toUpperCase()}${name.slice(1)} is not permitted by the recorded terms. ${SHARING_CONTEXT.policyLabel} allows evaluation and derived artifacts.`;
    state = "purposeno";
  }

  if (!(draft.fields in FIELD_CHOICES)) errors.fields = "Choose all offered fields or the four-field set.";

  const startOk = isRealDate(draft.start);
  if (!startOk) errors.start = `${DATE_FORMAT}, for example ${today}.`;
  else if (draft.start < today) errors.start = `Access cannot start before today, ${dayLabel(today)}.`;
  else if (draft.start > LAST_START) errors.start = `Access must start by ${dayLabel(LAST_START)}, the day before the recorded terms end.`;

  if (!isRealDate(draft.expiry)) errors.expiry = `${DATE_FORMAT}, for example ${DEFAULT_EXPIRY}.`;
  else if (draft.expiry > TERMS_END) {
    errors.expiry = `Access cannot end after the recorded terms. You entered ${dayLabel(draft.expiry)}. The terms end on ${dayLabel(TERMS_END)}, which is ${utcDays(today, TERMS_END)} days from today.`;
    state ??= "toolong";
  } else if (startOk && draft.expiry <= draft.start) errors.expiry = `Access must end after it starts (${dayLabel(draft.start)}).`;

  if (draft.note.length > NOTE_MAX) errors.note = `Use at most ${NOTE_MAX} characters; this note has ${draft.note.length}.`;

  const conflict = Object.keys(errors).length ? null : coveringGrant(draft, ctx.grants ?? GRANTS, ctx.now ?? PROVIDER_READ_AT);
  if (conflict) state = "conflict";
  return { errors, state, conflict };
}

/** Removes recipients who are no longer members; names them so the change is visible. */
export function dropFormerMembers(draft: GrantDraft, members: readonly string[]): { draft: GrantDraft; removed: string[] } {
  const removed = draft.recipients.filter((r) => !members.includes(r));
  return { draft: { ...draft, recipients: draft.recipients.filter((r) => members.includes(r)) }, removed };
}

/** "10 Dec 2026 to 31 Mar 2027, 111 days", computed from the two dates. */
export function accessText(draft: Pick<GrantDraft, "start" | "expiry">): string {
  const days = utcDays(draft.start, draft.expiry);
  return `${dayLabel(draft.start)} to ${dayLabel(draft.expiry)}, ${days} ${days === 1 ? "day" : "days"}`;
}
export function fieldsText(choice: FieldChoice): string {
  const fields = FIELD_CHOICES[choice];
  return choice === "all"
    ? `${fields.length} fields (${nameList(withheldFields())} withheld)`
    : `${fields.length} fields: ${fields.join(", ")}`;
}
export function purposeText(value: string): string {
  return GRANT_PURPOSES.find((p) => p.value === value)?.summary ?? "— · no purpose chosen";
}

/** The saved-draft sentence, built from the fields. */
export function grantSummary(draft: GrantDraft): string {
  return `Recipients: ${nameList(draft.recipients)} (${PROJECT.id}). Purpose: ${purposeText(draft.purpose)}. `
    + `Fields: ${fieldsText(draft.fields)}. Access: ${accessText(draft)}.`;
}

/**
 * The draft as written to tab storage (sessionStorage): the free-text note is left out, so nothing a person typed
 * outlives the form. The rest is fictional project data that the review page reads back in the same tab.
 */
export function storableDraft(draft: GrantDraft, rechecked: boolean): StoredGrantDraft {
  return { ...draft, note: "", method: GRANT_METHOD, dataset: SHARING_CONTEXT.datasetRef, rechecked };
}

/** Reads a kept draft back from storage text; anything malformed reads as no draft. */
export function parseStoredDraft(text: string | null): StoredGrantDraft | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as Partial<StoredGrantDraft>;
    if (!Array.isArray(v.recipients) || !v.recipients.every((r) => typeof r === "string")) return null;
    if (typeof v.purpose !== "string" || typeof v.start !== "string" || typeof v.expiry !== "string") return null;
    if (v.fields !== "all" && v.fields !== "subset") return null;
    return {
      recipients: v.recipients, purpose: v.purpose, fields: v.fields, start: v.start, expiry: v.expiry,
      note: typeof v.note === "string" ? v.note : "", method: typeof v.method === "string" ? v.method : GRANT_METHOD,
      dataset: typeof v.dataset === "string" ? v.dataset : SHARING_CONTEXT.datasetRef, rechecked: v.rechecked !== false,
    };
  } catch {
    return null;
  }
}
