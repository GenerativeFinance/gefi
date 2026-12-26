// #1276: an owner or admin adds a model version that GeFi has approved to one project. Approved means that the version is in
// this release's pinned producer list (`valuation-producer.ts`). The caller names it and the evidence already adopted into
// the project; every other field comes from the pinned producer and that evidence. Adding a version activates nothing.
import type { Context, Hono } from "hono";
import type { Repository } from "@gefi/db";
import { Id } from "@gefi/schemas/domain/common";
import { validateRegistry } from "@gefi/schemas/domain/models";
import catalogue from "../../../packages/schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { z } from "zod";
import { AccessError } from "./authorization.js";
import type { AppEnv } from "./index.js";
import { resolveProjectGrants } from "./project-admission.js";
import { createRegistryModelVersions } from "./registry-model-versions.js";
import type { ValuationProducers } from "./valuation-producer.js";

const definitions = validateRegistry(catalogue);
const definition = (id: string) => definitions.find(item => item.id === id);
const VersionRequest = z.strictObject({ experimentResultId: Id });
const REFUSED = ["model_version_exists", "model_version_evidence_unavailable"];

export function registerModelVersionRoutes(app: Hono<AppEnv>, repository: Repository, producers?: ValuationProducers) {
  const route = (work: (c: Context<AppEnv>, registry: ReturnType<typeof createRegistryModelVersions>,
    scope: { tenantId: string; projectId: string }, approved: ValuationProducers) => Promise<Response>) => async (c: Context<AppEnv>) => {
    const principal = c.get("principal"), projectId = Id.safeParse(c.req.param("projectId"));
    if (!principal || repository.kind !== "postgres") return c.json({ error: "model_registry_unavailable" }, 503);
    if (!producers) return c.json({ error: "valuation_runtime_unavailable" }, 503);
    if (!projectId.success) return c.json({ error: "not_found" }, 404);
    c.header("Cache-Control", "private, no-store");
    const registry = createRegistryModelVersions(repository, principal,
      { resolveGrants: resolveProjectGrants, resolveDefinition: definition, approveImplementation: () => false });
    try {
      return await work(c, registry, { tenantId: principal.organizationId, projectId: projectId.data }, producers);
    } catch (error) {
      if (error instanceof AccessError) return c.json({ error: error.message }, error.status);
      if (error instanceof Error && error.message === "not_found") return c.json({ error: "not_found" }, 404);
      if (error instanceof Error && REFUSED.includes(error.message)) return c.json({ error: error.message }, 409);
      return c.json({ error: "model_registry_integrity_unavailable" }, 503);
    }
  };

  app.get("/v1/projects/:projectId/approved-model-versions", route(async (c, registry, scope, approved) => {
    const present = new Set((await registry.versions(scope)).map(version => version.id));
    return c.json({ items: [...approved].map(([id, { definitionId, tag }]) =>
      ({ id, definitionId, name: definition(definitionId)?.name ?? null, version: tag, inProject: present.has(id) })) });
  }));

  app.post("/v1/projects/:projectId/model-registry/:versionId", route(async (c, registry, scope, approved) => {
    const versionId = c.req.param("versionId")!, producer = approved.get(versionId);
    const body = VersionRequest.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "validation_failed" }, 400);
    // An unknown project answers as such before the list of approved versions does.
    await registry.versions(scope);
    if (!producer) return c.json({ error: "model_version_not_approved" }, 409);
    const { version, added } = await registry.addApproved(scope, { ...producer, id: versionId }, body.data.experimentResultId);
    return c.json(version, added ? 201 : 200);
  }));
}
