import type { MemoryStore, Repository } from "@gefi/db";
import type { JobSpec } from "@gefi/schemas/domain/jobs";
import { REQUIRED_SERVICES, type CapabilityMatrix, type LocationPolicy, type Route } from "@gefi/schemas/domain/processing-location";
import { buildManifest } from "@gefi/schemas/domain/manifests";
import { describe, expect, it } from "vitest";
import type { Principal } from "./authorization.js";
import { createDurableJobs } from "./durable-jobs.js";
import { createProcessingGate, type ProcessingGateServices } from "./processing-gate.js";

const tenant = "15200000-0000-4000-8000-000000000001", now = Date.parse("2026-12-23T12:00:00Z");
const all = (region: string) => ({ processing: [region], storage: [region], metadata: [region] });
const cap = (region: string, n: number) => `cap-${region === "eu" ? "e" : "a"}${String(n).padStart(11, "0")}`;
const matrix: CapabilityMatrix = { schemaVersion: "gefi.processing-location.v1", revision: 1, capabilities: ["eu", "us"].flatMap(region => REQUIRED_SERVICES.map((service, n) => ({
  id: cap(region, n), service, restriction: "jurisdiction" as const, locations: all(region), retentionDays: 1, requiredPlan: "synthetic", settingsDigest: "5".repeat(64),
  evidenceDigest: "e".repeat(64), reviewOwner: "operations", verifiedAt: "2026-12-01T00:00:00Z", expiresAt: "2027-01-01T00:00:00Z" }))) };
const observed = matrix.capabilities.map(item => ({ capabilityId: item.id, settingsDigest: item.settingsDigest }));
const route = (region: string): Route => ({ id: "configured", services: Object.fromEntries(REQUIRED_SERVICES.map((service, n) => [service, cap(region, n)])) });
const both = { processing: ["eu", "us"], storage: ["eu", "us"], metadata: ["eu", "us"] };
const policy: LocationPolicy = { schemaVersion: "gefi.processing-location.v1", tenantId: tenant, revision: 3, validFrom: "2026-12-01T00:00:00Z", expiresAt: "2027-01-01T00:00:00Z",
  rules: ["model-run", "export"].map(purpose => ({ dataClass: "synthetic", purpose, approved: both, services: {}, maxRetentionDays: 1 })) };
const user = "15200000-0000-4000-8000-000000000011", subject = "github|15200011", scope = { tenantId: tenant, projectId: "north" };
const artifact = { id: "engine", mediaType: "application/json", bytes: 1, sha256: "e".repeat(64) };
const ceilings = { cpuSeconds: 1, memoryBytes: 1, wallSeconds: 1000, artifactBytes: 1, gpuCount: 0, spendingMicros: "0" };

/** The real job coordinator over one tenant in memory. A failed unit of work leaves the state as it was. */
async function setup() {
  const manifest = await buildManifest({ schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: "m", modelVersionId: "v1", sourceRevision: "a".repeat(40), sourceDigest: "b".repeat(64),
    environmentDigest: "c".repeat(64), engine: artifact, datasets: [], transforms: [], numericalSemanticsId: "exact", parameters: {}, policies: ["d".repeat(64)], ceilings, requestedAssurance: "none" });
  let state = { users: [{ id: user, identitySubject: subject, email: "a@example.test", disabledAt: null }], memberships: [{ userId: user, organizationId: tenant, role: "owner" }],
    runManifests: [{ id: manifest.manifestId, projectId: "north", manifest }], durableJobs: [], durableJobEvents: [], jobAttemptBindings: [], auditEvents: [],
    runAttempts: [{ id: "north:a1", projectId: "north", manifestId: manifest.manifestId, runId: "run", parentAttemptId: null }] } as unknown as MemoryStore;
  const repository = { kind: "postgres", transaction: async (_tenant: string, work: (draft: MemoryStore) => Promise<unknown>) => {
    const draft = structuredClone(state), result = await work(draft); state = draft; return result;
  } } as unknown as Repository;
  const refused: string[] = [];
  const gate = (change: Partial<ProcessingGateServices> = {}) => createProcessingGate({ matrix, observed, policyFor: () => policy, routeFor: () => route("eu"), dataClassFor: () => "synthetic",
    limitsFor: () => [], now: () => now, refused: (_job, step, why) => refused.push(`${step}:${why === "route_changed" ? why : why.refusals[0]!.reason}`), ...change });
  const jobs = (change: Partial<ProcessingGateServices> = {}) => createDurableJobs(repository, { organizationId: tenant, subject }, { capacity: { cpuSlots: 1, memoryBytes: 1, gpuCount: 0 },
    resolveGrants: () => ({ projectIds: ["north"], permissions: ["jobs:write", "jobs:work"] }), approveRun: gate(change).approveRun, executionStopped: () => false, exposureReceiptIds: () => [], now: () => now });
  const spec: JobSpec = { schemaVersion: "gefi.domain.v1", id: "job-1", idempotencyKey: "key", scope, runId: "run", manifestId: manifest.manifestId, ceilings, inputBytes: 1, maxInputBytes: 1, cpuSlots: 1, maxAttempts: 1, leaseSeconds: 60 };
  const principal = { userId: user, organizationId: tenant, subject, email: "a@example.test", role: "owner" } as Principal;
  return { gate, jobs, spec, principal, refused, current: () => state, events: () => state.auditEvents.map(event => [event.subjectId, event.payload.step, event.payload.policyRevision, event.payload.matrixRevision]) };
}

describe("processing gate", () => {
  it("records the policy and matrix revision at admission, dispatch and export", async () => {
    const { jobs, gate, spec, principal, current, events } = await setup();
    await jobs().admit(spec);
    await jobs().admit(spec); // A retry adds nothing.
    const { fence } = await jobs().reserve(scope, "job-1", "a1");
    await jobs().advance(scope, "job-1", fence, "evaluating"); // Checked again, but not another entry.
    expect(gate().approveExport(current(), spec, principal)).toBe(true);
    expect(events()).toEqual(["admission", "dispatch", "export"].map(step => ["north:job-1", step, 3, 1]));
  });

  it("does not move a job to another region, even one the policy allows", async () => {
    const { jobs, gate, spec, principal, current, refused, events } = await setup(), moved = { routeFor: () => route("us") };
    await jobs().admit(spec);
    await expect(jobs(moved).reserve(scope, "job-1", "a1")).rejects.toThrow("job_policy_unavailable");
    const { fence } = await jobs().reserve(scope, "job-1", "a1");
    await expect(jobs(moved).advance(scope, "job-1", fence, "evaluating")).rejects.toThrow("job_policy_unavailable");
    expect(gate(moved).approveExport(current(), spec, principal)).toBe(false);
    expect(refused).toEqual(["dispatch:route_changed", "running:route_changed", "export:route_changed"]);
    expect(events()).toHaveLength(2);
  });

  it("refuses unclassified data, a withdrawn policy, a narrower licence and drifted settings at every step", async () => {
    const { jobs, gate, spec, principal, current, refused, events } = await setup();
    const cases: Partial<ProcessingGateServices>[] = [{ dataClassFor: () => null }, { policyFor: () => null }, { limitsFor: () => [{ source: "licence", id: "l", regions: ["us"] }] }, { observed: observed.slice(1) }];
    for (const change of cases) await expect(jobs(change).admit(spec)).rejects.toThrow("job_policy_unavailable");
    expect([current().durableJobs, current().auditEvents]).toEqual([[], []]);
    await jobs().admit(spec);
    for (const change of cases) await expect(jobs(change).reserve(scope, "job-1", "a1")).rejects.toThrow("job_policy_unavailable");
    const reasons = ["rule_missing", "policy_missing", "outside_licence", "capability_frozen"];
    expect(refused).toEqual(["admission", "dispatch"].flatMap(step => reasons.map(reason => `${step}:${reason}`)));
    expect(gate().approveExport(current(), spec, { ...principal, organizationId: "other" })).toBe(false);
    expect(gate({ observed: observed.slice(1) }).remediation).toEqual([{ capabilityId: cap("eu", 0), service: "ingress_tls", reason: "not_observed", owner: "operations" }]);
    expect(events()).toHaveLength(1);
  });
});
