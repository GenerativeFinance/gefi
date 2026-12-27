import { spawn } from "node:child_process";
import { once } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { digest } from "../../schemas/src/domain/common.js";
import { CONTRACT_VERSION } from "../../schemas/src/service-contracts.js";
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { projectEvidenceServices } from "../../../apps/api/src/project-evidence-routes.js";
import { createApp } from "../../../apps/api/src/index.js";
import { registerJobWorkerRoutes } from "../../../apps/api/src/job-worker-routes.js";
import { createDurableJobs, type JobServices } from "../../../apps/api/src/durable-jobs.js";
import { createJobObservations, observationId, type JobObservation } from "../../../apps/api/src/job-observations.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import { postgresRepository } from "../src/repository.js";
import { createRunManifestRepository, type RunManifestServices } from "../../../apps/api/src/run-manifests.js";
import { insertAuditEvents } from "./audit-event-fixture";

const baseUrl = process.env.TEST_RUN_MANIFEST_URL;
const restoreUrl = process.env.TEST_RUN_MANIFEST_RESTORE_URL;
const url = restoreUrl ?? baseUrl;
const org = "11111111-1111-4111-8111-111111111111";
const foreign = "22222222-2222-4222-8222-222222222222";
const user = "33333333-3333-4333-8333-333333333333";
const foreignUser = "44444444-4444-4444-8444-444444444444";
const readerUser = "55555555-5555-4555-8555-555555555555";
const subject = "github|1072";
const scope = { tenantId: org, projectId: "portfolio" };
const otherScope = { tenantId: org, projectId: "research" };
const bytes = Buffer.from(JSON.stringify({ value: "123.45", currency: "USD" }));
const artifact = { id: "fixture-result", mediaType: "application/json", bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
const at = "2026-12-03T11:00:00Z";
const baseBody = {
  schemaVersion: "gefi.domain.v1",
  scope, modelDefinitionId: "runway", modelVersionId: "v1",
  sourceRevision: "a".repeat(40), sourceDigest: "b".repeat(64), environmentDigest: "c".repeat(64),
  engine: artifact, datasets: [], transforms: [], numericalSemanticsId: "exact-cash",
  parameters: { horizon: 1 }, policies: ["d".repeat(64)],
  ceilings: { cpuSeconds: 1, memoryBytes: 1048576, wallSeconds: 3, artifactBytes: 1024, gpuCount: 0, spendingMicros: "0" },
  requestedAssurance: "none",
};
const manifest = await buildManifest(baseBody);
const first = { id: "attempt-1", runId: "cash-run", manifestId: manifest.manifestId, parentAttemptId: null, createdAt: at };
const retry = { ...first, id: "attempt-2", parentAttemptId: first.id, createdAt: "2026-12-03T11:00:00.00001Z" };
const output = {
  id: "receipt-1", scope, manifestId: manifest.manifestId, runId: first.runId,
  attemptId: retry.id, modelVersionId: manifest.body.modelVersionId, artifact, createdAt: retry.createdAt,
};
const grants: RunManifestServices = {
  resolveGrants: (_state, principal) => ({
    projectIds: principal.role === "viewer" ? [otherScope.projectId] : [scope.projectId, otherScope.projectId],
    permissions: principal.role === "viewer" ? ["runs:read", "evidence:read", "models:read"]
      : ["runs:read", "runs:write", "evidence:read", "evidence:write", "models:read", "models:write"],
  }),
  checkBindings: vi.fn(() => true),
  readPermittedArtifact: vi.fn(async (allowedScope, identity, limit) => {
    if (allowedScope.tenantId !== org || identity.sha256 !== artifact.sha256 || bytes.length > limit) {
      throw new Error("artifact_unavailable");
    }
    return Uint8Array.from(bytes);
  }),
};

const definition = {
  schemaVersion: "gefi.domain.v1", id: baseBody.modelDefinitionId, sourceId: "synthetic-runway",
  experimentId: "GF-M01", slug: "fixture-runway", name: "Synthetic fixture", family: "Fixture",
  purpose: "Adapter validation", permittedUse: ["test"], availability: "implemented",
  capabilities: ["deterministic"], inputSchema: {}, outputSchema: {}, evaluationRequirements: ["fixture"],
  initialExperimentStatus: "not_run",
};
const registryServices = {
  resolveGrants: grants.resolveGrants,
  resolveDefinition: (id: string) => id === definition.id ? definition : undefined,
  approveImplementation: () => true,
};

function jobServices(now: () => number, stopped: () => boolean): JobServices {
  return {
    resolveGrants: (_state, principal) => ({
      projectIds: [scope.projectId],
      permissions: principal.subject === subject ? ["jobs:write", "jobs:work", "jobs:recover"] : ["jobs:work"],
    }),
    capacity: { cpuSlots: 1, memoryBytes: 1048576, gpuCount: 0 },
    approveRun: () => true, executionStopped: stopped, now,
    exposureReceiptIds: (state, spec) => state.auditEvents
      .filter(event => event.kind === "test.job.exposure" && event.subjectId === spec.id)
      .map(event => event.id),
  };
}

const mainJob = {
  schemaVersion: "gefi.domain.v1", id: "job-one", idempotencyKey: "job-one-key",
  scope, runId: first.runId, manifestId: manifest.manifestId,
  ceilings: baseBody.ceilings, inputBytes: 2, maxInputBytes: 16, cpuSlots: 1, maxAttempts: 2, leaseSeconds: 0.5,
};
const recordedExposureId = "66666666-6666-4666-8666-666666666666";
const parityProject = "tenant-parity";
const parityTenants = [
  { organizationId: org, subject, amount: 123, artifactId: "0e3bafd0-cc50-4b03-9668-434d5a6ef2b0" },
  { organizationId: foreign, subject: "github|2072", amount: 456, artifactId: "f1f76b9d-cbff-46e1-8909-78ddeaed98ef" },
] as const;

function parityRepositories(repository: ReturnType<typeof postgresRepository>, tenant: typeof parityTenants[number]) {
  const scope = { tenantId: tenant.organizationId, projectId: parityProject };
  const bytes = Buffer.from(JSON.stringify({ amount: tenant.amount }));
  const artifact = { id: tenant.artifactId, mediaType: "application/json", bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex") };
  const fetch = vi.fn(projectEvidenceServices(repository).readPermittedArtifact);
  const services = { resolveGrants: resolveProjectGrants, checkBindings: () => true, readPermittedArtifact: fetch };
  return { scope, bytes, artifact, fetch,
    runs: createRunManifestRepository(repository, tenant, services),
    evidence: createExperimentEvidenceRepository(repository, tenant, services),
    jobs: createDurableJobs(repository, tenant, { ...jobServices(() => Date.parse(at), () => false), resolveGrants: resolveProjectGrants }),
  };
}

// Session 04's normalized supervisor records, re-addressed to one attempt of a stored job.
const golden: JobObservation[] = JSON.parse(readFileSync(fileURLToPath(new URL("../../../apps/api/src/fixtures/native-observations.golden.json", import.meta.url)), "utf8"));
function observed(execution: { job_id: string; attempt_id: string; worker_subject: string; fence: number }, change: Partial<JobObservation> = {}) {
  return golden.map(template => {
    const record = { ...template, ...change, execution: { ...template.execution, tenant_id: org, project_id: scope.projectId, ...execution } };
    return { ...record, observationId: observationId(record) };
  });
}
const observationGrants = (permissions: string[]) => (_state: unknown, principal: { subject: string }) => ({
  projectIds: [scope.projectId], permissions: principal.subject === subject ? permissions : [],
});
const tokens: Record<string, string> = { "Bearer gho_owner": subject, "Bearer gho_reader": "github|3072" };
const security: ApiSecurity = {
  mode: "authenticated", identityEnvironment: "dev", audience: "jobs-fixture",
  verifyIdentity: async request => {
    const sub = tokens[request.headers.get("authorization") ?? ""];
    if (!sub) return { active: false };
    const iat = Math.floor(Date.now() / 1000);
    return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub, aud: "jobs-fixture", iat, exp: iat + 60 } };
  },
};

describe.skipIf(!url)("PostgreSQL immutable run manifests", () => {
  let admin: ReturnType<typeof postgres>;
  let primary: ReturnType<typeof postgresRepository>;
  let otherInstance: ReturnType<typeof postgresRepository>;
  let run: ReturnType<typeof createRunManifestRepository>;

  beforeAll(async () => {
    if (new URL(url!).hostname !== "127.0.0.1"
      || new URL(url!).pathname !== (restoreUrl ? "/gefi_runs_restore" : "/gefi_runs_test")) {
      throw new Error("Use an isolated loopback run manifest database");
    }
    admin = postgres(url!);
    primary = postgresRepository(url!);
    otherInstance = postgresRepository(url!);
    run = createRunManifestRepository(primary, { subject, organizationId: org }, grants);
    if (restoreUrl) return;
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin`insert into organizations (id, name, slug) values (${org}, 'Owner', 'owner'), (${foreign}, 'Foreign', 'foreign')`;
    await admin`insert into users (id, email, display_name, identity_subject) values
      (${user}, 'owner@example.test', 'Owner', ${subject}),
      (${foreignUser}, 'other@example.test', 'Foreign', 'github|2072'),
      (${readerUser}, 'reader@example.test', 'Reader', 'github|3072')`;
    await admin`insert into memberships (organization_id, user_id, role) values
      (${org}, ${user}, 'owner'), (${foreign}, ${foreignUser}, 'owner'), (${org}, ${readerUser}, 'viewer')`;
  });
  afterAll(async () => { await Promise.all([primary?.close(), otherInstance?.close(), admin?.end()]); });

  it.runIf(!restoreUrl)("binds all execution inputs and admits identical concurrent manifests once", async () => {
    const changed = await buildManifest({ ...baseBody, parameters: { horizon: 2 } });
    expect(changed.manifestId).not.toEqual(manifest.manifestId);
    await expect(run.admit({ ...changed, manifestId: manifest.manifestId })).rejects.toThrow("manifest_digest_mismatch");
    const denied = createRunManifestRepository(primary, { subject, organizationId: org }, {
      ...grants, checkBindings: () => false,
    });
    await expect(denied.admit(manifest)).rejects.toThrow("run_binding_unavailable");
    const peer = createRunManifestRepository(otherInstance, { subject, organizationId: org }, grants);
    expect(await Promise.all([run.admit(manifest), peer.admit(manifest)])).toEqual([manifest, manifest]);
    await expect(run.admit(changed)).resolves.toEqual(changed);
    expect(await admin`select id from domain_run_manifests where id = ${manifest.manifestId}`).toHaveLength(1);
  });

  it.runIf(!restoreUrl)("serializes competing roots and preserves same-run, same-project and chronological retry lineage", async () => {
    const peer = createRunManifestRepository(otherInstance, { subject, organizationId: org }, grants);
    const roots = await Promise.allSettled([run.attempt(first), peer.attempt(first)]);
    expect(roots.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(roots.filter(result => result.status === "rejected")).toHaveLength(1);
    await expect(run.attempt({ ...first, id: "other-root" })).rejects.toThrow("retry_requires_parent");
    await expect(run.attempt({ ...retry, runId: "other" })).rejects.toThrow("invalid_attempt_lineage");
    await expect(run.attempt({ ...retry, createdAt: "2026-12-03T10:59:59.9Z" })).rejects.toThrow("invalid_attempt_lineage");
    await expect(run.attempt(retry)).resolves.toEqual(retry);
    const parallel = await buildManifest({ ...baseBody, scope: otherScope });
    await run.admit(parallel);
    await expect(run.attempt({ ...retry, manifestId: parallel.manifestId })).rejects.toThrow("invalid_attempt_lineage");
    await expect(run.attempt({ ...first, manifestId: parallel.manifestId })).resolves.toMatchObject({ id: first.id });
    expect(await run.lineage(manifest.manifestId)).toEqual([first, retry]);
  });

  it.runIf(!restoreUrl)("checks output bindings, exact bytes, ceilings and concurrent duplicate receipts", async () => {
    for (const change of [
      { scope: otherScope }, { modelVersionId: "wrong" }, { runId: "wrong" },
      { createdAt: at }, { attemptId: "unknown" },
    ]) {
      await expect(run.recordOutput({ ...output, ...change })).rejects.toThrow("output_binding_mismatch");
    }
    await expect(run.recordOutput({ ...output, artifact: { ...artifact, bytes: 1025 } })).rejects.toThrow("artifact_digest_or_size_mismatch");
    const corrupt = createRunManifestRepository(primary, { subject, organizationId: org }, {
      ...grants, readPermittedArtifact: async () => new Uint8Array(bytes.length),
    });
    await expect(corrupt.recordOutput(output)).rejects.toThrow("artifact_digest_or_size_mismatch");
    const peer = createRunManifestRepository(otherInstance, { subject, organizationId: org }, grants);
    const accepted = await Promise.allSettled([run.recordOutput(output), peer.recordOutput(output)]);
    expect(accepted.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(accepted.filter(result => result.status === "rejected")).toHaveLength(1);
    await expect(run.receipt(scope, output.id)).resolves.toEqual(output);
    await expect(run.retrieve(scope, output.id)).resolves.toEqual({ receipt: output, bytes: Uint8Array.from(bytes) });
    await expect(corrupt.retrieve(scope, output.id)).rejects.toThrow("artifact_digest_or_size_mismatch");
  });

  it.runIf(!restoreUrl)("denies foreign or ungranted scopes and rechecks revocation after external reads", async () => {
    const foreignRun = createRunManifestRepository(primary, { subject: "github|2072", organizationId: foreign }, grants);
    const reader = createRunManifestRepository(primary, { subject: "github|3072", organizationId: org }, grants);
    await expect(foreignRun.get(manifest.manifestId)).rejects.toThrow("not_found");
    await expect(reader.get(manifest.manifestId)).rejects.toThrow("not_found");
    await expect(reader.retrieve(scope, output.id)).rejects.toThrow("not_found");
    const revoked = createRunManifestRepository(primary, { subject, organizationId: org }, {
      ...grants,
      readPermittedArtifact: async () => {
        await admin`delete from memberships where user_id = ${user} and organization_id = ${org}`;
        return Uint8Array.from(bytes);
      },
    });
    try {
      await expect(revoked.recordOutput({ ...output, id: "revoked" })).rejects.toThrow("not_found");
    } finally {
      await admin`insert into memberships (organization_id, user_id, role) values (${org}, ${user}, 'owner')`;
    }
    await expect(run.receipt(scope, "revoked")).rejects.toThrow("not_found");
  });

  it.runIf(!restoreUrl)("enforces append-only manifests, attempts and receipts in PostgreSQL", async () => {
    await expect(admin`update domain_run_manifests set manifest = '{}' where id = ${manifest.manifestId}`).rejects.toMatchObject({ code: "23514" });
    await expect(admin`delete from domain_run_attempts where organization_id = ${org}`).rejects.toMatchObject({ code: "23514" });
    await expect(admin`update domain_run_outputs set receipt = '{}' where organization_id = ${org}`).rejects.toMatchObject({ code: "23514" });
  });


  it.runIf(!restoreUrl)("persists scoped experiment plans and accepts only receipt-bound measured outcomes", async () => {
    const evidence = createExperimentEvidenceRepository(primary, { subject, organizationId: org }, grants);
    const peer = createExperimentEvidenceRepository(otherInstance, { subject, organizationId: org }, grants);
    const plan = {
      schemaVersion: "gefi.domain.v1", id: "fixture-run", version: "v1", scope,
      manifestId: manifest.manifestId, requiredArtifactRoles: ["metrics"], requiredSuite: true,
      criteria: [{ id: "cash-min", metricId: "cash", unit: "USD", operator: "gte", threshold: 120, description: "Synthetic fixture target" }],
    };
    const criteriaDigest = await evidence.registerPlan(plan);
    await expect(peer.registerPlan(plan)).rejects.toThrow("plan_version_exists");
    const result = {
      schemaVersion: "gefi.domain.v1", id: "measured", experimentId: plan.id, experimentVersion: plan.version, scope,
      wire: { schemaVersion: CONTRACT_VERSION, runId: first.runId, status: "passed", sourceRevision: baseBody.sourceRevision },
      attemptId: retry.id, parentAttemptId: first.id, manifestId: manifest.manifestId,
      environmentDigest: baseBody.environmentDigest, dataVersions: [], criteriaDigest,
      configurationDigest: await digest("configuration", baseBody.parameters),
      metrics: [{ id: "cash", value: 123.45, unit: "USD", denominator: null, interval: null }],
      artifacts: [{ role: "metrics", receiptId: output.id }],
      suite: { collected: 1, passed: 1, failed: 0, skipped: 0 },
      processExitCode: 0, startedAt: at, completedAt: retry.createdAt,
      states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
      limitations: ["Synthetic fixture."],
    };
    await expect(evidence.ingest({ ...result, criteriaDigest: "f".repeat(64) })).rejects.toThrow("stale_result_identity");
    await expect(evidence.ingest({ ...result, attemptId: first.id, parentAttemptId: null })).rejects.toThrow("artifact_lineage_mismatch");
    await expect(evidence.ingest({ ...result, suite: { collected: 1, passed: 0, failed: 0, skipped: 1 } })).rejects.toThrow("required_suite_not_passed");
    await expect(evidence.ingest({ ...result, metrics: [{ ...result.metrics[0], unit: "EUR" }] })).rejects.toThrow("contradictory_outcome");
    await expect(Promise.resolve().then(() => evidence.ingest({ ...result, states: { ...result.states, proof: "passed" } }))).rejects.toThrow();
    const failed = {
      ...result, id: "first-failure", attemptId: first.id, parentAttemptId: null, artifacts: [],
      wire: { ...result.wire, status: "failed" }, metrics: [{ ...result.metrics[0], value: 80 }],
      states: { ...result.states, computation: "failed" },
    };
    await expect(evidence.ingest(failed)).resolves.toMatchObject({ id: "first-failure" });
    const race = await Promise.allSettled([evidence.ingest(result), peer.ingest({ ...result, id: "competing" })]);
    expect(race.filter(item => item.status === "fulfilled")).toHaveLength(1);
    expect(race.filter(item => item.status === "rejected")).toHaveLength(1);
    const outcomes = await peer.history(scope, plan.id);
    expect(outcomes.map(item => item.wire.status)).toEqual(["failed", "passed"]);
    const passed = outcomes.find(item => item.wire.status === "passed")!;
    await expect(evidence.retrieveArtifact(scope, passed.id, "metrics")).resolves.toEqual({ receipt: output, bytes: Uint8Array.from(bytes) });
    const reader = createExperimentEvidenceRepository(primary, { subject: "github|3072", organizationId: org }, grants);
    await expect(reader.retrieveArtifact(scope, passed.id, "metrics")).rejects.toThrow("not_found");
    await expect(admin`delete from domain_experiment_plans where organization_id = ${org}`).rejects.toMatchObject({ code: "23514" });
    await expect(admin`update domain_experiment_results set result = '{}' where organization_id = ${org}`).rejects.toMatchObject({ code: "23514" });
  });

  it.runIf(!restoreUrl)("records one immutable model version and gates capabilities on durable evidence and current policy", async () => {
    const principal = { subject, organizationId: org };
    const repository = createRegistryModelVersions(primary, principal, registryServices);
    const peer = createRegistryModelVersions(otherInstance, principal, registryServices);
    const evidence = createExperimentEvidenceRepository(primary, principal, grants);
    const history = await evidence.history(scope, "fixture-run");
    const model = {
      schemaVersion: "gefi.domain.v1", id: baseBody.modelVersionId, definitionId: definition.id, version: "1.0",
      configuration: artifact, engine: artifact, environment: { ...artifact, sha256: baseBody.environmentDigest },
      capabilities: ["deterministic"], acceptedEvidenceIds: [history[1].id],
    };
    await expect(repository.append(scope, { ...model, engine: { ...artifact, sha256: "a".repeat(64) } })).rejects.toThrow("model_version_evidence_unavailable");
    await expect(repository.append(scope, { ...model, environment: { ...artifact, sha256: "a".repeat(64) } }))
      .rejects.toThrow("model_version_evidence_unavailable");
    const sourceRestricted = createRegistryModelVersions(primary, principal, {
      ...registryServices, approveSource: (_scope, _version, source) => source.sourceRevision === "e".repeat(40),
    });
    await expect(sourceRestricted.append(scope, model)).rejects.toThrow("model_version_source_not_approved");
    await expect(repository.append(scope, { ...model, acceptedEvidenceIds: [history[0].id] })).rejects.toThrow("model_version_evidence_unavailable");
    await expect(repository.append(otherScope, model)).rejects.toThrow("model_version_evidence_unavailable");
    const race = await Promise.allSettled([repository.append(scope, model), peer.append(scope, model)]);
    expect(race.filter(item => item.status === "fulfilled")).toHaveLength(1);
    expect(race.filter(item => item.status === "rejected")).toHaveLength(1);
    await expect(peer.get(scope, model.id)).resolves.toEqual(model);
    await expect(peer.inspect(scope, model.id)).resolves.toMatchObject({ evidenceStatus: "bound",
      source: { sourceRevision: baseBody.sourceRevision, environmentDigest: baseBody.environmentDigest } });
    await expect(sourceRestricted.capability(scope, definition.id, model.id, "deterministic"))
      .resolves.toMatchObject({ status: "blocked", reason: "accepted_implementation_evidence_unavailable" });
    await expect(peer.capability(scope, definition.id, model.id, "deterministic")).resolves.toMatchObject({ status: "available" });
    await expect(peer.capability(scope, definition.id, model.id, "genuine_proof")).resolves.toMatchObject({ status: "blocked" });
    const pending = createRegistryModelVersions(primary, principal, { ...registryServices, approveImplementation: () => false });
    await expect(pending.capability(scope, definition.id, model.id, "deterministic")).resolves.toMatchObject({ status: "blocked", reason: "accepted_implementation_evidence_unavailable" });
    const planned = createRegistryModelVersions(primary, principal, {
      ...registryServices, resolveDefinition: () => ({ ...definition, availability: "planned", capabilities: [] }),
    });
    await expect(planned.capability(scope, definition.id, model.id, "deterministic")).resolves.toMatchObject({ status: "blocked", reason: "model_not_implemented" });
    const reader = createRegistryModelVersions(primary, { subject: "github|3072", organizationId: org }, registryServices);
    await expect(reader.get(scope, model.id)).rejects.toThrow("not_found");
    await expect(admin`delete from domain_model_versions where organization_id = ${org}`).rejects.toMatchObject({ code: "23514" });
  });

  it.runIf(!restoreUrl)("fences a killed worker, retains incurred measurements and retries only after confirmed stop", async () => {
    let clock = Date.now();
    let stopped = false;
    const services = jobServices(() => clock, () => stopped);
    const jobs = createDurableJobs(primary, { subject, organizationId: org }, services);
    const peer = createDurableJobs(otherInstance, { subject, organizationId: org }, services);
    const otherWorker = createDurableJobs(primary, { subject: "github|3072", organizationId: org }, services);
    const limitAttempt = await run.attempt({ ...first, id: "limit-attempt", runId: "limit-run" });
    const limitJob = { ...mainJob, id: "limit-job", idempotencyKey: "limit-key", runId: limitAttempt.runId };
    await expect(jobs.admit({ ...mainJob, inputBytes: 17 })).rejects.toThrow("capacity_or_input_limit");
    await expect(jobs.admit({ ...mainJob, ceilings: { ...mainJob.ceilings, wallSeconds: 4 } })).rejects.toThrow("capacity_or_input_limit");
    const admissions = await Promise.all([jobs.admit(mainJob), peer.admit(mainJob)]);
    expect(admissions[0]).toEqual(admissions[1]);
    expect(admissions[0].measurements).toEqual({ cpuSeconds: null, peakMemoryBytes: null, artifactBytes: null, costMicros: null });
    await expect(peer.admit({ ...mainJob, inputBytes: 3 })).rejects.toThrow("idempotency_conflict");
    await jobs.admit(limitJob);

    const worker = spawn(process.execPath, ["--import", "tsx", "src/fixtures/durable-job-worker.ts", JSON.stringify({
      scope, subject, id: mainJob.id, attemptId: first.id, time: clock,
    })], {
      cwd: fileURLToPath(new URL("../../../apps/api/", import.meta.url)),
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    const exited = once(worker, "exit");
    let oldFence: number;
    try {
      const [reservation] = await once(worker, "message", { signal: AbortSignal.timeout(8000) });
      oldFence = reservation.fence;
      expect(await peer.get(scope, mainJob.id)).toMatchObject({ stage: "preparing", fence: oldFence, measurements: { cpuSeconds: 0.1 } });
      await expect(otherWorker.advance(scope, mainJob.id, oldFence, "evaluating")).rejects.toThrow("stale_worker_lease");
      await expect(peer.reserve(scope, limitJob.id, limitAttempt.id)).rejects.toThrow("capacity_reserved");
      await insertAuditEvents(admin, [{ id: recordedExposureId, organizationId: org, kind: "test.job.exposure", subjectType: "job", subjectId: mainJob.id }]);
      clock += 501;
      await expect(peer.recover(scope, mainJob.id)).rejects.toThrow("worker_stop_unconfirmed");
    } finally {
      worker.kill("SIGKILL");
      const [, signal] = await exited;
      expect(signal).toBe("SIGKILL");
    }
    stopped = true;
    await expect(peer.recover(scope, mainJob.id)).resolves.toMatchObject({ stage: "queued", exposureReceiptIds: [recordedExposureId] });
    await expect(peer.reserve(scope, mainJob.id, first.id)).rejects.toThrow("job_attempt_mismatch");
    const recovered = await peer.reserve(scope, mainJob.id, retry.id);
    expect(recovered.fence).toBeGreaterThan(oldFence);
    expect(recovered.measurements).toMatchObject({ cpuSeconds: 0.1, peakMemoryBytes: null, costMicros: "0" });
    await expect(jobs.measure(scope, mainJob.id, oldFence, recovered.measurements)).rejects.toThrow("stale_worker_lease");
    await expect(peer.measure(scope, mainJob.id, recovered.fence, {
      ...recovered.measurements, cpuSeconds: 0,
    })).rejects.toThrow("measurements_cannot_decrease");
    await peer.advance(scope, mainJob.id, recovered.fence, "evaluating");
    await peer.advance(scope, mainJob.id, recovered.fence, "publishing");
    const workerApp = createApp(otherInstance, org);
    registerJobWorkerRoutes(workerApp, otherInstance, org, { credentials: [{ subject, token: "c".repeat(64) }], jobs: services, artifacts: grants });
    const read = await workerApp.request(`/internal/v1/jobs/${scope.projectId}/${mainJob.id}`, {
      method: "POST", headers: { authorization: `Bearer ${"c".repeat(64)}`, "content-type": "application/json" },
      body: JSON.stringify({ command: "read_artifact", fence: recovered.fence, receiptId: output.id }),
    });
    expect(read.status).toBe(200);
    expect(Buffer.from(await read.arrayBuffer())).toEqual(bytes);
    expect(read.headers.get("X-Content-SHA256")).toBe(artifact.sha256);
    await expect(peer.advance(scope, mainJob.id, recovered.fence, "completed", "invented")).rejects.toThrow("output_not_committed");
    await expect(peer.advance(scope, mainJob.id, recovered.fence, "completed", output.id)).resolves.toMatchObject({
      stage: "completed", leaseUntil: null, exposureReceiptIds: [recordedExposureId],
    });

    const reserved = await peer.reserve(scope, limitJob.id, limitAttempt.id);
    const overLimit = await peer.measure(scope, limitJob.id, reserved.fence, {
      cpuSeconds: 4, peakMemoryBytes: null, artifactBytes: null, costMicros: null,
    });
    expect(overLimit).toMatchObject({ stage: "failed", measurements: { cpuSeconds: 4 }, leaseUntil: reserved.leaseUntil });
    await expect(peer.recover(scope, limitJob.id)).rejects.toThrow("lease_not_expired");
    clock += 501;
    await expect(peer.recover(scope, limitJob.id)).resolves.toMatchObject({ stage: "failed", leaseUntil: null });
    await expect(admin`delete from domain_job_events where organization_id = ${org}`).rejects.toMatchObject({ code: "23514" });
  }, 15000);

  it.runIf(!restoreUrl)("authenticates and fences worker commands and waits for trusted stop before releasing capacity", async () => {
    let clock = Date.now();
    let activeFence = 0;
    let reaped = false;
    const services = {
      ...jobServices(() => clock, () => false),
      executionStopped: (_state, spec, attemptId, execution) => reaped && spec.id === "cancel-job" &&
        attemptId === "cancel-attempt" && execution.fence === activeFence && execution.workerSubject === subject,
    } satisfies JobServices;
    const jobs = createDurableJobs(primary, { subject, organizationId: org }, services);
    const attempt = await run.attempt({ ...first, id: "cancel-attempt", runId: "cancel-run" });
    const spec = { ...mainJob, id: "cancel-job", idempotencyKey: "cancel-key", runId: attempt.runId, leaseSeconds: 1.5 };
    await jobs.admit(spec);
    const instance = createApp(otherInstance, org);
    registerJobWorkerRoutes(instance, otherInstance, org, { credentials: [
      { subject, token: "c".repeat(64) }, { subject: "github|3072", token: "d".repeat(64) },
    ], jobs: services, artifacts: grants });
    const send = (command: Record<string, unknown>, token = "c".repeat(64)) => instance.request(
      `/internal/v1/jobs/${scope.projectId}/${spec.id}`, {
        method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(command),
      });
    expect((await send({ command: "claim", attemptId: attempt.id }, "wrong")).status).toBe(401);
    const claimed = await send({ command: "claim", attemptId: attempt.id });
    expect(claimed.status).toBe(200);
    const active = await claimed.json();
    activeFence = active.fence;
    expect((await send({ command: "heartbeat", fence: activeFence }, "d".repeat(64))).status).toBe(409);
    clock += 100;
    const response = await send({ command: "heartbeat", fence: activeFence });
    expect(response.status).toBe(200);
    const renewed = await response.json();
    expect(Date.parse(renewed.leaseUntil)).toBeGreaterThan(Date.parse(active.leaseUntil));
    expect((await send({ command: "read_artifact", fence: activeFence, receiptId: output.id })).status).toBe(409);

    const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
    const exit = once(child, "exit");
    try {
      await expect(jobs.cancel(scope, spec.id)).resolves.toMatchObject({ stage: "cancel_requested", leaseUntil: renewed.leaseUntil });
      expect((await send({ command: "heartbeat", fence: activeFence })).status).toBe(409);
      expect((await send({ command: "acknowledge_cancel", fence: activeFence, stopped: true })).status).toBe(422);
      const pending = await send({ command: "acknowledge_cancel", fence: activeFence });
      expect(pending.status).toBe(409);
      expect(await pending.json()).toEqual({ error: "worker_stop_unconfirmed" });
    } finally {
      child.kill("SIGKILL");
      const [, signal] = await exit;
      reaped = signal === "SIGKILL";
    }
    expect(reaped).toBe(true);
    const canceled = await send({ command: "acknowledge_cancel", fence: activeFence });
    expect(canceled.status).toBe(200);
    expect(await canceled.json()).toMatchObject({ stage: "canceled", leaseUntil: null });
  });

  it.runIf(!restoreUrl)("records evidence-only lifecycle observations bound to each historical attempt, worker and fence", async () => {
    const bindings = await admin`select b.id, b.attempt, b.worker_subject, b.fence, b.revision, e.attempt_id as reserved
      from domain_job_attempt_bindings b join domain_job_events e on e.organization_id = b.organization_id and e.job_id = b.job_id and e.revision = b.revision
      where b.job_id = ${`${scope.projectId}:${mainJob.id}`} order by b.attempt`;
    expect(bindings.map(row => [row.id, row.attempt, row.worker_subject, row.reserved])).toEqual([
      [`${scope.projectId}:${first.id}`, 1, subject, `${scope.projectId}:${first.id}`],
      [`${scope.projectId}:${retry.id}`, 2, subject, `${scope.projectId}:${retry.id}`],
    ]);
    const [killed, retried] = bindings.map(row => ({ attempt_id: row.id.split(":")[1], worker_subject: row.worker_subject, fence: row.fence }));
    expect(retried.fence).toBeGreaterThan(killed.fence);
    // The killed attempt was fenced and recovered long ago; its supervisor evidence still lands against the exact tuple.
    expect(await admin`select worker_subject from domain_jobs where id = ${`${scope.projectId}:${mainJob.id}`}`).toEqual([{ worker_subject: null }]);

    const recorder = createJobObservations(primary, { subject, organizationId: org }, observationGrants(["jobs:recover", "jobs:read"]));
    const reader = createJobObservations(otherInstance, { subject, organizationId: org }, observationGrants(["jobs:read"]));
    const worker = createJobObservations(primary, { subject, organizationId: org }, observationGrants(["jobs:work", "jobs:write"]));
    const before = await admin`select revision, body from domain_jobs where organization_id = ${org} order by id`;
    const events = (await admin`select count(*)::int as count from domain_job_events where organization_id = ${org}`)[0].count;
    const killedRecords = observed({ job_id: mainJob.id, ...killed });
    const retryRecords = observed({ job_id: mainJob.id, ...retried });

    await expect(worker.record(scope, mainJob.id, { observations: killedRecords })).rejects.toThrow("not_found");
    await expect(reader.record(scope, mainJob.id, { observations: killedRecords })).rejects.toThrow("not_found");
    await expect(recorder.record(otherScope, mainJob.id, { observations: killedRecords })).rejects.toThrow("job_observation_scope_mismatch");
    await expect(recorder.record(scope, mainJob.id, { observations: observed({ job_id: mainJob.id, ...killed, fence: killed.fence + 1 }) }))
      .rejects.toThrow("job_observation_binding_mismatch");
    await expect(recorder.record(scope, mainJob.id, { observations: observed({ job_id: mainJob.id, ...killed, worker_subject: "github|3072" }) }))
      .rejects.toThrow("job_observation_binding_mismatch");
    await expect(recorder.record(scope, mainJob.id, { observations: observed({ job_id: mainJob.id, ...killed, attempt_id: "limit-attempt" }) }))
      .rejects.toThrow("job_attempt_binding_unavailable");
    await expect(recorder.record(scope, "limit-job", { observations: observed({ job_id: "limit-job", ...killed }) }))
      .rejects.toThrow("job_attempt_binding_unavailable");
    await expect(recorder.record(scope, "missing-job", { observations: observed({ job_id: "missing-job", ...killed }) })).rejects.toThrow("not_found");
    await expect(recorder.record(scope, mainJob.id, { observations: [{ ...killedRecords[0], observationId: "f".repeat(64) }] }))
      .rejects.toThrow("job_observation_identity_mismatch");
    await expect(recorder.record(scope, mainJob.id, { observations: [{ ...killedRecords[0], execution: { ...killedRecords[0].execution, tenant_id: foreign } }] }))
      .rejects.toThrow("job_observation_scope_mismatch");
    await expect(recorder.record(scope, mainJob.id, { observations: [{ ...killedRecords[2], perAttemptCpuSeconds: 1 }] })).rejects.toThrow();
    expect((await admin`select id from domain_job_observations`).length).toBe(0);

    expect(await recorder.record(scope, mainJob.id, { observations: killedRecords })).toEqual({ jobId: mainJob.id,
      accepted: killedRecords.map(record => record.observationId), duplicates: [], authority: "evidence_only_no_acceptance_or_executionStopped_authority" });
    const listed = await reader.list(scope, mainJob.id);
    expect(await recorder.record(scope, mainJob.id, { observations: [...killedRecords].reverse() })).toMatchObject({
      accepted: [], duplicates: [...killedRecords].reverse().map(record => record.observationId) });
    expect(await reader.list(scope, mainJob.id)).toEqual(listed);
    const changed = { ...killedRecords[2], residentLifetimeUserCpuSeconds: 5 };
    const fresh = observed({ job_id: mainJob.id, ...retried })[0];
    await expect(recorder.record(scope, mainJob.id, { observations: [fresh, changed] })).rejects.toThrow("conflicting_duplicate_observation");
    expect((await admin`select id from domain_job_observations where id = ${fresh.observationId}`).length).toBe(0);
    const drifted = observed({ job_id: mainJob.id, ...killed }, { driverSha256: "d".repeat(64) })[0];
    await expect(recorder.record(scope, mainJob.id, { observations: [{ ...drifted, observationSequence: 9,
      observationId: observationId({ ...drifted, observationSequence: 9 }) }] })).rejects.toThrow("attempt_source_binding_conflict");

    // The same PID under the retried attempt stays a separate attempt record.
    await recorder.record(scope, mainJob.id, { observations: retryRecords });
    const view = await reader.list(scope, mainJob.id);
    expect(view.authority).toBe("evidence_only_no_acceptance_or_executionStopped_authority");
    expect(view.attempts.map(attempt => [attempt.attemptId, attempt.attempt, attempt.workerSubject, attempt.fence, attempt.observations.length]))
      .toEqual([[first.id, 1, subject, killed.fence, 3], [retry.id, 2, subject, retried.fence, 3]]);
    expect(view.attempts[0].observations.map(record => record.event)).toEqual(["worker_ready", "native_operation_observed", "supervisor_shutdown"]);
    expect(view.attempts[0].observations[2]).toMatchObject({ reaped: true, cleanupComplete: true, recordedBy: user,
      perAttemptCpuSeconds: null, costMicros: null, gpuUsage: null });
    for (const attempt of view.attempts) {
      expect(attempt.summary).toEqual({ processes: { "4242:key-context-1": { residentLifetimeUserCpuSeconds: 0.75, residentLifetimeSystemCpuSeconds: 0.25 } },
        peakObservedRssBytes: 2097152, perAttemptCpuSeconds: null, costMicros: null, gpuUsage: null });
    }
    // Recording evidence changed no job, lease, fence, measurement, exposure or event.
    expect(await admin`select revision, body from domain_jobs where organization_id = ${org} order by id`).toEqual(before);
    expect((await admin`select count(*)::int as count from domain_job_events where organization_id = ${org}`)[0].count).toBe(events);
    await expect(worker.list(scope, mainJob.id)).rejects.toThrow("not_found");
    await expect(reader.list(otherScope, mainJob.id)).rejects.toThrow("not_found");

    // Reaped and cleaned-up evidence grants no stop authority: recovery still waits for the trusted supervisor.
    let clock = Date.now();
    const jobs = createDurableJobs(primary, { subject, organizationId: org }, jobServices(() => clock, () => false));
    const attempt = await run.attempt({ ...first, id: "observed-attempt", runId: "observed-run" });
    const spec = { ...mainJob, id: "observed-job", idempotencyKey: "observed-key", runId: attempt.runId };
    await jobs.admit(spec);
    const reserved = await jobs.reserve(scope, spec.id, attempt.id);
    const evidence = observed({ job_id: spec.id, attempt_id: attempt.id, worker_subject: subject, fence: reserved.fence });
    await recorder.record(scope, spec.id, { observations: evidence });
    clock += 1000;
    await expect(jobs.recover(scope, spec.id)).rejects.toThrow("worker_stop_unconfirmed");
    await expect(jobs.get(scope, spec.id)).resolves.toMatchObject({ stage: "preparing", fence: reserved.fence,
      measurements: { cpuSeconds: null, peakMemoryBytes: null, artifactBytes: null, costMicros: null } });

    // HTTP: project grants decide; a viewer reads, only supervisors append, other job paths stay closed.
    await admin`insert into domain_projects (organization_id, id) values (${org}, ${scope.projectId}) on conflict do nothing`;
    await admin`insert into domain_project_grants (organization_id, project_id, user_id, permissions) values
      (${org}, ${scope.projectId}, ${user}, ARRAY['jobs:read', 'jobs:recover']), (${org}, ${scope.projectId}, ${readerUser}, ARRAY['jobs:read'])`;
    const app = createApp(otherInstance, org, security);
    const path = `/v1/projects/${scope.projectId}/jobs/${mainJob.id}/observations`;
    const call = (token: string, init: RequestInit = {}) => app.request(path, { ...init,
      headers: { authorization: `Bearer gho_${token}`, "content-type": "application/json" } });
    expect((await app.request(path)).status).toBe(401);
    const read = await call("reader");
    expect(read.status).toBe(200);
    expect(read.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await read.json()).toEqual(JSON.parse(JSON.stringify(view)));
    expect((await call("reader", { method: "POST", body: JSON.stringify({ observations: killedRecords }) })).status).toBe(403);
    expect((await call("owner", { method: "POST", body: "{" })).status).toBe(400);
    const replay = await call("owner", { method: "POST", body: JSON.stringify({ observations: killedRecords }) });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ accepted: [], duplicates: killedRecords.map(record => record.observationId) });
    const conflict = await call("owner", { method: "POST", body: JSON.stringify({ observations: [changed] }) });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ error: "conflicting_duplicate_observation" });
    // A worker command has no route for people. The job itself does (#1522), without who worked on it.
    expect((await app.request(`/v1/projects/${scope.projectId}/jobs/${mainJob.id}/advance`, { method: "POST", headers: { authorization: "Bearer gho_owner" } })).status).toBe(403);
    const reopened = await app.request(`/v1/projects/${scope.projectId}/jobs/${mainJob.id}`, { headers: { authorization: "Bearer gho_owner" } });
    expect(reopened.status).toBe(200);
    expect(await reopened.text()).not.toMatch(/"fence"|"leaseUntil"|"workerSubject"|github/);
    expect((await app.request(`/v1/projects/${otherScope.projectId}/jobs/${mainJob.id}/observations`, { headers: { authorization: "Bearer gho_owner" } })).status).toBe(404);

    // PostgreSQL keeps both tables append-only and bound to the reservation.
    await expect(admin`update domain_job_observations set record_digest = ${"0".repeat(64)}`).rejects.toMatchObject({ code: "23514" });
    await expect(admin`delete from domain_job_attempt_bindings where organization_id = ${org}`).rejects.toMatchObject({ code: "23514" });
    await expect(admin`insert into domain_job_attempt_bindings (id, organization_id, project_id, job_id, attempt, worker_subject, fence, revision, created_at)
      select ${`${scope.projectId}:limit-attempt`}, organization_id, ${scope.projectId}, job_id, 1, 'github|9999', 1, revision, now()
      from domain_job_events where attempt_id = ${`${scope.projectId}:limit-attempt`}`).rejects.toMatchObject({ code: "23514" });
    const [stored] = await admin`select * from domain_job_observations where id = ${killedRecords[2].observationId}`;
    const insert = (record: unknown, fence = stored.fence) => admin`insert into domain_job_observations
      (id, organization_id, project_id, job_id, attempt_id, worker_subject, fence, source_revision, native_binary_sha256, driver_sha256,
       observation_sequence, event, record, record_digest, recorded_by, created_at)
      values (${"9".repeat(64)}, ${org}, ${scope.projectId}, ${stored.job_id}, ${stored.attempt_id}, ${stored.worker_subject}, ${fence},
        ${stored.source_revision}, ${stored.native_binary_sha256}, ${stored.driver_sha256}, 7, ${stored.event},
        ${JSON.stringify({ ...(record as object), observationId: "9".repeat(64), observationSequence: 7 })}::jsonb, ${stored.record_digest}, ${user}, now())`;
    await expect(insert({ ...stored.record, costMicros: "1" })).rejects.toMatchObject({ code: "23514" });
    for (const field of ["costMicros", "gpuUsage", "perAttemptCpuSeconds", "executionIdentitySource"]) {
      await expect(insert({ ...stored.record, [field]: undefined })).rejects.toMatchObject({ code: "23514" });
    }
    await expect(insert({ ...stored.record, execution: { ...stored.record.execution, fence: stored.fence + 1 } }, stored.fence + 1)).rejects.toMatchObject({ code: "23503" });
    await expect(admin.begin(async tx => {
      await tx`insert into domain_job_observations
        (id, organization_id, project_id, job_id, attempt_id, worker_subject, fence, source_revision, native_binary_sha256, driver_sha256,
         observation_sequence, event, record, record_digest, recorded_by, created_at)
        values (${"9".repeat(64)}, ${org}, ${scope.projectId}, ${stored.job_id}, ${stored.attempt_id}, ${stored.worker_subject}, ${stored.fence},
          ${stored.source_revision}, ${stored.native_binary_sha256}, ${stored.driver_sha256}, 7, ${stored.event},
          ${JSON.stringify({ ...stored.record, observationId: "9".repeat(64), observationSequence: 7 })}::jsonb, ${stored.record_digest}, ${user}, now())`;
      throw new Error("rollback_control");
    })).rejects.toThrow("rollback_control");
  }, 20000);

  it.runIf(!restoreUrl)("admits identical tenant-local run, evidence, receipt and job IDs concurrently with independent grants", async () => {
    const readOnlyProject = "tenant-parity-reader";
    await admin`insert into domain_projects (organization_id,id)
      values (${org},${parityProject}), (${foreign},${parityProject}), (${org},${readOnlyProject}), (${foreign},${readOnlyProject})`;
    await admin`insert into domain_project_grants (organization_id,project_id,user_id,permissions)
      select organization_id, ${parityProject}, user_id,
        ARRAY['runs:read', 'runs:write', 'evidence:read', 'evidence:write', 'jobs:write']
      from memberships where user_id in (${user}, ${foreignUser})
      union all
      select organization_id, ${readOnlyProject}, user_id, ARRAY['runs:read']
      from memberships where user_id in (${user}, ${foreignUser})`;
    const observed = await Promise.all(parityTenants.map(async tenant => {
      const context = parityRepositories(primary, tenant);
      const { scope, bytes, artifact, runs, evidence, jobs } = context;
      const modelId = randomUUID();
      await admin`insert into models (id, organization_id, name, version)
        values (${modelId}, ${tenant.organizationId}, 'Tenant parity output', 1)`;
      await admin`insert into artifacts (id, organization_id, model_id, kind, model_version, content, sha256, media_type, created_by)
        values (${artifact.id}, ${tenant.organizationId}, ${modelId}, 'export', 1,
          ${bytes.toString("utf8")}, ${artifact.sha256}, ${artifact.mediaType}, ${tenant.subject})`;
      const admitted = await runs.admit(await buildManifest({ ...baseBody, scope }));
      const attempt = await runs.attempt({ ...first, id: "same-attempt", runId: "same-run", manifestId: admitted.manifestId });
      const stored = await runs.recordOutput({ ...output, id: "same-receipt", scope, manifestId: admitted.manifestId,
        runId: attempt.runId, attemptId: attempt.id, artifact });
      const plan = { schemaVersion: "gefi.domain.v1", id: "same-plan", version: "v1", scope, manifestId: admitted.manifestId,
        requiredArtifactRoles: ["metrics"], requiredSuite: true,
        criteria: [{ id: "amount", metricId: "amount", unit: "USD", operator: "gte", threshold: 1, description: "Fixture threshold" }] };
      const criteriaDigest = await evidence.registerPlan(plan);
      await evidence.ingest({ schemaVersion: "gefi.domain.v1", id: "same-result", experimentId: plan.id, experimentVersion: plan.version,
        scope, wire: { schemaVersion: CONTRACT_VERSION, runId: attempt.runId, status: "passed", sourceRevision: baseBody.sourceRevision },
        attemptId: attempt.id, parentAttemptId: null, manifestId: admitted.manifestId, environmentDigest: baseBody.environmentDigest,
        dataVersions: [], criteriaDigest, configurationDigest: await digest("configuration", baseBody.parameters),
        metrics: [{ id: "amount", value: tenant.amount, unit: "USD", denominator: null, interval: null }],
        artifacts: [{ role: "metrics", receiptId: stored.id }], suite: { collected: 1, passed: 1, failed: 0, skipped: 0 },
        processExitCode: 0, startedAt: at, completedAt: at,
        states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" }, limitations: ["Synthetic fixture."] });
      const job = { ...mainJob, scope, id: "same-job", idempotencyKey: "same-key", runId: attempt.runId, manifestId: admitted.manifestId };
      const peer = parityRepositories(otherInstance, tenant);
      const [left, right] = await Promise.all([jobs.admit(job), peer.jobs.admit(job)]);
      expect(left).toEqual(right);
      expect(await peer.evidence.retrieveArtifact(scope, "same-result", "metrics")).toEqual({ receipt: stored, bytes: Uint8Array.from(context.bytes) });
      return { ...context, admitted, attempt, stored, job };
    }));
    const [left, right] = observed;
    expect(left.admitted.manifestId).not.toBe(right.admitted.manifestId);
    expect(left.stored.artifact.sha256).not.toBe(right.stored.artifact.sha256);
    await expect(left.runs.get(right.admitted.manifestId)).rejects.toThrow("not_found");
    await expect(left.fetch(left.scope, right.artifact, right.artifact.bytes)).rejects.toThrow("artifact_bytes_unavailable");
    await admin`update domain_project_grants set revoked_at=now() where organization_id=${org} and project_id=${parityProject}`;
    left.fetch.mockClear();
    await expect(left.evidence.retrieveArtifact(left.scope, "same-result", "metrics")).rejects.toThrow("not_found");
    await expect(left.runs.attempt({ ...left.attempt, id: "denied-retry", parentAttemptId: left.attempt.id })).rejects.toThrow("not_found");
    await expect(left.runs.recordOutput({ ...left.stored, id: "denied-receipt" })).rejects.toThrow("not_found");
    await expect(left.jobs.admit({ ...left.job, id: "denied-job", idempotencyKey: "denied-key" })).rejects.toThrow("not_found");
    expect(left.fetch).not.toHaveBeenCalled();
    expect(await right.evidence.retrieveArtifact(right.scope, "same-result", "metrics")).toEqual({ receipt: right.stored, bytes: Uint8Array.from(right.bytes) });
    expect(await right.jobs.get(right.scope, right.job.id)).toMatchObject({ stage: "queued" });
    expect(await admin`select count(*)::int as total from domain_run_attempts where project_id=${parityProject}`).toEqual([{ total: 2 }]);
    expect(await admin`select count(*)::int as total from domain_run_outputs where project_id=${parityProject}`).toEqual([{ total: 2 }]);
    expect(await admin`select count(*)::int as total from domain_jobs where project_id=${parityProject}`).toEqual([{ total: 2 }]);
  }, 20000);

  // #82: a terminal run reads back byte-identically after the project is renamed; names are append-only history.
  const renameProjectId = "rename-fixture";
  const renameScope = { tenantId: org, projectId: renameProjectId };
  const renameApp = () => createApp(otherInstance, org, security);
  const ownerGet = (path: string) => renameApp().request(path, { headers: { Authorization: "Bearer gho_owner" } });
  const runReadback = async (manifestId: string) => Promise.all([`/v1/projects/${renameProjectId}/runs/rename-run`,
    `/v1/projects/${renameProjectId}/attempts/rename-attempt`, `/v1/projects/${renameProjectId}/receipts/rename-receipt`]
    .map(async path => { const res = await ownerGet(path); expect(res.status, path).toBe(200); return res.text(); }))
    .then(([runBody, attemptBody, receiptBody]) => { expect(JSON.parse(runBody).manifestId).toBe(manifestId); return { runBody, attemptBody, receiptBody }; });

  it.runIf(!restoreUrl)("keeps a terminal run's readback identical across project renames and refuses rewriting name history", async () => {
    await admin`insert into domain_projects (organization_id,id) values (${org},${renameProjectId})`;
    await admin`insert into domain_project_grants (organization_id,project_id,user_id,permissions)
      values (${org},${renameProjectId},${user},ARRAY['runs:read','runs:write','evidence:read','models:read']),
             (${org},${renameProjectId},${readerUser},ARRAY['runs:read'])`;
    const runs = createRunManifestRepository(primary, { subject, organizationId: org },
      { ...grants, resolveGrants: resolveProjectGrants });
    const admitted = await runs.admit(await buildManifest({ ...baseBody, scope: renameScope }));
    const attempt = await runs.attempt({ ...first, id: "rename-attempt", runId: "rename-run", manifestId: admitted.manifestId });
    await runs.recordOutput({ ...output, id: "rename-receipt", scope: renameScope, manifestId: admitted.manifestId,
      runId: attempt.runId, attemptId: attempt.id });
    const before = await runReadback(admitted.manifestId);
    const put = (body: unknown, token = "Bearer gho_owner") => renameApp().request(`/v1/projects/${renameProjectId}/name`, {
      method: "PUT", headers: { Authorization: token, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    expect(await (await ownerGet(`/v1/projects/${renameProjectId}/name`)).json())
      .toEqual({ projectId: renameProjectId, name: null, revision: 0, history: [] });
    expect((await put({ name: "Treasury", expectedRevision: 0 })).status).toBe(200);
    expect(await runReadback(admitted.manifestId)).toEqual(before);
    const second = await put({ name: "Treasury (EU)", expectedRevision: 1 });
    expect(await second.json()).toMatchObject({ projectId: renameProjectId, name: "Treasury (EU)", revision: 2 });
    expect(await runReadback(admitted.manifestId)).toEqual(before);
    // A stale revision, a viewer and a foreign project are refused without appending.
    expect(await (await put({ name: "Late", expectedRevision: 1 })).json()).toEqual({ error: "name_revision_conflict", revision: 2 });
    expect((await put({ name: "Reader", expectedRevision: 2 }, "Bearer gho_reader")).status).toBe(403);
    expect((await renameApp().request(`/v1/projects/${parityProject}-missing/name`, { method: "PUT",
      headers: { Authorization: "Bearer gho_owner", "Content-Type": "application/json" },
      body: JSON.stringify({ name: "x", expectedRevision: 0 }) })).status).toBe(404);
    // The database refuses rewriting or skipping history even outside the API.
    await expect(admin`update domain_project_names set name='Rewritten' where project_id=${renameProjectId}`)
      .rejects.toMatchObject({ code: "23514" });
    await expect(admin`delete from domain_project_names where project_id=${renameProjectId}`).rejects.toMatchObject({ code: "23514" });
    await expect(admin`insert into domain_project_names (organization_id,project_id,revision,name,actor_id)
      values (${org},${renameProjectId},4,'Skipped',${user})`).rejects.toMatchObject({ code: "23514" });
    expect(await admin`select revision, name from domain_project_names where project_id=${renameProjectId} order by revision`)
      .toEqual([{ revision: 1, name: "Treasury" }, { revision: 2, name: "Treasury (EU)" }]);
    expect(await admin`select id from domain_projects where organization_id=${org} and id=${renameProjectId}`).toHaveLength(1);
    // The receipt's source scope is the immutable project id, never a display name.
    expect(JSON.parse(before.receiptBody).scope).toEqual(renameScope);
    // Each rename's audit evidence keeps the label it recorded; a later rename neither rewrites nor deletes it.
    const renamedAudit = () => admin`select payload from audit_events
      where organization_id=${org} and kind='project.renamed' and payload->>'projectId'=${renameProjectId} order by created_at, payload->>'revision'`;
    const audited = [{ payload: { projectId: renameProjectId, revision: 1, name: "Treasury", previousName: null } },
      { payload: { projectId: renameProjectId, revision: 2, name: "Treasury (EU)", previousName: "Treasury" } }];
    expect(await renamedAudit()).toEqual(audited);
    await expect(admin`update audit_events set payload=jsonb_set(payload,'{name}','"Rewritten"')
      where kind='project.renamed' and payload->>'projectId'=${renameProjectId}`).rejects.toMatchObject({ code: "23514" });
    await expect(admin`delete from audit_events where kind='project.renamed' and payload->>'projectId'=${renameProjectId}`)
      .rejects.toMatchObject({ code: "23514" });
    expect(await renamedAudit()).toEqual(audited);
  });

  it.runIf(Boolean(restoreUrl))("reopens the renamed project's name history and its unchanged terminal run after restore", async () => {
    const manifestId = (await buildManifest({ ...baseBody, scope: renameScope })).manifestId;
    const restored = await runReadback(manifestId);
    expect(JSON.parse(restored.receiptBody)).toMatchObject({ id: "rename-receipt", runId: "rename-run", attemptId: "rename-attempt" });
    expect(await (await ownerGet(`/v1/projects/${renameProjectId}/name`)).json()).toMatchObject({
      projectId: renameProjectId, name: "Treasury (EU)", revision: 2,
      history: [{ revision: 1, name: "Treasury", actorId: user }, { revision: 2, name: "Treasury (EU)", actorId: user }] });
  });

  it.runIf(Boolean(restoreUrl))("restores tenant-local results and bytes without clearing the recorded tenant revocation", async () => {
    const [left, right] = parityTenants.map(tenant => parityRepositories(otherInstance, tenant));
    await expect(left.runs.retrieve(left.scope, "same-receipt")).rejects.toThrow("not_found");
    expect(left.fetch).not.toHaveBeenCalled();
    expect(await right.runs.retrieve(right.scope, "same-receipt")).toMatchObject({ bytes: Uint8Array.from(right.bytes) });
    await admin`update domain_project_grants set revoked_at=null where organization_id=${org} and project_id=${parityProject}`;
    expect(await left.evidence.get(left.scope, "same-result")).toMatchObject({ metrics: [{ value: 123 }] });
    expect(await right.evidence.get(right.scope, "same-result")).toMatchObject({ metrics: [{ value: 456 }] });
    expect(await left.runs.retrieve(left.scope, "same-receipt")).toMatchObject({ bytes: Uint8Array.from(left.bytes) });
    expect(await left.jobs.get(left.scope, "same-job")).toMatchObject({ stage: "queued" });
  });

  it.runIf(Boolean(restoreUrl))("reopens the restored manifest, full lineage and exact output through a fresh adapter", async () => {
    await expect(run.get(manifest.manifestId)).resolves.toEqual(manifest);
    const history = await run.lineage(manifest.manifestId);
    expect(history).toHaveLength(5);
    expect(history).toEqual(expect.arrayContaining([
      first, retry,
      { ...first, id: "cancel-attempt", runId: "cancel-run" },
      { ...first, id: "limit-attempt", runId: "limit-run" },
      { ...first, id: "observed-attempt", runId: "observed-run" },
    ]));
    await expect(run.retrieve(scope, output.id)).resolves.toEqual({ receipt: output, bytes: Uint8Array.from(bytes) });
    const evidence = createExperimentEvidenceRepository(primary, { subject, organizationId: org }, grants);
    const results = await evidence.history(scope, "fixture-run");
    expect(results.map(result => result.wire.status)).toEqual(["failed", "passed"]);
    await expect(evidence.retrieveArtifact(scope, results[1].id, "metrics")).resolves.toEqual({ receipt: output, bytes: Uint8Array.from(bytes) });
    const models = createRegistryModelVersions(primary, { subject, organizationId: org }, registryServices);
    await expect(models.get(scope, baseBody.modelVersionId)).resolves.toMatchObject({ acceptedEvidenceIds: [results[1].id] });
    const jobs = createDurableJobs(primary, { subject, organizationId: org }, jobServices(Date.now, () => false));
    const restored = await jobs.get(scope, mainJob.id);
    expect(restored).toMatchObject({ stage: "completed", measurements: { cpuSeconds: 0.1, costMicros: "0" }, exposureReceiptIds: [recordedExposureId] });
    expect(restored.events.map(event => event.stage)).toEqual([
      "queued", "preparing", "preparing", "queued", "preparing", "evaluating", "publishing", "completed",
    ]);
    const observations = await createJobObservations(otherInstance, { subject, organizationId: org }, observationGrants(["jobs:read"]))
      .list(scope, mainJob.id);
    expect(observations.attempts.map(attempt => [attempt.attemptId, attempt.observations.length, attempt.summary.peakObservedRssBytes]))
      .toEqual([[first.id, 3, 2097152], [retry.id, 3, 2097152]]);
    expect(observations.attempts.flatMap(attempt => attempt.observations.map(record => record.observationId)))
      .toEqual([...observed({ job_id: mainJob.id, attempt_id: first.id, worker_subject: subject, fence: observations.attempts[0].fence }),
        ...observed({ job_id: mainJob.id, attempt_id: retry.id, worker_subject: subject, fence: observations.attempts[1].fence })]
        .map(record => record.observationId));
  });
});
