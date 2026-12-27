// #1543: the model-use register over HTTP. Every rule lives in model-use.ts; a route only names the caller and the project.
import type { Repository } from "@gefi/db";
import { Id } from "@gefi/schemas/domain/common";
import { validateRegistry } from "@gefi/schemas/domain/models";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import catalogue from "../../../packages/schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { AccessError } from "./authorization.js";
import type { AppEnv } from "./index.js";
import { createModelUses, ModelUseRejected } from "./model-use.js";
import { resolveProjectGrants } from "./project-admission.js";

const definitions = validateRegistry(catalogue);
const resolveDefinition = (id: string) => definitions.find(item => item.id === id);
type Uses = ReturnType<typeof createModelUses>;
type Scope = { tenantId: string; projectId: string };
type Request = { uses: Uses; scope: Scope; id: string; key: string; body: unknown };

export function registerModelUseRoutes(app: Hono<AppEnv>, repository: Repository) {
  const route = (work: (request: Request) => Promise<unknown>, { status = 200, keyed = false }: { status?: 200 | 201; keyed?: boolean } = {}) => async (c: Context<AppEnv>) => {
    c.header("Cache-Control", "private, no-store");
    const principal = c.get("principal");
    if (!principal || repository.kind !== "postgres") return c.json({ error: "model_uses_unavailable" }, 503);
    const names = z.object({ projectId: Id, id: z.uuid().optional() }).safeParse(c.req.param());
    if (!names.success) return c.json({ error: "invalid_model_use_request" }, 400);
    const key = c.req.header("Idempotency-Key") ?? "";
    if (keyed && !key) return c.json({ error: "idempotency_key_required" }, 400);
    const body: unknown = c.req.method === "GET" ? undefined : await c.req.json().catch(() => undefined);
    const uses = createModelUses(repository, principal, { resolveGrants: resolveProjectGrants, resolveDefinition });
    try {
      const scope = { tenantId: principal.organizationId, projectId: names.data.projectId };
      return c.json(await work({ uses, scope, id: names.data.id ?? "", key, body }) as object, status);
    } catch (error) {
      if (error instanceof AccessError) return c.json({ error: error.message }, error.status as 403);
      if (error instanceof ModelUseRejected) return c.json({ error: error.message, reason: error.reason }, 409);
      if (error instanceof z.ZodError) return c.json({ error: "invalid_model_use_request" }, 400);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "not_found") return c.json({ error: reason }, 404);
      if (reason === "idempotency_conflict") return c.json({ error: reason }, 409);
      return c.json({ error: "model_uses_unavailable" }, 503);
    }
  };
  const base = "/v1/projects/:projectId/model-uses";

  app.use(`${base}/*`, bodyLimit({ maxSize: 128 * 1024, onError: c => c.json({ error: "model_use_request_too_large" }, 413) }));
  app.get(base, route(async ({ uses, scope }) => ({ uses: await uses.list(scope) })));
  app.post(base, route(({ uses, scope, key, body }) => uses.register(scope, key, body), { status: 201, keyed: true }));
  app.post(`${base}/thresholds`, route(({ uses, scope, body }) => uses.registerThresholds(scope, body), { status: 201 }));
  app.post(`${base}/releases/:id/issue`, route(({ uses, scope, id }) => uses.release(scope, id)));
  app.get(`${base}/:id`, route(({ uses, scope, id }) => uses.inspect(scope, id)));
  app.post(`${base}/:id/observations`, route(({ uses, scope, id, key, body }) => uses.observe(scope, id, key, body), { status: 201, keyed: true }));
  app.post(`${base}/:id/releases`, route(({ uses, scope, id, key, body }) => uses.scheduleRelease(scope, id, key, body), { status: 201, keyed: true }));
  app.post(`${base}/:id/validations`, route(({ uses, scope, id, body }) => uses.validate(scope, id, body), { status: 201 }));
  app.post(`${base}/:id/reinstatements`, route(({ uses, scope, id, body }) => uses.reinstate(scope, id, body), { status: 201 }));
  app.post(`${base}/:id/suspensions`, route(({ uses, scope, id, body }) => uses.suspend(scope, id, body), { status: 201 }));
  app.post(`${base}/:id/remediations`, route(({ uses, scope, id, body }) => uses.remediate(scope, id, body), { status: 201 }));
  app.post(`${base}/:id/dissents`, route(({ uses, scope, id, body }) => uses.dissent(scope, id, body), { status: 201 }));
  // A POST because asking for an unapproved purpose is recorded against the use.
  app.post(`${base}/:id/presentations`, route(({ uses, scope, id, body }) => uses.present(scope, id, body)));
}
