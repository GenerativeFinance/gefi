// HTTP routes for stored institutional reports (#1551-#1553, #1556). They run on the cash service, which owns the runs.
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Repository } from "@gefi/db";
import { z } from "zod";
import type { AppEnv } from "./index.js";
import { AccessError, type Principal } from "./authorization.js";
import { cashRunService, type CashRunOptions } from "./cash-runs.js";

const project = "/v1/projects/:projectId", reports = `${project}/reports`, report = `${reports}/:reportId`, copy = `${report}/copies/:copyId`;
type Reports = ReturnType<typeof cashRunService>["reports"];

export function registerReportRoutes(app: Hono<AppEnv>, repo: Repository, tenant: string | null, options?: CashRunOptions) {
  const service = tenant && options ? cashRunService(repo, tenant, options).reports : undefined;
  const limit = bodyLimit({ maxSize: 64 * 1024, onError: c => c.json({ error: "report_request_too_large" }, 413) });
  const run = async (c: Context<AppEnv>, work: (service: Reports, principal: Principal) => Promise<Response>) => {
    c.header("Cache-Control", "private, no-store");
    const principal = c.get("principal");
    if (!principal) return c.json({ error: "verified_identity_required" }, 403);
    if (!service) return c.json({ error: "report_service_unavailable" }, 503);
    try { return await work(service, principal); } catch (error) {
      if (error instanceof AccessError) return c.json({ error: error.message }, error.status);
      if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: "invalid_report_request" }, 400);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "organization_frozen") return c.json({ error: reason }, 409); // #1518: raised by the database
      if (reason === "idempotency_key_required") return c.json({ error: reason }, 400);
      if (reason === "report_history_changed") return c.json({ error: reason }, 503);
      if (reason === "report_content_deleted") return c.json({ error: reason }, 410);
      if (reason === "idempotency_conflict" || /^report_[a-z_]+$/.test(reason)) return c.json({ error: reason, figureIds: (error as { figureIds?: string[] }).figureIds }, 409);
      return c.json({ error: "report_unavailable" }, 503);
    }
  };
  const p = (c: Context<AppEnv>, name: string) => c.req.param(name) ?? "";
  const uuid = (c: Context<AppEnv>, name: string) => { const parsed = z.uuid().safeParse(p(c, name)); if (!parsed.success) throw new AccessError(404, name === "copyId" ? "report_copy_not_found" : "report_not_found"); return parsed.data; };
  const key = (c: Context<AppEnv>) => c.req.header("Idempotency-Key") ?? "";

  app.get(reports, c => run(c, async (s, who) => c.json(await s.listReports(who, p(c, "projectId")))));
  app.post(reports, limit, c => run(c, async (s, who) => c.json(await s.createReport(who, p(c, "projectId"), key(c), await c.req.json()), 201)));
  app.get(report, c => run(c, async (s, who) => c.json(await s.readReport(who, p(c, "projectId"), uuid(c, "reportId")))));
  app.get(`${report}/files`, c => run(c, async (s, who) => c.json(await s.readReportFiles(who, p(c, "projectId"), uuid(c, "reportId")))));
  app.post(`${report}/decisions`, limit, c => run(c, async (s, who) => c.json(await s.decideReport(who, p(c, "projectId"), uuid(c, "reportId"), key(c), await c.req.json()))));
  app.post(`${report}/questions`, limit, c => run(c, async (s, who) => c.json(await s.askAboutReport(who, p(c, "projectId"), uuid(c, "reportId"), key(c), await c.req.json()))));
  app.post(`${report}/revisions`, limit, c => run(c, async (s, who) => c.json(await s.reviseReport(who, p(c, "projectId"), uuid(c, "reportId"), key(c), await c.req.json()), 201)));
  app.post(`${report}/withdrawal`, limit, c => run(c, async (s, who) => c.json(await s.withdrawReport(who, p(c, "projectId"), uuid(c, "reportId"), key(c), await c.req.json()))));
  app.post(`${report}/copies`, limit, c => run(c, async (s, who) => c.json(await s.prepareReportCopy(who, p(c, "projectId"), uuid(c, "reportId"), key(c), await c.req.json()), 201)));
  app.get(copy, c => run(c, async (s, who) => c.json(await s.readReportCopy(who, p(c, "projectId"), uuid(c, "reportId"), uuid(c, "copyId")))));
  app.post(`${copy}/decisions`, limit, c => run(c, async (s, who) => c.json(await s.decideReportCopy(who, p(c, "projectId"), uuid(c, "reportId"), uuid(c, "copyId"), key(c), await c.req.json()))));
  app.post(`${copy}/revocation`, limit, c => run(c, async (s, who) => c.json(await s.revokeReportCopy(who, p(c, "projectId"), uuid(c, "reportId"), uuid(c, "copyId"), key(c), await c.req.json()))));
  app.get(`${project}/run-impacts/:runId`, c => run(c, async (s, who) => c.json(await s.runImpact(who, p(c, "projectId"), p(c, "runId")))));
  app.post(`${project}/run-impacts/:runId/holds`, limit, c => run(c, async (s, who) => c.json(await s.holdRun(who, p(c, "projectId"), p(c, "runId"), key(c), await c.req.json()))));
  app.post(`${project}/run-impacts/:runId/releases`, limit, c => run(c, async (s, who) => c.json(await s.releaseRun(who, p(c, "projectId"), p(c, "runId"), key(c), await c.req.json()))));

  const schedules = `${project}/report-schedules`, schedule = `${schedules}/:scheduleId`;
  app.get(schedules, c => run(c, async (s, who) => c.json(await s.listSchedules(who, p(c, "projectId")))));
  app.post(schedules, limit, c => run(c, async (s, who) => c.json(await s.createSchedule(who, p(c, "projectId"), key(c), await c.req.json()), 201)));
  app.post(`${schedule}/versions`, limit, c => run(c, async (s, who) => c.json(await s.changeSchedule(who, p(c, "projectId"), p(c, "scheduleId"), key(c), await c.req.json()), 201)));
  app.post(`${schedule}/periods`, limit, c => run(c, async (s, who) => c.json(await s.issuePeriod(who, p(c, "projectId"), p(c, "scheduleId"), key(c), await c.req.json()), 201)));
  app.post(`${schedule}/due-periods`, limit, c => run(c, async (s, who) => c.json(await s.issueDuePeriods(who, p(c, "projectId"), p(c, "scheduleId"), key(c)))));
  app.post(`${schedule}/periods/:period/copies`, limit, c => run(c, async (s, who) => c.json(await s.preparePeriodCopies(who, p(c, "projectId"), p(c, "scheduleId"), p(c, "period"), key(c)), 201)));

  app.get("/v1/report-questions", c => run(c, async (s, who) => c.json(await s.myReportQuestions(who))));
  app.get("/v1/report-copies", c => run(c, async (s, who) => c.json(await s.myReportCopies(who))));
  // An opening is recorded, so it is a POST. A refusal names its reason and carries no content.
  app.post("/v1/report-copies/:copyId/openings", limit, c => run(c, async (s, who) => { const opened = await s.openReportCopy(who, uuid(c, "copyId"), key(c), await c.req.json()); return opened.files ? c.json(opened) : c.json({ ...opened, error: opened.outcome }, 409); }));
  app.post("/v1/report-copies/:copyId/acknowledgment", limit, c => run(c, async (s, who) => c.json(await s.acknowledgeReportNotice(who, uuid(c, "copyId"), key(c)))));
}
