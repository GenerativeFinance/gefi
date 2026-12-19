import { createHash } from "node:crypto";
import { canonical, digest, type Scope } from "@gefi/schemas/domain/common";
import { DataPolicy, Dataset, SnapshotBody } from "@gefi/schemas/domain/datasets";
import { GeneratedHandoff, generatedSnapshotBinding, generationProvenance, generatorProviderId, handoffSnapshotDigest }
  from "@gefi/schemas/domain/generated-snapshots";
import type { createDatasetRepository } from "./dataset-rights.js";

type Datasets = ReturnType<typeof createDatasetRepository>;
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
/** Rights a generated population may carry: fitting and evaluation, reported only as aggregate metrics. */
const GENERATED_USES = new Set(["training", "evaluation"]);
const GENERATED_OUTPUTS = new Set(["aggregate_metrics"]);
const META = ["id", "eventTime", "availableAt", "vintageId"] as const;
/** Snapshot timing fields; the content digest covers every other field of a record, its id included. */
const TIMING = new Set(["eventTime", "availableAt", "vintageId"]);

export { generatorProviderId };

/** The ENG-28 generator's entry in `platform/data-sources/` (#1252). */
export const GENERATOR_SOURCE = { id: "eng28-synthetic-cashflow-generator", termsVersion: "repository-generator-v1" } as const;

function reject(reason: string): never {
  throw new Error(`generated_snapshot_rejected:${reason}`);
}

/** Field declarations from the record content: integer minor-unit strings, labels and flags. */
function fieldsOf(content: Record<string, unknown>[]) {
  const types = new Map<string, "string" | "boolean">();
  for (const row of content) {
    for (const [name, value] of Object.entries(row)) {
      const type = typeof value === "boolean" ? "boolean" : typeof value === "string" ? "string" : reject(`field_type:${name}`);
      if ((types.get(name) ?? type) !== type) reject(`field_type:${name}`);
      types.set(name, type);
    }
  }
  return [...types].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([name, type]) => ({
    name, type, unit: type === "boolean" ? "flag" : name.endsWith("Minor") ? "minor_units" : "label",
  }));
}

/**
 * Admit a generated (synthetic) population as an ordinary durable dataset snapshot.
 *
 * Nothing is stored until the handoff checks out against its own bytes: the records file must match the manifest's
 * SHA-256, the content digest and the handoff's snapshot digest are recomputed from the records, the record count must
 * match, and every producer check must have passed. The generator is the provider (`generatorProviderId`), so an
 * operator must enrol it for the project like any provider. Rights are limited to training and evaluation, reported
 * as aggregate metrics, so the population cannot feed cash calculations, a release or redistribution. Generation
 * provenance (generator, seed, generator digest, handoff identity, records digest and protocol) is a quality entry in
 * the snapshot body, so the platform snapshot digest binds it.
 */
export async function admitGeneratedSnapshot(datasets: Datasets, scope: Scope, input: {
  manifest: unknown; records: string; retrievedAt?: Date;
  policy: { id: string; version: number; validFrom: string; expiresAt: string; retentionUntil: string;
    existingArtifactAction: DataPolicy["existingArtifactAction"] };
}) {
  const parsed = GeneratedHandoff.safeParse(input.manifest);
  if (!parsed.success) reject("manifest_shape");
  const handoff = parsed.data;
  const recordsSha256 = sha256(input.records);
  if (recordsSha256 !== handoff.files["snapshot-records.jsonl"]) reject("records_digest");
  const failed = handoff.checks.find(check => check.status !== "passed");
  if (failed) reject(`handoff_check:${failed.checkId}`);
  if (!handoff.snapshot.quality.some(check => check.checkId === "synthetic-population")) reject("synthetic_label_missing");
  const { permittedUses, permittedOutputs } = handoff.snapshot.suggestedPolicy;
  if (!permittedUses.length || !permittedOutputs.length || permittedUses.some(use => !GENERATED_USES.has(use)) ||
    permittedOutputs.some(output => !GENERATED_OUTPUTS.has(output))) reject("use_not_admissible");

  const lines = input.records.split("\n");
  if (lines.pop() !== "") reject("records_format");
  const rows = lines.map(line => {
    try { return JSON.parse(line) as Record<string, unknown>; } catch { return reject("records_format"); }
  });
  if (rows.length !== handoff.snapshot.records) reject("record_count");
  const meta = rows.map(row => Object.fromEntries(META.map(key => [key, row[key]])) as SnapshotBody["records"][number]);
  const content = rows.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => !TIMING.has(key))));
  const contentDigest = sha256(canonical(content));
  if (contentDigest !== handoff.snapshot.contentDigest) reject("content_digest");
  const handoffDigest = await handoffSnapshotDigest({ ...handoff, records: meta, contentDigest });
  if (handoffDigest !== handoff.snapshot.snapshotDigest) reject("handoff_snapshot_digest");

  const providerId = generatorProviderId(handoff.dgp.version);
  const dataset = Dataset.parse({ schemaVersion: "gefi.domain.v1", id: handoff.datasetId, scope, providerId,
    name: `${handoff.experimentId} synthetic population (${handoff.dgp.version}, seed ${handoff.dgp.seed})`,
    storageBoundary: "tenant", fields: fieldsOf(content.map(({ id: _id, ...fields }) => fields)) });
  const policy = DataPolicy.parse({ schemaVersion: "gefi.domain.v1", ...input.policy, datasetId: dataset.id, scope, providerId,
    revoked: false, permittedUses, permittedOutputs });
  await datasets.register(dataset);
  const policyDigest = await datasets.policy(policy);
  const provenance = generationProvenance(handoff);
  const snapshot = await datasets.snapshot({ schemaVersion: "gefi.domain.v1", id: handoff.snapshotId, datasetId: dataset.id, scope,
    providerId, contentDigest, schemaDigest: await digest("data-schema", dataset.fields), policyDigest,
    asOf: handoff.snapshot.asOf, interval: handoff.snapshot.interval, records: meta,
    quality: [...handoff.snapshot.quality, provenance], parentSnapshotId: null, correctionReason: null },
  // #1252: the generator's register entry; the retrieved bytes are the handoff's records file.
  { sourceId: GENERATOR_SOURCE.id, termsVersion: GENERATOR_SOURCE.termsVersion, retrieval: {
    retrievedAt: (input.retrievedAt ?? new Date()).toISOString(), retrievedBy: "operator-generated-snapshot-admission",
    locator: `eng28-handoff:${handoff.version}:${handoff.snapshotId}/snapshot-records.jsonl`, sha256: recordsSha256 } });
  return {
    snapshot: { id: handoff.snapshotId, snapshotDigest: snapshot.snapshotDigest, records: meta.length },
    dataset: { id: dataset.id, providerId, fields: dataset.fields }, policyDigest,
    handoff: { version: handoff.version, snapshotDigest: handoffDigest, contentDigest, recordsSha256 },
  };
}

/**
 * The verified relationship between a handoff and the snapshot admitted from it in `scope`
 * (`generatedSnapshotBinding`), with the snapshot's current rights for `use`. The binding is recomputed from the stored
 * body on every call, so it holds after a restore; rights are the current policy's, so a revoked policy reports
 * `blocked` while the identity relationship still verifies.
 */
export async function resolveGeneratedSnapshotBinding(datasets: Datasets, scope: Scope, manifest: unknown,
  use: "training" | "evaluation" = "evaluation") {
  const parsed = GeneratedHandoff.safeParse(manifest);
  if (!parsed.success) reject("manifest_shape");
  const snapshot = await datasets.resolve(scope, parsed.data!.snapshotId);
  const binding = await generatedSnapshotBinding(snapshot, parsed.data);
  const decision = await datasets.admitUse(scope, snapshot.body.id, use, "aggregate_metrics");
  return { ...binding, rights: decision.status === "permitted" ? { use, status: "permitted" as const, policyDigest: decision.binding.policyDigest }
    : { use, status: "blocked" as const, reason: (decision as { reason?: string }).reason ?? "policy_not_current" } };
}
