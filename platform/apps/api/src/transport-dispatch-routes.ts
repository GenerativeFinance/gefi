import { timingSafeEqual } from "node:crypto";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Repository } from "@gefi/db";
import { z } from "zod";
import { AccessError } from "./authorization.js";
import type { AppEnv } from "./index.js";
import { createTransportDispatch, OpenAttempt, RecordOutcome, TransportDispatchError, type TransportDispatchOptions } from "./transport-dispatch.js";

export type TransportDispatchRouteOptions = TransportDispatchOptions & {
  /** Dedicated transport worker credentials; distinct from job-worker and verifier tokens. */
  credentials: readonly { subject: string; token: string }[];
};

const secret = z.string().regex(/^[a-f0-9]{64}$/);
const tokenPrefix = "Bearer ";
const command = z.discriminatedUnion("command", [z.object({ command: z.literal("read") }).strict(), OpenAttempt, RecordOutcome]);

/** `POST /internal/v1/transport-grants/:grantId` for the transport coordinator. */
export function registerTransportDispatchRoutes(app: Hono<AppEnv>, repo: Repository, tenant: string, options: TransportDispatchRouteOptions) {
  if (repo.kind !== "postgres") throw new Error("transport_dispatch_postgres_required");
  const credentials = z.array(z.object({ subject: z.string().regex(/^github\|[1-9][0-9]*$/), token: secret }).strict())
    .min(1).max(20).parse(options.credentials);
  if (new Set(credentials.map(entry => entry.token)).size !== credentials.length) throw new Error("transport_dispatch_credentials_not_distinct");
  const identities = credentials.map(entry => ({ subject: entry.subject, token: Buffer.from(entry.token) }));
  const dispatch = createTransportDispatch(repo, tenant, options);
  const respond = async (c: Context<AppEnv>) => {
    c.header("Cache-Control", "private, no-store");
    const header = c.req.header("authorization");
    const value = header?.startsWith(tokenPrefix) && header.length === 71 ? header.slice(tokenPrefix.length) : null;
    const identity = value && secret.safeParse(value).success
      ? identities.find(candidate => timingSafeEqual(candidate.token, Buffer.from(value))) : undefined;
    if (!identity) return c.json({ error: "transport_unauthorized" }, 401);
    try {
      const grantId = z.uuid().parse(c.req.param("grantId"));
      const input = command.parse(await c.req.json());
      if (input.command === "read") return c.json(await dispatch.read(identity.subject, grantId));
      const result = input.command === "open_attempt"
        ? await dispatch.openAttempt(identity.subject, grantId, input)
        : await dispatch.recordOutcome(identity.subject, grantId, input);
      return c.json(result.body, result.status);
    } catch (error) {
      if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: "invalid_transport_command" }, 422);
      if (error instanceof TransportDispatchError) {
        if (error.retryAfterSeconds) c.header("Retry-After", String(error.retryAfterSeconds));
        return c.json({ error: error.code }, error.status);
      }
      if (error instanceof AccessError) return c.json({ error: "transport_worker_revoked" }, 403);
      return c.json({ error: "transport_dispatch_unavailable" }, 503);
    }
  };
  app.post("/internal/v1/transport-grants/:grantId",
    bodyLimit({ maxSize: 4096, onError: c => c.json({ error: "transport_command_too_large" }, 413) }), respond);
}
