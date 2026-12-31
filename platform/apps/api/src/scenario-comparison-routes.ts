// HTTP routes for saved scenario comparisons (#2310). The service checks the project grants in its own transaction.
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Repository } from "@gefi/db";
import { MODEL_RUN_ERRORS } from "@gefi/schemas/domain/model-contract";
import { validateRegistry } from "@gefi/schemas/domain/models";
import { z } from "zod";
import catalogue from "../../../packages/schemas/src/domain/catalogue.v1.json" with { type: "json" };
import type { AppEnv } from "./index.js";
import { AccessError } from "./authorization.js";
import { createScenarioComparisons } from "./scenario-comparisons.js";
import type { ValuationProducers } from "./valuation-producer.js";

const definitions = validateRegistry(catalogue);

export function registerScenarioComparisonRoutes(app: Hono<AppEnv>, repository: Repository, valuations?: ValuationProducers) {
  // The same size as the request of one run, which holds the same inputs.
  const limit = bodyLimit({ maxSize: 512 * 1024, onError: c => c.json({ error: "comparison_too_large" }, 413) });
  const run = async (c: Context<AppEnv>, work: (service: ReturnType<typeof createScenarioComparisons>) => Promise<unknown>, status: 200 | 201 = 200) => {
    c.header("Cache-Control", "private, no-store");
    const principal = c.get("principal");
    if (!principal || repository.kind !== "postgres") return c.json({ error: "comparisons_unavailable" }, 503);
    try {
      return c.json(await work(createScenarioComparisons(repository, principal, valuations, id => definitions.find(item => item.id === id))), status);
    } catch (error) {
      if (error instanceof AccessError) return c.json({ error: error.message }, error.status);
      const { code } = error as { code?: string };
      if (code === "GF001") return c.json({ error: "organization_frozen" }, 409); // #1518: migration 0079
      if (code === "23505" || code === "23514") return c.json({ error: "comparison_revision_changed" }, 409);
      if (code !== undefined) throw error;
      const reason = error instanceof Error ? error.message : "";
      if (error instanceof z.ZodError || error instanceof SyntaxError || ["noncanonical_number", "idempotency_key_required"].includes(reason)) return c.json({ error: reason === "idempotency_key_required" ? reason : "invalid_comparison" }, 400);
      if (reason === "not_found") return c.json({ error: reason }, 404);
      if (reason === "comparison_content_deleted") return c.json({ error: reason }, 410);
      if (reason === "comparison_history_changed") return c.json({ error: reason }, 503);
      if (Object.hasOwn(MODEL_RUN_ERRORS, reason)) return c.json({ error: reason }, MODEL_RUN_ERRORS[reason as keyof typeof MODEL_RUN_ERRORS]);
      if (/^comparison_[a-z_]+$/.test(reason)) return c.json({ error: reason }, 409);
      return c.json({ error: "comparisons_unavailable" }, 503);
    }
  };
  const project = (c: Context<AppEnv>) => c.req.param("projectId")!, id = (c: Context<AppEnv>) => c.req.param("comparisonId")!, key = (c: Context<AppEnv>) => c.req.header("Idempotency-Key") ?? "";
  const path = "/v1/projects/:projectId/scenario-comparisons";
  app.get(path, c => run(c, service => service.list(project(c))));
  app.post(path, limit, c => run(c, async service => service.create(project(c), key(c), await c.req.json()), 201));
  app.get(`${path}/:comparisonId`, c => run(c, service => service.read(project(c), id(c))));
  app.post(`${path}/:comparisonId/revisions`, limit, c => run(c, async service => service.revise(project(c), id(c), key(c), await c.req.json()), 201));
  app.post(`${path}/:comparisonId/resumptions`, limit, c => run(c, async service => service.resume(project(c), id(c), await c.req.json())));
}
