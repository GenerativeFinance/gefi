import type { MemoryStore } from "@gefi/db";
import { manifestVersion, verifyManifest, type RunManifest } from "@gefi/schemas/domain/manifests";

/**
 * #1266: what a new run must record about its inputs before anything is stored.
 *
 * - `admitNewRunManifest` is the store step shared by the run paths. A new result is kept only with a manifest v2 (#1263)
 *   that names at least one input, each with an origin (the v2 schema refuses an input without one). It is called
 *   inside the write transaction before any run, attempt, plan, result or receipt row is added, so a refusal stores
 *   nothing. Manifests stored before the change stay v1 and are read as v1 elsewhere; idempotent returns and replays
 *   of those runs never reach this step.
 * - `requireDataBinding` refuses a run for a model version that declares it needs a dataset snapshot when no snapshot
 *   is bound, before the write transaction starts.
 */
export const RUN_MANIFEST_V2_REQUIRED = "run_manifest_v2_required";
export const DATASET_BINDING_REQUIRED = "dataset_binding_required";

/** A model version's declared data need (#1278 `dataRequirement`): `none`, or a bound dataset `snapshot`. */
export type DataRequirement = "none" | "snapshot";
/** Resolves a registry model version to its declared requirement; undefined when nothing is declared for it. */
export type DataRequirementResolver = (version: { id: string; definitionId: string }) => DataRequirement | undefined;

export async function admitNewRunManifest(
  state: MemoryStore, input: unknown, row: { organizationId: string; projectId: string; createdAt: Date },
): Promise<RunManifest> {
  const manifest = await verifyManifest(input);
  if (manifestVersion(manifest) !== "v2" || !("inputs" in manifest.body) || manifest.body.inputs.length === 0) {
    throw new Error(RUN_MANIFEST_V2_REQUIRED);
  }
  if (!state.runManifests.some(stored => stored.id === manifest.manifestId)) {
    state.runManifests.push({ id: manifest.manifestId, organizationId: row.organizationId, projectId: row.projectId,
      manifest, createdAt: row.createdAt });
  }
  return manifest;
}

export function requireDataBinding(requirement: DataRequirement | undefined, boundSnapshots: number): void {
  if (requirement === "snapshot" && boundSnapshots === 0) throw new Error(DATASET_BINDING_REQUIRED);
}
