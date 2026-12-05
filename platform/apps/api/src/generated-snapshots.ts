import { createHash } from "node:crypto";
import { canonical, digest, Id, Timestamp, type Scope } from "@gefi/schemas/domain/common";
import { DataPolicy, Dataset, SnapshotBody } from "@gefi/schemas/domain/datasets";
import { z } from "zod";
import type { createDatasetRepository } from "./dataset-rights.js";

type Datasets = ReturnType<typeof createDatasetRepository>;
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const Hex = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * The fields this admission reads from a generated-snapshot handoff manifest (for example
 * `evaluation/results/eng28/handoff/manifest.json`). Other fields are kept by the producer and ignored here.
 */
const Handoff = z.object({
  version: z.string().min(1), experimentId: z.string().min(1), datasetId: Id, snapshotId: Id,
  dgp: z.object({ version: z.string().min(1), seed: z.number().int(), digest: Hex }),
  protocol: z.object({ path: z.string().min(1), sha256: Hex }),
  files: z.object({ "snapshot-records.jsonl": Hex }).passthrough(),
  checks: z.array(z.object({ checkId: z.string().min(1), status: z.string(), count: z.number().int().nonnegative() }).passthrough()).min(1),
  snapshot: z.object({
    asOf: Timestamp, interval: z.object({ start: Timestamp, end: Timestamp }).strict(), contentDigest: Hex, snapshotDigest: Hex,
    records: z.number().int().positive(),
    quality: z.array(z.object({ checkId: Id, status: z.literal("passed"), limitation: z.string().min(1) }).strict()).min(1),
    suggestedPolicy: z.object({ permittedUses: z.array(z.string()), permittedOutputs: z.array(z.string()) }).strict(),
  }).passthrough(),
}).passthrough();

/** Rights a generated population may carry: fitting and evaluation, reported only as aggregate metrics. */
const GENERATED_USES = new Set(["training", "evaluation"]);
const GENERATED_OUTPUTS = new Set(["aggregate_metrics"]);
const META = ["id", "eventTime", "availableAt", "vintageId"] as const;
/** Snapshot timing fields; the content digest covers every other field of a record, its id included. */
const TIMING = new Set(["eventTime", "availableAt", "vintageId"]);

/** `synthetic-cashflow-dgp-1.0.0` → `synthetic-cashflow-dgp-1_0_0`, the same rule as producer version ids. */
export const generatorProviderId = (version: string) => Id.parse(version.replace(/\./g, "_"));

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
  manifest: unknown; records: string;
  policy: { id: string; version: number; validFrom: string; expiresAt: string; retentionUntil: string;
    existingArtifactAction: DataPolicy["existingArtifactAction"] };
}) {
  const parsed = Handoff.safeParse(input.manifest);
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
  const handoffDigest = sha256(canonical({ datasetId: handoff.datasetId, snapshotId: handoff.snapshotId, version: handoff.version,
    records: meta, contentDigest }));
  if (handoffDigest !== handoff.snapshot.snapshotDigest) reject("handoff_snapshot_digest");

  const providerId = generatorProviderId(handoff.dgp.version);
  const dataset = Dataset.parse({ schemaVersion: "gefi.domain.v1", id: handoff.datasetId, scope, providerId,
    name: `${handoff.experimentId} synthetic population (${handoff.dgp.version}, seed ${handoff.dgp.seed})`,
    storageBoundary: "tenant", fields: fieldsOf(content.map(({ id: _id, ...fields }) => fields)) });
  const policy = DataPolicy.parse({ schemaVersion: "gefi.domain.v1", ...input.policy, datasetId: dataset.id, scope, providerId,
    revoked: false, permittedUses, permittedOutputs });
  await datasets.register(dataset);
  const policyDigest = await datasets.policy(policy);
  const provenance = {
    checkId: "generation-provenance", status: "passed" as const,
    limitation: `Generated by ${handoff.dgp.version} (digest ${handoff.dgp.digest}) with seed ${handoff.dgp.seed}; ` +
      `handoff ${handoff.version} snapshot ${handoffDigest}; records file sha256 ${recordsSha256}; ` +
      `protocol ${handoff.protocol.path} sha256 ${handoff.protocol.sha256}. Event and availability times follow the generator's ` +
      `simulated calendar, not when the records were admitted.`,
  };
  const snapshot = await datasets.snapshot({ schemaVersion: "gefi.domain.v1", id: handoff.snapshotId, datasetId: dataset.id, scope,
    providerId, contentDigest, schemaDigest: await digest("data-schema", dataset.fields), policyDigest,
    asOf: handoff.snapshot.asOf, interval: handoff.snapshot.interval, records: meta,
    quality: [...handoff.snapshot.quality, provenance], parentSnapshotId: null, correctionReason: null });
  return {
    snapshot: { id: handoff.snapshotId, snapshotDigest: snapshot.snapshotDigest, records: meta.length },
    dataset: { id: dataset.id, providerId, fields: dataset.fields }, policyDigest,
    handoff: { version: handoff.version, snapshotDigest: handoffDigest, contentDigest, recordsSha256 },
  };
}
