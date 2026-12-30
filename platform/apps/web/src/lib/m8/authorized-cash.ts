import { z } from "zod";
import { activationView } from "./model-activation.ts";
import { NO_ANSWER, SIGNED_OUT } from "./service-state-copy.ts";
// Same-origin control proxy (see @/lib/utils API_BASE); kept local so node --test can load this module.
const API_BASE = "/api/control";

// Read projections of the owner API (#415 cash reviews, #416 project model registry).
// The owner validates and authorizes; the browser only displays and re-verifies bytes.
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const minor = z.string().regex(/^-?(0|[1-9][0-9]*)$/);
export const projectsResponse = z.object({ projectIds: z.array(z.string()) });
export const registryResponse = z.object({
  versions: z.array(z.object({ id: z.string(), definitionId: z.string(), version: z.string() })),
  definitions: z.array(z.object({ id: z.string(), name: z.string(), experimentId: z.string(), projectAvailability: z.string() })),
});
export const versionResponse = z.object({
  version: z.object({ id: z.string(), definitionId: z.string() }),
  evidenceStatus: z.string(),
  // Every activation of this version in this project, re-evaluated by the owner on this read.
  activations: z.array(activationView).default([]),
  exactCash: z.discriminatedUnion("status", [
    z.object({ status: z.literal("available"), profile: z.string() }),
    z.object({ status: z.literal("blocked"), reason: z.string() }),
  ]),
}).superRefine((value, ctx) => {
  for (const activation of value.activations) {
    if (activation.record && (activation.record.modelVersion.id !== value.version.id || activation.record.definitionId !== value.version.definitionId || activation.record.capability !== activation.capability))
      ctx.addIssue({ code: "custom", message: "Activation evidence belongs to another version or capability" });
  }
});
export const contextsResponse = z.object({
  contexts: z.array(z.object({
    projectId: z.string(), modelId: z.uuid(), modelVersion: z.number().int(), scenarioId: z.uuid(),
    modelName: z.string(), scenarioName: z.string(), registryVersionId: z.string(),
    currency: z.string(), minorDigits: z.number().int().min(0).max(6),
  })),
});
export const runsResponse = z.object({
  runs: z.array(z.object({ runId: z.uuid(), modelId: z.uuid(), scenarioId: z.uuid(), status: z.string() })),
});
// #429: which model revision a run used, what changed since, and whether a recalculation covers it.
const revisionRef = z.object({ modelVersion: z.number().int(), snapshotDigest: sha, snapshotArtifactId: z.string() });
const recordedAssumption = z.object({ value: z.unknown(), unit: z.string().nullable(), source: z.string().nullable() }).nullable();
export const revisionSchema = z.object({
  status: z.enum(["current", "stale"]),
  used: revisionRef.extend({ inputDigest: sha }),
  current: revisionRef.nullable(),
  // null: a snapshot could not be read, so the change is unknown (never reported as "no change").
  changedAssumptions: z.array(z.object({ key: z.string(), before: recordedAssumption, after: recordedAssumption })).nullable(),
  recalculation: z.object({ required: z.boolean(), modelVersion: z.number().int(), snapshotDigest: sha, runId: z.uuid().nullable() }).nullable(),
});
export type CashRevision = z.infer<typeof revisionSchema>;
/** Read adapters for the existing reviewed-change API; these grant no authority. */
export const cashSnapshotResponse = z.object({
  model: z.object({ id: z.uuid(), version: z.number().int().positive() }),
  assumptions: z.array(z.object({ scenarioId: z.uuid(), key: z.string(), value: z.unknown(), unit: z.string(), source: z.string().nullable() })),
});
export const cashChangeResponse = z.object({
  id: z.uuid(), tool: z.literal("add_assumption"), modelId: z.uuid(),
  args: z.object({ modelId: z.uuid(), scenarioId: z.uuid(), key: z.string(), value: z.unknown(), unit: z.string() }),
  state: z.enum(["proposed", "approved", "cancelled", "applied"]), expectedVersion: z.number().int(),
  proposedBy: z.string(), reviewedBy: z.string().nullable(), source: z.string().nullable(),
  // #1559: optional so a response from an older owner reads "not reported" instead of failing.
  reason: z.string().nullable().optional(), createdAt: z.string().optional(), updatedAt: z.string().optional(),
});
export const appliedCashChangeResponse = z.object({
  applied: z.literal(true), changeId: z.uuid(), modelId: z.uuid(), version: z.number().int().positive(),
});
/** Decimal-string conversion: the reviewed-assumption contract accepts safe integer minor units. */
export function cashAmountMinor(text: string, digits: number) {
  const value = text.trim();
  if (!Number.isInteger(digits) || digits < 0 || digits > 6) throw new Error("Currency decimal places are unavailable.");
  if (!/^\d+(?:\.\d+)?$/.test(value)) throw new Error("Enter a nonnegative currency amount without commas or exponent notation.");
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > digits) throw new Error(`Use at most ${digits} decimal places for this currency.`);
  const minor = BigInt(whole) * 10n ** BigInt(digits) + BigInt(fraction.padEnd(digits, "0") || "0");
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("This amount exceeds the exact recorded-assumption limit. Enter a smaller amount.");
  return Number(minor);
}
const cashInputRead = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/), minorDigits: z.number().int().min(0).max(6),
  startDate: z.string(), horizonMonths: z.number().int().min(1).max(600),
  openingCashMinor: minor, thresholdMinor: minor, monthlyReceiptsMinor: minor, monthlyPaymentsMinor: minor,
  growthPpm: z.number().int().min(-1_000_000).max(1_000_000), collectionDelayDays: z.number().int().min(0).max(3660),
  events: z.array(z.object({ id: z.string(), date: z.string(), amountMinor: minor, currency: z.string() })),
});
/** Keep untouched inputs from the verified run; replace bound fields only from the verified current snapshot. */
export function currentCashInput(input: unknown, snapshot: z.infer<typeof cashSnapshotResponse>, scenarioId: string) {
  const next = cashInputRead.parse(input);
  const bindings = [
    ["monthly_receipts", "monthlyReceiptsMinor", "currency"], ["monthly_payments", "monthlyPaymentsMinor", "currency"],
    ["receipts_growth_ppm", "growthPpm", "ppm"], ["collection_delay_days", "collectionDelayDays", "days"],
  ] as const;
  for (const [key, field, unit] of bindings) {
    const matches = snapshot.assumptions.filter(a => a.scenarioId === scenarioId && a.key === key);
    if (matches.length > 1) throw new Error(`Ambiguous recorded assumption: ${key}`);
    if (!matches.length) continue;
    const value = matches[0].value;
    if (matches[0].unit !== unit || typeof value !== "number" || !Number.isSafeInteger(value))
      throw new Error(`Recorded assumption is not a usable ${unit} integer: ${key}`);
    const text = String(value);
    if (unit === "currency") {
      if (BigInt(text) < 0n || BigInt(text) > 9223372036854775807n) throw new Error(`Amount outside the cash contract: ${key}`);
      next[field as "monthlyReceiptsMinor" | "monthlyPaymentsMinor"] = text;
    } else {
      const number = Number(text);
      if (!Number.isSafeInteger(number)) throw new Error(`Recorded assumption exceeds an exact integer: ${key}`);
      next[field as "growthPpm" | "collectionDelayDays"] = number;
    }
  }
  return cashInputRead.parse(next);
}
export type EditableCashKey = "monthly_receipts" | "monthly_payments";
/** The amount in force for one editable assumption, and whether the current model version records it itself. */
export function currentCashAmount(input: unknown, snapshot: z.infer<typeof cashSnapshotResponse>, scenarioId: string, key: EditableCashKey):
  { state: "recorded" | "carried"; minor: string } | { state: "unavailable" } {
  try {
    const current = currentCashInput(input, snapshot, scenarioId);
    return { state: snapshot.assumptions.some(a => a.scenarioId === scenarioId && a.key === key) ? "recorded" : "carried",
      minor: key === "monthly_receipts" ? current.monthlyReceiptsMinor : current.monthlyPaymentsMinor };
  } catch {
    // An ambiguous or unusable binding on any key: no amount is guessed.
    return { state: "unavailable" };
  }
}
/** Compares typed text with the current amount in exact minor units. */
export function compareCashAmount(text: string, digits: number, currentMinor: string):
  { state: "blank" | "same" | "different" } | { state: "unread"; message: string } {
  if (!text.trim()) return { state: "blank" };
  try {
    return { state: BigInt(cashAmountMinor(text, digits)) === BigInt(currentMinor) ? "same" : "different" };
  } catch (error) {
    return { state: "unread", message: error instanceof Error ? error.message : "This amount could not be read." };
  }
}
/** Exact minor units as the text the amount field reads: "300000", 2 → "3000.00". No grouping, so it can be sent unchanged. */
export function cashAmountText(minor: string, digits: number) {
  if (!/^(0|[1-9]\d*)$/.test(minor) || !Number.isInteger(digits) || digits < 0 || digits > 6) throw new Error("This amount cannot be written as an entry.");
  const padded = minor.padStart(digits + 1, "0");
  return digits ? `${padded.slice(0, -digits)}.${padded.slice(-digits)}` : padded;
}
/** A recorded time as UTC text, or "not reported" when the owner sent none or it cannot be read. */
export function recordedTime(value: string | undefined) {
  if (value === undefined || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) || Number.isNaN(Date.parse(value))) return "not reported";
  return `${new Date(value).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}
type CashChange = z.infer<typeof cashChangeResponse>;
/**
 * The record of one input change (#1559): the amount in force beside the proposed amount, the exact difference, whether
 * the change is out of date, and what the recorded reason can and cannot say. Nothing is sent and nothing is guessed:
 * the amount in force is shown only when the verified inputs are the version the change was written for.
 */
export function cashChangeRecord(change: CashChange, context: { input: unknown; snapshot: z.infer<typeof cashSnapshotResponse> | null; scenarioId: string }) {
  const { key, value, unit } = change.args;
  const editable = (key === "monthly_receipts" || key === "monthly_payments") && unit === "currency" && typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  const proposedMinor = editable ? String(value) : null;
  const currentVersion = context.snapshot?.model.version ?? null;
  const open = change.state === "proposed" || change.state === "approved";
  // Versions only rise. A change written for a later version than the one this page verified is not out of date:
  // the page's own read is behind, and only the owner can say whether the change still applies.
  const outOfDate = open && currentVersion !== null && currentVersion > change.expectedVersion;
  const pageBehind = open && currentVersion !== null && currentVersion < change.expectedVersion;
  let original: { state: "shown"; minor: string; basis: "recorded" | "carried" } | { state: "withheld"; reason: string };
  if (!context.snapshot || currentVersion === null) original = { state: "withheld", reason: "The current inputs have not been verified, so the amount this change would replace is not shown." };
  else if (currentVersion !== change.expectedVersion) original = { state: "withheld",
    reason: `This change was written for version ${change.expectedVersion}. The verified inputs are version ${currentVersion}, so the amount it was written against is not shown.` };
  else if (!editable) original = { state: "withheld", reason: "This assumption is not one of the two monthly amounts this page can read." };
  else {
    const inForce = currentCashAmount(context.input, context.snapshot, context.scenarioId, key as EditableCashKey);
    original = inForce.state === "unavailable"
      ? { state: "withheld", reason: "The recorded assumptions are ambiguous or cannot be read, so no amount is shown." }
      : { state: "shown", minor: inForce.minor, basis: inForce.state };
  }
  const reported = change.reason !== undefined;
  const reasonText = change.reason ?? null;
  const review =
    !reported ? { label: "Reason recorded at review", text: "not reported", note: "" }
    : change.state === "proposed" ? { label: "Reason recorded at review", text: "No review has been recorded.", note: "" }
    : change.state === "cancelled" && change.reviewedBy === null
      ? { label: "Reason recorded at review", text: "No review was recorded, so this change was cancelled before any review.", note: "A cancellation reason goes to the audit log. It is not returned with the change." }
    : change.state === "cancelled"
      ? { label: "Reason recorded at review", text: reasonText ?? "none recorded",
          note: "The service does not say whether that review rejected the change, or approved it before a later cancellation. A cancellation reason goes to the audit log and is not returned with the change." }
    : { label: "Reason recorded at approval", text: reasonText ?? "none recorded", note: "" };
  return {
    editable, key, proposedMinor, original, outOfDate, pageBehind, writtenFor: change.expectedVersion, currentVersion,
    differenceMinor: proposedMinor !== null && original.state === "shown" ? (BigInt(proposedMinor) - BigInt(original.minor)).toString() : null,
    proposedOn: recordedTime(change.createdAt), updatedOn: recordedTime(change.updatedAt), review,
    /** Copying into the form needs an amount the form can hold; a closed or out-of-date change is the reason to copy. */
    canCopy: editable && (outOfDate || change.state === "cancelled"),
  };
}
const datasetBinding = z.object({ datasetId: z.string(), snapshotId: z.string(), snapshotDigest: sha, policyDigest: sha });
const experimentStatus = z.enum(["not_run", "blocked", "failed", "passed", "inconclusive"]);
const assuranceStates = z.object({
  computation: experimentStatus, proof: experimentStatus, privacy: experimentStatus, review: z.literal("unreviewed"),
});
const evidenceScope = z.object({ projectId: z.string().min(1), tenantId: z.string().min(1) });
const artifactIdentity = z.object({
  id: z.string().min(1), sha256: sha, bytes: z.number().int().nonnegative(), mediaType: z.string().min(1),
});
export const runResponse = z.object({
  runId: z.uuid(),
  manifest: z.object({
    manifestId: sha,
    // Optional so an owner that omits it yields "unknown" answers rather than a failed read.
    body: z.object({
      scope: z.object({ projectId: z.string(), tenantId: z.string().optional() }),
      modelVersionId: z.string(),
      environmentDigest: sha,
      datasets: z.array(datasetBinding),
      requestedAssurance: z.enum(["none", "simulation", "genuine_proof"]).optional(),
    }).optional(),
  }),
  attempt: z.object({ id: z.string().min(1) }).optional(),
  evidenceId: z.string().optional(),
  assurance: assuranceStates.optional(),
  artifact: z.object({ mediaType: z.string(), bytes: z.number().int() }).optional(),
  receipt: z.object({
    id: z.string(), modelVersionId: z.string(),
    artifact: artifactIdentity.partial({ id: true, mediaType: true }),
  }).nullable(),
  wire: z.object({ status: z.string() }),
  input: z.object({ modelVersion: z.number().int(), modelId: z.uuid().optional(), scenarioId: z.uuid().optional(), projectId: z.string().optional() }).optional(),
  // Absent from an owner without #429: shown as "not reported", never as current.
  revision: revisionSchema.optional(),
});
export const createdCashRunResponse = runResponse.extend({
  input: z.object({ modelId: z.uuid(), scenarioId: z.uuid(), projectId: z.string(), modelVersion: z.number().int().positive() }),
});
export const explanationResponse = z.object({
  runId: z.uuid(),
  modelVersion: z.number().int(),
  manifestId: sha,
  source: z.object({ receiptId: z.string(), artifact: z.object({ sha256: sha, uri: z.string() }) }),
  explanation: z.object({
    kind: z.literal("first_threshold_shortfall"),
    status: z.enum(["observed", "not_reached"]),
    period: z.object({ index: z.number().int(), number: z.number().int(), startDate: z.string(), endExclusive: z.string() }).nullable(),
    citations: z.array(z.object({ claim: z.string(), pointer: z.string(), value: z.unknown() })).min(1),
    statement: z.string(),
  }),
  method: z.string(),
  revision: revisionSchema,
  limitations: z.array(z.string()),
});
export type CashExplanation = z.infer<typeof explanationResponse>;
export const artifactResponse = z.object({
  input: z.object({ thresholdMinor: minor }).passthrough().optional(),
  result: z.object({
    currency: z.string(), minorDigits: z.number().int().min(0).max(6),
    periods: z.array(z.object({
      startDate: z.string(), endExclusive: z.string(), openingMinor: minor,
      inflowsMinor: minor, outflowsMinor: minor, closingMinor: minor,
    })).min(1),
  }),
});
/** The history entry a run read by its ID would have. The history lists at most 100 runs, so an absent run is not an unknown one. */
export function runEntryFor(record: z.infer<typeof runResponse>, projectId: string):
  { state: "found"; entry: z.infer<typeof runsResponse>["runs"][number] } | { state: "other_project" | "unconfirmed" } {
  const { input, manifest: { body } } = record;
  if ((input?.projectId ?? projectId) !== projectId || (body?.scope.projectId ?? projectId) !== projectId) return { state: "other_project" };
  if (!input?.projectId || !input.modelId || !input.scenarioId || !body) return { state: "unconfirmed" };
  return { state: "found", entry: { runId: record.runId, modelId: input.modelId, scenarioId: input.scenarioId, status: record.wire.status } };
}
/** Historical reads do not require a currently executable model. Use the authorized
 * run identity and verified result's units; current policy must never relabel old bytes. */
export function recordedCashContext(projectId: string, listed: z.infer<typeof runsResponse>["runs"][number],
  record: z.infer<typeof runResponse>, result: z.infer<typeof artifactResponse>["result"],
  contexts: z.infer<typeof contextsResponse>["contexts"]) {
  const input = record.input;
  if (record.runId !== listed.runId || input?.projectId !== projectId || input.modelId !== listed.modelId || input.scenarioId !== listed.scenarioId ||
    !record.manifest.body || record.manifest.body.scope.projectId !== projectId || !record.receipt ||
    record.receipt.modelVersionId !== record.manifest.body.modelVersionId ||
    (record.revision && record.revision.used.modelVersion !== input.modelVersion))
    throw new Error("Historical run identity does not match the authorized project record");
  const current = contexts.find(c => c.projectId === projectId && c.modelId === input.modelId && c.scenarioId === input.scenarioId);
  return contextsResponse.shape.contexts.element.parse({
    projectId, modelId: input.modelId, scenarioId: input.scenarioId, modelVersion: input.modelVersion,
    registryVersionId: record.manifest.body.modelVersionId,
    modelName: current?.modelName ?? `Model ${input.modelId}`, scenarioName: current?.scenarioName ?? `Scenario ${input.scenarioId}`,
    currency: result.currency, minorDigits: result.minorDigits,
  });
}
export const reviewStatus = z.enum(["pending", "approved", "rejected", "stale"]);
export const reviewResponse = z.object({
  reviewId: z.uuid(), runId: z.uuid(), projectId: z.string(), bindingDigest: sha,
  binding: z.object({ artifact: z.object({ sha256: sha }) }),
  reviewerIds: z.array(z.uuid()), reason: z.string(), effectiveStatus: reviewStatus, requestedBy: z.string().optional(), createdAt: z.string().optional(),
  decisions: z.array(z.object({ reviewerId: z.uuid(), decision: z.enum(["approve", "reject"]), reason: z.string(), counted: z.boolean(), createdAt: z.string().optional() })),
  export: z.object({ uri: z.string(), sha256: sha }).nullable(),
});
export const reviewsResponse = z.object({
  reviews: z.array(z.object({ reviewId: z.uuid(), effectiveStatus: reviewStatus, createdAt: z.string() })),
});
export type CashReview = z.infer<typeof reviewResponse>;
/**
 * Why a pending cash review is short. The owner reports a decision as not counted when the reviewer's account,
 * membership, role or project access no longer allows it. Such a decision stays recorded and can count again.
 * An undecided reviewer who lost access cannot be detected from this response.
 */
export function cashReviewStanding(review: Pick<CashReview, "effectiveStatus" | "reviewerIds" | "decisions">) {
  if (review.effectiveStatus !== "pending") return null;
  const notCounted = review.decisions.filter((item) => !item.counted);
  if (!notCounted.length) return null;
  const undecided = review.reviewerIds.filter((id) => !review.decisions.some((item) => item.reviewerId === id)).length;
  const rejections = notCounted.filter((item) => item.decision === "reject").length;
  const names = (rows: typeof notCounted) => rows.map((item) => item.reviewerId).join(", ");
  const recorded = rejections
    ? `${rejections === 1 ? "a rejection is" : `${rejections} rejections are`} recorded and not counted now`
    : `${notCounted.length === 1 ? "an approval is" : `${notCounted.length} approvals are`} recorded and not counted now`;
  return {
    open: undecided > 0,
    headline: undecided
      ? `Pending · ${recorded}, and ${undecided} assigned reviewer${undecided === 1 ? " has" : "s have"} not decided`
      : `Pending · every assigned reviewer has decided, but ${recorded}`,
    detail: [
      `The service does not count ${notCounted.length === 1 ? "this reviewer" : "these reviewers"} now: ${names(notCounted)}. It does not say why.`,
      rejections ? `The rejection by ${names(notCounted.filter((item) => item.decision === "reject"))} stays recorded. If it counts again, the review becomes rejected.` : "",
      undecided ? "Approval cannot complete while a recorded decision is not counted, even if every other reviewer approves."
        : "No further decision can be recorded, because a recorded decision cannot be changed.",
      "Restore the reviewer's account, membership, role or project access so that the decision counts again, or request a new review.",
    ].filter(Boolean),
  };
}
export type CashPeriod = z.infer<typeof artifactResponse>["result"]["periods"][number];

/** Exact signed minor units → "−1,234.56 USD" (no floating point). */
export function formatMinor(value: string, minorDigits: number, currency: string) {
  const negative = value.startsWith("-");
  const digits = (negative ? value.slice(1) : value).padStart(minorDigits + 1, "0");
  const whole = digits.slice(0, digits.length - minorDigits).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = minorDigits ? "." + digits.slice(digits.length - minorDigits) : "";
  return `${negative && /[1-9]/.test(digits) ? "-" : ""}${whole}${fraction} ${currency}`;
}

export async function sha256Hex(bytes: ArrayBuffer) {
  const hashed = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hashed, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Every recorded identity must agree with the bytes actually received. */
export function exportMismatch(computed: string, expected: { header: string | null; review: string | null | undefined; receipt: string | null | undefined }) {
  const named = [["response header", expected.header], ["approved review", expected.review], ["run receipt", expected.receipt]] as const;
  for (const [label, value] of named) if (value !== computed) return label;
  return null;
}

export type CashCallResult<T> = { ok: true; status: number; data: T; headers: Headers } | { ok: false; status: number; error: string };

/** Browser requests stay on the web origin; the owner API resolves identity and authority. */
export async function cashCall<T>(path: string, parse: z.ZodType<T>, init?: RequestInit): Promise<CashCallResult<T>> {
  let response: Response;
  try {
    response = await fetch(API_BASE + path, { cache: "no-store", ...init });
  } catch {
    return { ok: false, status: 0, error: "control_api_unavailable" };
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) return { ok: false, status: response.status, error: typeof body?.error === "string" ? body.error : "unknown" };
  const parsed = parse.safeParse(body);
  return parsed.success ? { ok: true, status: response.status, data: parsed.data, headers: response.headers }
    : { ok: false, status: 502, error: "unexpected_response_shape" };
}

export type Recovery = {
  kind: "pending_approval" | "access_revoked" | "decision_not_authorized" | "sign_in" | "stale_review" | "rejected" | "integrity" | "unavailable" | "not_found" | "invalid" | "unconfirmed_request" | "choose_review";
  title: string;
  detail: string;
  action: string;
};

/** Maps an owner response to a state the user can act on. Nothing is downloaded in any of these states. */
export function recoveryFor(status: number, error: string, projectId?: string, operation: "read" | "decision" = "read"): Recovery {
  const project = projectId ? `project ${projectId}` : "this project";
  if (error === "cash_review_not_approved")
    return { kind: "pending_approval", title: "Approval pending · nothing was downloaded",
      detail: "Every assigned reviewer must approve this exact result before its bytes can be exported.",
      action: "Refresh review status" };
  if (status === 401 || error === "verified_identity_required" || error === "unauthorized")
    return { kind: "sign_in", title: SIGNED_OUT.title,
      detail: `${SIGNED_OUT.text} ${operation === "decision" ? "No decision was recorded." : "Nothing was downloaded."}`, action: "Try again after signing in" };
  if (error === "assigned_independent_reviewer_required")
    return { kind: "invalid", title: "Only an assigned reviewer can decide",
      detail: "You are not one of this review's assigned, independent reviewers with the results:review permission. No decision was recorded.",
      action: "Ask an assigned reviewer to decide" };
  if (error === "cash_question_open")
    return { kind: "invalid", title: "A question about this result is still open",
      detail: "Someone asked an important question about this result. It has to be answered before anyone approves. No decision was recorded.",
      action: "Read the questions below" };
  if (error === "independent_current_reviewers_required")
    return { kind: "invalid", title: "Choose independent reviewers",
      detail: "Reviewers must be current project members with results:review, distinct from each other and from the run's creator. No review was requested.",
      action: "Change the reviewers and retry" };
  if (status === 403 && operation === "decision")
    return { kind: "decision_not_authorized", title: "Review decision was refused",
      detail: `The owner refused to record this decision for ${project} (${error}). Deciding requires a current assigned, independent reviewer with results:review. Displayed values were cleared until project access is checked again.`,
      action: "Recheck project access" };
  if (status === 403)
    return { kind: "access_revoked", title: "Access to this result is no longer granted",
      detail: `The owner refused this request for ${project} (${error}). Your access may have been revoked or expired; previously displayed values were cleared. Ask a project owner to restore the runs:read, evidence:read and models:read permissions.`,
      action: "Retry after access is restored" };
  if (error === "cash_review_stale")
    return { kind: "stale_review", title: "The review no longer matches the run",
      detail: "The recorded result changed after the review was requested. Request a new review of the current result.",
      action: "Request a new review" };
  if (status === 404)
    return { kind: "not_found", title: "Not found in this project",
      detail: "The run or review is not visible to you in this project.", action: "Reload the project" };
  if (status === 400 || status === 409)
    return { kind: "invalid", title: "The request was refused", detail: `The owner reported ${error}.`, action: "Review the form and retry" };
  // A decision whose answer was lost may still have been recorded, so the page does not say either way.
  if (operation === "decision")
    return { kind: "unavailable", title: "The decision was not confirmed",
      detail: "The service did not confirm this decision. It may or may not have been recorded. Open the run again to see the review as it stands now.",
      action: "Reload the project" };
  if (!status || error === "control_api_unavailable" || error === "runtime_not_configured")
    return { kind: "unavailable", title: NO_ANSWER.title, detail: NO_ANSWER.readText, action: "Try again" };
  return { kind: "unavailable", title: "The request could not be completed",
    detail: `The service answered, but it could not complete this request (${error}). Nothing was downloaded.`, action: "Try again" };
}

/** RFC 6901 JSON Pointer. Returns undefined when the pointer does not resolve. */
export function resolvePointer(document: unknown, pointer: string): unknown {
  if (pointer === "") return document;
  if (!pointer.startsWith("/")) return undefined;
  let node: unknown = document;
  for (const raw of pointer.slice(1).split("/")) {
    const token = raw.replaceAll("~1", "/").replaceAll("~0", "~");
    if (Array.isArray(node)) {
      if (!/^(0|[1-9][0-9]*)$/.test(token) || Number(token) >= node.length) return undefined;
      node = node[Number(token)];
    } else if (node && typeof node === "object" && Object.hasOwn(node, token)) {
      node = (node as Record<string, unknown>)[token];
    } else return undefined;
  }
  return node;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export type CitationCheck = { claim: string; pointer: string; cited: unknown; found: unknown; ok: boolean };
/**
 * Resolves every citation in the bytes the browser verified against the receipt digest. A cited object
 * names a subset of the fields at its pointer; each named field must be equal. Nothing is trusted from
 * the explanation response alone.
 */
export function checkCitations(citations: { claim: string; pointer: string; value: unknown }[], artifact: unknown): CitationCheck[] {
  return citations.map(({ claim, pointer, value }) => {
    const found = resolvePointer(artifact, pointer);
    let ok: boolean;
    if (value && typeof value === "object" && !Array.isArray(value))
      ok = !!found && typeof found === "object" &&
        Object.entries(value).every(([key, expected]) => same((found as Record<string, unknown>)[key], expected));
    else ok = same(found, value);
    return { claim, pointer, cited: value, found, ok };
  });
}

/** Plain-language label for a citation claim from the owner's deterministic template. */
export const CLAIM_LABEL: Record<string, string> = {
  threshold: "Threshold",
  producer_threshold_crossing: "Producer's recorded crossing",
  first_shortfall_point: "First point below the threshold",
  last_point_at_or_above_threshold: "Last point at or above the threshold",
  period_containing_shortfall: "Period containing the shortfall",
  lowest_closing_point: "Lowest closing point",
};

/** A recorded assumption value as the snapshot stores it; nothing is converted or inferred. */
export function recordedValue(entry: { value: unknown; unit: string | null; source: string | null } | null) {
  if (!entry) return "not present";
  const value = typeof entry.value === "string" ? entry.value : JSON.stringify(entry.value);
  return `${value}${entry.unit ? ` ${entry.unit}` : ""}${entry.source ? ` · source: ${entry.source}` : ""}`;
}

export type CashRun = z.infer<typeof runResponse>;
export const receiptRecord = z.object({
  id: z.string().min(1), scope: evidenceScope, runId: z.string().min(1), attemptId: z.string().min(1),
  manifestId: sha, modelVersionId: z.string().min(1), artifact: artifactIdentity,
});
export const evidenceRecord = z.object({
  id: z.string().min(1), manifestId: sha, scope: evidenceScope, attemptId: z.string().min(1).nullable(),
  wire: z.object({ runId: z.string().min(1), status: experimentStatus }),
  dataVersions: z.array(z.string().min(1)),
  states: assuranceStates,
  artifacts: z.array(z.object({ role: z.string().min(1), receiptId: z.string().min(1) })),
});

export type PrivacyState = "recorded" | "checked" | "unknown" | "mismatch";
export type PrivacyAnswer = { id: string; question: string; state: PrivacyState; summary: string; details: string[] };
const FIELD: Record<string, (value: Record<string, unknown>) => string> = {
  input: (value) => `the cash inputs used: ${Object.keys(value).sort().join(", ")}`,
  result: (value) => {
    const periods = Array.isArray(value.periods) ? value.periods.length : 0;
    const points = Array.isArray(value.points) ? value.points.length : 0;
    return `the calculated result: ${periods} monthly periods, ${points} dated balance points, threshold and zero-cash crossings, static runway`;
  },
  scope: () => "your organization (tenant) ID and the project ID",
  runId: () => "the run ID", manifestId: () => "the run manifest digest", attemptId: () => "the attempt ID",
  engineDigest: () => "a digest of the producer code", environmentDigest: () => "a digest of the producer environment",
  sourceRevision: () => "the producer source revision", schemaVersion: () => "the artifact format version",
};
const short = (digest: string) => digest.slice(0, 12) + "…";

/**
 * Plain answers about one exact cash result before an export: which project and run, who can receive it, what it
 * contains, recorded restrictions on input use, protections and processing location. Only the owner's records and
 * the verified bytes are used; anything the owner does not supply is "unknown" with the reason.
 */
export function privacyAnswers(input: {
  projectId: string; run: CashRun; receiptSha: string; text: string; document: Record<string, unknown>; review: CashReview | null;
  /** Reviews the owner lists for this run although none is open in `review`. */
  reviewsListed?: number;
}): PrivacyAnswer[] {
  const { run, review } = input;
  const requestedBy = review?.requestedBy ?? null;
  const body = run.manifest.body;
  const answers: PrivacyAnswer[] = [];
  const recordedProject = body?.scope.projectId ?? review?.projectId ?? null;
  answers.push(recordedProject !== null && recordedProject !== input.projectId
    ? { id: "applies", question: "Which project and run does this apply to?", state: "mismatch",
        summary: `The run record names project ${recordedProject}, not the selected project ${input.projectId}. Do not export it from here.`, details: [] }
    : { id: "applies", question: "Which project and run does this apply to?", state: "recorded",
        summary: `Project ${input.projectId} · run ${run.runId}`,
        details: [
          body ? `Model version ${body.modelVersionId}` : "Model version not returned by the owner",
          run.receipt ? `Output receipt ${run.receipt.id}` : "Output receipt identity unavailable",
          run.receipt?.artifact.id ? `Artifact ${run.receipt.artifact.id}` : "Artifact identity unavailable",
          `Output SHA-256 ${input.receiptSha}`, `Run manifest ${run.manifest.manifestId}`,
        ] });
  answers.push({ id: "recipients", question: "Who has access to the export?", state: "unknown",
    summary: "Unknown · the service does not list who may download the approved bytes.",
    details: [
      "This page downloads only after the owner re-reads an approved review and your current access, at the moment you ask.",
      review
        ? `Approval was requested${requestedBy ? ` by ${requestedBy}` : ""} from ${review.reviewerIds.join(", ")}. Reviewers approve the bytes; they are not a list of recipients.`
        : input.reviewsListed ? "Reviews are recorded for this run, but none is open, so nothing can be downloaded from here."
        : "No review has been requested, so nothing can be downloaded yet.",
    ] });
  const fields = Object.keys(input.document).sort().map((key) => {
    const value = input.document[key];
    const describe = FIELD[key];
    return `${key}: ${describe ? describe(value && typeof value === "object" ? (value as Record<string, unknown>) : {}) : "not described by this page"}`;
  });
  const leaks = review ? [review.reason, ...review.reviewerIds, ...(requestedBy ? [requestedBy] : [])]
    .filter((value) => value.trim().length > 0 && input.text.includes(value)) : [];
  answers.push({ id: "contents", question: "What does the export contain?", state: leaks.length ? "mismatch" : "checked",
    summary: `Exactly the verified result bytes: ${new TextEncoder().encode(input.text).length} bytes${run.artifact ? `, ${run.artifact.mediaType}` : ""}, SHA-256 ${short(input.receiptSha)}`,
    details: [...fields, review
      ? leaks.length ? `The bytes contain review information: ${leaks.length} value(s) from the review were found.`
        : "Checked in this browser: the bytes contain none of the review's reason, reviewer IDs or requester ID."
      : "Review decisions and reasons are not part of the result bytes."] });
  answers.push(!body
    ? { id: "input-use", question: "Are there recorded restrictions on input use?", state: "unknown",
        summary: "Unknown · the owner did not return the run's dataset bindings.", details: [] }
    : body.datasets.length === 0
      ? { id: "input-use", question: "Are there recorded restrictions on input use?", state: "recorded",
          summary: "No dataset is bound to this run; its inputs are the values in the run request.", details: [] }
      : { id: "input-use", question: "Are there recorded restrictions on input use?", state: "unknown",
          summary: "The run records a policy digest. Read the policy with current dataset access before attributing permitted uses, outputs, retention or training terms to this result.",
          details: body.datasets.map((binding) =>
            `Bound to dataset ${binding.datasetId}, snapshot ${binding.snapshotId} (digest ${short(binding.snapshotDigest)}), under policy digest ${short(binding.policyDigest)}`) });
  const formalQuestion = "What formal privacy or proof assurance is recorded?";
  answers.push(body?.requestedAssurance === "simulation"
    ? { id: "protections", question: formalQuestion, state: "recorded",
        summary: "Simulation requested. This result establishes no formal privacy or proof assurance.", details: [] }
    : run.assurance && run.assurance.privacy !== "passed" && run.assurance.proof !== "passed"
    ? { id: "protections", question: formalQuestion, state: "recorded",
        summary: `Recorded privacy assurance: ${run.assurance.privacy.replaceAll("_", " ")} · proof: ${run.assurance.proof.replaceAll("_", " ")}.`,
        details: [run.assurance.privacy === "not_run" && run.assurance.proof === "not_run"
          ? "No differential privacy, secure aggregation or zero-knowledge proof is claimed for this result."
          : "See the supporting evidence for what the recorded state covers."] }
    : { id: "protections", question: formalQuestion, state: "unknown",
        summary: "Unknown · the run summary supplied no independently accepted formal assurance.", details: [] });
  answers.push({ id: "location", question: "Where was it processed?", state: "unknown",
    summary: "Unknown · the run records a producer environment digest, not a processing location or region.",
    details: body ? [`Environment digest ${short(body.environmentDigest)}`] : [] });
  return answers;
}

/** Bind the owner records to the selected cash artifact before displaying any of their outcomes. */
export function checkSupportingEvidence(input: {
  projectId: string; run: CashRun; receiptSha: string; bytes: number; document: Record<string, unknown>;
  receipt: z.infer<typeof receiptRecord>; evidence: z.infer<typeof evidenceRecord>;
}) {
  const { run, receipt, evidence } = input;
  const expected = run.receipt;
  const body = run.manifest.body;
  const scope = evidenceScope.safeParse(input.document.scope);
  const snapshots = body?.datasets.map((binding) => binding.snapshotId);
  const matchesScope = (candidate: z.infer<typeof evidenceScope>) =>
    body !== undefined && candidate.projectId === input.projectId && candidate.projectId === body.scope.projectId &&
    candidate.tenantId === body.scope.tenantId && scope.success &&
    candidate.projectId === scope.data.projectId && candidate.tenantId === scope.data.tenantId;
  const cashRecords = evidence.artifacts.filter(({ role }) => role === "cash_result");
  const checks = [
    { id: "receipt-bytes", label: "Output receipt · exact cash artifact, SHA-256, size and format",
      ok: expected !== null && receipt.artifact.id === expected.artifact.id && receipt.artifact.sha256 === expected.artifact.sha256 &&
        receipt.artifact.sha256 === input.receiptSha && receipt.artifact.bytes === expected.artifact.bytes &&
        receipt.artifact.bytes === input.bytes && receipt.artifact.mediaType === expected.artifact.mediaType },
    { id: "receipt-run", label: "Output receipt · selected project, model version, run, attempt and manifest",
      ok: expected !== null && matchesScope(receipt.scope) && receipt.id === expected.id && receipt.runId === run.runId &&
        receipt.runId === input.document.runId && receipt.attemptId === run.attempt?.id && receipt.attemptId === input.document.attemptId &&
        receipt.manifestId === run.manifest.manifestId && receipt.manifestId === input.document.manifestId &&
        receipt.modelVersionId === body?.modelVersionId && receipt.modelVersionId === expected.modelVersionId },
    { id: "evidence-run", label: "Execution evidence · exact record, run, attempt, cash receipt and recorded outcome",
      ok: matchesScope(evidence.scope) && evidence.id === run.evidenceId && evidence.manifestId === run.manifest.manifestId &&
        evidence.wire.runId === run.runId && evidence.attemptId === receipt.attemptId &&
        cashRecords.length === 1 && cashRecords[0].receiptId === receipt.id &&
        evidence.wire.status === run.wire.status && evidence.states.computation === evidence.wire.status &&
        evidence.states.proof !== "passed" && evidence.states.privacy !== "passed" &&
        run.assurance !== undefined && JSON.stringify(evidence.states) === JSON.stringify(run.assurance) },
    { id: "evidence-data", label: "Execution evidence · dataset snapshots bound to the manifest",
      ok: snapshots !== undefined && JSON.stringify(evidence.dataVersions) === JSON.stringify(snapshots) },
  ];
  if (!checks.every((check) => check.ok)) return { state: "mismatch", checks } as const;
  if (body?.requestedAssurance === "simulation") return { state: "simulated", checks } as const;
  const revision = run.revision?.status ?? "unknown";
  return { state: "matched", checks, revision, states: evidence.states } as const;
}
