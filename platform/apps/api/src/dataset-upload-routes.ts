// HTTP routes for uploaded files in quarantine (#1536). Each request builds the service for the verified caller, and the service checks the
// project grants in its own transaction.
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Repository } from "@gefi/db";
import { UPLOAD_LIMITS } from "@gefi/schemas/domain/ledger-upload";
import { z } from "zod";
import type { AppEnv } from "./index.js";
import { AccessError } from "./authorization.js";
import { createDatasetUploads } from "./dataset-uploads.js";
import { createDatedViews } from "./dated-views.js";

const uploads = "/v1/projects/:projectId/dataset-uploads", upload = `${uploads}/:uploadId`, views = "/v1/projects/:projectId/dated-views";
/** Refusals of the service's own rules. Anything else is reported as unavailable, without detail. */
const RULE = /^(upload_[a-z_]+|dated_view_[a-z_]+|dataset_source_[a-z]+|dataset_retrieval_required|dataset_policy_exceeds_source|invalid_correction_lineage|idempotency_conflict)$/;

const Part = z.strictObject({ base64: z.base64() });

export function registerDatasetUploadRoutes(app: Hono<AppEnv>, repository: Repository, tenant: string | null) {
  const tooLarge = (c: Context) => c.json({ error: "upload_request_too_large" }, 413);
  const limit = bodyLimit({ maxSize: 32 * 1024, onError: tooLarge }), rawPart = bodyLimit({ maxSize: UPLOAD_LIMITS.part, onError: tooLarge }),
    jsonPart = bodyLimit({ maxSize: Math.ceil(UPLOAD_LIMITS.part / 3) * 4 + 64, onError: tooLarge });
  const isJson = (c: Context) => c.req.header("content-type")?.split(";")[0]!.trim().toLowerCase() === "application/json";
  /** A signed-in browser may send only JSON through the web relay, so a part is its bytes, or the same bytes in base64. */
  const partBytes = async (c: Context) => isJson(c) ? new Uint8Array(Buffer.from(Part.parse(await c.req.json()).base64, "base64")) : new Uint8Array(await c.req.arrayBuffer());
  const serve = <Service>(create: (repository: Repository, principal: { organizationId: string; subject: string }) => Service) => async (c: Context<AppEnv>, work: (service: Service, key: string) => Promise<unknown>, status: 200 | 201 = 200) => {
    c.header("Cache-Control", "private, no-store");
    const principal = c.get("principal");
    if (!principal) return c.json({ error: "verified_identity_required" }, 403);
    if (!tenant || repository.kind !== "postgres") return c.json({ error: "dataset_uploads_unavailable" }, 503);
    if (principal.organizationId !== tenant) return c.json({ error: "not_found" }, 404);
    try {
      const service = create(repository, { organizationId: principal.organizationId, subject: principal.subject });
      return c.json(await work(service, c.req.header("idempotency-key") ?? ""), status);
    } catch (error) {
      if (error instanceof AccessError) return c.json({ error: error.message }, error.status);
      if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: "invalid_upload_request" }, 400);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "organization_frozen") return c.json({ error: reason }, 409); // #1518: raised by the database
      if (reason === "not_found") return c.json({ error: reason }, 404);
      if (reason === "idempotency_key_required") return c.json({ error: reason }, 400);
      if (reason === "upload_history_changed" || reason === "dated_view_changed") return c.json({ error: reason }, 503);
      if (reason === "upload_content_deleted" || reason === "dated_view_content_deleted") return c.json({ error: reason }, 410);
      if (RULE.test(reason)) return c.json({ error: reason }, 409);
      return c.json({ error: "dataset_uploads_unavailable" }, 503);
    }
  };
  const run = serve(createDatasetUploads), dated = serve(createDatedViews);
  const p = (c: Context<AppEnv>, name: string) => c.req.param(name)!;
  const body = (c: Context<AppEnv>) => c.req.json() as Promise<unknown>;
  // A missing or malformed key is refused before anything is read.
  const keyed = (key: string) => { if (!/^[A-Za-z0-9:_-]{1,128}$/.test(key)) throw new Error("idempotency_key_required"); return key; };

  app.get(views, c => dated(c, service => service.list(p(c, "projectId"))));
  app.get(`${views}/:viewId`, c => dated(c, service => service.inspect(p(c, "projectId"), p(c, "viewId"))));
  app.get(`${views}/:viewId/input`, c => dated(c, service => service.input(p(c, "projectId"), p(c, "viewId"))));
  app.post(views, bodyLimit({ maxSize: 128 * 1024, onError: tooLarge }), c => dated(c, async (service, key) => service.record(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.get(uploads, c => run(c, service => service.list(p(c, "projectId"))));
  app.get(`${upload}/rows`, c => run(c, service => service.rows(p(c, "projectId"), p(c, "uploadId"))));
  app.post(uploads, limit, c => run(c, async (service, key) => service.grant(p(c, "projectId"), keyed(key), await body(c)), 201));
  // Idempotent by part number and content, so it needs no key.
  app.post(`${upload}/parts/:number`, (c, next) => (isJson(c) ? jsonPart : rawPart)(c, next), c => run(c, async service => service.putPart(p(c, "projectId"), p(c, "uploadId"), Number(p(c, "number")), await partBytes(c)), 201));
  app.post(`${upload}/completion`, limit, c => run(c, (service, key) => service.complete(p(c, "projectId"), p(c, "uploadId"), keyed(key)), 201));
  app.post(`${upload}/checks`, limit, c => run(c, async (service, key) => service.check(p(c, "projectId"), p(c, "uploadId"), keyed(key), await body(c)), 201));
  app.post(`${upload}/reviews`, limit, c => run(c, async (service, key) => service.review(p(c, "projectId"), p(c, "uploadId"), keyed(key), await body(c)), 201));
  app.post(`${upload}/withdrawal`, limit, c => run(c, async (service, key) => service.withdraw(p(c, "projectId"), p(c, "uploadId"), keyed(key), await body(c)), 201));
  app.post(`${uploads}/expirations`, limit, c => run(c, service => service.expire(p(c, "projectId")), 201));
}
