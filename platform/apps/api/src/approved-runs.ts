// #1542: a saved run of a pinned calculation on an approved model definition (migration 0043).
// The caller names a definition version, the input and the changes. The approved request itself is built here, from the
// stored definition, in the transaction that records the attempt, and the calculation starts straight after it. Every
// attempt, a retry included, passes that check again. The database repeats it under a lock it shares with reviews.
import { randomUUID } from "node:crypto";
import type { TenantClient } from "@gefi/db";
import { bytesDigest, canonical, digest, Id } from "@gefi/schemas/domain/common";
import { z } from "zod";
import type { VerifiedDomainPrincipal } from "./domain-access.js";
import { approvalNow, type ApprovedRequest, approvedRequest, DefinitionError } from "./model-definition-versions.js";
import { projectTransactions, type ProjectWork } from "./project-transactions.js";

export type ApprovedProducer = {
  dependencyId: string; modelVersion: string; producerSha256: string; environmentSha256: string;
  produce(request: ApprovedRequest, changes: Record<string, unknown>): Promise<{ output: unknown } | { reason: string }>;
};
const refuse = (code: string, detail?: unknown): never => { throw new DefinitionError(code, detail); };
const Run = z.strictObject({ requestKey: Id, definitionId: Id, version: z.number().int().positive(),
  input: z.record(z.string(), z.json()), changes: z.record(z.string(), z.json()) });
const Echo = z.looseObject({ inputSha256: z.string(), modelVersion: z.string(), definition: z.record(z.string(), z.json()) });
/** The database saw a withdrawal that this transaction's own check could not: it was made outside the tenant lock. */
const notApproved = (error: unknown): never => {
  if ((error as { code?: string }).code === "23514" && (error as Error).message === "model definition is not approved") return refuse("definition_not_approved");
  throw error;
};
/** An attempt without an outcome after this long has lost its process: the calculation is stopped after ten seconds. */
export const ABANDONED_AFTER_SECONDS = 60;
const MAX_RESULT_BYTES = 1024 * 1024;

type Row = { id: string; attempt: number; requestSha256: string; definitionId: string; version: number; inputSha256: string; producerSha256: string;
  environmentSha256: string; approvalSeq: string; actorId: string; startedAt: Date; abandoned: boolean;
  status: "succeeded" | "failed" | null; result: string | null; resultSha256: string | null; reason: string | null; finishedAt: Date | null };
const textDigest = (text: string) => bytesDigest(new TextEncoder().encode(text));

export function createApprovedRuns(client: TenantClient, principal: VerifiedDomainPrincipal, producer: ApprovedProducer) {
  const transaction = projectTransactions(client, principal, refuse);
  const attemptsOf = async ({ sql, organizationId, projectId }: ProjectWork, requestKey: string) => [...await sql<Row[]>`
    select r.id, r.attempt, r.request_sha256, r.definition_id, r.version, r.input_sha256, r.producer_sha256, r.environment_sha256, r.approval_seq, r.actor_id, r.started_at,
      r.started_at < clock_timestamp() - make_interval(secs => ${ABANDONED_AFTER_SECONDS}) as abandoned, o.status, o.result, o.result_sha256, o.reason, o.finished_at
    from domain_approved_runs r left join domain_approved_run_outcomes o on (o.organization_id, o.run_id) = (r.organization_id, r.id)
    where r.organization_id = ${organizationId} and r.project_id = ${projectId} and r.request_key = ${requestKey} order by r.attempt`];

  /** A stored attempt. `approvalNow` is today's answer: a result saved before a withdrawal stays readable, and says so. */
  async function present(context: ProjectWork, row: Row) {
    if (row.result !== null && await textDigest(row.result) !== row.resultSha256) return refuse("run_altered");
    const { abandoned, result, ...rest } = row;
    return { ...rest, status: row.status ?? (abandoned ? "abandoned" as const : "running" as const), result: result === null ? null : JSON.parse(result) as unknown,
      approvalNow: await approvalNow(context, row.definitionId, row.version) };
  }

  return {
    async run(projectId: string, raw: unknown) {
      const parsed = Run.safeParse(raw);
      if (!parsed.success) return refuse("request_invalid");
      const { requestKey, definitionId, version, input, changes } = parsed.data;
      const requestSha256 = await digest("approved-run-request-v1", { definitionId, version, input, changes, dependencyId: producer.dependencyId, modelVersion: producer.modelVersion });
      const started = await transaction(projectId, "runs:write", async context => {
        const attempts = await attemptsOf(context, requestKey), last = attempts.at(-1);
        if (last && last.requestSha256 !== requestSha256) return refuse("request_key_reused");
        const finished = attempts.find(row => row.status !== null);
        if (finished) return { saved: await present(context, finished) };
        if (last && !last.abandoned) return refuse("run_in_progress", { id: last.id });
        const request = await approvedRequest(context, definitionId, version, { dependencyId: producer.dependencyId, modelVersion: producer.modelVersion, input });
        const { sql, organizationId, actorId } = context, id = randomUUID();
        await sql`insert into domain_approved_runs ${sql({ id, organization_id: organizationId, project_id: projectId, request_key: requestKey, attempt: (last?.attempt ?? 0) + 1,
          request_sha256: requestSha256, definition_id: definitionId, version, dependency_id: producer.dependencyId, model_version: producer.modelVersion, input_sha256: request.inputSha256,
          request: canonical({ request, changes }), producer_sha256: producer.producerSha256, environment_sha256: producer.environmentSha256, actor_id: actorId })}`.catch(notApproved);
        return { id, request };
      });
      if ("saved" in started) return { ...started.saved, delivery: "repeated" as const };

      const { id, request } = started;
      let result: string | null = null, reason: string | null = null;
      const outcome = await producer.produce(request, changes).catch(() => ({ reason: "producer_failed" }));
      if ("reason" in outcome) reason = outcome.reason;
      else {
        // The result must say it is for this definition and this input, or it is not saved as one.
        const echo = Echo.safeParse(outcome.output), { schemaVersion: _, dependencyId: __, modelVersion, inputSha256, input: ___, ...definition } = request;
        if (!echo.success || echo.data.inputSha256 !== inputSha256 || echo.data.modelVersion !== modelVersion || canonical(echo.data.definition) !== canonical(definition)) reason = "producer_response_invalid";
        else try {
          result = canonical(outcome.output);
          if (Buffer.byteLength(result) > MAX_RESULT_BYTES) { result = null; reason = "result_too_large"; }
        } catch { reason = "producer_response_invalid"; }
      }
      return client.transaction(principal.organizationId, async sql => {
        await sql`insert into domain_approved_run_outcomes ${sql({ organization_id: principal.organizationId, run_id: id, status: result === null ? "failed" : "succeeded",
          result, result_sha256: result === null ? null : await textDigest(result), reason })}`;
      }).then(() => transaction(projectId, "runs:read", async context => {
        const row = (await attemptsOf(context, requestKey)).find(attempt => attempt.id === id)!;
        return { ...await present(context, row), delivery: "first" as const };
      }));
    },

    /** Every attempt under one key, oldest first. */
    read(projectId: string, requestKey: string) {
      return transaction(projectId, "runs:read", async context => {
        const attempts = await attemptsOf(context, requestKey);
        if (!attempts.length) return refuse("not_found");
        return Promise.all(attempts.map(row => present(context, row)));
      });
    },
  };
}
