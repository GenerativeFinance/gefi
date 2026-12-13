/**
 * Dataset version selection for a new analysis (#100), over the shared dataset contracts.
 *
 * Two different permission questions are kept apart:
 *  - the RECORDED policy: the DataPolicy whose digest is bound into a snapshot when the snapshot was created,
 *    evaluated here with the shared `evaluateUse` at a stated date;
 *  - CURRENT authorization for this project and intended use: a server decision (the API's `admitUse`, which
 *    reads the current policy version, the caller's project grant and the server clock). The owner API
 *    exposes this decision for an authorized snapshot. This synthetic catalogue does not call it.
 */
import { evaluateUse, type DataPolicy, type Dataset, type SnapshotBody } from "@gefi/schemas/domain/datasets";
import catalogue from "./dataset-versions-example.json" with { type: "json" };
import { DATASETS, type DatasetVersion } from "./data-workspace";

export type Output = DataPolicy["permittedOutputs"][number];
export type CatalogueVersion = {
  key: string;
  dataset: Dataset;
  recordedPolicy: DataPolicy;
  recordedPolicyDigest: string;
  snapshot: { snapshotDigest: string; body: SnapshotBody };
  supersededBy?: string;
  predecessor?: { key: string; snapshotId: string; correctionReason: string };
  /** A later version of the recorded policy with `revoked: true`, as this synthetic catalogue recorded it. */
  revocation?: { policy: DataPolicy; policyDigest: string; recordedAt: string; reason: string };
};
export type CompletedResult = {
  id: string;
  label: string;
  completedAt: string;
  projectId: string;
  use: "evaluation";
  output: Output;
  binding: { datasetId: string; snapshotId: string; snapshotDigest: string; schemaDigest: string; policyDigest: string };
};

export const VERSIONS = catalogue.versions as unknown as readonly CatalogueVersion[];
export const RESULTS = catalogue.results as unknown as readonly CompletedResult[];
export const CURRENT_PROJECT = catalogue.currentProject;
export const PROJECT_LABEL = "SME Credit Pilot";
export const TASK = catalogue.task as {
  id: string; label: string; model: string; requiredFields: string[]; intendedUse: "evaluation"; intendedOutput: Output;
};
export const DEFAULT_KEY = "DS-0102@3";

export const OUTPUT_LABEL: Record<Output, string> = {
  commitment: "commitments",
  aggregate_metrics: "summary metrics (aggregate)",
  synthetic_records: "synthetic records",
  derived_artifact: "derived artifacts",
  raw_records: "raw records",
};

export const versionByKey = (key: string | undefined) => VERSIONS.find((v) => v.key === key);
export const versionNumber = (v: CatalogueVersion) => Number(v.key.split("@")[1]);
export const versionLabel = (key: string) => key.replace("@", " v");
export const versionsOf = (datasetId: string) =>
  VERSIONS.filter((v) => v.dataset.id === datasetId).sort((a, b) => versionNumber(a) - versionNumber(b));
export const readable = (v: CatalogueVersion) =>
  v.dataset.scope.tenantId === CURRENT_PROJECT.tenantId && v.dataset.scope.projectId === CURRENT_PROJECT.projectId;
export const missingFields = (v: CatalogueVersion) =>
  TASK.requiredFields.filter((name) => !v.dataset.fields.some((f) => f.name === name));
export const latestReadable = (datasetId: string) => versionsOf(datasetId).filter(readable).at(-1);

export function comparisonFor(selected: CatalogueVersion, requested?: string) {
  if (!readable(selected)) return undefined;
  const candidates = versionsOf(selected.dataset.id).filter((version) => version.key !== selected.key && readable(version));
  return requested ? candidates.find((version) => version.key === requested) : candidates.at(-1);
}

/** The recorded policy evaluated with the shared rule at `at` (an ISO timestamp). */
export function recordedDecision(v: CatalogueVersion, at: string) {
  const p = v.recordedPolicy;
  const decision = evaluateUse(p, TASK.intendedUse, TASK.intendedOutput, at);
  const t = Date.parse(at);
  const reason =
    decision.status === "permitted"
      ? null
      : p.revoked
        ? "the recorded policy was revoked"
        : t < Date.parse(p.validFrom)
          ? `the recorded policy starts ${p.validFrom.slice(0, 10)}`
          : t >= Date.parse(p.retentionUntil)
            ? `retention ended ${p.retentionUntil.slice(0, 10)}`
            : t >= Date.parse(p.expiresAt)
              ? `the recorded policy expired ${p.expiresAt.slice(0, 10)}`
              : "the intended use or output is outside the recorded terms";
  return { ...decision, reason, at };
}

/** Outputs the recorded terms allow for the intended use; raw records never leave a participant-local source. */
/** The later revocation of `v`'s recorded policy, when this catalogue recorded one on or before `at`. */
export function revocationAt(v: CatalogueVersion, at: string) {
  const r = v.revocation;
  return r && r.policy.revoked && Date.parse(r.recordedAt) <= Date.parse(at) ? r : null;
}

export function permittedOutputs(v: CatalogueVersion) {
  if (!v.recordedPolicy.permittedUses.includes(TASK.intendedUse)) return [];
  return v.recordedPolicy.permittedOutputs.filter(
    (o) => !(o === "raw_records" && v.dataset.storageBoundary === "participant_local"),
  );
}

/** What current authorization would need; nothing here is fetched or assumed. */
export function currentAuthorization(v: CatalogueVersion) {
  return {
    status: "unavailable" as const,
    request: { project: PROJECT_LABEL, snapshotId: v.snapshot.body.id, use: TASK.intendedUse, output: TASK.intendedOutput },
    missing: [
      "A connected project session. The owner API can check an exact snapshot and intended output; this demo does not call it.",
      `Your signed-in project grant: datasets:read for ${PROJECT_LABEL}.`,
      readable(v)
        ? `The current policy for ${v.dataset.id}. This demo shows only the policy recorded at snapshot creation.`
        : "The selected snapshot is outside this demo project's readable scope.",
      "A server evaluation time. A browser clock does not authorize use.",
    ],
  };
}

export type NextAction = { href: string; label: string; kind: "proceed" | "redirect" | "review" };

/** Whether a NEW calculation may take this exact version as input, judged from what this page can know. */
export function inputStatus(v: CatalogueVersion, today: string) {
  const blockers: string[] = [];
  if (!readable(v))
    blockers.push(`Not accessible to ${PROJECT_LABEL}: the snapshot belongs to another project.`);
  else {
    if (v.supersededBy)
      blockers.push(
        `Superseded by ${versionLabel(latestReadable(v.dataset.id)?.key ?? v.supersededBy)}; kept only to reproduce earlier results.`,
      );
    const missing = missingFields(v);
    if (missing.length) blockers.push(`Schema mismatch: ${TASK.model} needs ${missing.join(", ")}, which this version does not have.`);
    const recorded = recordedDecision(v, today);
    if (recorded.status === "blocked") blockers.push(`Recorded permission no longer covers it: ${recorded.reason}.`);
    const revoked = revocationAt(v, today);
    if (revoked)
      blockers.push(
        `Revoked: ${revoked.policy.id} v${revoked.policy.version} revokes the terms this snapshot was created under (recorded ${revoked.recordedAt.slice(0, 10)}). ${revoked.reason}.`,
      );
  }
  return {
    recordedAllows: blockers.length === 0,
    blockers,
    current: "not evaluated" as const,
    verdict: blockers.length
      ? "No. A new calculation cannot use this version."
      : "Not decided. The recorded terms allow it, but current authorization for this project has not been evaluated.",
  };
}

export function nextAction(v: CatalogueVersion, today: string): NextAction {
  const q = (key: string) => encodeURIComponent(key);
  const latest = latestReadable(v.dataset.id);
  if (!readable(v) || v.supersededBy) {
    if (latest && latest.key !== v.key)
      return { href: `/data?dataset=${q(latest.key)}&compare=${q(v.key)}`, label: `Open the current version, ${versionLabel(latest.key)}`, kind: "redirect" };
  }
  const status = inputStatus(v, today);
  if (status.blockers.length)
    return { href: `/data?dataset=${q(v.key)}#results-${v.dataset.id}`, label: `Review results that used ${v.dataset.id}`, kind: "review" };
  return {
    href: `/federations?dataset=${q(v.key)}`,
    label: `Check ${TASK.model} readiness with ${versionLabel(v.key)}`,
    kind: "proceed",
  };
}

export function compareVersions(a: CatalogueVersion, b: CatalogueVersion) {
  const names = (v: CatalogueVersion) => v.dataset.fields.map((f) => `${f.name} (${f.unit})`);
  return {
    added: names(a).filter((n) => !names(b).includes(n)),
    removed: names(b).filter((n) => !names(a).includes(n)),
    asOf: [a.snapshot.body.asOf, b.snapshot.body.asOf] as const,
    samePolicy: a.recordedPolicyDigest === b.recordedPolicyDigest,
    correction:
      a.snapshot.body.parentSnapshotId === b.snapshot.body.id
        ? a.snapshot.body.correctionReason
        : a.predecessor?.snapshotId === b.snapshot.body.id
          ? a.predecessor.correctionReason
          : null,
    comparable: a.snapshot.body.schemaDigest === b.snapshot.body.schemaDigest,
  };
}

/** What an old result consumed, and whether a new calculation may use that input today. */
export function resultLineage(r: CompletedResult, today: string) {
  const consumed = VERSIONS.find((v) => v.snapshot.body.id === r.binding.snapshotId);
  const canRead = consumed ? readable(consumed) : false;
  return {
    result: r,
    consumedKey: consumed?.key ?? null,
    canRead,
    bindingMatches: consumed ? consumed.snapshot.snapshotDigest === r.binding.snapshotDigest : false,
    atCompletion: consumed && canRead ? recordedDecision(consumed, r.completedAt) : null,
    today: consumed ? inputStatus(consumed, today) : null,
    existingArtifactAction:
      consumed && canRead && revocationAt(consumed, today)
        ? revocationAt(consumed, today)!.policy.existingArtifactAction
        : consumed && canRead && recordedDecision(consumed, today).status === "blocked"
          ? consumed.recordedPolicy.existingArtifactAction
          : null,
    /** The later revoking policy that sets the action, when there is one; otherwise the recorded terms set it. */
    revokedBy: consumed && canRead ? revocationAt(consumed, today) : null,
    /** True when the result completed before the revocation was recorded: it used the version while it was permitted. */
    revokedAfterCompletion: !!(consumed && canRead && revocationAt(consumed, today) && !revocationAt(consumed, r.completedAt)),
  };
}
export const resultsFor = (datasetId: string) => RESULTS.filter((r) => r.binding.datasetId === datasetId);

/** Legacy metadata rows so the federation and evidence views can follow any readable catalogue version. */
export function catalogueMetadata(): DatasetVersion[] {
  return VERSIONS.filter(readable).map((v) => {
    const existing = DATASETS.find((d) => `${d.id}@${d.version}` === v.key);
    if (existing) return existing;
    const records = v.snapshot.body.records;
    return Object.freeze({
      id: v.dataset.id,
      version: versionNumber(v),
      name: v.dataset.name,
      owner: `${v.dataset.providerId} (synthetic)`,
      currency: v.dataset.fields.some((f) => f.unit.startsWith("EUR")) ? "EUR" : "USD",
      columns: Object.freeze(v.dataset.fields.map((f) => f.name)),
      eventTime: records.map((r) => r.eventTime).sort().at(-1)!,
      availableTime: v.snapshot.body.asOf,
      connection: "fixture_ready",
      purpose: v.recordedPolicy.permittedUses.includes("training") ? "credit_research_training" : "research_only",
      rights: "fixture_permission",
      source: "demo_fixture",
      location: "Participant-local (design intent)",
      license: `${v.recordedPolicy.id} v${v.recordedPolicy.version} · synthetic, compute-only`,
      ...(v.supersededBy ? { supersededBy: latestReadable(v.dataset.id)?.key ?? v.supersededBy } : {}),
    } satisfies DatasetVersion);
  });
}

/** Everything a metadata draft does and does not do, and the contract steps before it could be used. */
export function draftReadiness(draft: DatasetVersion) {
  const proposal = draft.proposal;
  return {
    retained: [
      ["Dataset name", draft.name],
      ["Metadata owner", draft.owner],
      ["Typed schema", proposal?.fields.map(({ name, type, unit }) => `${name}:${type}:${unit}`).join(", ") ?? "Unavailable"],
      ["Currency", draft.currency],
      ["Event time (UTC)", draft.eventTime],
      ["Availability time (UTC)", draft.availableTime],
      ["Location description", draft.location],
      ["Rights / license reference", draft.license],
    ] as const,
    proposalDetails: [
      ["Artifact origin reference", proposal?.artifactOrigin ?? "Unavailable"],
      ["Proposed storage boundary", proposal?.storageBoundary.replaceAll("_", " ") ?? "Unavailable"],
      ["Proposed publication time (UTC)", proposal?.publicationTime ?? "Unavailable"],
      ["Requested purpose", proposal?.requestedPurpose.replaceAll("_", " ") ?? "Unavailable"],
      ["Sensitive fields (local marking only)", proposal ? (proposal.sensitiveFields?.length
        ? proposal.sensitiveFields.map(({ name, category }) => `${name} · ${category.replaceAll("_", " ")}`).join(", ")
        : "None marked") : "Unavailable"],
    ] as const,
    readsRawRecords: false,
    sessionLocal: [
      `Identifier ${draft.id} and version 1 are generated in this browser tab.`,
      "The draft lives in tab memory only. Refreshing or closing the tab discards it.",
      "Status: pending local review. This proposal is unsubmitted and unpublished.",
    ],
    missingForContract: [
      "A provider identity from a verified provider enrollment",
      "An authorized project scope and verified source artifact",
    ],
    steps: [
      { step: "Provider enrollment grants you permission to register for this provider", contract: "Service rule only (approveProvider); no HTTP route" },
      { step: "Register the dataset with typed fields", contract: "Repository register(); no HTTP route" },
      { step: "Record a versioned rights policy", contract: "Repository policy(); no HTTP route" },
      { step: "Create a snapshot bound to the schema and policy digests", contract: "Repository snapshot(); no HTTP route" },
      { step: "Obtain current authorization for this project and use", contract: "Owner API dataset detail with snapshot, use and output; this draft is not connected" },
    ],
  };
}
