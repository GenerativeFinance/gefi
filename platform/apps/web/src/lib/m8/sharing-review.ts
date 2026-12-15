// G03-S11 "Save and review" (#100, #85, #1127): everything a provider submission for DS-0131 would contain.
//
// No provider write route (register, policy, snapshot) and no grant contract exist in the web app, so this is a
// reading of local drafts only. Nothing is ever sent, and "Submitted" can read Yes only with an acknowledgement,
// which this build cannot receive.
import billingExample from "./dataset-rights-provider-example.json" with { type: "json" };
import { PROJECT } from "./fixtures.ts";
import { BILLING_FIELDS, BILLING_POLICY, PROVIDER, SHARING_CONTEXT, dayLabel, withheldFields } from "./provider-sharing.ts";
import {
  GRANT_FIELD_LABELS, accessText, fieldsText, nameList, purposeText, type GrantDraft, type GrantFieldName,
} from "./sharing-grant.ts";

export const REVIEW_STORAGE_KEY = `gefi.g03.grant-reviewed.${SHARING_CONTEXT.datasetRef}`;
export const REVIEW_COLUMNS = ["Part", "What would be sent", "Where it is now", "Write step", "After acknowledgement"] as const;

/** Whether this build can send a provider submission. It cannot: no write route exists. */
export const SUBMISSION_AVAILABLE = false;
export const SUBMISSION_UNAVAILABLE_REASON = "GeFi cannot receive provider submissions yet. Nothing has been sent.";

export type ReviewPartKey = "dataset" | "terms" | "version" | "sensitive" | "grant";
export type ReviewRow = {
  key: ReviewPartKey;
  part: string;
  sent: string;
  where: string;
  write: "register" | "policy" | "snapshot" | "none" | "grant";
  after: string;
  edit: { label: string; href: string };
  changed: boolean;
};

const policy = billingExample.snapshotPolicy;
const snapshot = billingExample.snapshot.body as { id: string; asOf?: string };
const uses = BILLING_POLICY.permittedUses.map((u) => u.replaceAll("_", " ")).join(" and ");
const outputs = BILLING_POLICY.permittedOutputs.map((o) => o.replaceAll("_", " ")).join(" and ");
const ref = encodeURIComponent(SHARING_CONTEXT.datasetRef);
export const REVIEW_LINKS = {
  description: "/data#h-prepare-draft",
  grant: `/data/sharing/grant?dataset=${ref}&method=direct-read&from=review`,
  sensitive: "/data#meta-sensitive",
  answers: `/data/sharing/submission?dataset=${SHARING_CONTEXT.datasetId}`,
  self: `/data/sharing/review?dataset=${ref}`,
} as const;

/** The five parts of a submission, in the order they would be written. The grant row is computed from the draft. */
export function reviewRows(draft: GrantDraft | null, changed: readonly ReviewPartKey[] = []): ReviewRow[] {
  const withheld = withheldFields();
  const rows: Omit<ReviewRow, "changed">[] = [
    {
      key: "dataset", part: "Dataset description",
      sent: `${SHARING_CONTEXT.datasetId} ${SHARING_CONTEXT.datasetName} · ${BILLING_FIELDS.length} typed fields · provider ${PROVIDER.id} · project ${PROJECT.id}`,
      where: "Local draft", write: "register", after: "The dataset is registered and can be read back by its ID",
      edit: { label: "Edit the description", href: REVIEW_LINKS.description },
    },
    {
      key: "terms", part: "Terms",
      sent: `${policy.id} version ${policy.version} · ${uses} · outputs: ${outputs} · ${dayLabel(policy.validFrom)} to ${dayLabel(policy.expiresAt)} (end excluded) · retention to ${dayLabel(policy.retentionUntil)}`,
      where: "Local draft", write: "policy", after: "The terms are recorded with their digest and can never be overwritten",
      edit: { label: "Preview the terms", href: "/data/rights" },
    },
    {
      key: "version", part: "Version",
      sent: `${snapshot.id}${snapshot.asOf ? ` as of ${dayLabel(snapshot.asOf)}` : ""} · bound to ${policy.id} v${policy.version}`,
      where: "Local draft", write: "snapshot", after: "The version is recorded with its digests, then read back and compared",
      edit: { label: "Edit the version description", href: REVIEW_LINKS.description },
    },
    {
      key: "sensitive", part: "Sensitive fields",
      sent: `None · not sent (${withheld.length ? `${nameList(withheld)} marked in this browser` : "nothing marked"})`,
      where: "Local marking only", write: "none", after: "Nothing: no classification review can record it yet",
      edit: { label: "Change sensitive marking", href: REVIEW_LINKS.sensitive },
    },
    {
      key: "grant", part: "Grant",
      sent: draft
        ? `${nameList(draft.recipients) || "— · no recipient"} · ${purposeText(draft.purpose)} · direct read · ${fieldsText(draft.fields)} · ${accessText(draft)}`
        : "— · no draft grant in this browser",
      where: draft ? "Local draft" : "Not drafted", write: "grant", after: "A grant reference, sent only after the version has been read back",
      edit: { label: "Edit the grant", href: REVIEW_LINKS.grant },
    },
  ];
  return rows.map((r) => ({ ...r, changed: changed.includes(r.key) }));
}

const DRAFT_KEYS: readonly (keyof GrantDraft)[] = ["recipients", "purpose", "fields", "start", "expiry", "note"];
const KEY_TO_FIELD: Record<keyof GrantDraft, GrantFieldName> = {
  recipients: "recipient", purpose: "purpose", fields: "fields", start: "start", expiry: "expiry", note: "note",
};
/** A stable text of the reviewable contents, so a later edit can be noticed. */
export function reviewFingerprint(draft: GrantDraft | null): string {
  if (!draft) return "none";
  return JSON.stringify(DRAFT_KEYS.map((k) => [k, k === "recipients" ? [...draft.recipients].sort() : draft[k]]));
}
/** Labels of the grant fields that differ between the reviewed draft and the current one. */
export function changedGrantFields(reviewed: GrantDraft | null, current: GrantDraft | null): string[] {
  if (reviewed === null && current === null) return [];
  if (!reviewed || !current) return ["the whole grant"];
  return DRAFT_KEYS.filter((k) => JSON.stringify(k === "recipients" ? [...reviewed.recipients].sort() : reviewed[k])
    !== JSON.stringify(k === "recipients" ? [...current.recipients].sort() : current[k])).map((k) => GRANT_FIELD_LABELS[KEY_TO_FIELD[k]]);
}

export type Acknowledgement = { reference: string; at: string } | null;
/** "Submitted" reads Yes only with an acknowledgement reference and time. This build never has one. */
export function submittedLabel(ack: Acknowledgement): "Yes" | "No" {
  return ack && ack.reference && ack.at ? "Yes" : "No";
}

export const REVIEW_SUMMARY = (ack: Acknowledgement = null) => [
  ["What this is", "A draft review in your browser"],
  ["Submitted", submittedLabel(ack)],
  ["Persisted version", "None from this draft"],
  ["Who would decide", "Provider review, then the service"],
] as const;

/** The commit point: what the unavailable submit would do, said before the button. */
export const COMMIT_POINT = `Submitting would send the dataset, the terms and the version to the service as ${PROVIDER.contact} for provider ${PROVIDER.id}. `
  + "It needs a current enrolment and the dataset write permission. It does not grant access to anyone: the grant is sent only after the version has been read back.";
