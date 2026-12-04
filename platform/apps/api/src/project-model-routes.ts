import type { Hono } from "hono";
import type { Repository } from "@gefi/db";
import { Id } from "@gefi/schemas/domain/common";
import { validateRegistry } from "@gefi/schemas/domain/models";
import catalogue from "../../../packages/schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { z } from "zod";
import type { AppEnv } from "./index.js";
import { resolveProjectGrants } from "./project-admission.js";
import { createRegistryModelVersions } from "./registry-model-versions.js";
import { cashRunService, type CashRunOptions } from "./cash-runs.js";

const catalogueDefinitions = validateRegistry(catalogue);

export function registerProjectModelRoutes(app: Hono<AppEnv>, repository: Repository, cash?: CashRunOptions) {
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
      resolveDefinition: id => catalogueDefinitions.find(item => item.id === id),
      // Catalogue experiments stay subject to a separate full-model approval.
      approveImplementation: () => false,
    });
    try {
      if (!view) {
        const versions = await registry.versions(scope, definitionId);
        return c.json({ definitions: catalogueDefinitions.filter(item => definitionId === undefined || item.id === definitionId)
          .map(({ id, slug, experimentId, name, availability }) => ({ id, slug, experimentId, name, availability })), versions });
      }
      const model = await registry.inspect(scope, view);
      if (capability) {
        if (!definitionId) return c.json({ error: "invalid_model_registry_identity" }, 400);
        return c.json(await registry.capability(scope, definitionId, view, capability));
      }
      const service = cash && cashRunService(repository, principal.organizationId, cash);
      const component = service && model.source && model.evidenceStatus === "bound" &&
        model.source.sourceRevision === cash!.producer.sourceRevision && model.source.sourceDigest === cash!.producer.engineDigest &&
        (await service.discover(principal, projectId)).contexts.some(context => context.registryVersionId === view);
      return c.json({ ...model, exactCash: component ? { status: "available", profile: "deterministic_calendar_cash" } :
        { status: "blocked", reason: model.source ? "cash_context_unavailable" : "accepted_implementation_evidence_unavailable" } });
    } catch (error) {
      if (error instanceof Error && error.message === "not_found") return c.json({ error: "not_found" }, 404);
      if (error instanceof z.ZodError) return c.json({ error: "invalid_model_registry_identity" }, 400);
      return c.json({ error: "model_registry_integrity_unavailable" }, 503);
    }
  });
}
