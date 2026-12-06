/** Presentation-only story for the original DEP-009 paper fixture. No control-API mutation. */
export const RELEASE = {
  deployment: "DEP-009", model: "MDL-0012", version: "0.5", project: "PRJ-011", environment: "Paper",
  artifactDigest: null, financialRunId: null, outputReceiptId: null,
  evaluation: "EVAL-0440 (illustrative reference; digest binding unavailable)",
  review: "REV-0058 approved with conditions (fixture, not an owner-service approval)",
  intendedUse: "Research and paper credit-scoring illustration; no lending decision or financial execution",
  policy: "C-12 / schema v5 (design reference); DS-0115 excluded in the original story",
  consumers: ["PRJ-011 credit-limit simulation", "PRJ-011 loan-pricing notebook"],
  rollbackTargets: [
    { version: "0.4", reason: "Rejected in the original review story for leakage; not eligible" },
    { version: "0.3", reason: "Input schema incompatible; no digest-bound compatible evidence" },
  ],
} as const;

export const DEPLOYMENT_STATES = {
  degraded: { label: "Degraded freshness", stage: "Deployed (fixture)", event: "INC-0012: DS-0108 features are 52 hours old", next: "Data custodian restores freshness; operator reviews pausing new paper scores" },
  deployed: { label: "Paper release available", stage: "Deployed (fixture)", event: "Original story: paper rollout completed", next: "Inspect the release constraints and monitoring scope before use" },
  not_configured: { label: "Not configured", stage: "No runtime", event: "No runtime or consumer binding selected", next: "Operator supplies an accepted runtime configuration; no endpoint is available" },
  planned: { label: "Planned runtime", stage: "Unavailable", event: "GPU batch runtime is a planned capability", next: "Use supported research tooling; do not treat planning as a deployment" },
  denied: { label: "Permission denied example", stage: "Current operation unauthorized (illustration)", event: "No authorization response was requested by this page", next: "Request the correct scoped role through the owner service; a UI role label grants nothing" },
  missing_gate: { label: "Missing release gate", stage: "Draft", event: "No digest-bound release approval in this independent story", next: "Model owner obtains current version-bound review and evidence; a fixture approval cannot be reused" },
  expired: { label: "Expired data licence example", stage: "Blocked", event: "Hypothetical LIC-D-0108 expiry; not a current rights observation", next: "Custodian supplies current-use rights for the exact version before scoring resumes" },
  queued: { label: "Queued rollout", stage: "Queued (fixture)", event: "No consumer acknowledged rollout", next: "Runtime operator must acknowledge artifact and configuration; no result is yet available" },
  partial: { label: "Partial rollout", stage: "Partially deployed (fixture)", event: "1 of 2 story consumers acknowledged; the other is unavailable", next: "Investigate the unacknowledged consumer; 1/2 rollout is not financial-result acceptance" },
  stale: { label: "Stale telemetry", stage: "Current status unknown", event: "Last-known story snapshot; current freshness and service status unknown", next: "Operator refreshes telemetry before taking a service action; cached metrics are withheld" },
  unavailable: { label: "Service unavailable example", stage: "Current status unavailable", event: "Hypothetical transport failure; no live outage observed", next: "Runtime operator restores connectivity and rechecks identity/permissions" },
  failed_check: { label: "Failed release check", stage: "Validation failed (illustration)", event: "Input schema check rejected; no supported training proof result exists", next: "Model owner corrects the schema; a standalone numeric proof cannot validate this classifier" },
  rollback_failed: { label: "Rollback failure example", stage: "Recovery unresolved", event: "Target v0.3 is incompatible in the story; no rollback sent", next: "Keep current admission blocked and obtain a compatible, reviewed target" },
  paused: { label: "Paused example", stage: "Paused (simulation)", event: "New paper-score admission paused in this local story", next: "Review current data rights/freshness and service acknowledgement before any real resume" },
  retired: { label: "Retired example", stage: "Retired (simulation)", event: "Removed from future use in this local story", next: "History is read-only; a future release would require its own immutable review" },
} as const;
export type DeploymentState = keyof typeof DEPLOYMENT_STATES;
export type Operation = "pause" | "rollback" | "retire";
export type OperationReview = Readonly<{ deployment: "DEP-009"; project: "PRJ-011"; model: "MDL-0012"; version: "0.5"; state: DeploymentState; operation: Operation; reason: string }>;

export function reviewOperation(state: DeploymentState, operation: Operation, reason: string): { ok: true; review: OperationReview } | { ok: false; message: string } {
  if (!Object.hasOwn(DEPLOYMENT_STATES, state)) return { ok: false, message: "Select a known deployment story." };
  if (!["pause", "retire", "rollback"].includes(operation)) return { ok: false, message: "Choose a supported operation preview." };
  if (operation === "rollback") return { ok: false, message: "Rollback blocked: no eligible immutable target with compatible evidence. v0.4 was rejected; v0.3 is schema-incompatible. No current artifact was replaced." };
  if (!(["degraded", "deployed", "paused"] as DeploymentState[]).includes(state) || (state === "paused" && operation === "pause"))
    return { ok: false, message: "This story cannot acknowledge that operation. Resolve its stated next step first; retired history cannot be edited." };
  if (reason.trim().length < 12 || reason.trim().length > 500) return { ok: false, message: "Enter a reason between 12 and 500 characters for this local impact review. Do not include private data." };
  return { ok: true, review: { deployment: "DEP-009", project: "PRJ-011", model: "MDL-0012", version: "0.5", state, operation, reason: reason.trim() } };
}

export function simulatedOperation(review: OperationReview, currentState: DeploymentState, sequence: number) {
  const validated = reviewOperation(currentState, review.operation, review.reason);
  if (!validated.ok || JSON.stringify(validated.review) !== JSON.stringify(review) || !Number.isSafeInteger(sequence) || sequence < 1 || sequence > 50) return null;
  return { id: `SIM-DEP-009-${sequence}`, review: { ...review }, result: review.operation === "pause" ? "paused" as const : "retired" as const,
    authorization: "not_checked" as const, serviceAcknowledgement: "not_sent" as const, scope: "local_simulation_only" as const };
}

/** Exact fixture arithmetic, separate from real telemetry and unavailable source statistics. */
export function storyMetrics(state: DeploymentState) {
  if (!["degraded", "deployed"].includes(state)) return null;
  return { requests: 3412, errors: 7, errorPercent: `${(7 / 3412 * 100).toFixed(2)}%`,
    freshnessHours: state === "degraded" ? 52 : null, freshnessLimitHours: 24,
    breachHours: state === "degraded" ? 52 - 24 : null,
    latencyP50Ms: 38, latencyP95Ms: 112, latencyLimitP95Ms: 250,
    availability: null, drift: null, delayedLabelQuality: null };
}
