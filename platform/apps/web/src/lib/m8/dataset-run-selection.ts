import { bytesDigest, canonical, Digest, Id, Scope, Status, Timestamp } from "@gefi/schemas/domain/common";
import { DataPolicy, DataUse, Dataset } from "@gefi/schemas/domain/datasets";
import { Attempt, DatasetBinding, OutputReceipt, RunManifest, verifyManifest } from "@gefi/schemas/domain/manifests";
import { z } from "zod";
import { failureFor, type Outcome } from "./project-model-registry";
import { workspaceAccess } from "./workspace-access";

// The owner service on main reports the source a snapshot was admitted under. An older deployed service omits the field,
// so it is optional; when it is present its shape is exact, and any other shape makes the whole read "malformed".
const snapshotSource = z.discriminatedUnion("status", [
  z.object({ status: z.literal("recorded"), sourceId: Id, termsVersion: Id, retrievedAt: Timestamp, sha256: Digest }).strict(),
  z.object({ status: z.literal("source_not_recorded") }).strict(),
]);
const snapshotMetadata = z.object({
  id: Id, datasetId: Id, snapshotDigest: Digest, schemaDigest: Digest, policyDigest: Digest,
  asOf: Timestamp, interval: z.object({ start: Timestamp, end: Timestamp }),
  parentSnapshotId: Id.nullable(), correctionReason: z.string().min(1).nullable(),
  recordCount: z.number().int().positive(), quality: z.array(z.object({ checkId: Id, status: Status })).min(1),
  source: snapshotSource.optional(),
});

const availableDatasets = z.object({ datasets: z.array(Dataset).max(50), next: Id.nullable() });
const versions = z.object({ dataset: Dataset, snapshots: z.array(snapshotMetadata).max(50), next: Id.nullable() });
const currentPolicy = z.object({
  policyDigest: Digest, scope: Scope, datasetId: Id, providerId: Id, version: z.number().int().positive(),
  validFrom: Timestamp, expiresAt: Timestamp, retentionUntil: Timestamp, revoked: z.boolean(),
  permittedUses: DataPolicy.shape.permittedUses, permittedOutputs: DataPolicy.shape.permittedOutputs,
});
const decision = z.discriminatedUnion("status", [
  z.object({ status: z.literal("blocked"), reason: Id, existingArtifactAction: DataPolicy.shape.existingArtifactAction.nullish() }),
  z.object({ status: z.literal("permitted"), boundary: Dataset.shape.storageBoundary,
    permittedOutput: z.literal("derived_artifact"), binding: DatasetBinding }),
]);
const snapshotUse = z.object({ dataset: Dataset, snapshot: snapshotMetadata, policy: currentPolicy.nullable(), decision });
// A question about any use and output the service knows. Kept apart from `snapshotUse`: its answer never feeds a run.
const DataOutput = DataPolicy.shape.permittedOutputs.element;
const askedDecision = z.discriminatedUnion("status", [
  z.object({ status: z.literal("blocked"), reason: Id, existingArtifactAction: DataPolicy.shape.existingArtifactAction.nullish() }),
  z.object({ status: z.literal("permitted"), boundary: Dataset.shape.storageBoundary, permittedOutput: DataOutput, binding: DatasetBinding }),
]);
const askedUse = z.object({ dataset: Dataset, snapshot: snapshotMetadata, policy: currentPolicy.nullable(), decision: askedDecision });
const modelList = z.object({ items: z.array(z.object({
  id: z.uuid(), name: z.string().min(1), projectId: Id, organizationId: z.uuid(), version: z.number().int().positive().safe(),
})) });

const savedRun = z.object({
  runId: Digest, manifest: RunManifest, attempt: Attempt, receipt: OutputReceipt.nullable(),
  result: z.object({
    scope: Scope, manifestId: Digest, attemptId: Id, dataVersions: z.array(Id),
    wire: z.object({ runId: Digest, status: Status }),
  }),
});
const committedInput = z.record(z.string(), z.json()).refine(value => z.iso.date().safeParse(value.valuationDate).success);
const invalid = { kind: "malformed", status: 200 } as const;

export const datasetRunVersions = new Set(["liquidation-1_0_0", "real-options-1_0_0"]);
export type SnapshotUse = z.infer<typeof snapshotUse>;
export type SnapshotMetadata = z.infer<typeof snapshotMetadata>;
export type DataUseName = z.infer<typeof DataUse>;
export type DataOutputName = z.infer<typeof DataOutput>;
export type SnapshotUseDecision = z.infer<typeof askedUse> & { asked: { use: DataUseName; output: DataOutputName } };

/** The five uses and five outputs the owner service decides on, in its own terms. It has no notion of reader, place or purpose. */
export const DATA_USE_WORDS: Record<DataUseName, string> = {
  training: "Training a model",
  evaluation: "Evaluating a model",
  synthetic_release: "Releasing synthetic data",
  derived_artifact: "Producing a derived result, such as a valuation",
  marketplace_redistribution: "Redistribution through a marketplace",
};
export const DATA_OUTPUT_WORDS: Record<DataOutputName, string> = {
  commitment: "A commitment: a digest of the data, not the data",
  aggregate_metrics: "Aggregate figures",
  synthetic_records: "Synthetic records",
  derived_artifact: "A derived result",
  raw_records: "The raw records",
};
export const DATA_USES = DataUse.options;
export const DATA_OUTPUTS = DataOutput.options;
export type RunContext = { scope: Scope; versionId: string; definitionId: string; modelId: string; modelVersion: number };
export type RunSubmission = z.infer<typeof savedRun>;

const control = "/api/control/v1";
const project = (scope: Scope) => `${control}/projects/${encodeURIComponent(scope.projectId)}`;
const datasets = (scope: Scope) => project(scope) + "/datasets";
const dataset = (scope: Scope, id: string) => datasets(scope) + "/" + encodeURIComponent(id);
const sameScope = (left: Scope, right: Scope) => left.tenantId === right.tenantId && left.projectId === right.projectId;

async function read<T>(path: string, schema: z.ZodType<T>, signal: AbortSignal, fetcher: typeof fetch): Promise<Outcome<T>> {
  try {
    const response = await fetcher(path, { cache: "no-store", signal });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return { kind: failureFor(response.status), status: response.status };
    }
    const parsed = schema.safeParse(await response.json().catch(() => null));
    return parsed.success ? { kind: "ok", data: parsed.data } : invalid;
  } catch (error) {
    if (signal.aborted) throw error;
    return { kind: "unavailable", status: null };
  }
}

export function readDatasetRunAccess(signal: AbortSignal, fetcher = fetch) {
  return read("/api/workspace/access", workspaceAccess, signal, fetcher);
}

export async function readDatasetRunModels(scope: Scope, signal: AbortSignal, fetcher = fetch) {
  const response = await read(control + "/models", modelList, signal, fetcher);
  if (response.kind !== "ok") return response;
  return { kind: "ok", data: response.data.items.filter(row => row.organizationId === scope.tenantId && row.projectId === scope.projectId) } as const;
}

export async function readRunDatasets(scope: Scope, after: string | null, signal: AbortSignal, fetcher = fetch) {
  const response = await read(datasets(scope) + pageQuery(after), availableDatasets, signal, fetcher);
  if (response.kind !== "ok") return response;
  const rows = response.data.datasets;
  if (rows.some(row => !sameScope(row.scope, scope)) || !validPage(rows, after, response.data.next)) return invalid;
  return response;
}

export async function readRunSnapshots(scope: Scope, id: string, after: string | null, signal: AbortSignal, fetcher = fetch) {
  const response = await read(dataset(scope, id) + pageQuery(after), versions, signal, fetcher);
  if (response.kind !== "ok") return response;
  const { dataset: source, snapshots, next } = response.data;
  if (!sameScope(source.scope, scope) || source.id !== id || snapshots.some(row => row.datasetId !== id)
      || !validPage(snapshots, after, next)) return invalid;
  return response;
}

function pageQuery(after: string | null) {
  return after ? "?" + new URLSearchParams({ after }) : "";
}

function validPage(rows: { id: string }[], after: string | null, next: string | null) {
  return rows.every((row, i) => row.id > (i ? rows[i - 1].id : after ?? ""))
    && (next === null || (rows.length === 50 && next === rows.at(-1)?.id));
}

export async function readRunSnapshotUse(scope: Scope, id: string, snapshotId: string, signal: AbortSignal, fetcher = fetch) {
  const query = new URLSearchParams({ snapshotId, use: "derived_artifact", output: "derived_artifact" });
  const response = await read(`${dataset(scope, id)}?${query}`, snapshotUse, signal, fetcher);
  if (response.kind !== "ok") return response;
  const { dataset: source, snapshot, decision: rights, policy } = response.data;
  if (!sameScope(source.scope, scope) || source.id !== id || snapshot.datasetId !== id || snapshot.id !== snapshotId
      || (policy && (!sameScope(policy.scope, scope) || policy.datasetId !== id || policy.providerId !== source.providerId))) return invalid;
  if (rights.status === "permitted") {
    const binding = rights.binding;
    if (!policy || policy.revoked || !policy.permittedUses.includes("derived_artifact") || !policy.permittedOutputs.includes("derived_artifact")
        || rights.boundary !== source.storageBoundary || binding.datasetId !== id || binding.snapshotId !== snapshotId
        || binding.snapshotDigest !== snapshot.snapshotDigest || binding.schemaDigest !== snapshot.schemaDigest
        || binding.policyDigest !== policy.policyDigest) return invalid;
  }
  return response;
}

/**
 * Asks the owner service about one use and output for one snapshot. Read-only: nothing is sent, shared or granted, and
 * the answer is never passed to `prepareDatasetRun`. The same scope, identity and digest checks as the run read apply.
 */
export async function readSnapshotUseDecision(scope: Scope, id: string, snapshotId: string, use: DataUseName, output: DataOutputName,
  signal: AbortSignal, fetcher = fetch): Promise<Outcome<SnapshotUseDecision>> {
  const query = new URLSearchParams({ snapshotId, use, output });
  const response = await read(`${dataset(scope, id)}?${query}`, askedUse, signal, fetcher);
  if (response.kind !== "ok") return response;
  const { dataset: source, snapshot, decision: rights, policy } = response.data;
  if (!sameScope(source.scope, scope) || source.id !== id || snapshot.datasetId !== id || snapshot.id !== snapshotId
      || (policy && (!sameScope(policy.scope, scope) || policy.datasetId !== id || policy.providerId !== source.providerId))) return invalid;
  if (rights.status === "permitted") {
    const binding = rights.binding;
    if (!policy || policy.revoked || !policy.permittedUses.includes(use) || !policy.permittedOutputs.includes(output)
        || rights.permittedOutput !== output || rights.boundary !== source.storageBoundary
        || binding.datasetId !== id || binding.snapshotId !== snapshotId
        || binding.snapshotDigest !== snapshot.snapshotDigest || binding.schemaDigest !== snapshot.schemaDigest
        || binding.policyDigest !== policy.policyDigest) return invalid;
  }
  return { kind: "ok", data: { ...response.data, asked: { use, output } } };
}

export type SnapshotTiming = "available" | "after_valuation_date" | "after_device_clock";

/**
 * The owner service's two time checks on a snapshot, in its order (apps/api/src/dataset-rights.ts, bindFinancialSnapshotInput):
 * an as-of later than the clock is refused first; then the as-of must fall before the first instant after the UTC valuation date.
 * `prepareDatasetRun` calls this without a clock, and the page calls it with this device's clock, so the two cannot differ on the date rule.
 * The device clock is only a hint: the service's own clock decides.
 */
export function snapshotTiming(asOf: string, valuationDate: string | null, deviceNow?: Date): SnapshotTiming {
  const at = Date.parse(asOf);
  if (deviceNow && at > deviceNow.getTime()) return "after_device_clock";
  if (valuationDate !== null && new Date(at).toISOString().slice(0, 10) > valuationDate) return "after_valuation_date";
  return "available";
}

/**
 * One line per snapshot of the loaded page: its timing against the date, and any snapshot ON THE SAME PAGE that names it
 * as the one it corrects. A correction held on another page is not claimed either way.
 */
export function snapshotAvailability(snapshots: Pick<SnapshotMetadata, "id" | "asOf" | "parentSnapshotId">[],
  valuationDate: string | null, deviceNow: Date) {
  return snapshots.map(row => ({
    id: row.id, asOf: row.asOf, corrects: row.parentSnapshotId, timing: snapshotTiming(row.asOf, valuationDate, deviceNow),
    correctedBy: snapshots.filter(other => other.parentSnapshotId === row.id).map(other => ({ id: other.id, asOf: other.asOf })),
  }));
}

/** The UTC valuation date inside the typed input once it parses as the committed input; otherwise null. */
export function inputValuationDate(rawInput: string): string | null {
  try {
    return committedInput.parse(JSON.parse(rawInput)).valuationDate as string;
  } catch {
    return null;
  }
}

export function runSelectionBlock(value: SnapshotUse) {
  if (value.decision.status === "blocked") return value.decision.reason;
  if (value.dataset.storageBoundary === "participant_local") return "participant_local";
  if (value.snapshot.recordCount !== 1) return "single_record_required";
  if (value.snapshot.quality.some(check => check.status !== "passed")) return "quality_not_accepted";
  return null;
}

export function prepareDatasetRun(context: RunContext, selection: SnapshotUse, rawInput: string):
  { error: string } | { body: string; canonicalInput: string } {
  if (!sameScope(context.scope, selection.dataset.scope) || runSelectionBlock(selection)) return { error: "selection_blocked" } as const;
  if (new TextEncoder().encode(rawInput).length > 511 * 1024) return { error: "input_too_large" } as const;
  try {
    const input = committedInput.parse(JSON.parse(rawInput));
    const valuationDate = input.valuationDate as string;
    if (snapshotTiming(selection.snapshot.asOf, valuationDate) === "after_valuation_date") {
      return { error: "dataset_after_valuation_date" } as const;
    }
    const body = canonical({
      datasetSnapshotId: selection.snapshot.id, modelId: context.modelId,
      modelVersion: context.modelVersion, input, proofRequired: false,
    });
    if (new TextEncoder().encode(body).length > 512 * 1024) return { error: "input_too_large" } as const;
    return { body, canonicalInput: canonical(input) };
  } catch {
    return { error: "invalid_committed_input" } as const;
  }
}

export async function submitDatasetRun(context: RunContext, selection: SnapshotUse, rawInput: string, idempotencyKey: string,
  signal: AbortSignal, fetcher = fetch): Promise<{ error: string } | { data: RunSubmission }> {
  const prepared = prepareDatasetRun(context, selection, rawInput);
  if ("error" in prepared) return prepared;
  const recheck = await readRunSnapshotUse(context.scope, selection.dataset.id, selection.snapshot.id, signal, fetcher);
  if (recheck.kind !== "ok") return { error: recheck.kind };
  const current = recheck.data;
  if (selection.decision.status !== "permitted" || current.decision.status !== "permitted" || runSelectionBlock(current)) {
    return { error: "dataset_use_denied" };
  }
  if (canonical(current.decision.binding) !== canonical(selection.decision.binding)) {
    return { error: "dataset_binding_changed" };
  }

  let response: Response;
  try {
    response = await fetcher(`${project(context.scope)}/model-registry/${encodeURIComponent(context.versionId)}/runs`, {
      method: "POST", cache: "no-store", signal, body: prepared.body,
      headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    });
  } catch (error) {
    if (signal.aborted) throw error;
    return { error: "unavailable" };
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const reason = z.object({ error: Id }).safeParse(payload);
    if (response.status === 401) return { error: "signed_out" };
    if (response.status === 403 && (!reason.success || reason.data.error !== "dataset_use_denied")) return { error: "denied" };
    return { error: reason.success ? reason.data.error : failureFor(response.status) };
  }
  const checked = savedRun.safeParse(payload);
  if (!checked.success || ![200, 201].includes(response.status)) return { error: "malformed" };
  const data = checked.data;
  try { await verifyManifest(data.manifest); } catch { return { error: "malformed" }; }
  const { manifest, runId, attempt, result, receipt } = data;
  const parameters = manifest.body.parameters;
  if (!sameScope(manifest.body.scope, context.scope) || manifest.body.modelVersionId !== context.versionId
      || manifest.body.modelDefinitionId !== context.definitionId || parameters.modelId !== context.modelId
      || parameters.modelVersion !== context.modelVersion || parameters.inputSha256 !== await bytesDigest(new TextEncoder().encode(prepared.canonicalInput))
      || "input" in parameters || canonical(manifest.body.datasets) !== canonical([current.decision.binding])
      || !sameScope(result.scope, context.scope) || result.manifestId !== manifest.manifestId
      || result.attemptId !== attempt.id || result.wire.runId !== runId
      || canonical(result.dataVersions) !== canonical([current.snapshot.id])
      || attempt.manifestId !== manifest.manifestId || attempt.runId !== runId
      || (receipt && (!sameScope(receipt.scope, context.scope) || receipt.modelVersionId !== context.versionId ||
        receipt.attemptId !== attempt.id || receipt.manifestId !== manifest.manifestId || receipt.runId !== runId))) return { error: "malformed" };
  return { data };
}

export function datasetHistoryLink(context: RunContext, runId?: string) {
  const query = new URLSearchParams({ project: context.scope.projectId, version: context.versionId, model: context.modelId });
  if (runId) query.set("run", runId);
  return `/workspace/models?${query}`;
}

export async function exportDatasetRunProvenance(run: RunSubmission, signal: AbortSignal, fetcher = fetch):
  Promise<{ error: string } | { filename: string; json: string }> {
  const { manifest, attempt, receipt, runId } = run;
  const { scope, datasets: bindings, modelDefinitionId, modelVersionId, parameters } = manifest.body;
  const [binding] = bindings;
  if (!receipt || bindings.length !== 1 || !binding) return { error: "provenance_unavailable" };

  const current = await readRunSnapshotUse(scope, binding.datasetId, binding.snapshotId, signal, fetcher);
  if (current.kind !== "ok") return { error: current.kind };
  const { dataset, snapshot, decision, policy } = current.data;
  if (decision.status !== "permitted" || !policy || runSelectionBlock(current.data)) {
    return { error: "dataset_use_denied" };
  }
  if (canonical(decision.binding) !== canonical(binding)) return { error: "dataset_binding_changed" };

  // The existing artifact route is the final owner authorization for this receipt.
  try {
    const url = `${project(scope)}/receipts/${encodeURIComponent(receipt.id)}/artifact`;
    const response = await fetcher(url, { cache: "no-store", signal });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return { error: failureFor(response.status) };
    }
    if (response.headers.get("X-Content-SHA256") !== receipt.artifact.sha256) {
      await response.body?.cancel().catch(() => {});
      return { error: "malformed" };
    }
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength !== receipt.artifact.bytes || await bytesDigest(new Uint8Array(bytes)) !== receipt.artifact.sha256) {
      return { error: "malformed" };
    }
  } catch (error) {
    if (signal.aborted) throw error;
    return { error: "unavailable" };
  }

  const provenance = {
    schemaVersion: "gefi.domain.v1",
    kind: "dataset_run_provenance",
    scope,
    run: {
      runId, attemptId: attempt.id, manifestId: manifest.manifestId, modelDefinitionId, modelVersionId,
      workspaceModelId: parameters.modelId, workspaceModelVersion: parameters.modelVersion,
      receiptId: receipt.id, artifactSha256: receipt.artifact.sha256,
    },
    snapshot: {
      ...binding, providerId: dataset.providerId, asOf: snapshot.asOf, interval: snapshot.interval,
      parentSnapshotId: snapshot.parentSnapshotId,
    },
    permittedUse: { use: "derived_artifact", output: decision.permittedOutput, policyVersion: policy.version, expiresAt: policy.expiresAt },
  };
  return { filename: `${runId}-dataset-provenance.json`, json: JSON.stringify(provenance, null, 2) + "\n" };
}
