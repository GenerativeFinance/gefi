import { createHash } from "node:crypto";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { postgresOutputObjects, type MemoryStore, type Repository } from "@gefi/db";
import { canonical, Digest, DOMAIN_VERSION, Id, Revision, type Scope } from "@gefi/schemas/domain/common";
import type { JobSpec } from "@gefi/schemas/domain/jobs";
import { buildManifest, ResourceCeilings, RunManifest } from "@gefi/schemas/domain/manifests";
import { z } from "zod";
import { currentPrincipal, type Principal } from "./authorization.js";
import { createDurableJobs, jobReceipt, waitingJobs, type JobServices } from "./durable-jobs.js";
import type { VerifiedDomainPrincipal } from "./domain-access.js";
import type { AppEnv } from "./index.js";
import type { JobWorkerOptions } from "./job-worker-routes.js";
import { createOutputStore, type OutputObjects, type OutputServices } from "./output-store.js";
import { discoverProjectIds, resolveProjectGrants } from "./project-admission.js";
import { recoveryHold, type RecoveryReport } from "./recovery-checkpoint.js";
import { createRunManifestRepository, type RunManifestServices } from "./run-manifests.js";

// Every request of an organisation reads its manifests, inputs included, so inputs stay small and few may wait.
const INPUT_LIMIT = 256 * 1024;
const MAX_WAITING = 50;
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
export type CalculationOptions = { configuration: z.infer<typeof Configuration>; workers: JobWorkerOptions["credentials"];
  /** Set after a restore: jobs with an open finding are not dispatched. */
  recovery?: RecoveryReport };

/** PostgreSQL cannot store NUL, half a surrogate pair is not text, and readers give up at different nesting depths. */
function storable(value: unknown, depth = 0): boolean {
  if (typeof value === "string") return !/[\0\p{Surrogate}]/u.test(value);
  if (value === null || typeof value !== "object") return true;
  return depth < 64 && Object.entries(value).every(([key, item]) => key !== "__proto__" && storable(key) && storable(item, depth + 1));
}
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
      && Object.keys(parameters).sort().join() === "calculation,input,name" && parameters.name === row.id && canonical(parameters.calculation) === canonical(pinsOf(row))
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
    retryAttemptId: (spec, attempt) => `${spec.runId}-a${attempt}`, maxWaitingJobs: MAX_WAITING,
    // Workers fetch jobs themselves, so none is lost in a queue: a job waits, also through a restore, until it runs or is canceled.
    dispatchDeadlineMs: Number.MAX_SAFE_INTEGER,
    ...change,
  };
  if (options.recovery) jobs.approveRun = recoveryHold(options.recovery, jobs.approveRun);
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
  if (!storable(body)) throw new Error("invalid_calculation_input"); // Before the schema, which follows any depth.
  const submission = Submission.parse(body);
  let input: string;
  try { input = canonical(submission.input); } catch { throw new Error("invalid_calculation_input"); }
  const runs = createRunManifestRepository(repository, principal, services.artifacts);
  const jobs = createDurableJobs(repository, principal, services.jobs);
  const id = `job-${sha256(canonical([scope.tenantId, scope.projectId, submission.idempotencyKey])).slice(0, 40)}`;
  // A repeated request gets its receipt also after the calculation was changed or withdrawn. `get` checks access; a person
  // without it is refused below, like for a new job.
  const accepted = await jobs.get(scope, id).catch(error => { if (error instanceof Error && error.message === "not_found") return null; throw error; });
  const { stored, waiting } = await repository.transaction(principal.organizationId, async state => ({
    stored: accepted && state.runManifests.find(row => row.projectId === scope.projectId && row.id === accepted.spec.manifestId), 
    // Counted only for someone in the project, because the number of waiting jobs shows that a project exists.
    waiting: discoverProjectIds(state, currentPrincipal(state, principal.subject, principal.organizationId)).includes(scope.projectId) ? waitingJobs(state, scope.projectId) : 0 }));
  if (accepted) {
    const { name, input: first } = RunManifest.parse(stored!.manifest).body.parameters;
    if (name !== submission.calculation || canonical(first) !== input) throw new Error("idempotency_conflict");
    return jobReceipt(accepted);
  }
  if (waiting >= MAX_WAITING) throw new Error("too_many_waiting_jobs"); // `admit` decides; this keeps a refused input from being stored.
  const row = services.calculations.find(candidate => candidate.id === submission.calculation);
  if (!row) throw new Error("calculation_unavailable");
  const inputBytes = Buffer.byteLength(input);
  if (inputBytes > row.maxInputBytes) throw new Error("capacity_or_input_limit");
  const pins = pinsOf(row), described = canonical(pins);
  const manifest = await buildManifest({ schemaVersion: DOMAIN_VERSION, scope, modelDefinitionId: row.modelDefinitionId, modelVersionId: row.modelVersionId,
    sourceRevision: row.sourceRevision, sourceDigest: row.sourceSha256, environmentDigest: row.image.slice("sha256:".length),
    // The engine is the pinned description the runner checks, because the platform holds no copy of the image itself.
    engine: { id: row.entry, mediaType: "application/json", bytes: Buffer.byteLength(described), sha256: sha256(described) },
    datasets: [], transforms: [], numericalSemanticsId: row.rounding, parameters: { name: row.id, calculation: pins, input: JSON.parse(input) },
    policies: [policyOf(row)], ceilings: row.ceilings, requestedAssurance: "none" });
  // The run is named after its manifest too. If this stops before the job is stored, the key still works after a settings change.
  const runId = `run-${sha256(canonical([id, manifest.manifestId])).slice(0, 40)}`;
  await runs.admit(manifest);
  try {
    await runs.attempt({ id: `${runId}-a1`, runId, manifestId: manifest.manifestId, parentAttemptId: null, createdAt: new Date(services.jobs.now?.() ?? Date.now()).toISOString() });
  } catch (error) {
    if (!(error instanceof Error && error.message === "attempt_exists")) throw error;
  }
  return jobReceipt(await jobs.admit({ schemaVersion: DOMAIN_VERSION, id, idempotencyKey: submission.idempotencyKey, scope, runId, manifestId: manifest.manifestId,
      ceilings: row.ceilings, inputBytes, maxInputBytes: row.maxInputBytes, cpuSlots: row.cpuSlots, maxAttempts: row.maxAttempts, leaseSeconds: row.leaseSeconds }));
}

const REFUSALS: Record<string, 400 | 404 | 409 | 413 | 422 | 429> = { not_found: 404, calculation_unavailable: 404,
  idempotency_conflict: 409, job_policy_unavailable: 409, capacity_or_input_limit: 413, invalid_calculation_input: 422, too_many_waiting_jobs: 429, organization_frozen: 409 };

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
    return c.body(new Uint8Array(bytes), 200, { "Content-Type": "application/json", "X-Content-SHA256": receipt.artifact.sha256 });
  }));
}

/** Composition for the server: bytes in the same PostgreSQL database, submissions for people and commands for workers. */
export function createCalculationJobs(options: CalculationOptions, databaseUrl: string, tenantId: string) {
  const objects = postgresOutputObjects(databaseUrl, tenantId);
  const services = createCalculationServices(options, objects);
  const worker: JobWorkerOptions = { credentials: options.workers, jobs: services.jobs, artifacts: services.artifacts, outputs: services.outputs };
  return { services, worker, close: () => objects.close() };
}
