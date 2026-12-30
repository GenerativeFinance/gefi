import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Repository, TenantClient } from "@gefi/db";
import { z } from "zod";
import { BACKTEST_BUSY, type BacktestProducer } from "./backtest-producer.js";
import { createBacktestStudies } from "./backtest-studies.js";
import type { AppEnv } from "./index.js";
import { DefinitionError } from "./model-definition-versions.js";

export type BacktestOptions = { client: TenantClient; producer: BacktestProducer };
type Studies = ReturnType<typeof createBacktestStudies>;
/** Codes that mean "not now" or "not like this". Everything else a caller can cause is a 400. */
const CONFLICTS = new Set(["version_conflict", "nothing_changed", "definition_not_approved", "already_decided", "nothing_to_withdraw", "independent_reviewer_required", "run_in_progress",
  "request_key_reused", "comparison_refused", "definition_of_another_kind", "input_not_approved", "model_version_not_approved", "input_not_pinned"]);
const INTEGRITY = new Set(["definition_altered", "input_altered", "run_altered", "backtest_unavailable"]);

export function registerBacktestRoutes(app: Hono<AppEnv>, repository: Repository, options?: BacktestOptions) {
  const route = (work: (studies: Studies, projectId: string, c: Context<AppEnv>) => Promise<unknown>, status: 200 | 201 = 200) => async (c: Context<AppEnv>) => {
    c.header("Cache-Control", "private, no-store");
    const principal = c.get("principal");
    if (!principal || !options || repository.kind !== "postgres") return c.json({ error: "backtests_unavailable" }, 503);
    try {
      return c.json(await work(createBacktestStudies(options.client, principal, options.producer), c.req.param("projectId")!, c) as object, status);
    } catch (error) {
      if ((error as { code?: string }).code === "GF001") return c.json({ error: "organization_frozen" }, 409); // #1518: migration 0079
      if (!(error instanceof DefinitionError)) return c.json({ error: "backtests_unavailable" }, 503);
      const { code, detail } = error;
      if (code === "not_found") return c.json({ error: code }, 404);
      return c.json({ error: code, ...(detail === undefined ? {} : { detail }) } as object, code === BACKTEST_BUSY ? 429 : INTEGRITY.has(code) ? 503 : CONFLICTS.has(code) ? 409 : 400);
    }
  };
  // PostgreSQL cannot read back a stored NUL or half a surrogate pair, and saved versions cannot be edited out.
  const unstorable = /(?<!\\)(?:\\\\)*\\u(?:0000|d[89a-f])/;
  const body = async (c: Context<AppEnv>): Promise<unknown> => {
    try {
      const given: unknown = await c.req.json();
      return unstorable.test(JSON.stringify(given)) ? undefined : given;
    } catch { return undefined; }
  };
  const version = (c: Context<AppEnv>) => { const given = c.req.param("version") ?? ""; return /^[1-9][0-9]{0,8}$/.test(given) ? Number(given) : 0; };
  const study = (c: Context<AppEnv>) => [c.req.param("studyId")!, version(c)] as const;
  const Compare = z.strictObject({ runs: z.array(z.string()).max(8) });
  const base = "/v1/projects/:projectId/backtests";

  app.use(`${base}/*`, bodyLimit({ maxSize: 256 * 1024, onError: c => c.json({ error: "backtest_request_too_large" }, 413) }));
  app.get(base, route((studies, projectId) => studies.list(projectId)));
  app.post(`${base}/previews`, route(async (studies, projectId, c) => studies.preview(projectId, await body(c))));
  app.post(`${base}/comparisons`, route(async (studies, projectId, c) => {
    const parsed = Compare.safeParse(await body(c));
    if (!parsed.success) throw new DefinitionError("request_invalid");
    return studies.compare(projectId, parsed.data.runs);
  }));
  app.get(`${base}/runs/:key`, route(async (studies, projectId, c) => ({ attempts: await studies.read(projectId, c.req.param("key")!) })));
  app.post(`${base}/studies/:studyId/versions`, route(async (studies, projectId, c) => studies.save(projectId, c.req.param("studyId")!, await body(c)), 201));
  app.get(`${base}/studies/:studyId/versions/:version`, route((studies, projectId, c) => studies.open(projectId, ...study(c))));
  app.post(`${base}/studies/:studyId/versions/:version/reviews`, route(async (studies, projectId, c) => studies.review(projectId, ...study(c), await body(c)), 201));
  app.post(`${base}/studies/:studyId/versions/:version/runs`, route((studies, projectId, c) => studies.run(projectId, ...study(c), c.req.header("Idempotency-Key") ?? ""), 201));
}
