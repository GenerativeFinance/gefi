// HTTP routes for stored funding applications and sponsored work (#1569-#1573). Each request builds the service for the verified caller, and the service
// checks the project grants in its own transaction. Nothing here contacts a funder, submits an application, pays or changes cash:
// a person submits outside GeFi and records what happened. No submission portal is approved, so a portal visit cannot be recorded.
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Repository } from "@gefi/db";
import { z } from "zod";
import type { AppEnv } from "./index.js";
import { AccessError } from "./authorization.js";
import { createAwardAccounts } from "./award-accounts.js";
import { createFundingGaps } from "./funding-gaps.js";
import { createFundingRecords } from "./funding-records.js";
import { createGrantShortlist } from "./grant-shortlist.js";
import { createSponsoredWork } from "./sponsored-work.js";

const funding = "/v1/projects/:projectId/funding", application = `${funding}/applications/:applicationId`;
type Funding = ReturnType<typeof createFundingRecords> & { gaps: ReturnType<typeof createFundingGaps>; grants: ReturnType<typeof createGrantShortlist>; awards: ReturnType<typeof createAwardAccounts>; sponsored: ReturnType<typeof createSponsoredWork> };
const RULE = /^(sponsored_[a-z_]+|award_[a-z_]+|grant_[a-z_]+|funding_[a-z0-9_]+(?::[A-Za-z0-9_.-]+)?|project_mismatch|idempotency_conflict)$/;

export function registerFundingRoutes(app: Hono<AppEnv>, repository: Repository, tenant: string | null) {
  const limit = bodyLimit({ maxSize: 256 * 1024, onError: c => c.json({ error: "funding_request_too_large" }, 413) });
  const run = async (c: Context<AppEnv>, work: (service: Funding, key: string) => Promise<unknown>, status: 200 | 201 = 200) => {
    c.header("Cache-Control", "private, no-store");
    const principal = c.get("principal");
    if (!principal) return c.json({ error: "verified_identity_required" }, 403);
    if (!tenant || repository.kind !== "postgres") return c.json({ error: "funding_unavailable" }, 503);
    if (principal.organizationId !== tenant) return c.json({ error: "not_found" }, 404);
    try {
      const verified = { organizationId: principal.organizationId, subject: principal.subject };
      return c.json(await work({ ...createFundingRecords(repository, verified), gaps: createFundingGaps(repository, verified), grants: createGrantShortlist(repository, verified), awards: createAwardAccounts(repository, verified), sponsored: createSponsoredWork(repository, verified) }, c.req.header("idempotency-key") ?? ""), status);
    } catch (error) {
      if (error instanceof AccessError) return c.json({ error: error.message }, error.status);
      if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: "invalid_funding_request" }, 400);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "organization_frozen") return c.json({ error: reason }, 409); // #1518: raised by the database
      if (reason === "not_found") return c.json({ error: reason }, 404);
      if (reason === "idempotency_key_required") return c.json({ error: reason }, 400);
      if (reason === "funding_history_changed" || reason === "question_history_changed" || reason === "grant_history_changed" || reason === "award_history_changed" || reason === "sponsored_history_changed" || reason === "funding_gap_source_changed") return c.json({ error: reason }, 503);
      if (reason === "funding_content_deleted" || reason === "question_content_deleted") return c.json({ error: reason }, 410);
      if (RULE.test(reason)) return c.json({ error: reason }, 409);
      return c.json({ error: "funding_unavailable" }, 503);
    }
  };
  const p = (c: Context<AppEnv>, name: string) => c.req.param(name)!;
  const keyed = (key: string) => { if (!/^[A-Za-z0-9:_-]{1,128}$/.test(key)) throw new Error("idempotency_key_required"); return key; };
  const body = async (c: Context<AppEnv>) => { const value: unknown = await c.req.json(); if (!value || typeof value !== "object" || Array.isArray(value)) throw new SyntaxError("object_required"); return value as Record<string, unknown>; };

  app.get(`${funding}/gaps`, c => run(c, service => service.gaps.list(p(c, "projectId"))));
  app.get(`${funding}/gaps/:gapId`, c => run(c, service => service.gaps.inspect(p(c, "projectId"), p(c, "gapId"))));
  app.get(`${funding}/gaps/:gapId/comparisons`, c => run(c, service => service.gaps.comparisons(p(c, "projectId"), p(c, "gapId"))));
  app.post(`${funding}/gaps/:gapId/comparisons`, limit, c => run(c, async (service, key) => service.gaps.compare(p(c, "projectId"), p(c, "gapId"), keyed(key), await body(c)), 201));
  app.post(`${funding}/gaps`, limit, c => run(c, async (service, key) => service.gaps.calculate(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.get(`${funding}/grants`, c => run(c, service => service.grants.read(p(c, "projectId"))));
  app.get(`${funding}/grants/comparisons/:gapId`, c => run(c, service => service.grants.compare(p(c, "projectId"), p(c, "gapId"))));
  app.post(`${funding}/grants/facts`, limit, c => run(c, async (service, key) => service.grants.saveProfile(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.post(`${funding}/grants/calls`, limit, c => run(c, async (service, key) => service.grants.saveCall(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.post(`${funding}/grants/decisions`, limit, c => run(c, async (service, key) => service.grants.decide(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.post(`${funding}/grants/searches`, limit, c => run(c, async (service, key) => service.grants.saveSearch(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.get(`${funding}/awards`, c => run(c, service => service.awards.read(p(c, "projectId"))));
  app.get(`${funding}/awards/unspent/:day`, c => run(c, service => service.awards.unspentBefore(p(c, "projectId"), p(c, "day"))));
  app.post(`${funding}/awards/terms`, limit, c => run(c, async (service, key) => service.awards.saveTerms(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.post(`${funding}/awards/receipts`, limit, c => run(c, async (service, key) => service.awards.saveReceipt(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.post(`${funding}/awards/expenses`, limit, c => run(c, async (service, key) => service.awards.saveExpense(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.post(`${funding}/awards/charges`, limit, c => run(c, async (service, key) => service.awards.saveCharge(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.post(`${funding}/awards/reports`, limit, c => run(c, async (service, key) => service.awards.saveReport(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.post(`${funding}/awards/reviews`, limit, c => run(c, async (service, key) => service.awards.review(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.post(`${funding}/awards/copies`, limit, c => run(c, async (service, key) => service.awards.copy(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.get(`${funding}/sponsored`, c => run(c, service => service.sponsored.read(p(c, "projectId"))));
  app.post(`${funding}/sponsored/offers`, limit, c => run(c, async (service, key) => service.sponsored.saveTerms(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.post(`${funding}/sponsored/work`, limit, c => run(c, async (service, key) => service.sponsored.record(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.post(`${funding}/sponsored/amounts`, limit, c => run(c, async (service, key) => service.sponsored.saveAmount(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.get(`${funding}/shortlist`, c => run(c, service => service.shortlist(p(c, "projectId"))));
  app.get(application, c => run(c, service => service.inspect(p(c, "projectId"), p(c, "applicationId"))));
  app.get(`${application}/audit`, c => run(c, service => service.auditTrail(p(c, "projectId"), p(c, "applicationId"))));
  app.get(`${application}/review-copy`, c => run(c, service => service.readForReview(p(c, "projectId"), p(c, "applicationId"))));
  app.get(`${application}/working-copy`, c => run(c, service => service.readForWork(p(c, "projectId"), p(c, "applicationId"))));
  app.post(`${funding}/applications`, limit, c => run(c, async (service, key) => service.prepare(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.post(`${application}/notices`, limit, c => run(c, async (service, key) => service.checkNotice(p(c, "projectId"), p(c, "applicationId"), keyed(key), await body(c)), 201));
  app.post(`${application}/reviews`, limit, c => run(c, async (service, key) => service.review(p(c, "projectId"), p(c, "applicationId"), keyed(key), await body(c)), 201));
  app.post(`${application}/exports`, limit, c => run(c, (service, key) => service.exportPackage(p(c, "projectId"), p(c, "applicationId"), keyed(key))));
  app.post(`${application}/withdrawal`, limit, c => run(c, async (service, key) => service.withdraw(p(c, "projectId"), p(c, "applicationId"), keyed(key), await body(c)), 201));
  app.post(`${application}/submissions`, limit, c => run(c, async (service, key) => service.recordSubmission(p(c, "projectId"), p(c, "applicationId"), keyed(key), await body(c)), 201));
  app.post(`${application}/obligations`, limit, c => run(c, async (service, key) => service.setObligations(p(c, "projectId"), p(c, "applicationId"), keyed(key), await body(c)), 201));
  app.post(`${application}/obligation-events`, limit, c => run(c, async (service, key) => service.recordObligation(p(c, "projectId"), p(c, "applicationId"), keyed(key), await body(c)), 201));
}
