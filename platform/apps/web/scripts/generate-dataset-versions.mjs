// Generates src/lib/m8/dataset-versions-example.json: a synthetic DS version catalogue expressed in the shared
// dataset contracts (Dataset, SnapshotBody, DataPolicy from @gefi/schemas/domain/datasets) with digests from
// @gefi/schemas/domain/common. Every record is synthetic; no provider data exists behind it.
//   node --import ./scripts/ts-extension-hook.mjs scripts/generate-dataset-versions.mjs
import { writeFileSync } from "node:fs";
import { Dataset, DataPolicy, SnapshotBody } from "@gefi/schemas/domain/datasets";
import { digest } from "@gefi/schemas/domain/common";

const V = "gefi.domain.v1";
const PILOT = { tenantId: "northwind-analytics", projectId: "sme-credit-pilot" };
const ATLAS = { tenantId: "northwind-analytics", projectId: "atlas-runway-plan" };
const field = (name, type, unit) => ({ name, type, unit });
const AMOUNT = field("amount", "number", "USD minor units");
const STATUS = field("loan_status_12m", "string", "repaid | default | open");
const EUR = field("amount", "number", "EUR minor units");

function dataset(id, name, providerId, fields, scope = PILOT) {
  return Dataset.parse({ schemaVersion: V, id, scope, providerId, name, storageBoundary: "participant_local", fields });
}
function policy(ds, id, version, terms) {
  return DataPolicy.parse({ schemaVersion: V, id, datasetId: ds.id, scope: ds.scope, providerId: ds.providerId, version,
    revoked: false, existingArtifactAction: "require_review", ...terms });
}
async function snapshot(ds, pol, id, asOf, interval, records, extra = {}) {
  const body = SnapshotBody.parse({
    schemaVersion: V, id, datasetId: ds.id, scope: ds.scope, providerId: ds.providerId,
    contentDigest: await digest("synthetic-content", { datasetId: ds.id, snapshotId: id, records }),
    schemaDigest: await digest("data-schema", ds.fields), policyDigest: await digest("data-policy", pol),
    asOf, interval, records,
    quality: [{ checkId: "cutoff-consistency", status: "passed", limitation: "Synthetic catalogue: cutoff metadata only." }],
    parentSnapshotId: null, correctionReason: null, ...extra });
  return { snapshotDigest: await digest("dataset-snapshot", body), body };
}
const rec = (id, eventTime, availableAt, vintageId = "original") => ({ id, eventTime, availableAt, vintageId });
const terms = (uses, outputs, validFrom, expiresAt, retentionUntil) =>
  ({ permittedUses: uses, permittedOutputs: outputs, validFrom, expiresAt, retentionUntil });

// DS-0102: v3 corrects v2 (journey: a corrected version replaces an earlier one).
const ds0102 = dataset("DS-0102", "SME repayment ledger", "harbor-credit-union", [AMOUNT, STATUS]);
const p0102 = policy(ds0102, "LIC-D-0102", 1,
  terms(["training", "evaluation"], ["aggregate_metrics"], "2026-01-01T00:00:00Z", "2027-06-30T00:00:00Z", "2027-12-31T00:00:00Z"));
const s0102v1 = await snapshot(ds0102, p0102, "DS-0102-v1", "2026-03-02T00:00:00Z",
  { start: "2025-01-01T00:00:00Z", end: "2026-03-01T00:00:00Z" }, [rec("repayments-2025", "2025-12-31T00:00:00Z", "2026-02-15T00:00:00Z")]);
const s0102v2 = await snapshot(ds0102, p0102, "DS-0102-v2", "2026-08-04T00:00:00Z",
  { start: "2025-01-01T00:00:00Z", end: "2026-08-01T00:00:00Z" }, [rec("repayments-2026h1", "2026-06-30T00:00:00Z", "2026-07-20T00:00:00Z")]);
const s0102v3 = await snapshot(ds0102, p0102, "DS-0102-v3", "2026-11-18T00:00:00Z",
  { start: "2025-01-01T00:00:00Z", end: "2026-11-01T00:00:00Z" },
  [rec("repayments-2026h1", "2026-06-30T00:00:00Z", "2026-11-17T00:00:00Z", "corrected"),
   rec("repayments-2026q3", "2026-09-30T00:00:00Z", "2026-11-17T00:00:00Z")],
  { parentSnapshotId: "DS-0102-v2", correctionReason: "Provider corrected 312 historical repayment dates and added 8,420 rows" });

// DS-0108 v5: the recorded permission expires after a completed run.
const ds0108 = dataset("DS-0108", "Fjord SME loan book", "fjord-savings-bank", [AMOUNT, STATUS]);
const p0108 = policy(ds0108, "LIC-D-0108", 2,
  terms(["evaluation"], ["aggregate_metrics"], "2026-06-01T00:00:00Z", "2026-12-01T00:00:00Z", "2027-03-01T00:00:00Z"));
const s0108v5 = await snapshot(ds0108, p0108, "DS-0108-v5", "2026-11-20T00:00:00Z",
  { start: "2025-06-01T00:00:00Z", end: "2026-11-01T00:00:00Z" }, [rec("loan-book-2026q3", "2026-09-30T00:00:00Z", "2026-11-19T00:00:00Z")]);

// DS-0111: v2 drops loan_status_12m (journey: a schema mismatch prevents a new calculation).
const ds0111v1 = dataset("DS-0111", "Lakeside co-op loans", "lakeside-coop", [EUR, STATUS]);
const ds0111v2 = dataset("DS-0111", "Lakeside co-op loans", "lakeside-coop", [EUR]);
const p0111 = policy(ds0111v1, "LIC-D-0111", 1,
  terms(["training", "evaluation"], ["aggregate_metrics"], "2026-01-01T00:00:00Z", "2027-12-31T00:00:00Z", "2028-06-30T00:00:00Z"));
const s0111v1 = await snapshot(ds0111v1, p0111, "DS-0111-v1", "2026-09-01T00:00:00Z",
  { start: "2025-09-01T00:00:00Z", end: "2026-09-01T00:00:00Z" }, [rec("coop-loans-2026q2", "2026-06-30T00:00:00Z", "2026-08-20T00:00:00Z")]);
const s0111v2 = await snapshot(ds0111v2, p0111, "DS-0111-v2", "2026-11-26T00:00:00Z",
  { start: "2025-11-01T00:00:00Z", end: "2026-11-01T00:00:00Z" }, [rec("coop-loans-2026q3", "2026-09-30T00:00:00Z", "2026-11-25T00:00:00Z")]);

// DS-0120: v2 corrects v1, but v1 belongs to another project (journey: inaccessible predecessor).
const ds0120 = dataset("DS-0120", "Northwind receivables ledger", "northwind-treasury", [AMOUNT, STATUS]);
const ds0120atlas = dataset("DS-0120", "Northwind receivables ledger", "northwind-treasury", [AMOUNT, STATUS], ATLAS);
const p0120 = policy(ds0120, "LIC-D-0120", 1,
  terms(["training", "evaluation"], ["aggregate_metrics"], "2026-01-01T00:00:00Z", "2027-09-30T00:00:00Z", "2027-12-31T00:00:00Z"));
const p0120atlas = policy(ds0120atlas, "LIC-D-0120-ATLAS", 1,
  terms(["evaluation"], ["aggregate_metrics"], "2026-01-01T00:00:00Z", "2027-09-30T00:00:00Z", "2027-12-31T00:00:00Z"));
const s0120v1 = await snapshot(ds0120atlas, p0120atlas, "DS-0120-v1", "2026-09-15T00:00:00Z",
  { start: "2025-09-01T00:00:00Z", end: "2026-09-01T00:00:00Z" }, [rec("receivables-2026q2", "2026-06-30T00:00:00Z", "2026-09-10T00:00:00Z")]);
const s0120v2 = await snapshot(ds0120, p0120, "DS-0120-v2", "2026-11-10T00:00:00Z",
  { start: "2025-09-01T00:00:00Z", end: "2026-11-01T00:00:00Z" },
  [rec("receivables-2026q2", "2026-06-30T00:00:00Z", "2026-11-09T00:00:00Z", "corrected")]);
// DS-0124 v1: the provider revokes the recorded policy after a completed run (journey: revocation impact).
// Revocation is a later DataPolicy version with revoked: true. The snapshot keeps the policy it was created under;
// the catalogue records the later version beside it, with the date this synthetic catalogue learned of it.
const ds0124 = dataset("DS-0124", "Cedar merchant receivables", "cedar-merchant-services", [AMOUNT, STATUS]);
const p0124 = policy(ds0124, "LIC-D-0124", 1,
  terms(["training", "evaluation"], ["aggregate_metrics"], "2026-03-01T00:00:00Z", "2027-12-31T00:00:00Z", "2028-06-30T00:00:00Z"));
const p0124revoked = DataPolicy.parse({ ...p0124, version: 2, revoked: true, existingArtifactAction: "quarantine" });
const s0124v1 = await snapshot(ds0124, p0124, "DS-0124-v1", "2026-10-20T00:00:00Z",
  { start: "2025-10-01T00:00:00Z", end: "2026-10-01T00:00:00Z" }, [rec("merchant-receivables-2026q3", "2026-09-30T00:00:00Z", "2026-10-18T00:00:00Z")]);
// SnapshotBody requires a parent id and reason together; v2's parent lives in ATLAS, so the lineage edge is recorded
// beside the body rather than inside it (a body's parent must be resolvable in its own project).

const pd = async (p) => digest("data-policy", p);
const version = async (key, ds, pol, snap, extra = {}) => ({
  key, dataset: ds, recordedPolicy: pol, recordedPolicyDigest: await pd(pol), snapshot: snap, ...extra });

const catalogue = {
  generatedBy: "apps/web/scripts/generate-dataset-versions.mjs",
  note: "Synthetic catalogue in the shared dataset contracts. Recorded policies are the terms bound to each snapshot when it was created; they are not current authorization.",
  currentProject: PILOT,
  task: { id: "MDL-0012-v0.5", label: "SME credit-risk classifier evaluation and training", model: "MDL-0012 v0.5",
    requiredFields: ["amount", "loan_status_12m"], intendedUse: "evaluation", intendedOutput: "aggregate_metrics" },
  versions: [
    await version("DS-0102@1", ds0102, p0102, s0102v1, { supersededBy: "DS-0102@2" }),
    await version("DS-0102@2", ds0102, p0102, s0102v2, { supersededBy: "DS-0102@3" }),
    await version("DS-0102@3", ds0102, p0102, s0102v3),
    await version("DS-0108@5", ds0108, p0108, s0108v5),
    await version("DS-0111@1", ds0111v1, p0111, s0111v1, { supersededBy: "DS-0111@2" }),
    await version("DS-0111@2", ds0111v2, p0111, s0111v2),
    await version("DS-0120@1", ds0120atlas, p0120atlas, s0120v1, { supersededBy: "DS-0120@2" }),
    await version("DS-0120@2", ds0120, p0120, s0120v2,
      { predecessor: { key: "DS-0120@1", snapshotId: "DS-0120-v1", correctionReason: "Treasury reclassified 41 disputed receivables" } }),
    await version("DS-0124@1", ds0124, p0124, s0124v1, {
      revocation: { policy: p0124revoked, policyDigest: await pd(p0124revoked), recordedAt: "2026-12-03T00:00:00Z",
        reason: "Cedar Merchant Services withdrew the evaluation and training permission for this snapshot" } }),
  ],
  // Completed results with the exact binding each recorded (Session 01's DatasetBinding shape).
  results: await Promise.all([
    ["EVAL-0431", "MDL-0012 v0.4 evaluation", "2026-09-10T00:00:00Z", ds0102, s0102v2, p0102, PILOT],
    ["FR-112", "MDL-0012 v0.5 evaluation", "2026-11-24T00:00:00Z", ds0108, s0108v5, p0108, PILOT],
    ["FR-104", "MDL-0012 v0.5 evaluation", "2026-10-02T00:00:00Z", ds0111v1, s0111v1, p0111, PILOT],
    ["FR-117", "MDL-0012 v0.5 evaluation", "2026-10-15T00:00:00Z", ds0120atlas, s0120v1, p0120atlas, PILOT],
    ["FR-121", "MDL-0012 v0.5 evaluation", "2026-11-12T00:00:00Z", ds0124, s0124v1, p0124, PILOT],
  ].map(async ([id, label, completedAt, ds, snap, pol, project]) => ({
    id, label, completedAt, projectId: project.projectId, use: "evaluation", output: "aggregate_metrics",
    binding: { datasetId: ds.id, snapshotId: snap.body.id, snapshotDigest: snap.snapshotDigest,
      schemaDigest: snap.body.schemaDigest, policyDigest: await pd(pol) } }))),
};
writeFileSync(new URL("../src/lib/m8/dataset-versions-example.json", import.meta.url), JSON.stringify(catalogue, null, 1) + "\n");
console.log("versions", catalogue.versions.length, "results", catalogue.results.length);
