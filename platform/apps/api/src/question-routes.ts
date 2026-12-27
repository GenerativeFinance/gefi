// HTTP routes for questions about a cash result or a funding application (#1558). The service checks the project grants in its own transaction.
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Repository } from "@gefi/db";
import { z } from "zod";
import type { AppEnv } from "./index.js";
import { AccessError } from "./authorization.js";
import { cashRunService, type CashRunOptions } from "./cash-runs.js";
import { createProjectQuestions, SubjectType } from "./project-questions.js";

const KINDS = { "cash-results": "cash_result", "funding-applications": "funding_application" } as const;

export function registerQuestionRoutes(app: Hono<AppEnv>, repository: Repository, tenant: string | null, cash?: CashRunOptions) {
  const results = tenant && cash ? cashRunService(repository, tenant, cash).storedResult : null;
  const limit = bodyLimit({ maxSize: 64 * 1024, onError: c => c.json({ error: "question_too_large" }, 413) });
  const run = async (c: Context<AppEnv>, work: (service: ReturnType<typeof createProjectQuestions>) => Promise<unknown>, status: 200 | 201 = 200) => {
    c.header("Cache-Control", "private, no-store");
    const principal = c.get("principal");
    if (!principal) return c.json({ error: "verified_identity_required" }, 403);
    if (!tenant || repository.kind !== "postgres") return c.json({ error: "questions_unavailable" }, 503);
    if (principal.organizationId !== tenant) return c.json({ error: "not_found" }, 404);
    try {
      return c.json(await work(createProjectQuestions(repository, { organizationId: principal.organizationId, subject: principal.subject }, results)), status);
    } catch (error) {
      if (error instanceof AccessError) return c.json({ error: error.message }, error.status);
      if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: "invalid_question" }, 400);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "not_found") return c.json({ error: reason }, 404);
      if (reason === "idempotency_key_required") return c.json({ error: reason }, 400);
      if (reason === "question_content_deleted") return c.json({ error: reason }, 410);
      if (["question_history_changed", "question_cash_unavailable", "cash_artifact_integrity_failed"].includes(reason)) return c.json({ error: reason }, 503);
      if (reason === "idempotency_conflict" || /^question_[a-z_]+$/.test(reason)) return c.json({ error: reason }, 409);
      return c.json({ error: "questions_unavailable" }, 503);
    }
  };
  const about = (c: Context<AppEnv>) => [c.req.param("projectId")!, SubjectType.parse(KINDS[c.req.param("kind") as keyof typeof KINDS]), c.req.param("subjectId")!] as const;
  const path = "/v1/projects/:projectId/questions/:kind/:subjectId";
  app.get("/v1/questions", c => run(c, service => service.mine()));
  app.get(path, c => run(c, service => service.read(...about(c))));
  app.post(path, limit, c => run(c, async service => {
    const key = c.req.header("Idempotency-Key") ?? "";
    if (!/^[A-Za-z0-9:_-]{1,128}$/.test(key)) throw new Error("idempotency_key_required");
    return service.record(...about(c), key, await c.req.json());
  }, 201));
}
