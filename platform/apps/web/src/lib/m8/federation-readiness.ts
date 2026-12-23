// #102: why fixture run FR-118 cannot start, who can fix each reason, and what the policy lets participants share.
// Built on the shared dataset preflight (lib/m8/data-workspace.ts). Every value is demo fixture metadata: nothing here
// observes a live participant, grant, aggregation, proof or service.
import { DATASETS, datasetKey, datasetPreflight, type DatasetVersion } from "./data-workspace";

export const POLICY = {
  id: "AGR-FED-03 v2",
  /** Fixture policy date. It is not a signed agreement. */
  date: "2026-11-20",
  run: "FR-118",
  model: "MDL-0012 v0.5",
  configuration: "C-12",
  purpose: "credit_research_training",
  quorum: 3,
  roster: [
    { key: "DS-0102@3", owner: "Harbor Credit Union (demo)" },
    { key: "DS-0108@5", owner: "Fjord Savings Bank (demo)" },
    { key: "DS-0111@2", owner: "Lakeside Co-op (demo)" },
    { key: "DS-0115@1", owner: "Meridian Lending (demo)" },
  ],
  participantLocal: [
    "Raw repayment-ledger rows",
    "loan_status_12m outcome labels",
    "Borrower identifiers and account numbers",
  ],
  shared: [
    "One model update per round for MDL-0012 v0.5 / C-12",
    "The count of local training examples used for that update",
  ],
  coordinatorNeverReceives: ["Any raw row, label or identifier", "Per-borrower predictions or gradients"],
} as const;

export type Condition = "ready" | "superseded" | "incompatible" | "authorization" | "connectivity" | "metadata_unavailable";

export interface ParticipantReadiness {
  key: string;
  owner: string;
  dataset: DatasetVersion | null;
  condition: Condition;
  failing: string[];
  recovery: string;
  /** Who can act on the first failing condition. */
  nextOwner: string;
}

// A superseded version comes first: until the run binds the current version, the old version's own consent or schema
// cannot make it eligible.
const CONDITION_ORDER = ["superseded", "authorization", "incompatible", "connectivity"] as const;

function conditionOf(reason: string): Condition {
  if (/^Stale version: superseded by /.test(reason)) return "superseded";
  if (/purpose|consent|rights/i.test(reason)) return "authorization";
  if (/currency|schema/i.test(reason)) return "incompatible";
  return "connectivity";
}

const RECOVERY: Record<Exclude<Condition, "ready" | "superseded" | "metadata_unavailable">, { recovery: string; nextOwner: (owner: string) => string }> = {
  authorization: {
    recovery: "Custodian approves the credit-research training purpose and records consent for this exact dataset version.",
    nextOwner: (owner) => `${owner} custodian`,
  },
  incompatible: {
    recovery: "Custodian publishes a new dataset version in USD with loan_status_12m; the run then binds that new version.",
    nextOwner: (owner) => `${owner} custodian`,
  },
  connectivity: {
    recovery: "Participant restores its connector; the federation operator then rechecks readiness. A fixture toggle cannot do this.",
    nextOwner: (owner) => `${owner} operator, then the federation operator`,
  },
};

/** #102: the version a superseded roster entry is rebound to. Follows `supersededBy` through the catalogue so a version
 * superseded twice names the latest, not an intermediate that is itself stale. Stops at a key the catalogue does not
 * hold (it is named as given) and at a cycle (the last key before the repeat). */
export function currentVersionKey(dataset: DatasetVersion, catalogue: readonly DatasetVersion[] = DATASETS) {
  const seen = new Set([datasetKey(dataset)]);
  let key = dataset.supersededBy!;
  for (;;) {
    const next = catalogue.find((d) => datasetKey(d) === key)?.supersededBy;
    if (!next || seen.has(key) || seen.has(next)) return key;
    seen.add(key); key = next;
  }
}

export function participantReadiness(dataset: DatasetVersion, dropped: boolean, catalogue: readonly DatasetVersion[] = DATASETS): ParticipantReadiness {
  const failing = [...datasetPreflight(dataset).reasons];
  if (dropped) failing.unshift("Dropped out of the preview: no connector answered.");
  const conditions = failing.map(conditionOf);
  const condition = CONDITION_ORDER.find((c) => conditions.includes(c)) ?? "ready";
  // #1110: a superseded version is replaced by binding its successor, not by any connector or consent action.
  const step = condition === "ready" ? null : condition === "superseded" ? {
    recovery: `The federation operator binds the current version, ${currentVersionKey(dataset, catalogue).replace("@", " v")}; this version is kept only to reproduce earlier results. A fixture toggle cannot rebind the run.`,
    nextOwner: () => "Federation operator (rebind the run to the current version)",
  } : RECOVERY[condition];
  return {
    key: datasetKey(dataset),
    owner: dataset.owner,
    dataset,
    condition,
    failing,
    recovery: step?.recovery ?? "No action: fixture metadata passes. Live readiness is still unobserved.",
    nextOwner: step?.nextOwner(dataset.owner.replace(/ \(demo\)$/, "")) ?? "None",
  };
}

export type BlockerKind = "insufficient_quorum" | "unavailable_metadata" | "missing_authorization" | "incompatible_metadata" | "unsupported_verification" | "service_not_integrated";

export interface Blocker {
  kind: BlockerKind;
  title: string;
  detail: string;
  nextOwner: string;
}

export interface FederationState {
  participants: ParticipantReadiness[];
  eligible: number;
  blockers: Blocker[];
}

/** Distinct reasons the run cannot start, most actionable first. The start service is unintegrated, which is not an outage. */
export function federationState({
  dropped = [] as readonly string[],
  proofRequired = false,
  catalogue = DATASETS,
}: { dropped?: readonly string[]; proofRequired?: boolean; catalogue?: readonly DatasetVersion[] } = {}): FederationState {
  const participants = POLICY.roster.map<ParticipantReadiness>(({ key, owner }) => {
    const versions = catalogue.filter((dataset) => datasetKey(dataset) === key);
    if (versions.length === 1) {
      const [dataset] = versions;
      return { ...participantReadiness(dataset, dropped.includes(dataset.id), catalogue), owner };
    }
    return {
      key,
      owner,
      dataset: null,
      condition: "metadata_unavailable",
      failing: [versions.length ? "Metadata is ambiguous for this bound version." : "Metadata for this bound version is missing."],
      recovery: "Check the metadata for the exact bound version. Replacing a dataset version requires review of a new setup.",
      nextOwner: "Federation operator",
    };
  });
  const eligible = participants.filter((p) => p.condition === "ready").length;
  const blockers: Blocker[] = [];
  if (eligible < POLICY.quorum) {
    blockers.push({
      kind: "insufficient_quorum",
      title: `Insufficient quorum: ${eligible} of ${participants.length} participants eligible, ${POLICY.quorum} required`,
      detail: `${POLICY.quorum - eligible} more participant${POLICY.quorum - eligible === 1 ? " needs" : "s need"} to pass before any round can start.`,
      nextOwner: "Participant custodians listed below",
    });
  }
  const unavailable = participants.filter((p) => p.condition === "metadata_unavailable");
  if (unavailable.length) {
    blockers.push({
      kind: "unavailable_metadata",
      title: "Bound participant metadata unavailable",
      detail: unavailable.map((p) => `${p.key}: ${p.failing.join(" ")}`).join(" "),
      nextOwner: "Federation operator",
    });
  }
  const unauthorized = participants.filter((p) => p.condition === "authorization");
  if (unauthorized.length) {
    blockers.push({
      kind: "missing_authorization",
      title: `Missing authorization: ${unauthorized.length} participant${unauthorized.length === 1 ? "" : "s"}`,
      detail: unauthorized.map((p) => `${p.owner.replace(/ \(demo\)$/, "")} (${p.key})`).join(", "),
      nextOwner: "Each listed custodian",
    });
  }
  const incompatible = participants.filter((p) => p.failing.some((reason) => conditionOf(reason) === "incompatible"));
  if (incompatible.length) blockers.push({
    kind: "incompatible_metadata",
    title: `Incompatible metadata: ${incompatible.length} participant${incompatible.length === 1 ? "" : "s"}`,
    detail: incompatible.map((p) => `${p.key}: ${p.failing.filter((reason) => conditionOf(reason) === "incompatible").join(" ")}`).join("; "),
    nextOwner: "Listed custodians: publish corrected versions; never overwrite the bound versions",
  });
  if (proofRequired) {
    blockers.push({
      kind: "unsupported_verification",
      title: "Unsupported verification: proof required for classifier training",
      detail: "The standalone bounded proof relation does not cover MDL-0012 training. Requiring it blocks the run regardless of quorum.",
      nextOwner: "Federation operator (review required assurance) or proof owner (support the workload)",
    });
  }
  blockers.push({
    kind: "service_not_integrated",
    title: "Start service not integrated",
    detail: "No start adapter is connected to this page. The canonical API has federation round endpoints, but these fixture IDs are not bound to an owned model, roster or policy hash. This is not an outage; a fixture toggle cannot submit or retry a real round.",
    nextOwner: "Engineering (owner API federation rounds)",
  });
  return { participants, eligible, blockers };
}
