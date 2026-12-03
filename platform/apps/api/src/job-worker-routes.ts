import { timingSafeEqual } from "node:crypto";
import type { Hono, Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Repository } from "@gefi/db";
import { Id } from "@gefi/schemas/domain/common";
import { Measurements } from "@gefi/schemas/domain/jobs";
import { z } from "zod";
import type { AppEnv } from "./index.js";
import { createDurableJobs, type JobServices } from "./durable-jobs.js";
import { createRunManifestRepository, type RunManifestServices } from "./run-manifests.js";

export type JobWorkerOptions = {
  credentials: readonly { subject: string; token: string }[];
  jobs: JobServices;
  artifacts: RunManifestServices;
};

const secret = z.string().regex(/^[a-f0-9]{64}$/);
const fence = z.number().int().positive().safe();
const tokenPrefix = "Bearer ";
const body = z.discriminatedUnion("command", [
  z.object({ command: z.literal("claim"), attemptId: Id }).strict(),
  z.object({ command: z.literal("heartbeat"), fence }).strict(),
  z.object({ command: z.literal("observe"), fence, measurements: Measurements }).strict(),
  z.object({ command: z.literal("advance"), fence,
    stage: z.enum(["training", "proving", "verifying", "evaluating", "publishing", "completed"]),
    receiptId: Id.optional() }).strict(),
  z.object({ command: z.literal("acknowledge_cancel"), fence }).strict(),
  z.object({ command: z.literal("read_artifact"), fence, receiptId: Id }).strict(),
]);

export function registerJobWorkerRoutes(app: Hono<AppEnv>, repo: Repository, tenant: string, options: JobWorkerOptions) {
  if (repo.kind !== "postgres") throw new Error("job_worker_postgres_required");
  const credentials = z.array(z.object({ subject: z.string().regex(/^github\|[1-9][0-9]*$/), token: secret }).strict())
    .min(1).max(50).parse(options.credentials);
  if (new Set(credentials.map(c => c.token)).size !== credentials.length) throw new Error("job_worker_credentials_not_distinct");
  const identities = credentials.map(entry => ({ subject: entry.subject, token: Buffer.from(entry.token) }));
  const route = "/internal/v1/jobs/:projectId/:jobId";
  const respond = async (c: Context<AppEnv>) => {
    c.header("Cache-Control", "private, no-store");
    const header = c.req.header("authorization");
    const value = header?.startsWith(tokenPrefix) && header.length === 71 ? header.slice(tokenPrefix.length) : null;
    const identity = value && secret.safeParse(value).success
      ? identities.find(candidate => timingSafeEqual(candidate.token, Buffer.from(value))) : undefined;
    if (!identity) return c.json({ error: "worker_unauthorized" }, 401);
    const principal = { organizationId: tenant, subject: identity.subject };
    try {
      const scope = { tenantId: tenant, projectId: Id.parse(c.req.param("projectId")) };
      const id = Id.parse(c.req.param("jobId"));
      const input = body.parse(await c.req.json());
      const jobs = createDurableJobs(repo, principal, options.jobs);
      switch (input.command) {
        case "claim": return c.json(await jobs.reserve(scope, id, input.attemptId));
        case "heartbeat": return c.json(await jobs.heartbeat(scope, id, input.fence));
        case "observe": return c.json(await jobs.measure(scope, id, input.fence, input.measurements));
        case "advance": return c.json(await jobs.advance(scope, id, input.fence, input.stage, input.receiptId));
        case "acknowledge_cancel": return c.json(await jobs.acknowledgeCancel(scope, id, input.fence));
        case "read_artifact": {
          await jobs.activeReceipt(scope, id, input.fence, input.receiptId);
          const runs = createRunManifestRepository(repo, principal, options.artifacts);
          const { receipt, bytes } = await runs.retrieve(scope, input.receiptId);
          await jobs.activeReceipt(scope, id, input.fence, input.receiptId);
          return c.body(new Uint8Array(bytes), 200, { "Content-Type": receipt.artifact.mediaType, "X-Content-SHA256": receipt.artifact.sha256 });
        }
      }
    } catch (error) {
      if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: "invalid_worker_command" }, 422);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "not_found") return c.json({ error: "worker_scope_unavailable" }, 404);
      if (["stale_worker_lease", "cancellation_requested", "cancellation_not_requested", "job_not_reservable",
        "job_attempt_mismatch", "capacity_reserved", "invalid_job_transition", "output_not_committed", "worker_stop_unconfirmed"].includes(reason)) {
        return c.json({ error: reason }, 409);
      }
      return c.json({ error: "worker_operation_unavailable" }, 503);
    }
  };
  app.post(route, bodyLimit({ maxSize: 8192, onError: c => c.json({ error: "worker_command_too_large" }, 413) }), respond);
}
