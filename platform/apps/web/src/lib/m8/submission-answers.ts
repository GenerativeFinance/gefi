// G03-S12 "What the service answered" (#100, #85): the answers a provider submission for DS-0131 can receive.
//
// No provider write route exists in the web app, so nothing is ever sent and none of these answers is about the
// reader's own data: each is a worked example of one answer. The eight refusal codes are the repository errors of
// the register, policy and snapshot writes; which write returns which code is this design's reading, still to be
// confirmed by the route contract. The three transport answers follow the workspace recovery semantics
// (service-recovery.ts: sign_in, rate_limited / unavailable) and carry no refusal code.
import { PROJECT } from "./fixtures.ts";
import { BILLING_POLICY, PROVIDER, READBACK_LINKS, SHARING_CONTEXT, WRITE_ACK, minuteLabel } from "./provider-sharing.ts";

const ref = encodeURIComponent(SHARING_CONTEXT.datasetRef);
export const ANSWER_LINKS = {
  readback: `/data?dataset=${ref}`,
  provider: "/data/provider",
  review: `/data/sharing/review?dataset=${ref}`,
} as const;
const TERMS = `${BILLING_POLICY.id} version ${BILLING_POLICY.version}`;
const READ_BACK = { label: "Read the version back", href: ANSWER_LINKS.readback };
const PROFILE = { label: "Open your provider profile", href: ANSWER_LINKS.provider };
const REVIEW = { label: "Back to draft review", href: ANSWER_LINKS.review };
const SAVE_REVIEW = { label: "Back to save and review", href: ANSWER_LINKS.review };

export type SubmissionAnswer = {
  key: string;
  /** The exact service code; null for the acknowledgement and for answers that are not from the service. */
  code: string | null;
  label: string;
  /** The write that refused; null when no write was judged. */
  write: string | null;
  heading: string;
  message: string;
  meaning: string;
  kept: string;
  tone: "status" | "alert";
  /** True for no answer, an ended sign-in or a busy service: the writes were not judged. */
  notServiceAnswer: boolean;
  /** True only when the outcome on the service cannot be known from this answer. */
  outcomeUnknown: boolean;
  cta: { label: string; href: string };
};

const a = (x: Omit<SubmissionAnswer, "notServiceAnswer" | "outcomeUnknown" | "tone"> & Partial<SubmissionAnswer>): SubmissionAnswer =>
  ({ tone: "alert", notServiceAnswer: false, outcomeUnknown: false, ...x });

export const SUBMISSION_ANSWERS: readonly SubmissionAnswer[] = [
  a({
    key: "ack", code: null, label: "Acknowledged", write: null, tone: "status",
    heading: "The service recorded the dataset, the terms and the version",
    message: `Example answer: acknowledgement ${WRITE_ACK.id}, recorded for ${SHARING_CONTEXT.datasetId} at ${minuteLabel(WRITE_ACK.at)}: dataset ${SHARING_CONTEXT.datasetId}, policy ${TERMS}, snapshot ${SHARING_CONTEXT.snapshotId}. This is the acknowledgement of the write, not yet a confirmed version: the next step reads it back and compares it. No access has been granted.`,
    meaning: "All three writes were recorded; the version still has to be read back",
    kept: "The dataset, terms and version on the service; your browser draft",
    cta: READ_BACK,
  }),
  a({
    key: "permission", code: "dataset_provider_permission_required", label: "Not enrolled", write: "register",
    heading: "Refused: you are not currently enrolled as a provider",
    message: "The service found no current verified enrolment for you in this workspace. Nothing was written. Submitting again will be refused in the same way.",
    meaning: "Only an enrolled provider can write datasets",
    kept: "Nothing on the service; your browser draft",
    cta: PROFILE,
  }),
  a({
    key: "exists", code: "dataset_exists", label: "Dataset exists", write: "register",
    heading: "A dataset with this ID is already registered",
    message: "A dataset cannot be registered twice, and registering does not update it. Your description was not written. If this is the same dataset, add terms or a new version to the existing one.",
    meaning: "The ID is taken; registering never updates",
    kept: "The existing dataset, unchanged; your browser draft",
    cta: { label: "Open the existing dataset", href: ANSWER_LINKS.readback },
  }),
  a({
    key: "policyversion", code: "policy_version_must_increase", label: "Terms version too low", write: "policy",
    heading: "The terms need a higher version number",
    message: `The latest recorded terms for this dataset are ${TERMS}, and you sent version ${BILLING_POLICY.version} again. Terms are never overwritten: new terms are version ${BILLING_POLICY.version + 1}. The dataset write was kept; the terms and the version were not written.`,
    meaning: "New terms must carry a higher version",
    kept: "The dataset write; your browser draft",
    cta: { label: `Review as version ${BILLING_POLICY.version + 1}`, href: ANSWER_LINKS.review },
  }),
  a({
    key: "snapexists", code: "snapshot_exists", label: "Version already recorded", write: "snapshot",
    heading: "This exact version is already recorded",
    message: `The service already holds ${SHARING_CONTEXT.snapshotId}. This usually means an earlier submission succeeded and its answer did not reach you. Nothing was duplicated.`,
    meaning: "The same version was recorded earlier",
    kept: `The recorded ${SHARING_CONTEXT.snapshotId}; nothing duplicated`,
    cta: READ_BACK,
  }),
  a({
    key: "binding", code: "snapshot_binding_mismatch", label: "Binding mismatch", write: "snapshot",
    heading: "The version does not match the registered dataset or terms",
    message: "The version names a dataset, schema digest or policy digest that differs from what the service holds. A common cause: the schema or terms were edited in the draft after the dataset and terms were written. The dataset and terms are kept; the version was not written.",
    meaning: "The version points at different dataset or terms identities",
    kept: "The dataset and terms; your browser draft",
    cta: { label: "Compare with the registered values", href: READBACK_LINKS.example("mismatch") },
  }),
  a({
    key: "policyintegrity", code: "dataset_policy_integrity_failed", label: "Terms integrity failed", write: "policy or snapshot",
    heading: "The stored terms failed an integrity check",
    message: "The terms held by the service no longer reproduce their recorded identity. This is a fault in stored data, not in what you typed. Nothing new was written, and retrying cannot fix it.",
    meaning: "Stored terms are damaged; a fault to report, not to retry",
    kept: "Nothing new on the service; your browser draft",
    cta: REVIEW,
  }),
  a({
    key: "snapintegrity", code: "dataset_snapshot_integrity_failed", label: "Version integrity failed", write: "snapshot",
    heading: "The stored version failed an integrity check",
    message: "A version held by the service (for a correction, its parent) no longer reproduces its recorded identity. Nothing new was written, and retrying cannot fix it.",
    meaning: "A stored version is damaged; a fault to report, not to retry",
    kept: "Nothing new on the service; your browser draft",
    cta: REVIEW,
  }),
  a({
    key: "notfound", code: "not_found", label: "Not found", write: "policy or snapshot",
    heading: "The dataset, terms or parent version was not found for this project",
    message: "Either it does not exist or it belongs to another project; the service gives the same answer for both, so GeFi does not guess which. Nothing was written.",
    meaning: "Absent, or not readable by this project; deliberately the same answer",
    kept: "Nothing on the service; your browser draft",
    cta: PROFILE,
  }),
  a({
    key: "timeout", code: null, label: "No answer", write: null, notServiceAnswer: true, outcomeUnknown: true,
    heading: "No answer arrived. The outcome is unknown",
    message: "This is not one of the service answers. The request was sent and nothing came back, so it is neither a success nor a refusal.",
    meaning: "The request may or may not have been recorded",
    kept: "Unknown on the service; your browser draft",
    cta: { label: "Check by reading back", href: READBACK_LINKS.example("notfound") },
  }),
  a({
    key: "session", code: null, label: "Signed out", write: null, notServiceAnswer: true,
    heading: "Your sign-in ended before anything was sent",
    message: "This is not one of the service answers. Your session was no longer valid, so the service did not accept the request: none of the three writes was attempted and nothing was recorded.",
    meaning: "Sign in again; nothing was attempted",
    kept: "Nothing recorded; your browser draft",
    cta: SAVE_REVIEW,
  }),
  a({
    key: "busy", code: null, label: "Service busy", write: null, notServiceAnswer: true,
    heading: "The service is not taking submissions right now",
    message: "This is not one of the service answers. The service said it is temporarily unavailable, or is receiving too many requests, before any write was attempted. Nothing was recorded, so trying again later cannot create a duplicate.",
    meaning: "Try again later; nothing was attempted",
    kept: "Nothing recorded; your browser draft",
    cta: SAVE_REVIEW,
  }),
];

export function answerFor(key: string | string[] | undefined): SubmissionAnswer | null {
  if (typeof key !== "string") return null;
  return SUBMISSION_ANSWERS.find((x) => x.key === key) ?? null;
}

/** What the "Write that refused" column says for an answer. */
export function writeLabel(answer: SubmissionAnswer): string {
  if (answer.notServiceAnswer) return "None · not judged";
  if (!answer.code) return "None · all three recorded";
  return answer.write ?? "—";
}

export const SUBMISSION_CONTEXT = `${SHARING_CONTEXT.datasetId} ${SHARING_CONTEXT.datasetName} · writes: register → policy → snapshot · actor ${PROVIDER.contact} · provider ${PROVIDER.id} · project ${PROJECT.id}`;
export const answerHref = (key: string) => `/data/sharing/submission?dataset=${SHARING_CONTEXT.datasetId}&answer=${key}`;
