import type { Hono, Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { Repository } from "@gefi/db";
import type { AppEnv } from "./index.js";
import { AccessError, type Principal } from "./authorization.js";
import { AssumptionInputConflict, cashRunService, CashVersionStopped, DatasetRightsLapsed, type CashRunOptions } from "./cash-runs.js";

const base = "/v1/financial/cash-runs";
const tool = "/v1/ai/tools/project_cash";

export function registerCashRoutes(app: Hono<AppEnv>, repo: Repository, tenant: string | null, options?: CashRunOptions) {
  const service = tenant && options ? cashRunService(repo, tenant, options) : undefined;
  const limit = bodyLimit({ maxSize: 256 * 1024, onError: c => c.json({ error: "cash_request_too_large" }, 413) });
  const run = async (c: Context<AppEnv>, fn: (s: NonNullable<typeof service>, p: Principal) => Promise<Response>) => {
    c.header("Cache-Control", "private, no-store");
    const principal = c.get("principal");
    if (!principal) return c.json({ error: "verified_identity_required" }, 403);
    if (!service) return c.json({ error: "cash_context_adapter_unavailable" }, 503);
    try {
      return await fn(service, principal);
    } catch (error) {
      if (error instanceof DatasetRightsLapsed) return c.json({ error: error.message, artifactHandling: error.handling }, error.status);
      if (error instanceof AccessError) return c.json({ error: error.message }, error.status);
      if (error instanceof AssumptionInputConflict) return c.json({ error: error.message, conflicts: error.conflicts }, 409);
      if (error instanceof CashVersionStopped) return c.json({ error: error.reason }, 409);
      if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: "invalid_exact_cash_input" }, 400);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "organization_frozen") return c.json({ error: reason }, 409); // #1518: raised by the database
      if (["idempotency_key_required", "cash_currency_metadata_mismatch"].includes(reason)) return c.json({ error: reason }, 400);
      if (["idempotency_conflict", "current_model_snapshot_required", "stale_model_context", "cash_review_stale",
        "cash_review_decision_recorded", "cash_question_open", "question_content_deleted", "cash_assumption_unusable", "dataset_binding_required"].includes(reason)) return c.json({ error: reason }, 409);
      if (["cash_registry_version_unavailable", "cash_artifact_integrity_failed", "cash_explanation_inconsistent", "question_history_changed", "run_manifest_v2_required"].includes(reason)) {
        return c.json({ error: reason }, 503);
      }
      return c.json({ error: "cash_integrity_or_context_unavailable" }, 503);
    }
  };
  const execute = (c: Context<AppEnv>) => run(c, async (s, p) => {
    const result = await s.execute(p, c.req.header("Idempotency-Key") ?? "", await c.req.json());
    return c.json(result, result.wire.status === "passed" ? 200 : result.wire.status === "blocked" ? 503 : 422);
  });
  app.post(base, limit, execute);
  app.post(tool, limit, execute);
  app.get(base, c => run(c, async (s, p) => c.json(await s.list(p, c.req.query("projectId") ?? ""))));
  app.get("/v1/financial/cash-projects", c => run(c, async (s, p) => c.json(await s.projects(p))));
  app.get("/v1/financial/cash-projects/:id/contexts", c => run(c, async (s, p) => c.json(await s.discover(p, c.req.param("id")!))));
  app.get(`${base}/:id`, c => run(c, async (s, p) => c.json(await s.read(p, z.uuid().parse(c.req.param("id"))))));
  const runId = (c: Context<AppEnv>) => z.uuid().parse(c.req.param("id"));
  const reviewId = (c: Context<AppEnv>) => z.uuid().parse(c.req.param("reviewId"));
  app.post(`${base}/:id/reviews`, limit, c => run(c, async (s, p) =>
    c.json(await s.requestReview(p, runId(c), c.req.header("Idempotency-Key") ?? "", await c.req.json()), 201)));
  app.get(`${base}/:id/reviews`, c => run(c, async (s, p) => c.json(await s.listReviews(p, runId(c)))));
  app.get(`${base}/:id/reviews/:reviewId`, c => run(c, async (s, p) => c.json(await s.readReview(p, runId(c), reviewId(c)))));
  app.post(`${base}/:id/reviews/:reviewId/decisions`, limit, c => run(c, async (s, p) =>
    c.json(await s.decide(p, runId(c), reviewId(c), await c.req.json()))));
  app.get(`${base}/:id/reviews/:reviewId/export`, c => run(c, async (s, p) => {
    const exported = await s.exportReviewed(p, runId(c), reviewId(c));
    return c.body(exported.content, 200, {
      "Content-Type": "application/json", "Content-Disposition": `attachment; filename="cash-run-${exported.runId}.json"`,
      "X-Content-SHA256": exported.sha256, ETag: `"sha256-${exported.sha256}"`, "X-Content-Type-Options": "nosniff",
      "X-GeFi-Cash-Run": exported.runId, "X-GeFi-Cash-Review": exported.reviewId, "X-GeFi-Review-Binding": exported.bindingDigest,
    });
  }));
  app.get(`${base}/:id/explanations/first-shortfall`, c => run(c, async (s, p) => c.json(await s.explainFirstShortfall(p, runId(c)))));
  app.get(`${base}/:id/historical`, c => run(c, async (s, p) =>
    c.json(await s.readHistorical(p, z.uuid().parse(c.req.param("id"))))));
  app.post(`${base}/:id/replays`, limit, c => run(c, async (s, p) => {
    const input = z.object({ mode: z.enum(["exact_replay", "approximate_rerun"]) }).strict().parse(await c.req.json());
    const result = await s.replay(p, z.uuid().parse(c.req.param("id")), c.req.header("Idempotency-Key") ?? "", input.mode);
    return c.json(result, result.completedAt === null ? 202 : result.replay.status === "blocked" ? 503 :
      result.replay.status === "failed" ? 422 : 200);
  }));
  app.get(`${base}/:id/replays/:replayId`, c => run(c, async (s, p) => c.json(await s.readReplay(
    p, z.uuid().parse(c.req.param("id")), z.uuid().parse(c.req.param("replayId")),
  ))));
  app.get(`${base}/:id/artifact`, c => run(c, async (s, p) => {
    const artifact = await s.readArtifact(p, z.uuid().parse(c.req.param("id")));
    return c.body(artifact.content, 200, {
      "Content-Type": "application/json", "X-Content-SHA256": artifact.sha256,
      ETag: `"sha256-${artifact.sha256}"`, "X-Content-Type-Options": "nosniff",
    });
  }));
}
