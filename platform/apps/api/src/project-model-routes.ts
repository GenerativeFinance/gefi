import type { Context, Hono } from "hono";
import type { Repository } from "@gefi/db";
import { Id } from "@gefi/schemas/domain/common";
import { validateRegistry } from "@gefi/schemas/domain/models";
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

const catalogueDefinitions = validateRegistry(catalogue);
const resolveDefinition = (id: string) => catalogueDefinitions.find(item => item.id === id);

export function registerProjectModelRoutes(app: Hono<AppEnv>, repository: Repository, cash?: CashRunOptions, bundles?: AdmissionBundleOptions) {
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
      if (capability) {
        if (!definitionId) return c.json({ error: "invalid_model_registry_identity" }, 400);
        const resolved = await activations.inspect(scope, view, { definitionId, capability });
        return c.json(resolved.capability);
      }
      const { activations: modelActivations } = await activations.inspect(scope, view);
      const service = cash && cashRunService(repository, principal.organizationId, cash);
      const component = service && model.source && model.evidenceStatus === "bound" &&
        model.source.sourceRevision === cash!.producer.sourceRevision && model.source.sourceDigest === cash!.producer.engineDigest &&
        (await service.discover(principal, projectId)).contexts.some(context => context.registryVersionId === view);
      return c.json({ ...model, activations: modelActivations, exactCash: component ? { status: "available", profile: "deterministic_calendar_cash" } :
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
