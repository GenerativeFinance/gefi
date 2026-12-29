import type { Hono } from "hono";
import type { Repository } from "@gefi/db";
import { Digest, Id } from "@gefi/schemas/domain/common";
import { DataPolicy, DataUse } from "@gefi/schemas/domain/datasets";
import type { AppEnv } from "./index.js";
import { matchesCurrentDatasetBindings } from "./dataset-rights.js";
import { createExperimentEvidenceRepository, ExperimentHistoryQuery } from "./experiment-evidence.js";
import { createProvisionedDatasetRepository, currentCashManifestPolicy, discoverProjectIds, resolveProjectGrants } from "./project-admission.js";
import { createRunManifestRepository, type RunManifestServices } from "./run-manifests.js";
import { scopedDomainId } from "./domain-access.js";
import { z } from "zod";
import { valuationExecution } from "./valuation-runs.js";
import { runWarnings } from "./run-warnings.js";
import { ReviewScope, SubjectKind } from "@gefi/schemas/domain/evidence-bundle";
import { AccessError } from "./authorization.js";
import { exportEvidence, type EvidenceExportOptions } from "./evidence-exports.js";

const exportPath = z.object({ projectId: Id, kind: SubjectKind, subjectId: Id });
const exportQuery = z.strictObject({ scope: ReviewScope });
const datasetPath = z.object({ projectId: Id, datasetId: Id.optional() });
const datasetQuery = z.strictObject({ after: Id.optional(), snapshotId: Id.optional(),
  use: DataUse.optional(), output: DataPolicy.shape.permittedOutputs.element.optional() });

// #82: the model and scenario identity a valuation run was admitted under, read back from its verified manifest so a
// reopened run names exactly what it ran. Only the identity is returned, never the run's input. A reader without
// models:read is told the pin is withheld rather than shown an absent one.
const valuationPin = z.object({
  modelId: z.uuid(), modelVersion: z.number().int().positive().safe(), modelSnapshotDigest: Digest,
  scenario: z.object({ scenarioId: z.uuid() }).optional(),
});
export type RunPin =
  | { status: "pinned"; modelId: string; modelVersion: number; modelSnapshotDigest: string; scenarioId: string | null }
  | { status: "withheld"; reason: "models_read_required" }
  | { status: "not_pinned" };
export function runPin(parameters: Record<string, unknown>, modelsReadable: boolean): RunPin {
  if (parameters.execution !== valuationExecution) return { status: "not_pinned" };
  const pin = valuationPin.safeParse(parameters);
  if (!pin.success) throw new Error("run_binding_mismatch");
  if (!modelsReadable) return { status: "withheld", reason: "models_read_required" };
  const { modelId, modelVersion, modelSnapshotDigest, scenario } = pin.data;
  return { status: "pinned", modelId, modelVersion, modelSnapshotDigest, scenarioId: scenario?.scenarioId ?? null };
}

export function projectEvidenceServices(repository: Repository): RunManifestServices {
  return {
    resolveGrants: resolveProjectGrants,
    checkBindings: () => false,
    async approveArtifactRead(state, actor, manifest, receipt) {
      const { body } = manifest;
      if (receipt && [...state.cashReplays, ...state.valuationReplays].some(row => row.organizationId === body.scope.tenantId &&
        row.projectId === body.scope.projectId && row.outputReceiptId === scopedDomainId(row.projectId, receipt.id))) {
        const grants = resolveProjectGrants(state, actor, body.scope.projectId);
        if (!grants.projectIds.includes(body.scope.projectId) || !grants.permissions.includes("replay:read")) return false;
      }
      if (body.parameters.execution === valuationExecution) {
        const grants = resolveProjectGrants(state, actor, body.scope.projectId);
        return grants.projectIds.includes(body.scope.projectId) && grants.permissions.includes("models:read") &&
          (body.datasets.length === 0 || (grants.permissions.includes("datasets:read") &&
            matchesCurrentDatasetBindings(state, body.scope, body.datasets, "derived_artifact", "derived_artifact", new Date()))) &&
          state.models.some(model => model.id === body.parameters.modelId && model.organizationId === body.scope.tenantId &&
            model.projectId === body.scope.projectId);
      }
      return await currentCashManifestPolicy(state, actor, manifest) &&
        matchesCurrentDatasetBindings(state, body.scope, body.datasets, "derived_artifact", "derived_artifact", new Date());
    },
    readPermittedArtifact: (scope, reference, limitBytes, receiptId) => repository.transaction(scope.tenantId, async state => {
      const report = receiptId && state.runOutputArtifacts.find(row =>
        row.id === scopedDomainId(scope.projectId, receiptId) && row.projectId === scope.projectId && row.organizationId === scope.tenantId);
      if (report) {
        if (report.artifactId !== reference.id || Buffer.byteLength(report.content) !== reference.bytes ||
          reference.bytes > limitBytes) throw new Error("artifact_digest_or_size_mismatch");
        return Buffer.from(report.content);
      }
      const artifact = state.artifacts.find(item => item.id === reference.id && item.organizationId === scope.tenantId);
      if (!artifact) throw new Error("artifact_bytes_unavailable");
      if (artifact.sha256 !== reference.sha256 || artifact.mediaType !== reference.mediaType ||
        Buffer.byteLength(artifact.content) !== reference.bytes || reference.bytes > limitBytes) {
        throw new Error("artifact_digest_or_size_mismatch");
      }
      return Buffer.from(artifact.content);
    }),
  };
}

export function registerProjectEvidenceRoutes(app: Hono<AppEnv>, repository: Repository, exports: EvidenceExportOptions = {}) {
  const services = projectEvidenceServices(repository);
  app.get("/v1/projects", c => {
    const principal = c.get("principal");
    if (!principal || repository.kind !== "postgres") return c.json({ error: "project_access_unavailable" }, 503);
    return c.json({ organizationId: principal.organizationId, projectIds: discoverProjectIds(c.get("store"), principal) });
  });

  app.get("/v1/projects/:projectId/datasets/:datasetId?", async c => {
    const principal = c.get("principal");
    if (!principal || repository.kind !== "postgres") return c.json({ error: "dataset_metadata_unavailable" }, 503);
    c.header("Cache-Control", "private, no-store");
    const params = datasetPath.safeParse(c.req.param());
    const query = datasetQuery.safeParse(c.req.query());
    if (!params.success || !query.success) return c.json({ error: "invalid_dataset_query" }, 400);
    const { projectId, datasetId } = params.data;
    const { after, snapshotId, use, output } = query.data;
    if (Boolean(use) !== Boolean(output) || ((snapshotId || use) && !datasetId) ||
        (use && !snapshotId) || (after && snapshotId)) return c.json({ error: "invalid_dataset_query" }, 400);
    try {
      const scope = { tenantId: principal.organizationId, projectId };
      const datasets = createProvisionedDatasetRepository(repository, principal);
      const data = datasetId ? await datasets.describe(scope, datasetId, {
        after, snapshotId, request: use && output ? { use, output } : undefined,
      }) : await datasets.discover(scope, after);
      return c.json(data);
    } catch (error) {
      if (error instanceof Error && error.message === "not_found") return c.json({ error: "not_found" }, 404);
      return c.json({ error: "dataset_metadata_integrity_unavailable" }, 503);
    }
  });

  // #1267: one approved result with its records and summary, in an archive a recipient can check offline.
  app.get("/v1/projects/:projectId/evidence-exports/:kind/:subjectId", async c => {
    const principal = c.get("principal");
    if (!principal || repository.kind !== "postgres") return c.json({ error: "evidence_exports_unavailable" }, 503);
    c.header("Cache-Control", "private, no-store");
    const path = exportPath.safeParse(c.req.param()), query = exportQuery.safeParse(c.req.query());
    if (!path.success || !query.success) return c.json({ error: "invalid_evidence_export_request" }, 400);
    const { projectId, kind, subjectId } = path.data;
    try {
      const pack = await exportEvidence(repository, principal, { tenantId: principal.organizationId, projectId }, { kind, id: subjectId }, query.data.scope, exports);
      return c.body(new Uint8Array(pack.archive), 200, {
        "Content-Type": "application/x-tar", "Content-Disposition": `attachment; filename="evidence-${pack.bundleDigest.slice(0, 16)}.tar"`,
        "X-Content-SHA256": pack.sha256, "X-Contents-SHA256": pack.contentsSha256, "X-Bundle-Digest": pack.bundleDigest,
        ETag: `"sha256-${pack.sha256}"`, "X-Content-Type-Options": "nosniff",
      });
    } catch (error) {
      if (error instanceof AccessError) return c.json({ error: error.message }, error.status);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "not_found") return c.json({ error: reason }, 404);
      if (["evidence_protocol_unavailable", "evidence_output_unavailable"].includes(reason)) return c.json({ error: reason }, 503);
      return c.json({ error: "evidence_integrity_unavailable" }, 503);
    }
  });

  app.get("/v1/projects/:projectId/:resource/:resourceId/:view?", async (c, next) => {
    // Jobs have their own routes, and some are registered after this one.
    if (c.req.param("resource") === "jobs") return next();
    const principal = c.get("principal");
    if (!principal || repository.kind !== "postgres") return c.json({ error: "project_evidence_unavailable" }, 503);
    c.header("Cache-Control", "private, no-store");
    try {
      const scope = { tenantId: principal.organizationId, projectId: Id.parse(c.req.param("projectId")) };
      const { resource, resourceId, view } = c.req.param();
      const id = Id.parse(resourceId);
      const runs = createRunManifestRepository(repository, principal, services);
      const evidence = createExperimentEvidenceRepository(repository, principal, services);
      if (resource === "runs" && !view) {
        const { runId, manifest, attempts, modelsReadable } = await runs.run(scope, id);
        const { modelDefinitionId, modelVersionId, sourceRevision, sourceDigest, environmentDigest, requestedAssurance } = manifest.body;
        const pin = runPin(manifest.body.parameters, modelsReadable);
        return c.json({ runId, manifestId: manifest.manifestId, modelDefinitionId, modelVersionId, sourceRevision,
          sourceDigest, environmentDigest, requestedAssurance, pin, attempts,
          // #1292: the inputs a pinned valuation run stored, under the permission its model needs. A run on a dataset snapshot
          // stores only the input's digest, so there is nothing to return.
          input: pin.status === "pinned" ? manifest.body.parameters.input ?? null : null,
          // #1266: where each input came from. A version 1 manifest did not record it, so the answer is null, not a guess.
          inputs: "inputs" in manifest.body ? manifest.body.inputs.map(({ name, origin, asOf }) => ({ name, origin, asOf })) : null });
      }
      if (resource === "attempts" && !view) return c.json(await runs.attemptRecord(scope, id));
      if (resource === "receipts" && !view) return c.json(await runs.receipt(scope, id));
      if (resource === "receipts" && view === "artifact") {
        const { receipt, bytes } = await runs.retrieve(scope, id);
        return c.body(new Uint8Array(bytes), 200, {
          "Content-Type": receipt.artifact.mediaType, "Content-Disposition": "attachment",
          "X-Content-SHA256": Digest.parse(receipt.artifact.sha256),
          ETag: `"sha256-${receipt.artifact.sha256}"`, "X-Content-Type-Options": "nosniff",
        });
      }
      if (resource === "receipts" && view === "warnings") {
        // #82: the same authorized, digest-checked read as the artifact view; only the producer's warnings are returned.
        const { receipt, bytes } = await runs.retrieve(scope, id);
        // The reopened warning names the admitted manifest and model revision it was produced under.
        return c.json({ receiptId: receipt.id, runId: receipt.runId, attemptId: receipt.attemptId,
          manifestId: receipt.manifestId, modelVersionId: receipt.modelVersionId,
          artifactSha256: receipt.artifact.sha256, ...runWarnings(bytes, receipt.artifact.mediaType) });
      }
      if (resource === "evidence" && !view) return c.json(await evidence.get(scope, id));
      if (resource === "experiments" && !view) {
        // Without a query the answer stays what it was before #2313: the whole history in one list.
        if (Object.keys(c.req.query()).length === 0) return c.json({ results: await evidence.history(scope, id) });
        const query = ExperimentHistoryQuery.safeParse(c.req.query());
        return query.success ? c.json(await evidence.historyPage(scope, id, query.data)) : c.json({ error: "invalid_experiment_query" }, 400);
      }
      if (resource === "evidence" && view === "publication") {
        return c.json(await evidence.publication(scope, id, async (state, actor, manifest) =>
          await currentCashManifestPolicy(state, actor, manifest) &&
          matchesCurrentDatasetBindings(state, scope, manifest.body.datasets, "marketplace_redistribution", "aggregate_metrics", new Date())));
      }
      return c.json({ error: "not_found" }, 404);
    } catch (error) {
      if (error instanceof z.ZodError &&
        (!Id.safeParse(c.req.param("resourceId")).success || !Id.safeParse(c.req.param("projectId")).success)) return c.json({ error: "invalid_evidence_identity" }, 400);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "not_found") return c.json({ error: "not_found" }, 404);
      if (reason === "artifact_use_denied" || reason === "publication_use_denied") return c.json({ error: reason }, 403);
      if (reason === "artifact_bytes_unavailable") return c.json({ error: reason }, 503);
      return c.json({ error: "evidence_integrity_unavailable" }, 503);
    }
  });
}
