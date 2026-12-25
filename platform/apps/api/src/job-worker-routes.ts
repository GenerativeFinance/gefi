import { timingSafeEqual } from "node:crypto";
import type { Hono, Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Repository } from "@gefi/db";
import { canonical, Digest, Id, type Scope } from "@gefi/schemas/domain/common";
import { Measurements } from "@gefi/schemas/domain/jobs";
import { OutputReceipt } from "@gefi/schemas/domain/manifests";
import { z } from "zod";
import type { AppEnv } from "./index.js";
import { createDurableJobs, type JobServices } from "./durable-jobs.js";
import { createOutputStore, type OutputServices } from "./output-store.js";
import { createRunManifestRepository, type RunManifestServices } from "./run-manifests.js";

export type JobWorkerOptions = {
  /** `supervisor` is the identity that confirms this worker's stops and recovers its expired attempts (#1521). */
  credentials: readonly { subject: string; token: string; supervisor?: { subject: string; token: string } }[];
  jobs: JobServices;
  artifacts: RunManifestServices;
  /** Where workers publish. Without it they cannot. */
  outputs?: OutputServices;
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
  z.object({ command: z.literal("assignment"), fence }).strict(),
]);
const dispatch = z.discriminatedUnion("command", [
  z.object({ command: z.literal("pending") }).strict(),
  z.object({ command: z.literal("deliver"), reference: Digest }).strict(),
]);
const supervision = z.discriminatedUnion("command", [
  z.object({ command: z.literal("expired") }).strict(),
  z.object({ command: z.literal("confirm_stop"), jobId: Id, attemptId: Id }).strict(),
  z.object({ command: z.literal("recover"), jobId: Id }).strict(),
]);
const publication = z.object({ fence, receipt: OutputReceipt, content: z.base64() }).strict();
/** The database refuses a larger object. */
const OUTPUT_LIMIT = 32 * 1024 * 1024;

export function registerJobWorkerRoutes(app: Hono<AppEnv>, repo: Repository, tenant: string, options: JobWorkerOptions) {
  if (repo.kind !== "postgres") throw new Error("job_worker_postgres_required");
  const account = z.object({ subject: z.string().regex(/^github\|[1-9][0-9]*$/), token: secret }).strict();
  const credentials = z.array(account.extend({ supervisor: account.optional() })).min(1).max(50).parse(options.credentials);
  const supervisors = credentials.flatMap(entry => entry.supervisor ? [{ ...entry.supervisor, worker: entry.subject }] : []);
  if (new Set([...credentials, ...supervisors].map(entry => entry.token)).size !== credentials.length + supervisors.length) throw new Error("job_worker_credentials_not_distinct");
  if (supervisors.some(entry => credentials.some(worker => worker.subject === entry.subject))) throw new Error("job_supervisor_must_not_be_a_worker");
  const known = <T extends { token: string }>(entries: readonly T[]) => {
    const identities = entries.map(entry => ({ entry, token: Buffer.from(entry.token) }));
    return (c: Context<AppEnv>) => {
      const header = c.req.header("authorization");
      const value = header?.startsWith(tokenPrefix) && header.length === 71 ? header.slice(tokenPrefix.length) : null;
      return value && secret.safeParse(value).success ? identities.find(candidate => timingSafeEqual(candidate.token, Buffer.from(value)))?.entry : undefined;
    };
  };
  const workerOf = known(credentials), supervisorOf = known(supervisors);
  const route = "/internal/v1/jobs/:projectId/:jobId";
  /** Authenticates first, then parses. Every refusal is a stable code. */
  const answer = async (c: Context<AppEnv>, subject: string | undefined, work: (principal: { organizationId: string; subject: string }, scope: Scope) => Promise<Response>) => {
    c.header("Cache-Control", "private, no-store");
    if (!subject) return c.json({ error: "worker_unauthorized" }, 401);
    try {
      return await work({ organizationId: tenant, subject }, { tenantId: tenant, projectId: Id.parse(c.req.param("projectId")) });
    } catch (error) {
      if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: "invalid_worker_command" }, 422);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "not_found") return c.json({ error: "worker_scope_unavailable" }, 404);
      if (["stale_worker_lease", "cancellation_requested", "cancellation_not_requested", "job_not_reservable",
        "job_attempt_mismatch", "capacity_reserved", "invalid_job_transition", "output_not_committed", "worker_stop_unconfirmed", "lease_not_expired", "job_policy_unavailable",
        "output_conflict", "output_rights_unavailable", "output_binding_mismatch", "receipt_exists"].includes(reason)) {
        return c.json({ error: reason }, 409);
      }
      return c.json({ error: "worker_operation_unavailable" }, 503);
    }
  };
  const respond = (c: Context<AppEnv>) => answer(c, workerOf(c)?.subject, async (principal, scope) => {
    const id = Id.parse(c.req.param("jobId"));
    const input = body.parse(await c.req.json());
    const jobs = createDurableJobs(repo, principal, options.jobs);
    switch (input.command) {
      case "claim": return c.json(await jobs.reserve(scope, id, input.attemptId));
      case "heartbeat": return c.json(await jobs.heartbeat(scope, id, input.fence));
      case "observe": return c.json(await jobs.measure(scope, id, input.fence, input.measurements));
      case "advance": return c.json(await jobs.advance(scope, id, input.fence, input.stage, input.receiptId));
      case "acknowledge_cancel": return c.json(await jobs.acknowledgeCancel(scope, id, input.fence));
      case "assignment": {
        const work = await jobs.assignment(scope, id, input.fence);
        // The input as text, so the worker hashes and runs the very bytes the platform measured at submission.
        return c.json({ ...work, input: canonical(work.manifest.body.parameters.input ?? null) });
      }
      case "read_artifact": {
        await jobs.activeReceipt(scope, id, input.fence, input.receiptId);
        const runs = createRunManifestRepository(repo, principal, options.artifacts);
        const { receipt, bytes } = await runs.retrieve(scope, input.receiptId);
        await jobs.activeReceipt(scope, id, input.fence, input.receiptId);
        return c.body(new Uint8Array(bytes), 200, { "Content-Type": receipt.artifact.mediaType, "X-Content-SHA256": receipt.artifact.sha256 });
      }
    }
  });
  app.post(route, bodyLimit({ maxSize: 8192, onError: c => c.json({ error: "worker_command_too_large" }, 413) }), respond);
  const small = bodyLimit({ maxSize: 8192, onError: c => c.json({ error: "worker_command_too_large" }, 413) });
  // The queue: a worker asks for the references of waiting jobs and claims them one at a time. Claiming one twice is safe.
  app.post("/internal/v1/job-dispatches/:projectId", small, c => answer(c, workerOf(c)?.subject, async (principal, scope) => {
    const input = dispatch.parse(await c.req.json()), jobs = createDurableJobs(repo, principal, options.jobs);
    return c.json(input.command === "pending" ? { references: await jobs.pendingDispatches(scope) } : await jobs.deliver(input.reference));
  }));
  app.post("/internal/v1/job-supervision/:projectId", small, c => {
    const supervisor = supervisorOf(c);
    return answer(c, supervisor?.subject, async (principal, scope) => {
      const input = supervision.parse(await c.req.json()), jobs = createDurableJobs(repo, principal, options.jobs);
      if (input.command === "expired") return c.json({ attempts: await jobs.expiredLeases(scope, supervisor!.worker) });
      if (input.command === "confirm_stop") return c.json(await jobs.confirmStop(scope, input.jobId, input.attemptId, supervisor!.worker));
      const { stage } = await jobs.recover(scope, input.jobId);
      return c.json({ stage });
    });
  });
  const { outputs } = options;
  if (outputs) app.post(`${route}/output`, bodyLimit({ maxSize: Math.ceil(OUTPUT_LIMIT / 3) * 4 + 8192, onError: c => c.json({ error: "worker_output_too_large" }, 413) }),
    c => answer(c, workerOf(c)?.subject, async (principal, scope) => {
      const input = publication.parse(await c.req.json());
      if (input.receipt.scope.tenantId !== scope.tenantId || input.receipt.scope.projectId !== scope.projectId) throw new Error("not_found");
      return c.json(await createOutputStore(repo, principal, outputs).publish(input.receipt, input.fence, Buffer.from(input.content, "base64")));
    }));
}
