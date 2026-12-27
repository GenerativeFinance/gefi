// HTTP routes for audit exports (#1557). A page is a POST because reading it is itself recorded.
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Repository } from "@gefi/db";
import { z } from "zod";
import type { AppEnv } from "./index.js";
import { createAuditExports } from "./audit-exports.js";
import { AccessError } from "./authorization.js";

const exportsPath = "/v1/audit-exports";
type Exports = ReturnType<typeof createAuditExports>;
/** Refusals of the service's own rules. Anything else is reported as unavailable, without detail. */
const RULE = /^(audit_export_[a-z_]+|idempotency_conflict)$/;
/** Recorded refusals. A broken source is the organization's problem to see, not a missing page. */
const refusal = (reason: string) => reason === "not_found" ? 404 as const : ["revoked", "expired", "record_protected", "policy_changed"].includes(reason) ? 403 as const : reason === "request_invalid" ? 400 as const : 503 as const;

export function registerAuditExportRoutes(app: Hono<AppEnv>, repository: Repository, tenant: string | null) {
  const limit = bodyLimit({ maxSize: 32 * 1024, onError: c => c.json({ error: "audit_export_request_too_large" }, 413) });
  const run = async (c: Context<AppEnv>, work: (service: Exports, key: string) => Promise<object>, status: 200 | 201 = 200) => {
    c.header("Cache-Control", "private, no-store");
    const principal = c.get("principal");
    if (!principal) return c.json({ error: "verified_identity_required" }, 403);
    if (!tenant || repository.kind !== "postgres") return c.json({ error: "audit_exports_unavailable" }, 503);
    if (principal.organizationId !== tenant) return c.json({ error: "not_found" }, 404);
    try {
      const result = await work(createAuditExports(repository, { organizationId: principal.organizationId, subject: principal.subject }), c.req.header("idempotency-key") ?? "");
      if ("refused" in result) { const reason = result.refused as string; return c.json({ error: reason === "not_found" ? reason : `audit_export_${reason}` }, refusal(reason)); }
      return c.json(result, status);
    } catch (error) {
      if (error instanceof AccessError) return c.json({ error: error.message }, error.status);
      if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: "invalid_audit_export_request" }, 400);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "idempotency_key_required") return c.json({ error: reason }, 400);
      if (reason === "audit_export_history_changed") return c.json({ error: reason }, 503);
      if (RULE.test(reason)) return c.json({ error: reason }, 409);
      return c.json({ error: "audit_exports_unavailable" }, 503);
    }
  };
  const body = (c: Context<AppEnv>) => c.req.json() as Promise<unknown>, p = (c: Context<AppEnv>, name: string) => c.req.param(name)!;
  const keyed = (key: string) => { if (!/^[A-Za-z0-9:_-]{1,128}$/.test(key)) throw new Error("idempotency_key_required"); return key; };

  app.get(exportsPath, c => run(c, service => service.list()));
  app.post(exportsPath, limit, c => run(c, async (service, key) => service.create(keyed(key), await body(c)), 201));
  app.post(`${exportsPath}/grants`, limit, c => run(c, async (service, key) => service.grant(keyed(key), await body(c)), 201));
  app.post(`${exportsPath}/grants/:grantId/revocation`, limit, c => run(c, async (service, key) => service.revoke(p(c, "grantId"), keyed(key), await body(c)), 201));
  app.post(`${exportsPath}/protections`, limit, c => run(c, async (service, key) => service.protect(keyed(key), await body(c)), 201));
  app.post(`${exportsPath}/:exportId/pages`, limit, c => run(c, async service => service.page(p(c, "exportId"), await body(c))));
}
