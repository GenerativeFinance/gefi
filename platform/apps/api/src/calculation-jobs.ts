import { createHash } from "node:crypto";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { postgresOutputObjects, type MemoryStore, type Repository } from "@gefi/db";
import { canonical, Digest, DOMAIN_VERSION, Id, Revision, type Scope } from "@gefi/schemas/domain/common";
import type { JobSpec } from "@gefi/schemas/domain/jobs";
import { buildManifest, ResourceCeilings, RunManifest } from "@gefi/schemas/domain/manifests";
import { z } from "zod";
import type { Principal } from "./authorization.js";
import { createDurableJobs, jobReceipt, type JobServices } from "./durable-jobs.js";
import type { VerifiedDomainPrincipal } from "./domain-access.js";
import type { AppEnv } from "./index.js";
import type { JobWorkerOptions } from "./job-worker-routes.js";
import { createOutputStore, type OutputObjects, type OutputServices } from "./output-store.js";
import { resolveProjectGrants } from "./project-admission.js";
import { createRunManifestRepository, type RunManifestServices } from "./run-manifests.js";

const INPUT_LIMIT = 4 * 1024 * 1024;
/** What the isolated runner checks before it starts a container (#1521). The image is named by its content, never by a tag. */
const Pins = z.object({
  entry: Id, modelVersion: z.string().min(1).max(128), image: z.string().regex(/^sha256:[a-f0-9]{64}$/), architecture: z.enum(["amd64", "arm64"]),
  sourceSha256: Digest, rounding: z.string().min(1).max(64), tolerance: z.string().min(1).max(64), seedPath: z.array(z.string().min(1)).min(1).nullable(),
}).strict();
const Calculation = Pins.extend({
  /** The name people submit. */
  id: Id, modelDefinitionId: Id, modelVersionId: Id, sourceRevision: Revision,
  ceilings: ResourceCeilings.refine(value => value.gpuCount === 0 && value.spendingMicros === "0", "calculations_use_no_gpu_and_spend_nothing"),
  cpuSlots: z.number().int().positive(), maxInputBytes: z.number().int().positive().max(INPUT_LIMIT),
  maxAttempts: z.number().int().min(1).max(10), leaseSeconds: z.number().positive().max(300),
}).strict();
const Configuration = z.object({
  capacity: z.object({ cpuSlots: z.number().int().positive(), memoryBytes: z.number().int().positive(), gpuCount: z.literal(0) }).strict(),
  calculations: z.array(Calculation).min(1).max(50),
}).strict().refine(value => new Set(value.calculations.map(row => row.id)).size === value.calculations.length, "duplicate_calculation");
type Calculation = z.infer<typeof Calculation>;
export type CalculationOptions = { configuration: z.infer<typeof Configuration>; workers: JobWorkerOptions["credentials"] };

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const pinsOf = (row: Calculation) => Pins.parse(Object.fromEntries(Object.keys(Pins.shape).map(key => [key, row[key as keyof Calculation]])));
/** Any change to the configured calculation gives another digest, and jobs admitted under the old one are no longer approved. */
const policyOf = (row: Calculation) => sha256(`gefi/calculation-policy/v1\0${canonical(row)}`);

/** Settings are public; the tokens are secrets and are read from their own variable. */
export function calculationOptionsFromEnvironment(env: NodeJS.ProcessEnv): CalculationOptions | undefined {
  if (env.GEFI_CALCULATIONS === undefined && env.GEFI_CALCULATION_WORKERS === undefined) return;
  if (!env.GEFI_CALCULATIONS || !env.GEFI_CALCULATION_WORKERS) throw new Error("GEFI_CALCULATIONS and GEFI_CALCULATION_WORKERS must be set together");
  let workers: unknown;
  // A JSON error message can quote its input.
  try { workers = JSON.parse(env.GEFI_CALCULATION_WORKERS); } catch { throw new Error("GEFI_CALCULATION_WORKERS is not valid JSON"); }
  return { configuration: Configuration.parse(JSON.parse(env.GEFI_CALCULATIONS)), workers: workers as JobWorkerOptions["credentials"] };
}

/** Everything a worker and a submitter may do with the configured calculations. A manifest is acceptable only if it is
 * exactly what `submit` would build for a calculation that is configured now, apart from its input. */
export function createCalculationServices(options: CalculationOptions, objects: OutputObjects, change: Partial<Pick<JobServices, "now" | "dispatchDeadlineMs">> = {}) {
  const { capacity, calculations } = Configuration.parse(options.configuration);
  const configured = (manifest: RunManifest) => {
    const row = calculations.find(candidate => policyOf(candidate) === manifest.body.policies[0]);
    const parameters = manifest.body.parameters;
    return row && manifest.body.policies.length === 1 && manifest.body.datasets.length === 0 && manifest.body.modelVersionId === row.modelVersionId
      && Object.keys(parameters).sort().join() === "calculation,input" && canonical(parameters.calculation) === canonical(pinsOf(row))
      && canonical(manifest.body.ceilings) === canonical(row.ceilings) ? row : undefined;
  };
  const artifacts: RunManifestServices = {
    resolveGrants: resolveProjectGrants,
    checkBindings: (_state, _principal, manifest) => configured(manifest) !== undefined,
    // The input came from the submitter and no licensed dataset is involved, so project access is the whole rule. This also
    // holds for a calculation that has since been changed or withdrawn: its old results stay readable.
    approveArtifactRead: (_state, _principal, manifest) => manifest.body.datasets.length === 0 && Pins.safeParse(manifest.body.parameters.calculation).success,
    readPermittedArtifact: async () => { throw new Error("output_unavailable"); },
  };
  const jobs: JobServices = {
    resolveGrants: resolveProjectGrants, capacity,
    approveRun(state: MemoryStore, spec: Readonly<JobSpec>) {
      const manifest = state.runManifests.find(row => row.id === spec.manifestId && row.projectId === spec.scope.projectId);
      const row = manifest && configured(RunManifest.parse(manifest.manifest));
      return !!row && canonical(spec.ceilings) === canonical(row.ceilings) && spec.cpuSlots === row.cpuSlots && spec.maxInputBytes === row.maxInputBytes
        && spec.maxAttempts === row.maxAttempts && spec.leaseSeconds === row.leaseSeconds;
    },
    executionStopped: stopConfirmed, exposureReceiptIds: () => [],
    retryAttemptId: (spec, attempt) => `${spec.runId}-a${attempt}`,
    ...change,
  };
  const outputs: OutputServices = { resolveGrants: resolveProjectGrants, checkBindings: artifacts.checkBindings, approveArtifactRead: artifacts.approveArtifactRead!,
    // No source of legal holds exists yet (#1253), so a clean-up may remove nothing.
    objects, held: () => true, graceMs: 24 * 3_600_000, now: change.now };
  return { calculations, artifacts, jobs, outputs };
}
type CalculationServices = ReturnType<typeof createCalculationServices>;

/** The supervisor's own record that this execution ended. A worker cannot write it. */
export const STOP_EVENT = "job.execution_stopped";
export const stopConfirmed: JobServices["executionStopped"] = (state, spec, attemptId, { fence }) => state.auditEvents.some(event =>
  event.kind === STOP_EVENT && event.subjectType === "job_attempt" && event.subjectId === `${spec.scope.projectId}:${attemptId}`
  && (event.payload as { fence?: number }).fence === fence);

export const Submission = z.object({ calculation: Id, idempotencyKey: Id, input: z.record(z.string(), z.json()) }).strict();

/** Stores the manifest, the first attempt and the job. Each step can be repeated, so a retry after any failure finishes the
 * submission or returns the receipt of the first one. The server chooses everything except the input. */
export async function submitCalculation(repository: Repository, principal: VerifiedDomainPrincipal, services: CalculationServices, scope: Scope, body: unknown) {
  const submission = Submission.parse(body);
  const row = services.calculations.find(candidate => candidate.id === submission.calculation);
  if (!row) throw new Error("calculation_unavailable");
  let input: string;
  try { input = canonical(submission.input); } catch { throw new Error("invalid_calculation_input"); }
  const inputBytes = Buffer.byteLength(input);
  if (inputBytes > row.maxInputBytes) throw new Error("capacity_or_input_limit");
  const pins = pinsOf(row), described = canonical(pins);
  const manifest = await buildManifest({ schemaVersion: DOMAIN_VERSION, scope, modelDefinitionId: row.modelDefinitionId, modelVersionId: row.modelVersionId,
    sourceRevision: row.sourceRevision, sourceDigest: row.sourceSha256, environmentDigest: row.image.slice("sha256:".length),
    // The engine is the pinned description the runner checks, because the platform holds no copy of the image itself.
    engine: { id: row.entry, mediaType: "application/json", bytes: Buffer.byteLength(described), sha256: sha256(described) },
    datasets: [], transforms: [], numericalSemanticsId: row.rounding, parameters: { calculation: pins, input: JSON.parse(input) },
    policies: [policyOf(row)], ceilings: row.ceilings, requestedAssurance: "none" });
  const id = `job-${sha256(canonical([scope.tenantId, scope.projectId, submission.idempotencyKey])).slice(0, 40)}`;
  const runs = createRunManifestRepository(repository, principal, services.artifacts);
  const jobs = createDurableJobs(repository, principal, services.jobs);
  await runs.admit(manifest);
  try {
    await runs.attempt({ id: `${id}-a1`, runId: id, manifestId: manifest.manifestId, parentAttemptId: null, createdAt: new Date(services.jobs.now?.() ?? Date.now()).toISOString() });
  } catch (error) {
    if (!(error instanceof Error && error.message === "attempt_exists")) throw error;
  }
  try {
    return jobReceipt(await jobs.admit({ schemaVersion: DOMAIN_VERSION, id, idempotencyKey: submission.idempotencyKey, scope, runId: id, manifestId: manifest.manifestId,
      ceilings: row.ceilings, inputBytes, maxInputBytes: row.maxInputBytes, cpuSlots: row.cpuSlots, maxAttempts: row.maxAttempts, leaseSeconds: row.leaseSeconds }));
  } catch (error) {
    // The first attempt under this key belongs to another input, and its job was never stored.
    if (error instanceof Error && error.message === "not_found") throw new Error("idempotency_conflict");
    throw error;
  }
}

const REFUSALS: Record<string, 400 | 404 | 409 | 413 | 422> = { organization_frozen: 409, not_found: 404, calculation_unavailable: 404,
  idempotency_conflict: 409, job_policy_unavailable: 409, capacity_or_input_limit: 413, invalid_calculation_input: 422 };

export function registerCalculationRoutes(app: Hono<AppEnv>, repository: Repository, services: CalculationServices) {
  const handle = async (c: Context<AppEnv>, work: (principal: Principal, scope: Scope) => Promise<Response>) => {
    const principal = c.get("principal");
    if (!principal) return c.json({ error: "jobs_unavailable" }, 503);
    c.header("Cache-Control", "private, no-store");
    try {
      return await work(principal, { tenantId: principal.organizationId, projectId: Id.parse(c.req.param("projectId")) });
    } catch (error) {
      if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: "invalid_submission" }, 400);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "artifact_use_denied") return c.json({ error: "not_found" }, 404);
      return Object.hasOwn(REFUSALS, reason) ? c.json({ error: reason }, REFUSALS[reason]) : c.json({ error: "jobs_unavailable" }, 503);
    }
  };
  // 202: the receipt says the job is stored, not that it ran.
  app.post("/v1/projects/:projectId/jobs", bodyLimit({ maxSize: INPUT_LIMIT + 4096, onError: c => c.json({ error: "capacity_or_input_limit" }, 413) }),
    c => handle(c, async (principal, scope) => c.json(await submitCalculation(repository, principal, services, scope, await c.req.json()), 202)));
  app.get("/v1/projects/:projectId/jobs/:jobId/result", c => handle(c, async (principal, scope) => {
    const receiptId = await repository.transaction(principal.organizationId, async state => {
      const row = state.durableJobs.find(job => job.id === `${scope.projectId}:${Id.parse(c.req.param("jobId"))}`);
      return row?.completedReceiptId?.slice(scope.projectId.length + 1);
    });
    // The same answer for an unknown job and for one without a result. The store repeats every access check.
    if (!receiptId) throw new Error("not_found");
    const { receipt, bytes } = await createOutputStore(repository, principal, services.outputs).download(scope, receiptId);
    return c.body(new Uint8Array(bytes), 200, { "Content-Type": receipt.artifact.mediaType, "X-Content-SHA256": receipt.artifact.sha256 });
  }));
}

/** Composition for the server: bytes in the same PostgreSQL database, submissions for people and commands for workers. */
export function createCalculationJobs(options: CalculationOptions, databaseUrl: string, tenantId: string) {
  const objects = postgresOutputObjects(databaseUrl, tenantId);
  const services = createCalculationServices(options, objects);
  const worker: JobWorkerOptions = { credentials: options.workers, jobs: services.jobs, artifacts: services.artifacts, outputs: services.outputs };
  return { services, worker, close: () => objects.close() };
}
