import { z } from "zod";
import { DOMAIN_VERSION, Digest, Id, InputOrigin, Revision, Scope, Timestamp, authorize, bytesDigest, canonical, digest, immutable, type Admission, tenantKey } from "./common";
import { ArtifactIdentity } from "./models";

export const ResourceCeilings = z.object({ cpuSeconds: z.number().positive().finite(), memoryBytes: z.number().int().positive().safe(), wallSeconds: z.number().positive().finite(), artifactBytes: z.number().int().positive().safe(), gpuCount: z.number().int().nonnegative(), spendingMicros: z.string().regex(/^(0|[1-9][0-9]*)$/) }).strict();
export const DatasetBinding = z.object({ datasetId: Id, snapshotId: Id, snapshotDigest: Digest, schemaDigest: Digest, policyDigest: Digest }).strict();
export const ManifestBody = z.object({
  schemaVersion: z.literal(DOMAIN_VERSION), scope: Scope, modelDefinitionId: Id, modelVersionId: Id,
  sourceRevision: Revision, sourceDigest: Digest, environmentDigest: Digest, engine: ArtifactIdentity,
  datasets: z.array(DatasetBinding), transforms: z.array(ArtifactIdentity), numericalSemanticsId: Id,
  parameters: z.record(z.string(), z.json()), policies: z.array(Digest).min(1), ceilings: ResourceCeilings,
  requestedAssurance: z.enum(["none", "simulation", "genuine_proof"]),
}).strict().superRefine((m, ctx) => {
  if (new Set(m.datasets.map((d) => d.datasetId)).size !== m.datasets.length) ctx.addIssue({ code: "custom", message: "duplicate dataset binding" });
});

/** Manifest v2 (#1263): the v1 body plus typed protocol, information cutoff, data split, randomness, dependency set,
 * runtime profile and per-input origin. `schemaVersion` stays DOMAIN_VERSION; `manifestVersion` tells the bodies apart,
 * and the v2 id uses its own digest tag, so no v2 id can equal a v1 id. Stored v1 manifests are read as they are. */
export const MANIFEST_V2 = "gefi.manifest.v2" as const;
const Label = z.string().min(1).max(256);
export const ProtocolIdentity = z.object({ id: Id, version: Label, sha256: Digest }).strict();
export const Randomness = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("deterministic") }).strict(),
  // Wide or non-numeric seeds are strings: canonical JSON refuses unsafe integers.
  z.object({ kind: z.literal("seeded"), seeds: z.array(z.union([z.number().int().nonnegative().safe(), Label])).min(1) }).strict(),
]);
const ModuleName = z.string().min(1).max(256).regex(/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/);
export const DependencySet = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("stdlib_only"), modules: z.array(z.object({ name: ModuleName, sha256: Digest }).strict()) }).strict()
    .refine((d) => new Set(d.modules.map((m) => m.name)).size === d.modules.length, { message: "manifest_duplicate_module" }),
  z.object({ kind: z.literal("lockfile"), sha256: Digest }).strict(),
]);
export const RuntimeProfile = z.object({
  interpreter: Label, executableSha256: Digest, arch: Label, platform: Label,
  // Null until a container image exists; never a tag.
  imageDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/).nullable(),
}).strict();
export const ManifestInput = z.object({
  name: Id, origin: InputOrigin, sha256: Digest, asOf: Timestamp.nullable(), dataset: DatasetBinding.nullable(),
}).strict();
export type ManifestInput = z.infer<typeof ManifestInput>;
/** The named refusals a v2 body can give; each is the message of the issue that refuses it. */
export const ManifestV2Error = {
  datasetRequired: "manifest_input_dataset_required",
  datasetUnexpected: "manifest_input_dataset_unexpected",
  datasetsMismatch: "manifest_datasets_mismatch",
  duplicateInput: "manifest_duplicate_input",
  asOfRequired: "manifest_input_as_of_required",
  datedInputUnknown: "manifest_dated_input_unknown",
} as const;
export const ManifestBodyV2 = z.object({
  manifestVersion: z.literal(MANIFEST_V2),
  schemaVersion: z.literal(DOMAIN_VERSION), scope: Scope, modelDefinitionId: Id, modelVersionId: Id,
  sourceRevision: Revision, sourceDigest: Digest, environmentDigest: Digest, engine: ArtifactIdentity,
  datasets: z.array(DatasetBinding), transforms: z.array(ArtifactIdentity), numericalSemanticsId: Id,
  parameters: z.record(z.string(), z.json()), policies: z.array(Digest).min(1), ceilings: ResourceCeilings,
  requestedAssurance: z.enum(["none", "simulation", "genuine_proof"]),
  protocol: ProtocolIdentity.nullable(), cutoff: Timestamp.nullable(), split: z.object({ sha256: Digest }).strict().nullable(),
  randomness: Randomness, dependencies: DependencySet, runtimeProfile: RuntimeProfile, inputs: z.array(ManifestInput),
}).strict().superRefine((m, ctx) => {
  if (new Set(m.datasets.map((d) => d.datasetId)).size !== m.datasets.length) ctx.addIssue({ code: "custom", message: "duplicate dataset binding" });
  if (new Set(m.inputs.map((i) => i.name)).size !== m.inputs.length) ctx.addIssue({ code: "custom", message: ManifestV2Error.duplicateInput });
  m.inputs.forEach((input, index) => {
    if (input.origin === "source_snapshot" && !input.dataset) ctx.addIssue({ code: "custom", path: ["inputs", index, "dataset"], message: ManifestV2Error.datasetRequired });
    if (input.origin !== "source_snapshot" && input.dataset) ctx.addIssue({ code: "custom", path: ["inputs", index, "dataset"], message: ManifestV2Error.datasetUnexpected });
  });
  // `datasets` (which replay, cash and valuation runs read) is exactly the source-snapshot bindings, one for one.
  const bound = m.inputs.flatMap((i) => (i.origin === "source_snapshot" && i.dataset ? [canonical(i.dataset)] : [])).sort();
  const declared = m.datasets.map((d) => canonical(d)).sort();
  if (bound.length !== declared.length || bound.some((b, i) => b !== declared[i])) ctx.addIssue({ code: "custom", path: ["datasets"], message: ManifestV2Error.datasetsMismatch });
});
export type ManifestBodyV2 = z.infer<typeof ManifestBodyV2>;

const RunManifestV1 = z.object({ manifestId: Digest, body: ManifestBody }).strict();
const RunManifestV2 = z.object({ manifestId: Digest, body: ManifestBodyV2 }).strict();
/** A stored run manifest of either version. */
export const RunManifest = z.union([RunManifestV1, RunManifestV2]);
export type RunManifest = z.infer<typeof RunManifest>;
export type ManifestVersion = "v1" | "v2";
export const manifestVersion = (manifest: RunManifest): ManifestVersion => ("manifestVersion" in manifest.body ? "v2" : "v1");
const manifestDigest = (body: RunManifest["body"]) => digest("manifestVersion" in body ? "manifest.v2" : "manifest", body);

/** Builds a v1 manifest; unchanged by v2. */
export async function buildManifest(input: unknown): Promise<RunManifest> {
  const body = ManifestBody.parse(input);
  return immutable({ manifestId: await digest("manifest", body), body });
}
/** Builds a v2 manifest. `datedInputs` names the inputs whose value depends on a date; each must carry `asOf`. */
export async function buildManifestV2(input: unknown, options: { datedInputs: readonly string[] }): Promise<RunManifest> {
  const body = ManifestBodyV2.parse(input);
  for (const name of options.datedInputs) {
    const named = body.inputs.find((i) => i.name === name);
    if (!named) throw new Error(ManifestV2Error.datedInputUnknown);
    if (named.asOf === null) throw new Error(ManifestV2Error.asOfRequired);
  }
  return immutable({ manifestId: await digest("manifest.v2", body), body });
}
export async function verifyManifest(input: unknown): Promise<RunManifest> {
  const manifest = RunManifest.parse(input);
  if (await manifestDigest(manifest.body) !== manifest.manifestId) throw new Error("manifest_digest_mismatch");
  return immutable(manifest);
}
export const Attempt = z.object({ id: Id, runId: Id, manifestId: Digest, parentAttemptId: Id.nullable(), createdAt: Timestamp }).strict();
export type Attempt = z.infer<typeof Attempt>;
export const OutputReceipt = z.object({ id: Id, scope: Scope, runId: Id, attemptId: Id, manifestId: Digest, modelVersionId: Id, artifact: ArtifactIdentity, createdAt: Timestamp }).strict();
export type OutputReceipt = z.infer<typeof OutputReceipt>;

/** Reference admission repository, deliberately in-memory. Session 01 must supply
 * atomic durable uniqueness and append-only history before production activation.
 * This stores permitted metadata/receipts only, never dataset or witness bytes.
 */
export class ManifestRepository {
  private readonly manifests = new Map<string, RunManifest>();
  private readonly attempts = new Map<string, Attempt>();
  private readonly outputs = new Map<string, OutputReceipt>();

  async admit(context: Admission, input: unknown): Promise<RunManifest> {
    const manifest = await verifyManifest(input);
    authorize(context, manifest.body.scope, "runs:write");
    this.manifests.set(manifest.manifestId, immutable(manifest));
    return immutable(manifest);
  }
  get(context: Admission, manifestId: string): RunManifest {
    const manifest = this.manifests.get(manifestId);
    if (!manifest) throw new Error("not_found");
    authorize(context, manifest.body.scope, "runs:read");
    return immutable(manifest);
  }
  attempt(context: Admission, input: unknown): Attempt {
    const attempt = Attempt.parse(input);
    const manifest = this.get(context, attempt.manifestId);
    authorize(context, manifest.body.scope, "runs:write");
    const tenant = manifest.body.scope.tenantId;
    const sameTenant = [...this.attempts.values()].filter((a) => this.manifests.get(a.manifestId)!.body.scope.tenantId === tenant);
    if (this.attempts.has(tenantKey(tenant, attempt.id))) throw new Error("attempt_exists");
    if (attempt.parentAttemptId) {
      const parent = this.attempts.get(tenantKey(tenant, attempt.parentAttemptId));
      if (!parent || parent.manifestId !== attempt.manifestId || parent.runId !== attempt.runId || Date.parse(parent.createdAt) > Date.parse(attempt.createdAt)) throw new Error("invalid_attempt_lineage");
    } else if (sameTenant.some((a) => a.runId === attempt.runId)) throw new Error("retry_requires_parent");
    if (sameTenant.some((a) => a.runId === attempt.runId && a.manifestId !== attempt.manifestId)) throw new Error("run_manifest_mismatch");
    this.attempts.set(tenantKey(tenant, attempt.id), immutable(attempt));
    return immutable(attempt);
  }
  async recordOutput(context: Admission, input: unknown, permittedBytes: Uint8Array): Promise<OutputReceipt> {
    const receipt = OutputReceipt.parse(input);
    const manifest = this.get(context, receipt.manifestId);
    authorize(context, manifest.body.scope, "runs:write");
    const attempt = this.attempts.get(tenantKey(manifest.body.scope.tenantId, receipt.attemptId));
    if (!attempt || attempt.manifestId !== receipt.manifestId || attempt.runId !== receipt.runId
      || receipt.scope.tenantId !== manifest.body.scope.tenantId || receipt.scope.projectId !== manifest.body.scope.projectId
      || receipt.modelVersionId !== manifest.body.modelVersionId || Date.parse(receipt.createdAt) < Date.parse(attempt.createdAt)) throw new Error("output_binding_mismatch");
    if (permittedBytes.byteLength > manifest.body.ceilings.artifactBytes || receipt.artifact.bytes !== permittedBytes.byteLength
      || await bytesDigest(permittedBytes) !== receipt.artifact.sha256) throw new Error("artifact_digest_or_size_mismatch");
    if (this.outputs.has(tenantKey(receipt.scope.tenantId, receipt.id))) throw new Error("receipt_exists");
    this.outputs.set(tenantKey(receipt.scope.tenantId, receipt.id), immutable(receipt));
    return immutable(receipt);
  }
  receipt(context: Admission, id: string): OutputReceipt {
    const receipt = this.outputs.get(tenantKey(context.tenantId, id));
    if (!receipt) throw new Error("not_found");
    authorize(context, receipt.scope, "runs:read");
    return immutable(receipt);
  }
  lineage(context: Admission, manifestId: string): Attempt[] {
    this.get(context, manifestId);
    return [...this.attempts.values()].filter((a) => a.manifestId === manifestId).map((a) => immutable(a));
  }
}
