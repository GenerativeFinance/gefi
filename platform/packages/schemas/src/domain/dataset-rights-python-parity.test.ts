import { expect, it } from "vitest";
import { DataPolicy, DataUse, Dataset, DatasetRepository, SnapshotBody } from "./datasets";
import { DOMAIN_VERSION, canonical, digest, type Admission } from "./common";

/** Vectors for the Python consumer checks in services/contracts/gefi_contracts/dataset_rights.py (#85).
 * This test regenerates them from the TypeScript implementation and requires the committed file to match;
 * rewrite it with `vitest run -u`. All identifiers and values are synthetic. */
const FIXTURE = "../../../../services/contracts/tests/fixtures/dataset-rights-vectors.json";
const USES = DataUse.options;
const OUTPUTS = DataPolicy.shape.permittedOutputs.element.options;
const NOWS = ["2026-12-15T00:00:00Z", "2027-06-01T00:00:00.9999Z", "2025-12-31T23:59:59.999Z"];

const scope = { tenantId: "tenant-a", projectId: "project-a" };
const admission = (tenantId: string): Admission => ({ subjectId: "operator", tenantId, projectIds: [scope.projectId], permissions: ["datasets:read", "datasets:write"] });
const datasetOf = (tenantId: string, id: string, storageBoundary: "tenant" | "participant_local") => ({ schemaVersion: DOMAIN_VERSION, id, scope: { ...scope, tenantId },
  providerId: "provider-1", name: "Synthetic ledger " + id, storageBoundary,
  fields: [{ name: "amount", type: "number", unit: "USD minor units" }, { name: "booked_at", type: "timestamp", unit: "UTC" }, { name: "currency", type: "string", unit: "ISO 4217" }] });
const policyOf = (dataset: { id: string; scope: object }, version: number, change: Partial<DataPolicy> = {}) => ({ schemaVersion: DOMAIN_VERSION, id: `${dataset.id}-policy-${version}`,
  datasetId: dataset.id, scope: dataset.scope, providerId: "provider-1", version, validFrom: "2026-01-01T00:00:00Z", expiresAt: "2027-01-01T00:00:00Z",
  retentionUntil: "2027-03-01T00:00:00Z", revoked: false, permittedUses: ["evaluation", "derived_artifact"], permittedOutputs: ["commitment", "aggregate_metrics", "derived_artifact", "raw_records"],
  existingArtifactAction: "quarantine", ...change }) as DataPolicy;
const bodyOf = (dataset: { id: string; scope: object; fields: object }, id: string, policyDigest: string, schemaDigest: string, change: Partial<SnapshotBody> = {}) => ({
  schemaVersion: DOMAIN_VERSION, id, datasetId: dataset.id, scope: dataset.scope, providerId: "provider-1", contentDigest: "1".repeat(64), schemaDigest, policyDigest,
  asOf: "2026-12-01T00:00:00Z", interval: { start: "2026-11-01T00:00:00Z", end: "2026-12-01T00:00:00Z" },
  records: [{ id: "r-1", eventTime: "2026-11-02T00:00:00Z", availableAt: "2026-11-03T00:00:00.5Z", vintageId: "v1" }, { id: "r-2", eventTime: "2026-11-30T23:59:59.999Z", availableAt: "2026-12-01T00:00:00Z", vintageId: "v1" }],
  quality: [{ checkId: "synthetic-structure", status: "passed", limitation: "Synthetic fixture; no real provider records" }], parentSnapshotId: null, correctionReason: null, ...change }) as SnapshotBody;

async function scenario(tenantId: string, boundary: "tenant" | "participant_local", datasetId: string) {
  const ctx = admission(tenantId); const repository = new DatasetRepository();
  const dataset = repository.register(ctx, datasetOf(tenantId, datasetId, boundary));
  const schemaDigest = await digest("data-schema", dataset.fields);
  const v1 = policyOf(dataset, 1); const v1Digest = await repository.policy(ctx, v1);
  const original = await repository.snapshot(ctx, bodyOf(dataset, "snap-original", v1Digest, schemaDigest));
  const failedQuality = await repository.snapshot(ctx, bodyOf(dataset, "snap-inconclusive", v1Digest, schemaDigest, {
    quality: [{ checkId: "synthetic-structure", status: "passed", limitation: "Synthetic fixture" }, { checkId: "provider-reconciliation", status: "inconclusive", limitation: "Not reconciled" }] }));
  const v2 = policyOf(dataset, 2, { permittedUses: ["training", "evaluation", "derived_artifact"], permittedOutputs: ["commitment", "aggregate_metrics", "derived_artifact"], existingArtifactAction: "require_review" });
  const v2Digest = await repository.policy(ctx, v2);
  const correction = await repository.snapshot(ctx, bodyOf(dataset, "snap-corrected", v2Digest, schemaDigest, {
    contentDigest: "2".repeat(64), asOf: "2026-12-02T00:00:00Z", parentSnapshotId: "snap-original", correctionReason: "Synthetic restatement of r-2" }));
  const snapshots = [{ snapshot: original, admitted: v1 }, { snapshot: failedQuality, admitted: v1 }, { snapshot: correction, admitted: v2 }];
  // Each matrix cell is "snapshotId|use|output|nowIndex|decisionIndex" into the stage's distinct decisions.
  const stages: { current: DataPolicy; decisions: unknown[]; matrix: string[] }[] = [];
  const decide = async (current: DataPolicy) => {
    const decisions: unknown[] = []; const keys: string[] = []; const matrix: string[] = [];
    for (const { snapshot } of snapshots) for (const use of USES) for (const output of OUTPUTS) for (const [nowIndex, now] of NOWS.entries()) {
      const decision = await repository.admitUse(ctx, snapshot.body.id, use, output, now); const key = canonical(decision);
      if (!keys.includes(key)) { keys.push(key); decisions.push(decision); }
      matrix.push([snapshot.body.id, use, output, nowIndex, keys.indexOf(key)].join("|"));
    }
    stages.push({ current, decisions, matrix });
  };
  await decide(v2);
  const v3 = policyOf(dataset, 3, { ...v2, id: `${dataset.id}-policy-3`, version: 3, revoked: true });
  await repository.policy(ctx, v3); await decide(v3);
  return { scope: dataset.scope, dataset, policies: [v1, v2, v3], snapshots: await Promise.all(snapshots.map(async ({ snapshot, admitted }) => ({
    snapshotDigest: snapshot.snapshotDigest, body: snapshot.body, admittedPolicyVersion: admitted.version,
    binding: { datasetId: dataset.id, snapshotId: snapshot.body.id, snapshotDigest: snapshot.snapshotDigest, schemaDigest, policyDigest: await digest("data-policy", admitted) } }))),
    policyDigests: await Promise.all([v1, v2, v3].map((p) => digest("data-policy", p))), schemaDigest, stages };
}

async function shapes() {
  const dataset = datasetOf("tenant-a", "shape-ds", "tenant"); const policy = policyOf(dataset, 1);
  const body = bodyOf(dataset, "shape-snap", "3".repeat(64), "4".repeat(64));
  const variants: [string, "policy" | "dataset" | "snapshot", unknown][] = [
    ["valid policy", "policy", policy], ["policy extra key", "policy", { ...policy, note: "x" }], ["policy version zero", "policy", { ...policy, version: 0 }],
    ["policy version float", "policy", { ...policy, version: 1.5 }], ["policy empty interval", "policy", { ...policy, expiresAt: policy.validFrom }],
    ["policy retention before start", "policy", { ...policy, retentionUntil: "2025-12-31T23:59:59Z" }], ["policy duplicate use", "policy", { ...policy, permittedUses: ["evaluation", "evaluation"] }],
    ["policy unknown output", "policy", { ...policy, permittedOutputs: ["raw_record"] }], ["policy offset timestamp", "policy", { ...policy, validFrom: "2026-01-01T00:00:00+00:00" }],
    ["policy timestamp without seconds", "policy", { ...policy, validFrom: "2026-01-01T00:00Z" }], ["policy non-leap Feb 29", "policy", { ...policy, validFrom: "2026-02-29T00:00:00Z" }],
    ["policy leap Feb 29", "policy", { ...policy, validFrom: "2024-02-29T00:00:00Z" }], ["policy wrong schema version", "policy", { ...policy, schemaVersion: "gefi.domain.v2" }],
    ["policy bad id", "policy", { ...policy, id: "has space" }], ["policy revoked string", "policy", { ...policy, revoked: "false" }],
    ["valid dataset", "dataset", dataset], ["dataset duplicate field", "dataset", { ...dataset, fields: [dataset.fields[0], dataset.fields[0]] }],
    ["dataset no fields", "dataset", { ...dataset, fields: [] }], ["dataset empty unit", "dataset", { ...dataset, fields: [{ name: "x", type: "number", unit: "" }] }],
    ["dataset unknown boundary", "dataset", { ...dataset, storageBoundary: "provider" }], ["dataset long id", "dataset", { ...dataset, id: "a".repeat(129) }],
    ["valid snapshot", "snapshot", body], ["snapshot private values", "snapshot", { ...body, rawRecords: [123] }],
    ["snapshot parent without reason", "snapshot", { ...body, parentSnapshotId: "p" }], ["snapshot reason without parent", "snapshot", { ...body, correctionReason: "r" }],
    ["snapshot empty interval", "snapshot", { ...body, interval: { start: body.asOf, end: body.asOf } }],
    ["snapshot duplicate record", "snapshot", { ...body, records: [body.records[0], body.records[0]] }],
    ["snapshot available after asOf", "snapshot", { ...body, records: [{ ...body.records[0], availableAt: "2026-12-01T00:00:00.001Z" }] }],
    ["snapshot available at asOf (sub-ms truncation)", "snapshot", { ...body, records: [{ ...body.records[0], availableAt: "2026-12-01T00:00:00.0009Z" }] }],
    ["snapshot event at interval end", "snapshot", { ...body, records: [{ ...body.records[0], eventTime: "2026-12-01T00:00:00Z", availableAt: "2026-12-01T00:00:00Z" }] }],
    ["snapshot event after availability", "snapshot", { ...body, records: [{ ...body.records[0], availableAt: "2026-11-01T12:00:00Z" , eventTime: "2026-11-02T00:00:00Z" }] }],
    ["snapshot uppercase digest", "snapshot", { ...body, contentDigest: "A".repeat(64) }], ["snapshot no quality", "snapshot", { ...body, quality: [] }],
    ["snapshot unknown quality status", "snapshot", { ...body, quality: [{ checkId: "q", status: "ok", limitation: "x" }] }],
  ];
  const parsers = { policy: DataPolicy, dataset: Dataset, snapshot: SnapshotBody };
  return variants.map(([name, kind, value]) => ({ name, kind, value, valid: parsers[kind].safeParse(value).success }));
}

async function canonicalVectors() {
  const values: unknown[] = [{ b: 1, a: [true, null, "é \n\t\"\\\u0001"], "\u{1F600}": 1, "￿": 2, "": {} },
    [0, -1, 9007199254740991, -9007199254740991, 0.1, 1e-7, 1.23e-18, 5e-324, 1.5e-300, 123.456, -0.000001, 2.5, 1e-6, 0.000001234, 3.0e10],
    { "10": "ten", "9": "nine", a: [], Z: "z" }];
  // JSON texts whose parsed value domain canonical JSON v1 refuses (integral beyond 2^53 - 1).
  const rejected = ["9007199254740992", "1e21", "1.5e300", "[123456789012345680000]", "{\"a\":-9007199254740992}"];
  for (const text of rejected) expect(() => canonical(JSON.parse(text))).toThrow("noncanonical_number");
  return { accepted: await Promise.all(values.map(async (value) => ({ value, canonical: canonical(value), digest: await digest("parity-vector", value) }))), rejected };
}

async function vectors() {
  return { generatedBy: "packages/schemas/src/domain/dataset-rights-python-parity.test.ts", limitation: "Synthetic metadata only; no provider, record or data right is real.",
    nows: NOWS, canonical: await canonicalVectors(), shapes: await shapes(),
    scenarios: [await scenario("tenant-a", "tenant", "ledger"), await scenario("tenant-a", "participant_local", "local-ledger"), await scenario("tenant-b", "tenant", "ledger")] };
}

it("keeps the committed Python dataset-rights vectors equal to the TypeScript implementation", async () => {
  await expect(JSON.stringify(await vectors(), null, 1) + "\n").toMatchFileSnapshot(FIXTURE);
});
