import { z } from "zod";
import type { ActionOutcome } from "./governance-actions.ts";

/**
 * Release authorization and execution on an approved review (#98 / #83 API).
 * Authorization and execution are separate facts: a release counts as deployed
 * only when the owner records a `completed` execution with a deployment reference.
 */
export type ReleaseInput = {
  reviewId: string;
  action: "promote" | "retire" | "rollback";
  environment: "research" | "paper";
  targetId: string | null;
  reason: string;
};

const uuid = z.uuid();
const reason = z.string().trim().min(1).max(2048);

type Release = {
  id: string;
  action: string;
  environment: string;
  status: "authorized" | "blocked";
  currentlyEffective: boolean;
  executionState: "not_executed" | "outcome_unknown" | "completed" | "failed" | "identity_mismatch";
};

/** Authorized releases this review holds that a new promote/retire/rollback may name as its target. */
export function releaseTargets(releases: readonly Release[]) {
  return releases.filter((release) => release.status === "authorized");
}

/** Which executions can be requested: a current authorization not yet executed, or one whose outcome is unknown. */
export function executable(release: Release) {
  if (release.status !== "authorized") return null;
  if (release.executionState === "outcome_unknown") return "continue" as const;
  if (release.executionState === "not_executed" && release.currentlyEffective) return "start" as const;
  return null;
}

export function releaseRequest(input: ReleaseInput) {
  if (!uuid.safeParse(input.reviewId).success) return { error: "This review identifier is not valid." } as const;
  if (input.targetId !== null && !uuid.safeParse(input.targetId).success) return { error: "Choose a target authorization from this review." } as const;
  if (input.action !== "promote" && input.targetId === null)
    return { error: "A retirement or rollback must name the authorization it applies to." } as const;
  const why = reason.safeParse(input.reason);
  if (!why.success)
    return { error: input.reason.trim() ? "Keep the reason to 2048 characters or fewer." : "Enter a reason. It is recorded with the authorization." } as const;
  const body = { reviewId: input.reviewId, action: input.action, environment: input.environment, targetId: input.targetId, reason: why.data };
  return { path: "/api/control/v1/governance/releases", body, identity: JSON.stringify(body) } as const;
}

/**
 * One Idempotency-Key per attempt: the same input reuses its key until a
 * definitive answer, so a lost response can be retried without a second
 * authorization; changed input starts a new attempt.
 */
export function attemptKey(store: Map<string, string>, identity: string, mint: () => string = () => crypto.randomUUID()) {
  let key = store.get(identity);
  if (!key) {
    key = "release-" + mint();
    store.set(identity, key);
  }
  return key;
}

const authorizationBody = z.object({
  authorization: z.object({
    id: uuid,
    status: z.enum(["authorized", "blocked"]),
    reason: z.string(),
    action: z.string(),
    environment: z.string(),
  }).passthrough(),
  currentlyEffective: z.boolean(),
}).passthrough();

const refusals: Record<string, string> = {
  release_authorizer_required: "Only an organization owner or admin can authorize a release.",
  independent_release_authorizer_required: "The review requester and its assigned reviewers cannot authorize its release.",
  release_executor_required: "Only an organization owner or admin can execute a release.",
  independent_release_executor_required: "The review requester and its assigned reviewers cannot execute its release.",
  review_scope_required: "Your current membership or assignment does not include this review.",
  authenticated_governance_required: "An authenticated session is required. Sign in through the configured service before retrying.",
  idempotency_conflict: "This attempt's key was already used for different release details. A new attempt has been started; submit again to authorize these details.",
  idempotency_key_required: "The request was missing its retry key. Nothing was recorded.",
  invalid_governance_input: "The service rejected the submitted release details. Nothing was recorded.",
  evidence_adapter_unavailable: "The evidence service is unavailable, so nothing was recorded. Retry when it is available.",
  release_authorization_not_found: "That authorization does not exist in this organization.",
  release_not_authorized: "This authorization was recorded as blocked, so it cannot be executed.",
  release_authorization_not_current: "This authorization is no longer current for the review's evidence or monitoring policy. Nothing was dispatched; the blocked attempt is in the history.",
  rollback_target_not_deployed: "The rollback target has no completed deployment. Nothing was dispatched.",
  deployment_adapter_unavailable: "No runtime deployment adapter is configured. Nothing was dispatched.",
};

const gate = (text: string) => {
  const [, status, environment, target] = text.split(":");
  if (!status) return "the release gate refused it";
  const parts = [`review status ${status.replaceAll("_", " ")}`];
  if (environment) parts.push(`environment ${environment}`);
  if (target === "target_invalid") parts.push("the target authorization does not fit this action");
  return parts.join("; ");
};

const unknownAuthorization: ActionOutcome = {
  tone: "unknown",
  message: "The service did not confirm whether this release was authorized. The record has been re-read below. Submitting the same details again reuses this attempt's key, so it cannot create a second authorization.",
};

export function authorizationOutcome(status: number | null, body: unknown): ActionOutcome & { definitive: boolean } {
  if (status === null) return { ...unknownAuthorization, definitive: false };
  const parsed = authorizationBody.safeParse(body);
  if (parsed.success) {
    const { authorization, currentlyEffective } = parsed.data;
    if (status === 202 && authorization.status === "authorized" && currentlyEffective)
      return { tone: "recorded", definitive: true, message: `Authorized, awaiting execution: ${authorization.action} to ${authorization.environment}. Nothing has been deployed.` };
    if (status === 503 && authorization.status === "blocked")
      return { tone: "refused", definitive: true, title: "Release blocked · the blocked request was recorded", message: `The release gate blocked this authorization: ${gate(authorization.reason)}.` };
    if (status === 409 && authorization.status === "authorized" && !currentlyEffective)
      return { tone: "refused", definitive: true, title: "Recorded earlier · no longer current", message: "This attempt was authorized earlier but is no longer current for the review's evidence or target." };
  }
  const code = typeof body === "object" && body && "error" in body && typeof body.error === "string" ? body.error : null;
  if (code === "permission_denied") return { tone: "refused", definitive: true, message: "Your role does not permit release authorization. " + refusals.release_authorizer_required };
  if (code && refusals[code]) return { tone: "refused", definitive: true, message: refusals[code] };
  if (status === 401) return { tone: "refused", definitive: true, message: refusals.authenticated_governance_required };
  if (status === 403) return { tone: "refused", definitive: true, message: "The service refused this authorization for your current membership. Nothing was recorded." };
  if (status === 400) return { tone: "refused", definitive: true, message: refusals.invalid_governance_input };
  return { ...unknownAuthorization, definitive: false };
}

const executionBody = z.object({
  authorization: z.object({ id: uuid }).passthrough(),
  executionState: z.enum(["not_executed", "outcome_unknown", "completed", "failed", "identity_mismatch"]),
  execution: z.object({ id: uuid, kind: z.string(), deploymentRef: z.string().nullable(), detailCode: z.string() }).passthrough().nullable(),
}).passthrough();

const unknownExecution: ActionOutcome = {
  tone: "unknown",
  message: "The service did not confirm the execution outcome. If it was dispatched, continuing asks the deployment adapter again under the same execution identity rather than starting a new deployment.",
};

export function executionOutcome(authorizationId: string, status: number | null, body: unknown): ActionOutcome {
  if (status === null) return unknownExecution;
  const parsed = executionBody.safeParse(body);
  if (parsed.success && parsed.data.authorization.id !== authorizationId)
    return { tone: "unknown", message: "The response named a different authorization, so it is not accepted as this release's outcome. The record has been re-read below." };
  const code = typeof body === "object" && body && "error" in body && typeof body.error === "string" ? body.error : null;
  if (parsed.success) {
    const { executionState, execution } = parsed.data;
    if (executionState === "completed" && execution?.deploymentRef && (status === 200 || status === 201))
      return { tone: "recorded", title: "Execution reported completed", message: `The deployment adapter reported completion (reference ${execution.deploymentRef}). Monitoring confirmation is separate.` };
    if (executionState === "failed" && (status === 200 || status === 201))
      return { tone: "refused", title: "Execution failed · outcome recorded", message: `The deployment adapter reported failure (${execution?.detailCode ?? "no detail"}). The authorization is not deployed.` };
    if (executionState === "identity_mismatch")
      return { tone: "refused", title: "Execution identity mismatch · outcome recorded", message: "The adapter reported a different execution, action, environment, artifact, monitoring policy or target. It is not treated as this release's deployment." };
    if (executionState === "outcome_unknown" && code === "deployment_outcome_unknown")
      return { tone: "unknown", title: "Dispatched · outcome unknown", message: `Execution ${execution?.id ?? ""} was dispatched but its outcome was not reported. Continue execution to ask the adapter again under the same execution identity.`.replace("  ", " ") };
  }
  if (code === "permission_denied") return { tone: "refused", message: "Your role does not permit release execution. " + refusals.release_executor_required };
  if (code && refusals[code]) return { tone: "refused", message: refusals[code] };
  if (status === 401) return { tone: "refused", message: refusals.authenticated_governance_required };
  if (status === 403) return { tone: "refused", message: "The service refused this execution for your current membership. Nothing was dispatched." };
  return unknownExecution;
}
