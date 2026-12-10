// #101 criterion 1: one capability state per privacy/proof mechanism for the run the reader selects. Cash runs are
// read from the same owner fields /reviews/cash parses (receipt, assurance, requestedAssurance); nothing here calls a
// verifier, so no state can mean "proof verified".
import type { CashRun } from "./authorized-cash.ts";

export const CAPABILITY_STATES = ["supported", "unsupported", "planned", "not_integrated", "unknown"] as const;
export type CapabilityState = (typeof CAPABILITY_STATES)[number];

export const CAPABILITY_LABEL: Record<CapabilityState, string> = {
  supported: "Supported",
  unsupported: "Unsupported",
  planned: "Planned",
  not_integrated: "Not integrated",
  unknown: "Unknown",
};

export const CAPABILITY_MEANING: Record<CapabilityState, string> = {
  supported: "A recorded artifact for this run backs the mechanism, and this page can check what it covers.",
  unsupported: "No path exists for this run; nothing is called.",
  planned: "Tracked in a named issue; no result exists for this run.",
  not_integrated: "The mechanism exists elsewhere but is not part of this run.",
  unknown: "The record does not say, so nothing is assumed.",
};

export const MECHANISMS = [
  "Raw-data location",
  "Transport / storage protection",
  "Output integrity receipt",
  "Secure aggregation",
  "Differential privacy",
  "ZK computation verification",
] as const;
export type Mechanism = (typeof MECHANISMS)[number];

export type EvidenceRow = Readonly<{ mechanism: Mechanism; state: CapabilityState; detail: string }>;
// recorded: the owner record carries assurance states; simulated: the run asked for a simulation; absent: the record
// carries no assurance or manifest body, so its rows are unknown rather than inferred.
export type EvidenceMode = "recorded" | "simulated" | "absent" | "fixture_metadata";
export type RunEvidence = Readonly<{ mode: EvidenceMode; rows: readonly EvidenceRow[] }>;

const short = (digest: string) => `${digest.slice(0, 12)}…`;

// A receipt supports this run only when it names the run's own model version and output size, the same binding
// /reviews/cash requires before it reads a record. Anything else is not shown as supporting the selected run.
function receiptRow(run: CashRun): EvidenceRow {
  const receipt = run.receipt, body = run.manifest.body;
  if (!receipt) return { mechanism: "Output integrity receipt", state: "unknown", detail: "No output receipt is recorded for this run." };
  if (!body)
    return { mechanism: "Output integrity receipt", state: "unknown",
      detail: `Receipt ${receipt.id} is recorded, but the manifest body is absent, so it cannot be tied to this run's model version.` };
  if (receipt.modelVersionId !== body.modelVersionId || (run.artifact && run.artifact.bytes !== receipt.artifact.bytes))
    return { mechanism: "Output integrity receipt", state: "unknown",
      detail: `Receipt ${receipt.id} names model version ${receipt.modelVersionId} and ${receipt.artifact.bytes} bytes; this run records ${body.modelVersionId}${run.artifact ? ` and ${run.artifact.bytes} bytes` : ""}. It does not belong to this run and is not shown as supporting it.` };
  return { mechanism: "Output integrity receipt", state: "supported",
    detail: `Receipt ${receipt.id} binds artifact SHA-256 ${short(receipt.artifact.sha256)} and ${receipt.artifact.bytes} bytes; /reviews/cash checks the downloaded bytes against it. Integrity only, not privacy.` };
}

export function cashRunEvidence(run: CashRun): RunEvidence {
  const body = run.manifest.body;
  const assurance = run.assurance;
  const simulated = body?.requestedAssurance === "simulation";
  const mode: EvidenceMode = simulated ? "simulated" : assurance && body ? "recorded" : "absent";
  const simulationNote = simulated ? " Simulation requested: this run establishes no formal assurance." : "";
  const privacy: EvidenceRow = !assurance
    ? { mechanism: "Differential privacy", state: "unknown", detail: "The run record carries no assurance states." }
    : assurance.privacy === "not_run"
      ? { mechanism: "Differential privacy", state: "planned",
          detail: `Recorded privacy: not run. An accepted formal privacy receipt is tracked in #64; none is read here.${simulationNote}` }
      : { mechanism: "Differential privacy", state: "unknown",
          detail: `Recorded privacy: ${assurance.privacy.replaceAll("_", " ")}. No accepted privacy receipt is read, so this is not shown as supported.${simulationNote}` };
  const proofNote = assurance && assurance.proof !== "not_run"
    ? ` The record says proof ${assurance.proof.replaceAll("_", " ")}; without a verifier receipt that is not accepted.`
    : "";
  return {
    mode,
    rows: [
      { mechanism: "Raw-data location", state: "unknown",
        detail: body
          ? `The run records environment digest ${short(body.environmentDigest)} and ${body.datasets.length} dataset snapshot binding(s), not a processing location or region.`
          : "The manifest body is absent from the owner response." },
      { mechanism: "Transport / storage protection", state: "unknown",
        detail: "The owner response has no transport or storage protection fields." },
      receiptRow(run),
      { mechanism: "Secure aggregation", state: "not_integrated",
        detail: "A single-producer cash run; no participant aggregation is part of it." },
      privacy,
      { mechanism: "ZK computation verification", state: "unsupported",
        detail: `No verifier receipt path exists for this run and no verifier is called.${proofNote}${simulationNote}` },
    ],
  };
}

// The original /evidence table for fixture run FR-118, kept in the shared shape. Fixture metadata, not an owner record.
export const FR118_EVIDENCE: RunEvidence = {
  mode: "fixture_metadata",
  rows: [
    { mechanism: "Raw-data location", state: "unknown", detail: "Unknown at runtime; fixture metadata only." },
    { mechanism: "Transport / storage protection", state: "unknown", detail: "Not measured by this UI; no connected artifact." },
    { mechanism: "Output integrity receipt", state: "unknown", detail: "No authenticated execution receipt is supplied." },
    { mechanism: "Secure aggregation", state: "not_integrated", detail: "Not integrated with this selected classifier run." },
    { mechanism: "Differential privacy", state: "not_integrated", detail: "Not integrated with this selected classifier run." },
    { mechanism: "ZK computation verification", state: "unsupported",
      detail: "Unsupported for this arbitrary classifier; no verifier call. EVAL-0440 is a demo reference, not proof or privacy evidence." },
  ],
};

const H = (c: string) => c.repeat(64);
const base = {
  manifest: {
    manifestId: H("a"),
    body: {
      scope: { tenantId: "synthetic-tenant", projectId: "synthetic-portfolio" }, modelVersionId: "cash-runway-v1",
      environmentDigest: H("e"),
      datasets: [{ datasetId: "synthetic-ledger", snapshotId: "snapshot-1", snapshotDigest: H("5"), policyDigest: H("6") }],
      requestedAssurance: "none",
    },
  },
  attempt: { id: "attempt-1" },
  receipt: { id: "receipt-1", modelVersionId: "cash-runway-v1", artifact: { id: "artifact-1", sha256: H("b"), bytes: 2048, mediaType: "application/json" } },
  wire: { status: "passed" }, evidenceId: "evidence-1", artifact: { mediaType: "application/json", bytes: 2048 },
  assurance: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
} satisfies Omit<CashRun, "runId">;

// Synthetic owner responses in the shape /reviews/cash parses; run-evidence-states.test.mjs checks each one against
// that schema. None came from a live owner API, and this module only imports the type, so no page reaches the relay.
export const SYNTHETIC_CASH_RECORDS: Record<string, CashRun> = {
  "CASH-SYN-RECORDED": { ...base, runId: "5b1d2c3e-1111-4a2b-8c3d-000000000001" },
  "CASH-SYN-SIMULATED": { ...base, runId: "5b1d2c3e-1111-4a2b-8c3d-000000000002",
    manifest: { ...base.manifest, body: { ...base.manifest.body, requestedAssurance: "simulation" } } },
  "CASH-SYN-PASSED-CLAIM": { ...base, runId: "5b1d2c3e-1111-4a2b-8c3d-000000000003",
    assurance: { computation: "passed", proof: "passed", privacy: "passed", review: "unreviewed" } },
  "CASH-SYN-ABSENT": { runId: "5b1d2c3e-1111-4a2b-8c3d-000000000004",
    manifest: { manifestId: H("a") }, receipt: null, wire: { status: "passed" } },
  "CASH-SYN-FOREIGN-RECEIPT": { ...base, runId: "5b1d2c3e-1111-4a2b-8c3d-000000000005",
    receipt: { ...base.receipt, id: "receipt-other", modelVersionId: "cash-runway-v2" } },
};

export const SYNTHETIC_RUNS = [
  { id: "FR-118", label: "FR-118 · MDL-0012 v0.5 classifier · fixture metadata", evidence: FR118_EVIDENCE },
  { id: "CASH-SYN-RECORDED", label: "Synthetic cash run · recorded assurance",
    evidence: cashRunEvidence(SYNTHETIC_CASH_RECORDS["CASH-SYN-RECORDED"]) },
  { id: "CASH-SYN-SIMULATED", label: "Synthetic cash run · simulation requested",
    evidence: cashRunEvidence(SYNTHETIC_CASH_RECORDS["CASH-SYN-SIMULATED"]) },
  { id: "CASH-SYN-PASSED-CLAIM", label: "Synthetic cash run · record claims privacy and proof passed",
    evidence: cashRunEvidence(SYNTHETIC_CASH_RECORDS["CASH-SYN-PASSED-CLAIM"]) },
  { id: "CASH-SYN-ABSENT", label: "Synthetic cash run · assurance absent from the record",
    evidence: cashRunEvidence(SYNTHETIC_CASH_RECORDS["CASH-SYN-ABSENT"]) },
  { id: "CASH-SYN-FOREIGN-RECEIPT", label: "Synthetic cash run · receipt from another model version",
    evidence: cashRunEvidence(SYNTHETIC_CASH_RECORDS["CASH-SYN-FOREIGN-RECEIPT"]) },
] as const;

export function stateCounts(rows: readonly EvidenceRow[]): Record<CapabilityState, number> {
  const counts = Object.fromEntries(CAPABILITY_STATES.map((s) => [s, 0])) as Record<CapabilityState, number>;
  for (const row of rows) counts[row.state] += 1;
  return counts;
}
