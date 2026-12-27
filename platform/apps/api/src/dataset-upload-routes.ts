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

const uploads = "/v1/projects/:projectId/dataset-uploads", upload = `${uploads}/:uploadId`;
type Uploads = ReturnType<typeof createDatasetUploads>;
/** Refusals of the service's own rules. Anything else is reported as unavailable, without detail. */
const RULE = /^(upload_[a-z_]+|dataset_source_[a-z]+|dataset_retrieval_required|dataset_policy_exceeds_source|invalid_correction_lineage|idempotency_conflict)$/;

export function registerDatasetUploadRoutes(app: Hono<AppEnv>, repository: Repository, tenant: string | null) {
  const tooLarge = (c: Context) => c.json({ error: "upload_request_too_large" }, 413);
  const limit = bodyLimit({ maxSize: 32 * 1024, onError: tooLarge }), partLimit = bodyLimit({ maxSize: UPLOAD_LIMITS.part, onError: tooLarge });
  const run = async (c: Context<AppEnv>, work: (service: Uploads, key: string) => Promise<unknown>, status: 200 | 201 = 200) => {
    c.header("Cache-Control", "private, no-store");
    const principal = c.get("principal");
    if (!principal) return c.json({ error: "verified_identity_required" }, 403);
    if (!tenant || repository.kind !== "postgres") return c.json({ error: "dataset_uploads_unavailable" }, 503);
    if (principal.organizationId !== tenant) return c.json({ error: "not_found" }, 404);
    try {
      const service = createDatasetUploads(repository, { organizationId: principal.organizationId, subject: principal.subject });
      return c.json(await work(service, c.req.header("idempotency-key") ?? ""), status);
    } catch (error) {
      if (error instanceof AccessError) return c.json({ error: error.message }, error.status);
      if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: "invalid_upload_request" }, 400);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "not_found") return c.json({ error: reason }, 404);
      if (reason === "idempotency_key_required") return c.json({ error: reason }, 400);
      if (reason === "upload_history_changed") return c.json({ error: reason }, 503);
      if (reason === "upload_content_deleted") return c.json({ error: reason }, 410);
      if (RULE.test(reason)) return c.json({ error: reason }, 409);
      return c.json({ error: "dataset_uploads_unavailable" }, 503);
    }
  };
  const p = (c: Context<AppEnv>, name: string) => c.req.param(name)!;
  const body = (c: Context<AppEnv>) => c.req.json() as Promise<unknown>;
  // A missing or malformed key is refused before anything is read.
  const keyed = (key: string) => { if (!/^[A-Za-z0-9:_-]{1,128}$/.test(key)) throw new Error("idempotency_key_required"); return key; };

  app.get(uploads, c => run(c, service => service.list(p(c, "projectId"))));
  app.get(`${upload}/rows`, c => run(c, service => service.rows(p(c, "projectId"), p(c, "uploadId"))));
  app.post(uploads, limit, c => run(c, async (service, key) => service.grant(p(c, "projectId"), keyed(key), await body(c)), 201));
  // Idempotent by part number and content, so it needs no key.
  app.post(`${upload}/parts/:number`, partLimit, c => run(c, async service => service.putPart(p(c, "projectId"), p(c, "uploadId"), Number(p(c, "number")), new Uint8Array(await c.req.arrayBuffer())), 201));
  app.post(`${upload}/completion`, limit, c => run(c, (service, key) => service.complete(p(c, "projectId"), p(c, "uploadId"), keyed(key)), 201));
  app.post(`${upload}/checks`, limit, c => run(c, async (service, key) => service.check(p(c, "projectId"), p(c, "uploadId"), keyed(key), await body(c)), 201));
  app.post(`${upload}/reviews`, limit, c => run(c, async (service, key) => service.review(p(c, "projectId"), p(c, "uploadId"), keyed(key), await body(c)), 201));
  app.post(`${upload}/withdrawal`, limit, c => run(c, async (service, key) => service.withdraw(p(c, "projectId"), p(c, "uploadId"), keyed(key), await body(c)), 201));
  app.post(`${uploads}/expirations`, limit, c => run(c, service => service.expire(p(c, "projectId")), 201));
}
