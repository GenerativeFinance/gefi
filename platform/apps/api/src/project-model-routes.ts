import type { Context, Hono } from "hono";
import type { Repository } from "@gefi/db";
import { authorize, Digest, Id } from "@gefi/schemas/domain/common";
import { validateRegistry } from "@gefi/schemas/domain/models";
import { MODEL_RUN_ERRORS, MODEL_RUN_STATUSES } from "@gefi/schemas/domain/model-contract";
import catalogue from "../../../packages/schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { z } from "zod";
import type { AppEnv } from "./index.js";
import { resolveProjectGrants } from "./project-admission.js";
import { createRegistryModelVersions } from "./registry-model-versions.js";
import { cashRunService, type CashRunOptions } from "./cash-runs.js";
import { AccessError } from "./authorization.js";
import { ActivationRejected, createModelActivations } from "./model-activations.js";
import { adoptAdmissionBundle, BundleRejected, type AdmissionBundleOptions } from "./admission-bundle-adoption.js";
import { bodyLimit } from "hono/body-limit";
import { createDomainAccess } from "./domain-access.js";
import { executeValuation, valuationAvailability, valuationRunHistory } from "./valuation-runs.js";
import { readValuationReplay, replayValuation } from "./valuation-replays.js";
import { supportsValuationVersion, valuationArtifactBytes, type ValuationProducers } from "./valuation-producer.js";

const catalogueDefinitions = validateRegistry(catalogue);
const runRequestBytes = 512 * 1024;
const resolveDefinition = (id: string) => catalogueDefinitions.find(item => item.id === id);

export function registerProjectModelRoutes(app: Hono<AppEnv>, repository: Repository, cash?: CashRunOptions,
  bundles?: AdmissionBundleOptions, valuations?: ValuationProducers) {
  app.get("/v1/projects/:projectId/model-registry/:view?", async c => {
    const principal = c.get("principal");
    if (!principal || repository.kind !== "postgres") return c.json({ error: "model_registry_unavailable" }, 503);
    const parsed = z.object({ projectId: Id, view: Id.optional(), definitionId: Id.optional(), capability: Id.optional() }).safeParse({
      ...c.req.param(), definitionId: c.req.query("definitionId"), capability: c.req.query("capability"),
    });
    if (!parsed.success) return c.json({ error: "invalid_model_registry_identity" }, 400);
    const { projectId, view, definitionId, capability } = parsed.data;
    c.header("Cache-Control", "private, no-store");
    const scope = { tenantId: principal.organizationId, projectId };
    const registry = createRegistryModelVersions(repository, principal, {
      resolveGrants: resolveProjectGrants,
      resolveDefinition,
      // Catalogue experiments stay subject to a separate full-model approval.
      approveImplementation: () => false,
    });
    const activations = createModelActivations(repository, principal, { resolveGrants: resolveProjectGrants, resolveDefinition });
    try {
      if (!view) {
        const versions = await registry.versions(scope, definitionId);
        const active = await activations.project(scope);
        // Catalogue availability is shared and unchanged; project availability comes only from active activations.
        return c.json({ definitions: catalogueDefinitions.filter(item => definitionId === undefined || item.id === definitionId)
          .map(({ id, slug, experimentId, name, availability }) => {
            const capabilities = [...new Set(active.filter(item => item.definitionId === id).map(item => item.capability))].sort();
            return { id, slug, experimentId, name, availability,
              projectAvailability: capabilities.length ? "implemented" : availability, activeCapabilities: capabilities };
          }), versions, activations: active });
      }
      const model = await registry.inspect(scope, view);
      const valuation = supportsValuationVersion(model.version.id)
        ? await createDomainAccess(repository, principal, resolveProjectGrants)(async (state, access) => {
          authorize(access, scope, "models:read");
          return valuationAvailability(state, scope, model.version, resolveDefinition(model.version.definitionId), valuations);
        }, projectId)
        : undefined;
      if (capability) {
        if (!definitionId) return c.json({ error: "invalid_model_registry_identity" }, 400);
        const resolved = await activations.inspect(scope, view, { definitionId, capability });
        return c.json(valuation && capability === "deterministic" && definitionId === model.version.definitionId
          ? { ...resolved.capability, execution: valuation } : resolved.capability);
      }
      const { activations: modelActivations } = await activations.inspect(scope, view);
      const service = cash && cashRunService(repository, principal.organizationId, cash);
      const component = service && model.source && model.evidenceStatus === "bound" &&
        model.source.sourceRevision === cash!.producer.sourceRevision && model.source.sourceDigest === cash!.producer.engineDigest &&
        (await service.discover(principal, projectId)).contexts.some(context => context.registryVersionId === view);
      const stop = component ? await service.executionStop(principal, projectId, view) : null;
      return c.json({ ...model, activations: modelActivations, ...(valuation && { execution: valuation }), exactCash: stop ? { status: "blocked", reason: stop } : component ? { status: "available", profile: "deterministic_calendar_cash" } :
        { status: "blocked", reason: model.source ? "cash_context_unavailable" : "accepted_implementation_evidence_unavailable" } });
    } catch (error) {
      if (error instanceof Error && error.message === "not_found") return c.json({ error: "not_found" }, 404);
      if (error instanceof z.ZodError) return c.json({ error: "invalid_model_registry_identity" }, 400);
      return c.json({ error: "model_registry_integrity_unavailable" }, 503);
    }
  });

  const activationRoute = (handler: (input: {
    scope: { tenantId: string; projectId: string }; versionId: string; activationId?: string; key: string; body: unknown;
    service: ReturnType<typeof createModelActivations>;
  }) => Promise<unknown>, status: 200 | 201) => async (c: Context<AppEnv>) => {
    const principal = c.get("principal");
    if (!principal || repository.kind !== "postgres") return c.json({ error: "model_registry_unavailable" }, 503);
    const parsed = z.object({ projectId: Id, versionId: Id, activationId: z.uuid().optional() }).safeParse(c.req.param());
    if (!parsed.success) return c.json({ error: "invalid_model_registry_identity" }, 400);
    c.header("Cache-Control", "private, no-store");
    const body = await c.req.json().catch(() => undefined);
    const service = createModelActivations(repository, principal, { resolveGrants: resolveProjectGrants, resolveDefinition });
    try {
      return c.json(await handler({ scope: { tenantId: principal.organizationId, projectId: parsed.data.projectId },
        versionId: parsed.data.versionId, activationId: parsed.data.activationId, key: c.req.header("Idempotency-Key") ?? "", body, service }), status);
    } catch (error) {
      if (error instanceof AccessError) return c.json({ error: error.message }, error.status as 403);
      if (error instanceof ActivationRejected) return c.json({ error: error.message, reason: error.reason }, 409);
      if (error instanceof z.ZodError) return c.json({ error: "invalid_model_activation" }, 400);
      if (error instanceof Error) {
        if (error.message === "not_found") return c.json({ error: "not_found" }, 404);
        if (error.message === "idempotency_key_required") return c.json({ error: error.message }, 400);
        if (["idempotency_conflict", "activation_exists"].includes(error.message)) return c.json({ error: error.message }, 409);
      }
      return c.json({ error: "model_registry_integrity_unavailable" }, 503);
    }
  };
  app.post("/v1/projects/:projectId/model-registry/:versionId/activations", activationRoute(
    ({ service, scope, versionId, key, body }) => service.activate(scope, versionId, key, body), 201));
  app.post("/v1/projects/:projectId/model-registry/:versionId/activations/:activationId/revocations", activationRoute(
    ({ service, scope, versionId, activationId, body }) => service.revoke(scope, versionId, activationId!, body), 200));

  // What a screen needs to offer, run and draw one version of this project, read from the pinned declaration.
  app.get("/v1/projects/:projectId/model-registry/:versionId/contract", async c => {
    const principal = c.get("principal");
    if (!principal || repository.kind !== "postgres") return c.json({ error: "model_registry_unavailable" }, 503);
    const parsed = z.object({ projectId: Id, versionId: Id }).safeParse(c.req.param());
    if (!parsed.success) return c.json({ error: "invalid_model_registry_identity" }, 400);
    c.header("Cache-Control", "private, no-store");
    const { projectId, versionId } = parsed.data, scope = { tenantId: principal.organizationId, projectId };
    const registry = createRegistryModelVersions(repository, principal, { resolveGrants: resolveProjectGrants, resolveDefinition, approveImplementation: () => false });
    try {
      const { version, evidenceStatus } = await registry.inspect(scope, versionId);
      if (!supportsValuationVersion(version.id)) return c.json({ error: "valuation_version_unsupported" }, 409);
      const contract = valuations?.get(version.id)?.contract;
      if (!contract) return c.json({ error: "valuation_runtime_unavailable" }, 503);
      const execution = await createDomainAccess(repository, principal, resolveProjectGrants)(async (state, access) => {
        authorize(access, scope, "models:read");
        return valuationAvailability(state, scope, version, resolveDefinition(version.definitionId), valuations);
      }, projectId);
      // A contract that is not this version's own declaration would describe other inputs and results.
      if (execution.status === "blocked" && execution.reason === "valuation_version_binding_mismatch") return c.json({ error: execution.reason }, 409);
      const runs = `/v1/projects/${projectId}/model-registry/${versionId}/runs`;
      return c.json({ id: version.id, version: version.version, evidenceStatus, execution, contract,
        run: { path: runs, idempotencyKeyRequired: true, maxRequestBytes: runRequestBytes, maxArtifactBytes: valuationArtifactBytes,
          statuses: MODEL_RUN_STATUSES, errors: MODEL_RUN_ERRORS },
        stored: { history: runs, replays: `${runs}/{runId}/replays`, artifactResultField: "output" } });
    } catch (error) {
      if (error instanceof Error && error.message === "not_found") return c.json({ error: "not_found" }, 404);
      return c.json({ error: "model_registry_integrity_unavailable" }, 503);
    }
  });

  app.get("/v1/projects/:projectId/model-registry/:versionId/runs", async c => {
    const principal = c.get("principal");
    if (!principal || repository.kind !== "postgres") return c.json({ error: "model_registry_unavailable" }, 503);
    c.header("Cache-Control", "private, no-store");
    const hasRepeatedParameter = Object.values(c.req.queries()).some(values => values.length > 1);
    const params = z.object({ projectId: Id, versionId: Id }).safeParse(c.req.param());
    const query = z.strictObject({ modelId: z.uuid(), scenarioId: z.uuid().optional(), after: Digest.optional(),
      limit: z.coerce.number().int().min(1).max(50).default(25) }).safeParse(c.req.query());
    if (hasRepeatedParameter || !params.success || !query.success) return c.json({ error: "invalid_valuation_history_query" }, 400);
    const { projectId, versionId } = params.data;
    const scope = { tenantId: principal.organizationId, projectId };
    try {
      return c.json(await valuationRunHistory(repository, principal, scope, versionId, query.data));
    } catch (error) {
      if (error instanceof Error && error.message === "not_found") return c.json({ error: "not_found" }, 404);
      return c.json({ error: "valuation_integrity_unavailable" }, 503);
    }
  });

  app.post("/v1/projects/:projectId/model-registry/:versionId/runs",
    bodyLimit({ maxSize: runRequestBytes, onError: c => c.json({ error: "valuation_request_too_large" }, MODEL_RUN_ERRORS.valuation_request_too_large) }), async c => {
      const principal = c.get("principal");
      if (!principal || repository.kind !== "postgres") return c.json({ error: "valuation_runtime_unavailable" }, 503);
      c.header("Cache-Control", "private, no-store");
      try {
        const projectId = Id.parse(c.req.param("projectId"));
        const versionId = Id.parse(c.req.param("versionId"));
        const scope = { tenantId: principal.organizationId, projectId };
        const key = c.req.header("Idempotency-Key") ?? "";
        const body = await c.req.json().catch(() => undefined);
        const run = await executeValuation(repository, principal, scope, versionId, key, body, valuations, resolveDefinition, c.req.raw.signal);
        const artifact = run.receipt ? { ...run.receipt.artifact, uri: `/v1/projects/${projectId}/receipts/${run.receipt.id}/artifact` } : null;
        return c.json({ ...run, runId: run.attempt.runId, artifact }, run.replayed ? 200 : 201);
      } catch (error) {
        const reason = error instanceof Error ? error.message : "";
        const code = error instanceof z.ZodError || ["idempotency_key_required", "noncanonical_number"].includes(reason) ? "invalid_valuation_request"
          : Object.hasOwn(MODEL_RUN_ERRORS, reason) ? reason as keyof typeof MODEL_RUN_ERRORS : "valuation_integrity_unavailable";
        return c.json({ error: code }, MODEL_RUN_ERRORS[code]);
      }
    });

  // #1265: replay one stored valuation run. The stored run is read, never changed.
  const replayRoute = (status: (view: Awaited<ReturnType<typeof replayValuation>>) => 200 | 202 | 422 | 503,
    handler: (c: Context<AppEnv>, principal: NonNullable<AppEnv["Variables"]["principal"]>, scope: { tenantId: string; projectId: string },
      versionId: string, runId: string) => ReturnType<typeof replayValuation>) => async (c: Context<AppEnv>) => {
    const principal = c.get("principal");
    if (!principal || repository.kind !== "postgres") return c.json({ error: "valuation_runtime_unavailable" }, 503);
    c.header("Cache-Control", "private, no-store");
    try {
      const { projectId, versionId, runId } = z.object({ projectId: Id, versionId: Id, runId: Digest }).parse(
        { projectId: c.req.param("projectId"), versionId: c.req.param("versionId"), runId: c.req.param("runId") });
      const view = await handler(c, principal, { tenantId: principal.organizationId, projectId }, versionId, runId);
      return c.json(view, status(view));
    } catch (error) {
      const reason = error instanceof Error ? error.message : "";
      if (reason === "not_found") return c.json({ error: reason }, 404);
      if (error instanceof z.ZodError || ["idempotency_key_required", "noncanonical_number"].includes(reason)) {
        return c.json({ error: "invalid_valuation_replay_request" }, 400);
      }
      if (reason === "dataset_use_denied") return c.json({ error: reason }, 403);
      if (["idempotency_conflict", "replay_input_already_stored", "valuation_output_unavailable"].includes(reason)) return c.json({ error: reason }, 409);
      if (reason === "valuation_runtime_unavailable") return c.json({ error: reason }, 503);
      return c.json({ error: "valuation_integrity_unavailable" }, 503);
    }
  };
  app.post("/v1/projects/:projectId/model-registry/:versionId/runs/:runId/replays",
    bodyLimit({ maxSize: 512 * 1024, onError: c => c.json({ error: "valuation_request_too_large" }, 413) }), replayRoute(
      ({ completedAt, replay }) => completedAt === null ? 202 : replay.status === "blocked" ? 503 : replay.status === "failed" ? 422 : 200,
      async (c, principal, scope, versionId, runId) => replayValuation(repository, principal, scope, versionId, runId,
        c.req.header("Idempotency-Key") ?? "", await c.req.json().catch(() => undefined), valuations)));
  app.get("/v1/projects/:projectId/model-registry/:versionId/runs/:runId/replays/:replayId", replayRoute(() => 200,
    async (c, principal, scope, versionId, runId) => readValuationReplay(repository, principal, scope, versionId, runId,
      z.uuid().parse(c.req.param("replayId")))));

  // Operator adoption of the financial tier's exported GF-M admission bundle (the exact retrieved bytes) into one project.
  const bundleBytes = 512 * 1024;
  app.post("/v1/projects/:projectId/model-evidence/admission-bundles",
    bodyLimit({ maxSize: bundleBytes, onError: c => c.json({ error: "admission_bundle_too_large" }, 413) }), async c => {
      const principal = c.get("principal");
      if (!principal || repository.kind !== "postgres" || !bundles) return c.json({ error: "admission_bundle_adoption_unavailable" }, 503);
      const projectId = Id.safeParse(c.req.param("projectId"));
      const expected = c.req.header("X-Content-SHA256");
      if (!projectId.success || (expected !== undefined && !/^[a-f0-9]{64}$/.test(expected))) {
        return c.json({ error: "invalid_admission_bundle_request" }, 400);
      }
      c.header("Cache-Control", "private, no-store");
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      try {
        const adopted = await adoptAdmissionBundle(repository, principal, bundles,
          { tenantId: principal.organizationId, projectId: projectId.data }, bytes, expected);
        return c.json(adopted, adopted.status === "adopted" ? 201 : 200);
      } catch (error) {
        if (error instanceof BundleRejected) return c.json({ error: error.message, reason: error.reason }, error.reason === "conflicting_adoption" ? 409 : 422);
        if (error instanceof AccessError) return c.json({ error: error.message }, error.status as 403);
        if (error instanceof Error && error.message === "not_found") return c.json({ error: "not_found" }, 404);
        return c.json({ error: "model_registry_integrity_unavailable" }, 503);
      }
    });
}
