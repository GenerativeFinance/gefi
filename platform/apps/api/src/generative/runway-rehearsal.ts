// #2266: checks a rehearsed explanation of a stored GF-M38 run against that run. The trace comes from a fixture and has no
// authority: access, digests, amounts and statements are all worked out here again. No route imports this and no model runs.
import type { MemoryStore } from "@gefi/db";
import { bytesDigest, canonical, Digest, Id } from "@gefi/schemas/domain/common";
import { ExperimentResult } from "@gefi/schemas/domain/evidence";
import { Attempt, OutputReceipt, verifyManifest } from "@gefi/schemas/domain/manifests";
import { recordedRunwayOutcome, type RunwayOutcome } from "@gefi/schemas/domain/runway-outcome";
import { MappingRefusal, bindFields, sealRun, type AdmittedRun, type FieldMapping, type MappingSession } from "@gefi/schemas/domain/specialist-field-mapping";
import { createMemoryStore, type TenantClient } from "@gefi/db";
import { z } from "zod";
import { currentDatasetUse } from "../dataset-rights.js";
import { scopedDomainId, type VerifiedDomainPrincipal } from "../domain-access.js";
import { versionUseStop } from "../model-use.js";
import { projectTransactions, type ProjectWork } from "../project-transactions.js";
import { valuationExecution } from "../valuation-runs.js";
import { checkAnswer, type EvidenceSource } from "./assistance-claims.js";
import { ReviewRefused } from "./assisted-review.js";
import { hash } from "./grounding.js";

const OPERATION = "explain_result", PERMISSIONS = ["models:read", "runs:read", "evidence:read", "datasets:read"] as const;
/** How a mapped field becomes a fact. A supplied or calculated amount is an assumption of the run, never a reported one. */
const BASIS = { supplied: "scenario", calculated: "scenario", projected: "forecast" } as const;
const LIMITATIONS = ["Rehearsal on synthetic data. Nobody has reviewed this explanation.", "The number of months excludes planned hiring and funding."];
/** The gate's own definition of the operation, without its schema objects. */
export const operationDigest = (operations: RehearsalOptions["gate"]["operations"]) => { const { permission, purpose, input } = operations[OPERATION]; return hash({ operation: OPERATION, permission, purpose, input: z.toJSONSchema(input) }); };
/** Raise the version when `factsOf` changes, so that an earlier trace no longer matches. */
export const TOOL_DIGEST = hash({ tool: "explain-runway", facts: "gefi.intel.runway-facts.v1", mapping: "gefi.intel.field-mapping.v1", outcome: "gefi.intel.runway-outcome.v1", basis: BASIS, limitations: LIMITATIONS });

export const RehearsalTrace = z.strictObject({
  schema: z.literal("gefi.intel.runway-rehearsal.v1"), modelId: z.string().min(1).max(128), operation: z.string().max(64),
  /** The text of a `gefi.intel.application-request.v1`, as the specialist received it. */
  request: z.string().max(16_384),
  digests: z.strictObject({ operation: Digest, prompt: Digest, tool: Digest, mapping: Digest, evidence: Digest }),
  answer: z.unknown(),
});
export type RehearsalTrace = z.infer<typeof RehearsalTrace>;
export type RehearsalEvent = { event: "runway_rehearsal"; status: string; reason: string | null; mappingDigest: string | null; resultDigest: string };
export type RehearsalOptions = {
  /** The projects that hold synthetic data only, as `organisation/project`. Any other project is refused. */
  synthetic: ReadonlySet<string>;
  /** The assistant's operations and its prompt digest. The caller passes them in, because nothing in the application may import the model gate. */
  gate: { operations: Record<typeof OPERATION, { permission: string; purpose: string; input: z.ZodType }>; promptDigest: string };
  now: () => Date; maxAgeDays: number; record?: (event: RehearsalEvent) => void;
};
const refuse = (reason: string): never => { throw new ReviewRefused(reason); };

/** Only these tables are read. A check that needs another one fails instead of finding it empty. */
async function tables({ sql, organizationId, projectId }: ProjectWork) {
  const own = sql`organization_id = ${organizationId} and project_id = ${projectId}`;
  const loaded: Partial<Record<keyof MemoryStore, unknown[]>> = {
    modelUses: [...await sql`select * from domain_model_uses where ${own}`], modelUseEvents: [...await sql`select * from domain_model_use_events where ${own}`],
    modelActivationRevocations: [...await sql`select * from domain_model_activation_revocations where ${own}`],
    datasets: [...await sql`select * from domain_datasets where ${own}`], datasetPolicies: [...await sql`select * from domain_dataset_policies where ${own}`],
    datasetSnapshots: [...await sql`select * from domain_dataset_snapshots where ${own}`], datasetUploadRecords: [...await sql`select * from domain_dataset_upload_records where ${own}`],
  };
  const state = createMemoryStore();
  for (const key of Object.keys(state)) Object.defineProperty(state, key, key in loaded ? { value: loaded[key as keyof MemoryStore] } : { get() { throw new Error(`state_not_loaded:${key}`); } });
  return state;
}

/** The stored run as a sealed record, or null when this project has no such run. Everything is read again on each call. */
async function storedRun(work: ProjectWork, runId: string, now: Date): Promise<AdmittedRun | null> {
  const { sql, organizationId, projectId } = work, scope = { tenantId: organizationId, projectId };
  const [row] = await sql<{ id: string; manifestId: string; attempt: unknown; manifest: unknown; result: unknown; receipt: unknown; content: string | null }[]>`
    select a.id, a.manifest_id, a.attempt, m.manifest, r.result, o.receipt, x.content
    from domain_run_attempts a join domain_run_manifests m on m.organization_id = a.organization_id and m.project_id = a.project_id and m.id = a.manifest_id
    left join domain_experiment_results r on r.organization_id = a.organization_id and r.attempt_id = a.id
    left join domain_run_outputs o on o.organization_id = a.organization_id and o.attempt_id = a.id
    left join artifacts x on x.organization_id = a.organization_id and x.id::text = o.receipt #>> '{artifact,id}'
    where a.organization_id = ${organizationId} and a.project_id = ${projectId} and a.run_id = ${runId} and a.parent_attempt_id is null`;
  if (!row) return null;
  const manifest = await verifyManifest(row.manifest).catch(() => refuse("record_damaged")), { body } = manifest, attempt = Attempt.parse(row.attempt);
  if (body.parameters.execution !== valuationExecution) return null;
  if (canonical(body.scope) !== canonical(scope) || manifest.manifestId !== row.manifestId || attempt.manifestId !== manifest.manifestId || attempt.runId !== runId ||
    scopedDomainId(projectId, attempt.id) !== row.id) return refuse("record_damaged");
  const result = ExperimentResult.safeParse(row.result);
  if (!result.success || result.data.wire.status !== "passed" || !row.receipt || row.content === null) return refuse("result_withheld");
  const receipt = OutputReceipt.parse(row.receipt), bytes = new TextEncoder().encode(row.content);
  if (receipt.attemptId !== attempt.id || receipt.manifestId !== manifest.manifestId || receipt.runId !== runId || bytes.byteLength !== receipt.artifact.bytes ||
    await bytesDigest(bytes) !== receipt.artifact.sha256) return refuse("record_damaged");
  const artifact = JSON.parse(row.content) as Record<string, unknown> & { output: AdmittedRun["output"] }, { input } = body.parameters;
  if (artifact.runId !== runId || artifact.attemptId !== attempt.id || artifact.manifestId !== manifest.manifestId || artifact.modelVersionId !== body.modelVersionId) return refuse("record_damaged");

  const state = await tables(work);
  if (state.modelActivationRevocations.some(row => row.activationId === body.parameters.activationId)) return refuse("model_activation_revoked");
  const stop = versionUseStop(state, scope, body.modelVersionId, "deterministic", now);
  if (stop) return refuse(stop);
  // A runway run keeps its input, not a dataset. Its source is the registered snapshot that holds exactly those bytes.
  const inputSha256 = await bytesDigest(new TextEncoder().encode(canonical(input ?? null)));
  const sources = state.datasetSnapshots.filter(row => (row.body as { contentDigest?: unknown }).contentDigest === inputSha256), [source] = sources;
  if (!source) return refuse("source_not_recorded");
  if (sources.length > 1) return refuse("source_ambiguous");
  const use = currentDatasetUse(state, scope, (source.body as { id: string }).id, "derived_artifact", "derived_artifact", now);
  if (use.status !== "permitted") return refuse("source_withdrawn");
  if (state.datasetSnapshots.some(row => row.parentSnapshotId === source.id)) return refuse("source_corrected");
  return sealRun({ organization: organizationId, project: projectId, run: runId, model: { model_id: body.modelDefinitionId, version: String(artifact.output.modelVersion) },
    engine_sha256: body.engine.sha256, dataset: { dataset_id: use.binding.datasetId, revision: use.binding.snapshotId, sha256: use.binding.snapshotDigest },
    purposes: ["analysis"], state: "unverified", input: input as AdmittedRun["input"], output: artifact.output });
}

const dayBefore = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
function decimal(minor: string, digits: number) {
  const sign = minor.startsWith("-") ? "-" : "", text = minor.replace("-", "").padStart(digits + 1, "0");
  return digits ? `${sign}${text.slice(0, -digits)}.${text.slice(-digits)}` : sign + text;
}
/** One source per period, so that each figure is cited with its own. The fingerprint holds the mapping and the tool too. */
export function factsOf(mapping: FieldMapping): EvidenceSource[] {
  const periods = new Map<string, EvidenceSource["payload"]>();
  for (const field of mapping.arguments) {
    // A date is not a figure. The product shows it from the stored run, in `outcome`.
    if (field.unit === "date") continue;
    const [start, end] = field.period.split("/") as [string, string?], months = field.unit === "months" ? field.value.split("/").map(BigInt) as [bigint, bigint] : null;
    const payload = periods.get(field.period) ?? { period: { start, end: end ? dayBefore(end) : start }, facts: [], paragraphs: [], limitations: LIMITATIONS };
    // The exact ratio often has no finite decimal, so only the completed months can be cited.
    payload.facts.push({ id: months ? "completed_runway_months" : field.name, metric: months ? "completed_runway_months" : field.name,
      value: months ? (months[0] / months[1]).toString() : decimal(field.value, field.scale), unit: months ? "months" : field.currency!, currency: field.currency,
      basis: BASIS[field.basis as keyof typeof BASIS], severity: "normal", missingReason: null, qualifiers: [] });
    periods.set(field.period, payload);
  }
  return [...periods].map(([period, payload]) => ({ sourceId: period.replace("/", "_"), payload, fingerprint: hash({ mapping: mapping.mapping_digest, tool: TOOL_DIGEST, payload }) }));
}

type Evidence = { record: AdmittedRun; mapping: FieldMapping; sources: EvidenceSource[]; evidenceDigest: string };
/** What the trace may rest on now. Throws `ReviewRefused` with one stable reason. */
async function evidenceFor(work: ProjectWork, trace: RehearsalTrace, { synthetic, gate, now, maxAgeDays }: RehearsalOptions): Promise<Evidence> {
  const { organizationId, projectId, permissions } = work, at = now();
  if (!PERMISSIONS.every(permission => permissions.has(permission))) return refuse("not_found");
  if (!synthetic.has(`${organizationId}/${projectId}`)) return refuse("project_not_synthetic");
  if (trace.operation !== OPERATION || trace.digests.operation !== operationDigest(gate.operations)) return refuse("operation_mismatch");
  if (trace.digests.prompt !== gate.promptDigest) return refuse("prompt_mismatch");
  if (trace.digests.tool !== TOOL_DIGEST) return refuse("tool_mismatch");
  let named: unknown;
  try { named = (JSON.parse(trace.request) as { arguments?: { run?: unknown } }).arguments?.run; } catch { /* `bindFields` gives the reason */ }
  const runId = Id.safeParse(named), record = runId.success ? await storedRun(work, runId.data, at) : null;
  const session: MappingSession = { organization: organizationId, project: projectId, models: record ? [record.model] : [{ model_id: "model-startup-runway-tracker", version: "runway-1.0.0" }],
    states: ["unverified"], maxAgeDays, revoked: [], today: at.toISOString().slice(0, 10) };
  let mapping: FieldMapping;
  try { mapping = await bindFields(trace.request, session, record ? [record] : []); }
  catch (error) { if (error instanceof MappingRefusal) return refuse(error.message); throw error; }
  if (trace.digests.mapping !== mapping.mapping_digest) return refuse("mapping_mismatch");
  const sources = factsOf(mapping), evidenceDigest = hash(sources);
  if (trace.digests.evidence !== evidenceDigest) return refuse("evidence_mismatch");
  return { record: record!, mapping, sources, evidenceDigest };
}

/** For `createAssistedRecords`: the evidence of a trace, read inside the caller's own transaction each time a paragraph is saved, approved or shown. */
export const rehearsalSources = (raw: unknown, options: RehearsalOptions) => async (work: ProjectWork) => {
  const trace = RehearsalTrace.safeParse(raw);
  return trace.success ? (await evidenceFor(work, trace.data, options)).sources : refuse("trace_not_permitted");
};

export type Rehearsal = {
  status: "supported" | "abstained" | "refused"; reason: string | null; statements: string[]; outcome: RunwayOutcome | null; mappingDigest: string | null; evidenceDigest: string | null;
  rehearsal: true; review: "required"; watermark: "DRAFT"; manualPath: "available"; resultDigest: string;
  /** Not part of `resultDigest`. */ timingsMs: { evidence: number; recheck: number; answer: number };
};

/** Reads the evidence, reads it again as if the model had answered in between, and only then checks the answer. */
export async function rehearseRunway(client: TenantClient, principal: VerifiedDomainPrincipal, projectId: string, raw: unknown, options: RehearsalOptions): Promise<Rehearsal> {
  const transaction = projectTransactions(client, principal, refuse), timingsMs = { evidence: 0, recheck: 0, answer: 0 };
  const timed = async <T>(stage: keyof typeof timingsMs, work: () => Promise<T>) => { const start = performance.now(); try { return await work(); } finally { timingsMs[stage] = performance.now() - start; } };
  const finish = (found: Pick<Rehearsal, "status" | "reason" | "statements" | "outcome" | "mappingDigest" | "evidenceDigest">): Rehearsal => {
    const body = { ...found, rehearsal: true, review: "required", watermark: "DRAFT", manualPath: "available" } as const, resultDigest = hash({ operation: operationDigest(options.gate.operations), prompt: options.gate.promptDigest, tool: TOOL_DIGEST, body });
    // Identifiers and reasons only: no question, amount or answer.
    options.record?.({ event: "runway_rehearsal", status: found.status, reason: found.reason, mappingDigest: found.mappingDigest, resultDigest });
    return { ...body, resultDigest, timingsMs };
  };
  try {
    const parsed = RehearsalTrace.safeParse(raw);
    if (!parsed.success) return refuse("trace_not_permitted");
    const read = () => transaction(projectId, "evidence:read", work => evidenceFor(work, parsed.data, options));
    const shown = await timed("evidence", read), current = await timed("recheck", read);
    return await timed("answer", async () => {
      const answer = checkAnswer(parsed.data.answer, current.sources, Object.fromEntries(shown.sources.map(source => [source.sourceId, source.fingerprint])));
      const { record_digest: _, ...outcome } = await recordedRunwayOutcome(current.record);
      return { status: answer.status, reason: answer.status === "supported" ? null : answer.reason, statements: answer.status === "supported" ? answer.statements : [],
        outcome, mappingDigest: current.mapping.mapping_digest, evidenceDigest: current.evidenceDigest };
    }).then(finish);
  } catch (error) {
    if (!(error instanceof ReviewRefused)) throw error;
    return finish({ status: "refused", reason: error.reason, statements: [], outcome: null, mappingDigest: null, evidenceDigest: null });
  }
}
