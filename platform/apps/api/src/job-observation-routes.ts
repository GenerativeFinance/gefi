import type { Context, Hono } from "hono";
import type { Repository } from "@gefi/db";
import { Id } from "@gefi/schemas/domain/common";
import { z } from "zod";
import type { AppEnv } from "./index.js";
import { createJobObservations } from "./job-observations.js";
import { resolveProjectGrants } from "./project-admission.js";

const conflicts = new Set(["job_attempt_binding_unavailable", "job_observation_binding_mismatch",
  "conflicting_duplicate_observation", "attempt_source_binding_conflict"]);
const invalid = new Set(["job_observation_scope_mismatch", "job_observation_identity_mismatch"]);

/** Project-scoped, evidence-only job lifecycle observations (#84). */
export function registerJobObservationRoutes(app: Hono<AppEnv>, repository: Repository) {
  const path = "/v1/projects/:projectId/jobs/:jobId/observations";
  const handle = async (c: Context<AppEnv>, work: (service: ReturnType<typeof createJobObservations>,
    scope: { tenantId: string; projectId: string }, jobId: string) => Promise<{ status: 200 | 201; body: unknown }>) => {
    const principal = c.get("principal");
    if (!principal || repository.kind !== "postgres") return c.json({ error: "job_observations_unavailable" }, 503);
    const parsed = z.object({ projectId: Id, jobId: Id }).safeParse(c.req.param());
    if (!parsed.success) return c.json({ error: "invalid_job_identity" }, 400);
    c.header("Cache-Control", "private, no-store");
    try {
      const { status, body } = await work(createJobObservations(repository, principal, resolveProjectGrants),
        { tenantId: principal.organizationId, projectId: parsed.data.projectId }, parsed.data.jobId);
      return c.json(body, status);
    } catch (error) {
      if (error instanceof z.ZodError) return c.json({ error: "invalid_job_observation" }, 400);
      if (error instanceof Error) {
        if (error.message === "not_found") return c.json({ error: "not_found" }, 404);
        if (conflicts.has(error.message)) return c.json({ error: error.message }, 409);
        if (invalid.has(error.message)) return c.json({ error: error.message }, 422);
      }
      return c.json({ error: "job_observations_unavailable" }, 503);
    }
  };
  app.get(path, c => handle(c, async (service, scope, jobId) => ({ status: 200, body: await service.list(scope, jobId) })));
  app.post(path, c => handle(c, async (service, scope, jobId) => {
    const body = await c.req.json().catch(() => undefined);
    const result = await service.record(scope, jobId, body);
    return { status: result.accepted.length ? 201 : 200, body: result };
  }));
}
