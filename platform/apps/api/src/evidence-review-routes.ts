import type { Repository } from "@gefi/db";
import { Id } from "@gefi/schemas/domain/common";
import { SubjectKind } from "@gefi/schemas/domain/evidence-bundle";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { AccessError } from "./authorization.js";
import { createEvidenceReviews, type ReadProtocol } from "./evidence-reviews.js";
import type { AppEnv } from "./index.js";

const CONFLICTS = ["idempotency_conflict", "evidence_review_stale", "evidence_review_rejected", "evidence_review_decision_recorded", "review_run_creator_unrecorded"];

/** #1264: request, read and decide a review of one evidence bundle. Project grants decide the rest, in `evidence-reviews.ts`. */
export function registerEvidenceReviewRoutes(app: Hono<AppEnv>, repository: Repository, readProtocol?: ReadProtocol) {
  const route = (work: (c: Context<AppEnv>, reviews: ReturnType<typeof createEvidenceReviews>) => Promise<Response>) => async (c: Context<AppEnv>) => {
    const principal = c.get("principal");
    if (!principal || repository.kind !== "postgres") return c.json({ error: "evidence_reviews_unavailable" }, 503);
    c.header("Cache-Control", "private, no-store");
    try {
      const scope = { tenantId: principal.organizationId, projectId: Id.parse(c.req.param("projectId")) };
      return await work(c, createEvidenceReviews(repository, principal, scope, readProtocol));
    } catch (error) {
      if (error instanceof AccessError) return c.json({ error: error.message }, error.status);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "not_found") return c.json({ error: reason }, 404);
      if (["review_scope_live_refused", "review_reviewers_repeated"].includes(reason)) return c.json({ error: reason }, 400);
      if (error instanceof z.ZodError || ["idempotency_key_required", "noncanonical_number"].includes(reason)) return c.json({ error: "invalid_evidence_review_request" }, 400);
      if (CONFLICTS.includes(reason)) return c.json({ error: reason }, 409);
      if (["evidence_protocol_unavailable", "evidence_output_unavailable"].includes(reason)) return c.json({ error: reason }, 503);
      return c.json({ error: "evidence_integrity_unavailable" }, 503);
    }
  };
  const body = (c: Context<AppEnv>) => c.req.json().catch(() => undefined);
  const limit = bodyLimit({ maxSize: 16 * 1024, onError: c => c.json({ error: "evidence_review_request_too_large" }, 413) });
  const reviewId = (c: Context<AppEnv>) => z.uuid().parse(c.req.param("reviewId"));
  const base = "/v1/projects/:projectId/evidence-reviews";
  app.post(base, limit, route(async (c, reviews) => {
    const { created, review } = await reviews.request(c.req.header("Idempotency-Key") ?? "", await body(c));
    return c.json(review, created ? 201 : 200);
  }));
  // `?kind=…&id=…` names the subject; the answer holds its bundle and one state per scope.
  app.get(base, route(async (c, reviews) => c.json(await reviews.read(z.object({ kind: SubjectKind, id: Id }).strict().parse(c.req.query())))));
  app.get(`${base}/:reviewId`, route(async (c, reviews) => c.json(await reviews.readReview(reviewId(c)))));
  app.post(`${base}/:reviewId/decisions`, limit, route(async (c, reviews) => c.json(await reviews.decide(reviewId(c), await body(c)))));
}
