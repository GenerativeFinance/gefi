import { bytesDigest, canonical, Digest, Id, Revision, Status, Timestamp, type Scope } from "@gefi/schemas/domain/common";
import { Attempt, OutputReceipt } from "@gefi/schemas/domain/manifests";
import { z } from "zod";
import { failureFor, readProjectResponse, type Outcome } from "./project-model-registry";

const modelId = z.uuid();
const versionNumber = z.number().int().positive().safe();
const workspaceModels = z.object({ items: z.array(z.object({ id: modelId, organizationId: z.uuid(),
  projectId: Id.nullish(), name: z.string().min(1), version: versionNumber.optional() })) });
const revision = z.object({
  status: z.enum(["current", "stale", "unavailable"]),
  used: z.object({ modelVersion: versionNumber, snapshotDigest: Digest }),
  current: z.object({ modelVersion: versionNumber, snapshotDigest: Digest.nullable() }),
});
const historyRow = z.object({ runId: Digest, manifestId: Digest, attemptId: Id, createdAt: Timestamp, status: Status.nullable(),
  scenarioId: z.uuid().nullable(), revision });
const historyPage = z.object({ modelId, modelVersionId: Id, runs: z.array(historyRow).max(25), next: Digest.nullable() });
const retainedRun = z.object({ runId: Digest, manifestId: Digest, modelDefinitionId: Id, modelVersionId: Id,
  sourceRevision: Revision, sourceDigest: Digest, environmentDigest: Digest, attempts: z.array(Attempt) });
const attemptRecord = z.object({ attempt: Attempt, receipts: z.array(OutputReceipt),
  evidence: z.object({ id: Id, status: Status }).nullable() });

export type ValuationHistoryRow = z.infer<typeof historyRow>;
const selection = z.object({ model: modelId.optional(), scenario: z.uuid().optional(), run: Digest.optional(), after: Digest.optional() })
  .refine(value => value.model || !(value.scenario || value.run || value.after));
export type ValuationSelection = z.infer<typeof selection>;
export type RetainedValuation = { run: z.infer<typeof retainedRun>; record: z.infer<typeof attemptRecord> };

const warningsIdentity = z.object({ receiptId: Id, runId: Id, attemptId: Id, manifestId: Digest, modelVersionId: Id, artifactSha256: Digest });
const storedWarnings = z.discriminatedUnion("warningsStatus", [
  warningsIdentity.extend({ warningsStatus: z.literal("reported"), warnings: z.array(z.string().min(1)).min(1) }),
  warningsIdentity.extend({ warningsStatus: z.literal("none_reported"), warnings: z.array(z.string()).length(0) }),
  warningsIdentity.extend({ warningsStatus: z.enum(["not_reported_by_producer", "unreadable"]), warnings: z.null() }),
]);
export type StoredWarnings = Pick<z.infer<typeof storedWarnings>, "warningsStatus" | "warnings">;

const malformed = { kind: "malformed", status: 200 } as const;
const readAt = (path: string, scope: Scope) => `/api/control/v1/projects/${encodeURIComponent(scope.projectId)}/${path}`;

export function parseValuationSelection(params: Pick<URLSearchParams, "getAll">) {
  const entries = ["model", "scenario", "run", "after"].map(key => [key, params.getAll(key)] as const);
  if (entries.some(([, values]) => values.length > 1)) return undefined;
  const parsed = selection.safeParse(Object.fromEntries(entries.map(([key, values]) => [key, values[0]])));
  return parsed.success ? parsed.data : undefined;
}

export async function readWorkspaceModels(scope: Scope, signal: AbortSignal, fetcher = fetch) {
  const response = await readProjectResponse("/api/control/v1/models", workspaceModels, signal, fetcher);
  if (response.kind !== "ok") return response;
  const models = response.data.items.filter(item => item.projectId === scope.projectId && item.organizationId === scope.tenantId);
  return { kind: "ok", data: models } as const;
}

export async function readValuationHistory(scope: Scope, versionId: string, selected: ValuationSelection & { model: string },
  signal: AbortSignal, fetcher = fetch): Promise<Outcome<z.infer<typeof historyPage>>> {
  const query = new URLSearchParams({ modelId: selected.model, limit: "25" });
  if (selected.scenario) query.set("scenarioId", selected.scenario);
  const cursors = new Set<string>();
  let after = selected.after;
  while (true) {
    if (after) {
      if (cursors.has(after)) return malformed;
      cursors.add(after);
      query.set("after", after);
    }
    const page = await readProjectResponse(readAt(`model-registry/${encodeURIComponent(versionId)}/runs?${query}`, scope), historyPage, signal, fetcher);
    if (page.kind !== "ok") return page;
    const { data } = page;
    if (data.modelId !== selected.model || data.modelVersionId !== versionId ||
        data.runs.some(row => row.runId === after || (selected.scenario && row.scenarioId !== selected.scenario)) ||
        new Set(data.runs.map(row => row.runId)).size !== data.runs.length ||
        (data.next && data.next !== data.runs.at(-1)?.runId)) return malformed;
    if (!selected.run || data.runs.some(row => row.runId === selected.run)) return page;
    if (!data.next) return { kind: "not_found", status: 404 };
    after = data.next;
  }
}

export async function readRetainedValuation(scope: Scope, versionId: string, definitionId: string, row: ValuationHistoryRow,
  signal: AbortSignal, fetcher = fetch): Promise<Outcome<RetainedValuation>> {
  const [run, record] = await Promise.all([
    readProjectResponse(readAt(`runs/${encodeURIComponent(row.runId)}`, scope), retainedRun, signal, fetcher),
    readProjectResponse(readAt(`attempts/${encodeURIComponent(row.attemptId)}`, scope), attemptRecord, signal, fetcher),
  ]);
  if (run.kind !== "ok") return run;
  if (record.kind !== "ok") return record;
  const { attempt, receipts } = record.data;
  const fromRun = run.data.attempts.find(item => item.id === row.attemptId);
  if (run.data.runId !== row.runId || run.data.manifestId !== row.manifestId ||
      run.data.modelVersionId !== versionId || run.data.modelDefinitionId !== definitionId || !fromRun ||
      attempt.runId !== row.runId || attempt.manifestId !== row.manifestId || canonical(fromRun) !== canonical(attempt) ||
      receipts.some(receipt => receipt.scope.projectId !== scope.projectId || receipt.scope.tenantId !== scope.tenantId ||
        receipt.runId !== row.runId || receipt.attemptId !== row.attemptId || receipt.manifestId !== row.manifestId ||
        receipt.modelVersionId !== versionId)) return malformed;
  return { kind: "ok", data: { run: run.data, record: record.data } };
}

export async function readValuationArtifact(receipt: OutputReceipt, signal: AbortSignal, fetcher = fetch): Promise<Outcome<ArrayBuffer>> {
  try {
    const response = await fetcher(readAt(`receipts/${encodeURIComponent(receipt.id)}/artifact`, receipt.scope), { cache: "no-store", signal });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return { kind: failureFor(response.status), status: response.status };
    }
    if (response.headers.get("x-content-sha256") !== receipt.artifact.sha256) {
      await response.body?.cancel().catch(() => {});
      return malformed;
    }
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength !== receipt.artifact.bytes || await bytesDigest(new Uint8Array(bytes)) !== receipt.artifact.sha256) return malformed;
    return { kind: "ok", data: bytes };
  } catch (error) {
    if (signal.aborted) throw error;
    return { kind: "unavailable", status: null };
  }
}

/** The warnings kept in a receipt's stored output. An answer for any other receipt, run or artifact is refused. */
export async function readReceiptWarnings(receipt: OutputReceipt, signal: AbortSignal, fetcher = fetch): Promise<Outcome<StoredWarnings>> {
  const answer = await readProjectResponse(readAt(`receipts/${encodeURIComponent(receipt.id)}/warnings`, receipt.scope), storedWarnings, signal, fetcher);
  if (answer.kind !== "ok") return answer;
  const { warningsStatus, warnings, ...identity } = answer.data;
  if (identity.receiptId !== receipt.id || identity.runId !== receipt.runId || identity.attemptId !== receipt.attemptId ||
      identity.manifestId !== receipt.manifestId || identity.modelVersionId !== receipt.modelVersionId ||
      identity.artifactSha256 !== receipt.artifact.sha256) return malformed;
  return { kind: "ok", data: { warningsStatus, warnings } };
}
