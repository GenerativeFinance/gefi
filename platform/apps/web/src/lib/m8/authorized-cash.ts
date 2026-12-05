import { z } from "zod";
import { activationView } from "./model-activation.ts";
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
  evidenceStatus: z.string(),
  // Every activation of this version in this project, re-evaluated by the owner on this read.
  activations: z.array(activationView).default([]),
  exactCash: z.discriminatedUnion("status", [
    z.object({ status: z.literal("available"), profile: z.string() }),
    z.object({ status: z.literal("blocked"), reason: z.string() }),
  ]),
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
export const runResponse = z.object({
  runId: z.uuid(),
  manifest: z.object({ manifestId: sha }),
  receipt: z.object({ id: z.string(), modelVersionId: z.string(), artifact: z.object({ sha256: sha, bytes: z.number().int() }) }).nullable(),
  wire: z.object({ status: z.string() }),
});
export const artifactResponse = z.object({
  result: z.object({
    currency: z.string(), minorDigits: z.number().int().min(0).max(6),
    periods: z.array(z.object({
      startDate: z.string(), endExclusive: z.string(), openingMinor: minor,
      inflowsMinor: minor, outflowsMinor: minor, closingMinor: minor,
    })).min(1),
  }),
});
export const reviewStatus = z.enum(["pending", "approved", "rejected", "stale"]);
export const reviewResponse = z.object({
  reviewId: z.uuid(), runId: z.uuid(), projectId: z.string(), bindingDigest: sha,
  binding: z.object({ artifact: z.object({ sha256: sha }) }),
  reviewerIds: z.array(z.uuid()), reason: z.string(), effectiveStatus: reviewStatus,
  decisions: z.array(z.object({ reviewerId: z.uuid(), decision: z.enum(["approve", "reject"]), reason: z.string(), counted: z.boolean() })),
  export: z.object({ uri: z.string(), sha256: sha }).nullable(),
});
export const reviewsResponse = z.object({
  reviews: z.array(z.object({ reviewId: z.uuid(), effectiveStatus: reviewStatus, createdAt: z.string() })),
});
export type CashReview = z.infer<typeof reviewResponse>;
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
  kind: "pending_approval" | "access_revoked" | "sign_in" | "stale_review" | "rejected" | "integrity" | "unavailable" | "not_found" | "invalid";
  title: string;
  detail: string;
  action: string;
};

/** Maps an owner response to a state the user can act on. Nothing is downloaded in any of these states. */
export function recoveryFor(status: number, error: string, projectId?: string): Recovery {
  const project = projectId ? `project ${projectId}` : "this project";
  if (error === "cash_review_not_approved")
    return { kind: "pending_approval", title: "Approval pending · nothing was downloaded",
      detail: "Every assigned reviewer must approve this exact result before its bytes can be exported.",
      action: "Refresh review status" };
  if (status === 401 || error === "verified_identity_required" || error === "unauthorized")
    return { kind: "sign_in", title: "Sign-in required · nothing was downloaded",
      detail: "Your identity was not accepted or has expired. Sign in again, then retry.", action: "Retry after signing in" };
  if (error === "assigned_independent_reviewer_required")
    return { kind: "invalid", title: "Only an assigned reviewer can decide",
      detail: "You are not one of this review's assigned, independent reviewers with the results:review permission. No decision was recorded.",
      action: "Ask an assigned reviewer to decide" };
  if (error === "independent_current_reviewers_required")
    return { kind: "invalid", title: "Choose independent reviewers",
      detail: "Reviewers must be current project members with results:review, distinct from each other and from the run's creator. No review was requested.",
      action: "Change the reviewers and retry" };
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
  return { kind: "unavailable", title: "Service unavailable", detail: `The owner API could not complete the request (${error}).`, action: "Retry" };
}
