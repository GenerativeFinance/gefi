import { Digest, digest } from "@gefi/schemas/domain/common";
import {
  DataPolicy,
  Dataset,
  SnapshotBody,
  evaluateUse,
} from "@gefi/schemas/domain/datasets";
import { z } from "zod";
import { PROJECT } from "./fixtures.ts";
import { PROVIDER, PROVIDER_READ_AT, REGISTERED_DATASETS, dayLabel } from "./provider-sharing.ts";

const snapshot = z
  .object({ snapshotDigest: Digest, body: SnapshotBody })
  .strict();
const input = z
  .object({
    dataset: Dataset,
    snapshot,
    snapshotPolicy: DataPolicy,
    suppliedPolicy: DataPolicy.optional(),
    parentSnapshot: snapshot.optional(),
  })
  .strict();

export const rightsFileLimit = 1024 * 1024;

/**
 * Why a bundle could not be previewed. "wrong_scope": the dataset, provider and project in the file do not belong
 * together; "not_usable": the file is not the expected shape or an identity does not reproduce; "supplied_policy"
 * and "parent": a supplied later policy or parent snapshot does not fit the selected snapshot.
 */
export type RightsBundleErrorCode = "wrong_scope" | "not_usable" | "supplied_policy" | "parent";
export class RightsBundleError extends Error {
  readonly code: RightsBundleErrorCode;
  constructor(code: RightsBundleErrorCode, message: string) {
    super(message);
    this.name = "RightsBundleError";
    this.code = code;
  }
}

export async function verifyRightsBundle(raw: unknown) {
  const record = input.parse(raw);
  const {
    dataset,
    snapshot: selected,
    snapshotPolicy,
    suppliedPolicy,
    parentSnapshot,
  } = record;
  const matchesScope = (entry: {
    datasetId: string;
    providerId: string;
    scope: typeof dataset.scope;
  }) =>
    entry.datasetId === dataset.id &&
    entry.providerId === dataset.providerId &&
    entry.scope.tenantId === dataset.scope.tenantId &&
    entry.scope.projectId === dataset.scope.projectId;
  const [schemaDigest, policyDigest, snapshotDigest, suppliedDigest] =
    await Promise.all([
      digest("data-schema", dataset.fields),
      digest("data-policy", snapshotPolicy),
      digest("dataset-snapshot", selected.body),
      suppliedPolicy ? digest("data-policy", suppliedPolicy) : null,
    ]);
  if (!matchesScope(selected.body) || !matchesScope(snapshotPolicy)) {
    throw new RightsBundleError(
      "wrong_scope",
      "The dataset, provider and project of the snapshot or its policy disagree with the dataset.",
    );
  }
  if (
    selected.body.schemaDigest !== schemaDigest ||
    selected.body.policyDigest !== policyDigest ||
    selected.snapshotDigest !== snapshotDigest
  ) {
    throw new RightsBundleError(
      "not_usable",
      "Dataset, snapshot or original policy identities disagree.",
    );
  }
  if (
    suppliedPolicy &&
    (!matchesScope(suppliedPolicy) ||
      suppliedPolicy.version < snapshotPolicy.version ||
      (suppliedPolicy.version === snapshotPolicy.version &&
        suppliedDigest !== policyDigest))
  ) {
    throw new RightsBundleError(
      "supplied_policy",
      "The supplied policy has a different scope, older version or changed identity.",
    );
  }
  if (
    parentSnapshot &&
    (!matchesScope(parentSnapshot.body) ||
      parentSnapshot.body.id !== selected.body.parentSnapshotId ||
      Date.parse(parentSnapshot.body.asOf) >= Date.parse(selected.body.asOf) ||
      parentSnapshot.snapshotDigest !==
        (await digest("dataset-snapshot", parentSnapshot.body)))
  ) {
    throw new RightsBundleError(
      "parent",
      "The supplied parent does not match the corrected snapshot.",
    );
  }
  return {
    ...record,
    policy: suppliedPolicy ?? snapshotPolicy,
    policyDigest: suppliedDigest ?? policyDigest,
  };
}

export type RightsBundle = Awaited<ReturnType<typeof verifyRightsBundle>>;

export const rightsActions = [
  {
    label: "Train and return summary metrics",
    use: "training",
    output: "aggregate_metrics",
  },
  {
    label: "Evaluate and return summary metrics",
    use: "evaluation",
    output: "aggregate_metrics",
  },
  {
    label: "Release synthetic records",
    use: "synthetic_release",
    output: "synthetic_records",
  },
  {
    label: "Export a derived artifact",
    use: "derived_artifact",
    output: "derived_artifact",
  },
  {
    label: "Redistribute a derived artifact",
    use: "marketplace_redistribution",
    output: "derived_artifact",
  },
  {
    label: "Export raw records",
    use: "derived_artifact",
    output: "raw_records",
  },
] as const;

export function rightsPreview(bundle: RightsBundle, now: string) {
  const { snapshot, policy, dataset } = bundle;
  const time = Date.parse(now);
  const inactive = policy.revoked
    ? "Policy revoked"
    : time < Date.parse(policy.validFrom)
      ? "Policy has not started"
      : time >= Date.parse(policy.retentionUntil)
        ? "Retention ended"
        : time >= Date.parse(policy.expiresAt)
          ? "Policy expired"
          : null;
  const actions = rightsActions.map((action) => {
    const decision = evaluateUse(policy, action.use, action.output, now);
    const reason =
      decision.status === "blocked"
        ? (inactive ?? "Use or output is outside the supplied terms")
        : time < Date.parse(snapshot.body.asOf)
          ? "The snapshot was unavailable on this date"
          : snapshot.body.quality.some((check) => check.status !== "passed")
            ? "Data quality requires attention"
            : dataset.storageBoundary === "participant_local" &&
                action.output === "raw_records"
              ? "Raw records stay with the provider"
              : null;
    const permitted = reason === null;
    // The output this row asks for, when the shared evaluation permits it on the date; "None" otherwise.
    const allowed = permitted ? [action.output] : [];
    return {
      ...action,
      reason,
      status: permitted ? ("Permitted" as const) : ("Not permitted" as const),
      /** The "Recorded terms" cell: the answer first, then the existing reason. */
      terms: `${permitted ? "Permitted" : "Not permitted"} · ${reason ?? "Compatible with supplied terms"}${
        reason === "Policy expired" ? ` (terms ended ${dayLabel(policy.expiresAt)})` : ""
      }`,
      outputAllowed: allowed.length ? allowed.map(outputLabel).join(", ") : "None",
      sharingMeaning: sharingMeaning(action, permitted, policy.revoked ? "revoked" : inactive ? "inactive" : "permitted"),
    };
  });
  return { inactive, actions };
}

const OUTPUT_LABELS: Record<string, string> = {
  commitment: "Commitment",
  aggregate_metrics: "Aggregate metrics",
  synthetic_records: "Synthetic records",
  derived_artifact: "Derived artifact",
  raw_records: "Raw records",
};
const OUTPUT_PLURAL: Record<string, string> = { aggregate_metrics: "aggregate metrics", derived_artifact: "derived artifacts", synthetic_records: "synthetic records", raw_records: "raw records", commitment: "commitments" };
export const outputLabel = (output: string) => OUTPUT_LABELS[output] ?? output.replaceAll("_", " ");

type RightsAction = (typeof rightsActions)[number];
/** What one previewed use means for the sharing methods (G03-S07), from the verdict and the use's own answer. */
function sharingMeaning(action: RightsAction, permitted: boolean, verdict: RightsVerdictKey): string {
  if (verdict === "inactive") return "No method may start or continue";
  if (verdict === "revoked") return "No new grant may start";
  if (action.output === "raw_records") return permitted ? "Raw records may be disclosed under these terms" : "No method lists raw records outside the workspace";
  const meaning: Record<string, [string, string]> = {
    evaluation: ["Direct read in the workspace and aggregate outputs are eligible", "Direct read and aggregate outputs are not eligible"],
    derived_artifact: ["Derived outputs may be kept under these terms", "No derived output may be kept"],
    training: ["Model training may use it under these terms", "No method may feed model training"],
    synthetic_release: ["A synthetic copy may be released under these terms", "No synthetic copy may be released"],
    marketplace_redistribution: ["Time-limited export is eligible", "Time-limited export is not eligible"],
  };
  return meaning[action.use][permitted ? 0 : 1];
}

export type RightsVerdictKey = "permitted" | "inactive" | "unavailable" | "revoked";

/** "2027-06-30T00:00:00Z" → "30 Jun 2027" (UTC). */
export const rightsDay = dayLabel;
const dayBefore = (iso: string) => new Date(Date.parse(iso) - 86_400_000).toISOString();
const INTERNAL = new Set(["evaluation", "derived_artifact"]);
const USE_LABELS: Record<string, string> = {
  training: "training", evaluation: "evaluation", synthetic_release: "synthetic release",
  derived_artifact: "derived artifacts", marketplace_redistribution: "redistribution",
};
const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/**
 * The reading of the supplied terms on a date: permitted, not active (not started, ended, or retention over),
 * unavailable (terms active but no listed use permitted, e.g. before the snapshot date or with failing quality) or
 * revoked, with the title, text and key facts a reader sees. The end date is exclusive: terms ending on 30 Jun
 * 2027 permit use through 29 Jun 2027. This is never a current authorization.
 */
export function rightsVerdict(bundle: RightsBundle, now: string) {
  const { policy, snapshotPolicy, dataset, snapshot } = bundle;
  const { inactive, actions } = rightsPreview(bundle, now);
  const day = rightsDay(now);
  const terms = `${snapshotPolicy.id} v${snapshotPolicy.version}`;
  const ends = rightsDay(policy.expiresAt);
  const retention = rightsDay(policy.retentionUntil);
  const uses = policy.permittedUses;
  const summary = uses.length === 0 ? "no use" : uses.every((u) => INTERNAL.has(u)) ? "internal analysis" : list(uses.map((u) => USE_LABELS[u]));
  const rawRecords = dataset.storageBoundary === "participant_local" ? "Stay with the provider" : "Held in tenant storage";
  const base = { rawRecords, currentAuthorization: "Not evaluated" as const, existingArtifactAction: policy.existingArtifactAction };
  if (policy.revoked)
    return {
      ...base,
      key: "revoked" as const,
      title: "A later policy revokes these terms",
      text:
        policy === snapshotPolicy
          ? "The supplied policy is revoked. The preview shows the action the terms require for outputs already produced; it does not carry it out."
          : "A later policy version is supplied that revokes the earlier terms. The preview shows the action the terms require for outputs already produced; it does not carry it out.",
      recordedTerms: policy === snapshotPolicy ? `${terms} · revoked` : `${terms} · revoked by a later version`,
      termsActive: `Not on ${day}`,
      retentionEnds: `${retention} (UTC)`,
      task: "You can still: see which results are affected.",
      sharing: sharingHref(dataset.id, "revoked"),
    };
  if (inactive) {
    const text =
      inactive === "Policy has not started"
        ? `On ${day} the recorded terms have not started; they start on ${rightsDay(policy.validFrom)}. No use is permitted before then.`
        : inactive === "Retention ended"
          ? `On ${day} the retention period of the recorded terms has ended (${retention}). The data must no longer be kept under these terms, and no use is permitted.`
          : `On ${day} the recorded terms have ended (${ends}). The data is still retained until ${retention}, but no new use is permitted.`;
    return {
      ...base,
      key: "inactive" as const,
      title: "The terms are not active on the date you chose",
      text,
      recordedTerms: inactive === "Policy has not started" ? `${terms} · starts ${rightsDay(policy.validFrom)}` : `${terms} · ended ${ends}`,
      termsActive: `Not on ${day}`,
      retentionEnds: `${retention} (UTC)`,
      task: `You can still: pick a date from ${rightsDay(policy.validFrom)} to ${rightsDay(dayBefore(policy.expiresAt))}, or draft new terms as a later version.`,
      sharing: null,
    };
  }
  if (!actions.some((a) => a.status === "Permitted")) {
    const beforeSnapshot = Date.parse(now) < Date.parse(snapshot.body.asOf);
    const quality = snapshot.body.quality.some((check) => check.status !== "passed");
    const text = beforeSnapshot
      ? `On ${day} snapshot ${snapshot.body.id} was not yet available; it is dated ${rightsDay(snapshot.body.asOf)}. The recorded terms are active, but no listed use can run on data that did not exist yet.`
      : quality
        ? `On ${day} the recorded terms are active, but a data quality check on snapshot ${snapshot.body.id} has not passed, so no listed use is permitted.`
        : `On ${day} the recorded terms are active, but none of the listed uses is compatible with them.`;
    return {
      ...base,
      key: "unavailable" as const,
      title: `No listed use is permitted on ${day}`,
      text,
      recordedTerms: `${terms} · ${summary}`,
      termsActive: `${rightsDay(policy.validFrom)} to ${ends} (UTC)`,
      retentionEnds: `${retention} (UTC)`,
      task: beforeSnapshot
        ? `You can still: pick a date from ${rightsDay(snapshot.body.asOf)} to ${rightsDay(dayBefore(policy.expiresAt))}.`
        : "You can still: change the preview date.",
      sharing: null,
    };
  }
  return {
    ...base,
    key: "permitted" as const,
    title: `The recorded terms permit ${summary} on ${day}`,
    text: `${policy.id} v${policy.version} is active on the preview date and allows ${uses.length ? list(uses.map((u) => USE_LABELS[u])) : "no use"} with ${list(policy.permittedOutputs.filter((o) => !(dataset.storageBoundary === "participant_local" && o === "raw_records")).map((o) => OUTPUT_PLURAL[o] ?? outputLabel(o).toLowerCase())) || "no output"}. This is a reading of the supplied terms in your browser. Current provider terms, workspace permissions and release require the owning service.`,
    recordedTerms: `${terms} · ${summary}`,
    termsActive: `${rightsDay(policy.validFrom)} to ${ends} (UTC)`,
    retentionEnds: `${retention} (UTC)`,
    task: sharingHref(dataset.id)
      ? "You can still: change the preview date, and choose among the eligible sharing methods."
      : "You can still: change the preview date.",
    sharing: sharingHref(dataset.id),
  };
}

/** The date the provider records were read: the bundled DS-0131 example is previewed on it by default. */
export const PROVIDER_PREVIEW_DATE = PROVIDER_READ_AT.slice(0, 10);

const unknown = REGISTERED_DATASETS.find((d) => d.policy === null)!;
/** A snapshot with no policy bound (SNP-0029). It is a bundled record, never a parse of a user file. */
export const RIGHTS_UNKNOWN_EXAMPLE = Object.freeze({
  datasetId: unknown.id,
  datasetVersion: unknown.version,
  name: unknown.name,
  snapshotId: unknown.snapshotId,
  providerId: PROVIDER.id,
  projectId: PROJECT.id,
  rawRecords: "Stay with the provider",
  title: `${unknown.snapshotId} ${unknown.name} has no recorded terms`,
  text: "No policy is bound to this snapshot, so the preview has nothing to evaluate. Unknown is not \"permitted\" and not \"refused\": no sharing method is eligible until terms are recorded.",
  task: "You can still: read the snapshot identity; recording terms needs the owning service.",
});

/** Sharing-method page for a registered dataset version, or null for a dataset the provider records do not hold. */
export function sharingHref(datasetId: string, state?: "norights" | "revoked"): string | null {
  const registered = REGISTERED_DATASETS.find((d) => d.id === datasetId);
  if (!registered) return null;
  return `/data/sharing?dataset=${registered.id}@${registered.version}${state ? `&state=${state}` : ""}`;
}

/** What a reader sees for a file that cannot be previewed, by why it failed. */
export function rightsErrorCopy(code: RightsBundleErrorCode, projectId: string | null, message: string) {
  if (code === "wrong_scope")
    return {
      title: "The file describes a dataset for another provider or project",
      text: `The dataset, provider and project in the file do not belong together${projectId ? ` for ${projectId}` : ""}, so no use is previewed.`,
      task: "You can still: choose a different file, or load the bundled example; nothing from this one is kept.",
    };
  if (code === "not_usable")
    return {
      title: "The file could not be checked",
      text: "The file is not a JSON object with dataset, snapshot and snapshotPolicy, or its policy or snapshot identity does not reproduce. Nothing is previewed from it.",
      task: "You can still: fix the file, or load the bundled example.",
    };
  return { title: "The supplied files do not fit together", text: `${message} Nothing is previewed from them.`, task: "You can still: choose different files, or load the bundled example." };
}
