import { canonical } from "@gefi/schemas/domain/common";
import { approvalsNotCounted, type ReviewRecord } from "./governance-review";

/**
 * Reviewer-facing reading of one review record across a drift withdrawal and a restart (#83).
 * Everything here is derived from a single service response: nothing is stored, and the recorded
 * decisions, releases and events are presented as they were returned, never rewritten.
 */
export type ScopeChange = { kind: string; label: string };

const evidenceText = (evidence: { status: string; artifactDigest: string | null }) =>
  `${evidence.status.replaceAll("_", " ")}${evidence.artifactDigest ? "" : " · no digest"}`;

/** The submitted-versus-current differences this response can itemize, in a fixed order. */
export function scopeChanges(record: ReviewRecord): ScopeChange[] | null {
  const submitted = record.review.scope.observation;
  const current = record.observation;
  if (!current) return null;
  const changes: ScopeChange[] = [];
  if (current.policyDigest !== submitted.policyDigest)
    changes.push({ kind: "policy", label: "Policy changed. The submitted scope does not cover the current policy." });
  if (canonical([...current.datasetDigests].sort()) !== canonical([...submitted.datasetDigests].sort()))
    changes.push({ kind: "dataset", label: `Dataset evidence changed: ${submitted.datasetDigests.length} submitted digest(s), ${current.datasetDigests.length} current, not the same set.` });
  if (current.manifestDigest !== submitted.manifestDigest)
    changes.push({ kind: "manifest", label: current.manifestDigest ? "Manifest changed since submission." : "The manifest is missing now." });
  for (const kind of ["evaluation", "proof"] as const) {
    const before = submitted[kind], now = current[kind];
    if (before.status !== now.status || before.artifactDigest !== now.artifactDigest)
      changes.push({ kind, label: `${kind === "proof" ? "Proof" : "Evaluation"} evidence changed: submitted ${evidenceText(before)}, now ${evidenceText(now)}${before.status === now.status ? " with a different artifact" : ""}.` });
  }
  if ((current.evidenceIdentity ?? null) !== (submitted.evidenceIdentity ?? null) &&
      !changes.some(change => change.kind === "evaluation" || change.kind === "proof"))
    changes.push({ kind: "evidence", label: "The evidence identity changed since submission." });
  if (current.monitoringPolicyDigest !== submitted.monitoringPolicyDigest)
    changes.push({ kind: "monitoring", label: "Monitoring policy changed since submission." });
  if (canonical([...current.allowedEnvironments].sort()) !== canonical([...submitted.allowedEnvironments].sort()))
    changes.push({ kind: "environments", label: `Allowed environments changed: submitted ${submitted.allowedEnvironments.join(", ") || "none"}, now ${current.allowedEnvironments.join(", ") || "none"}.` });
  if (current.supported !== submitted.supported)
    changes.push({ kind: "adapter", label: current.supported ? "The evidence adapter can now confirm permission." : "The evidence adapter cannot confirm required evidence or permission now." });
  if (!changes.length && record.effectiveStatus === "stale")
    changes.push({ kind: "revision", label: "The model or artifact revision changed. This response does not itemize the current model version; the evidence above matches the submission." });
  return changes;
}

/** Releases that were authorized and executed under this review but are no longer effective. */
export function withdrawnReleases(record: ReviewRecord) {
  return record.releases.filter(release => release.status === "authorized" && !release.currentlyEffective &&
    release.executionState === "completed" && record.effectiveStatus !== "approved");
}

export type EffectiveDecision = { state: "effective" | "withdrawn" | "none" | "rejected"; heading: string; detail: string };

/** One sentence a reviewer can rely on: which decision, if any, governs use of this record now. */
export function effectiveDecision(record: ReviewRecord): EffectiveDecision {
  const approvals = record.decisions.filter(decision => decision.decision === "approve");
  const withdrawn = withdrawnReleases(record);
  const releases = (rows: typeof withdrawn) => rows.map(release => `${release.action} to ${release.environment}`).join(", ");
  switch (record.effectiveStatus) {
    case "approved": {
      const current = record.releases.filter(release => release.currentlyEffective);
      return { state: "effective", heading: "Approval is effective for the submitted scope",
        detail: current.length ? `Currently effective release: ${releases(current)}. Execution is a separate recorded fact below.`
          : "No release authorization is currently effective. Approval alone does not release or execute anything." };
    }
    case "stale":
    case "blocked": {
      const cause = record.effectiveStatus === "stale" ? "The scope changed" : "Required evidence or permission became unavailable or failed";
      if (withdrawn.length) return { state: "withdrawn", heading: "Withdrawn · no decision is currently effective",
        detail: [`${cause} after ${releases(withdrawn)} was authorized and executed.`,
          "That execution stays recorded, but it is not a current release permission.",
          approvals.length ? "The recorded approval applies to the submitted revision only." : "",
          record.effectiveStatus === "stale" ? "A new review of the current scope is required." : "Restore the evidence, then submit a new scoped review."].filter(Boolean).join(" ") };
      if (record.effectiveStatus === "blocked")
        return { state: "none", heading: "No decision can take effect", detail: "Required evidence or permission is unavailable or failed. Recorded decisions stay historical." };
      return { state: "none", heading: "No decision is currently effective",
        detail: `The scope changed after submission. ${approvals.length ? "The recorded approval applies to the submitted revision only and cannot be renewed on this review." : "No approval was recorded before the change."} A new review of the current scope is required.` };
    }
    case "rejected":
      return { state: "rejected", heading: "Rejected", detail: "A recorded rejection governs this review. A new request is needed after the reasons are addressed." };
    default:
      if (approvalsNotCounted(record)) return { state: "none", heading: "Every assigned reviewer approved, but the service does not count all of them now",
        detail: "No approval is in effect. The response does not say which reviewer is not counted, or why. The recorded approvals stay in the history. If that reviewer counts again, so does the recorded approval." };
      return { state: "none", heading: "No decision yet", detail: "No approval is in effect until every assigned reviewer records one and no blocking finding is open." };
  }
}

const eventLabels: Record<string, string> = {
  "review.requested": "Review requested",
  "decision.recorded": "Decision recorded",
  "decision.blocked": "Decision refused by the review service",
  "finding.opened": "Finding opened",
  "finding.remediated": "Remediation recorded",
  "finding.resolved": "Finding resolved",
  "release.dispatched": "Release dispatched",
  "release.execution_blocked": "Execution refused",
  "release.completed": "Execution outcome · completed",
  "release.failed": "Execution outcome · failed",
  "release.identity_mismatch": "Execution outcome · identity mismatch",
};

export type HistoryEntry = { id: string; at: string; source: "event" | "release"; label: string; detail: string; actorId: string };

/**
 * Review events in recorded order, with each release event named by its authorization. The list
 * shows what the response returned; it never removes events or reorders two with the same time.
 */
export function reviewHistory(record: ReviewRecord): HistoryEntry[] {
  const decisions = new Map(record.decisions.map(decision => [decision.id, decision.decision]));
  const releases = new Map(record.releases.map(release => [release.id, release]));
  const logged = new Set<string>();
  const entries: HistoryEntry[] = record.events.map(event => {
    const authorizationId = typeof event.payload.authorizationId === "string" ? event.payload.authorizationId : null;
    const release = authorizationId ? releases.get(authorizationId) : undefined;
    let label = eventLabels[event.kind] ?? event.kind;
    if (event.kind === "decision.recorded") label = decisions.get(event.id) === "reject" ? "Rejection recorded" : "Approval recorded";
    if (event.kind === "release.authorized" || event.kind === "release.blocked") {
      if (authorizationId) logged.add(authorizationId);
      label = `${event.kind === "release.blocked" ? "Release request blocked" : "Release authorized"}${release ? ` · ${release.action} to ${release.environment}` : ""}`;
    }
    return {
      id: event.id, at: event.createdAt, source: "event" as const, actorId: event.actorId, label,
      detail: event.kind === "decision.blocked" && typeof event.payload.cause === "string"
        ? `${event.reason} · refused because the review was ${event.payload.cause.replaceAll("_", " ")}; nothing was approved.` : event.reason,
    };
  });
  // A release without its own logged event is still shown from the authorization record.
  for (const release of record.releases) {
    if (logged.has(release.id)) continue;
    entries.push({
      id: release.id, at: release.createdAt, source: "release", actorId: release.authorizedBy,
      label: `${release.status === "blocked" ? "Release request blocked" : "Release authorized"} · ${release.action} to ${release.environment}`,
      detail: release.reason,
    });
  }
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => Date.parse(a.entry.at) - Date.parse(b.entry.at) || a.index - b.index)
    .map(({ entry }) => entry);
}
