// HTTP routes for the stored control register of one project (#1555). Each request builds the service for the verified caller, and the
// service checks the project grants in its own transaction. The register records reviewers' judgements. It is not proof of compliance.
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Repository } from "@gefi/db";
import { z } from "zod";
import type { AppEnv } from "./index.js";
import { AccessError } from "./authorization.js";
import { createControlRecords } from "./control-records.js";

const register = "/v1/projects/:projectId/control-register", control = `${register}/controls/:controlId`;
type Controls = ReturnType<typeof createControlRecords>;
/** Refusals of the register's own rules. Anything else is reported as unavailable, without detail. */
const RULE = /^(control_[a-z_]+|idempotency_conflict|policy_unchanged|owner_required|obligation_unknown|no_failed_test|independence_required|identity_duplicate|event_out_of_order|not_allowed_from_[a-z_]+)$/;

export function registerControlRoutes(app: Hono<AppEnv>, repository: Repository, tenant: string | null) {
  const limit = bodyLimit({ maxSize: 32 * 1024, onError: c => c.json({ error: "control_request_too_large" }, 413) });
  const run = async (c: Context<AppEnv>, work: (controls: Controls, key: string) => Promise<unknown>, status: 200 | 201 = 200) => {
    c.header("Cache-Control", "private, no-store");
    const principal = c.get("principal");
    if (!principal) return c.json({ error: "verified_identity_required" }, 403);
    if (!tenant || repository.kind !== "postgres") return c.json({ error: "control_register_unavailable" }, 503);
    if (principal.organizationId !== tenant) return c.json({ error: "not_found" }, 404);
    try {
      const controls = createControlRecords(repository, { organizationId: principal.organizationId, subject: principal.subject });
      return c.json(await work(controls, c.req.header("idempotency-key") ?? ""), status);
    } catch (error) {
      if (error instanceof AccessError) return c.json({ error: error.message }, error.status);
      if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: "invalid_control_request" }, 400);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "organization_frozen") return c.json({ error: reason }, 409); // #1518: raised by the database
      if (reason === "not_found") return c.json({ error: reason }, 404);
      if (reason === "idempotency_key_required") return c.json({ error: reason }, 400);
      if (reason === "control_history_changed") return c.json({ error: reason }, 503);
      if (reason === "control_content_deleted") return c.json({ error: reason }, 410);
      if (RULE.test(reason)) return c.json({ error: reason }, 409);
      return c.json({ error: "control_register_unavailable" }, 503);
    }
  };
  const p = (c: Context<AppEnv>, name: string) => c.req.param(name)!;
  const body = (c: Context<AppEnv>) => c.req.json() as Promise<unknown>;
  // A missing or malformed key is refused before anything is read.
  const keyed = (key: string) => { if (!/^[A-Za-z0-9:_-]{1,128}$/.test(key)) throw new Error("idempotency_key_required"); return key; };

  app.get(register, c => run(c, controls => controls.inspect(p(c, "projectId"), c.req.query("asOf"))));
  app.get(`${register}/audit`, c => run(c, controls => controls.auditTrail(p(c, "projectId"))));
  app.post(`${register}/obligations`, limit, c => run(c, async (controls, key) => controls.recordObligation(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.post(`${register}/controls`, limit, c => run(c, async (controls, key) => controls.defineControl(p(c, "projectId"), keyed(key), await body(c)), 201));
  app.post(`${control}/evidence`, limit, c => run(c, async (controls, key) => controls.addEvidence(p(c, "projectId"), p(c, "controlId"), keyed(key), await body(c)), 201));
  app.post(`${control}/evidence-withdrawals`, limit, c => run(c, async (controls, key) => controls.withdrawEvidence(p(c, "projectId"), p(c, "controlId"), keyed(key), await body(c)), 201));
  app.post(`${control}/requests`, limit, c => run(c, async (controls, key) => controls.requestEvidence(p(c, "projectId"), p(c, "controlId"), keyed(key), await body(c)), 201));
  app.post(`${control}/request-withdrawals`, limit, c => run(c, async (controls, key) => controls.withdrawRequest(p(c, "projectId"), p(c, "controlId"), keyed(key), await body(c)), 201));
  app.post(`${register}/files`, limit, c => run(c, async controls => controls.makeFile(p(c, "projectId"), await body(c)), 201));
  app.post(`${control}/tests`, limit, c => run(c, async (controls, key) => controls.recordTest(p(c, "projectId"), p(c, "controlId"), keyed(key), await body(c)), 201));
  app.post(`${control}/exceptions`, limit, c => run(c, async (controls, key) => controls.approveException(p(c, "projectId"), p(c, "controlId"), keyed(key), await body(c)), 201));
  app.post(`${control}/case-steps`, limit, c => run(c, async (controls, key) => controls.advanceCase(p(c, "projectId"), p(c, "controlId"), keyed(key), await body(c)), 201));
  app.post(`${register}/readers/:userId`, limit, c => run(c, async (controls, key) => controls.grantScope(p(c, "projectId"), p(c, "userId"), keyed(key), await body(c)), 201));
}
