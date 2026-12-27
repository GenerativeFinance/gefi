import { describe, expect, it } from "vitest";
import { createRuntime } from "./runtime.js";

describe("persistence selection", () => {
  it("fails closed without durable configuration, even in production demo mode", () => {
    expect(() => createRuntime({})).toThrow("GEFI_MODE");
    expect(() => createRuntime({ NODE_ENV: "production", GEFI_MODE: "production" })).toThrow("DATABASE_URL");
    expect(() => createRuntime({ GEFI_MODE: "demo", GEFI_ORGANIZATION_ID: "unknown" })).toThrow("GEFI_ORGANIZATION_ID");
    expect(() => createRuntime({ GEFI_MODE: "demo", GEFI_ORGANIZATION_ID: "00000000-0000-4000-8000-000000000010" })).toThrow("DATABASE_URL");
  });
  it("requires a trusted identity adapter before starting a durable API", () => {
    expect(() => createRuntime({ GEFI_MODE: "demo", DATABASE_URL: "postgres://configured/gefi", GEFI_ORGANIZATION_ID: "00000000-0000-4000-8000-000000000010" })).toThrow("trusted private identity-verifier");
  });
  it("registers the authenticated worker route from the existing runtime argument", async () => {
    const resolveGrants = () => ({ projectIds: [], permissions: [] });
    const runtime = createRuntime({
      GEFI_MODE: "demo", DATABASE_URL: "postgres://fixture.invalid/isolated_test",
      GEFI_ORGANIZATION_ID: "00000000-0000-4000-8000-000000000010",
    }, { mode: "authenticated", audience: "fixture", verifyIdentity: async () => null },
    undefined, undefined, undefined, undefined, {
      credentials: [{ subject: "github|1", token: "a".repeat(64) }],
      jobs: { resolveGrants, capacity: { cpuSlots: 1, memoryBytes: 1048576, gpuCount: 0 },
        approveRun: () => false, executionStopped: () => false, exposureReceiptIds: () => [] },
      artifacts: { resolveGrants, checkBindings: () => false, readPermittedArtifact: async () => new Uint8Array() },
    });
    try {
      const response = await runtime.app.request("/internal/v1/jobs/project/job", { method: "POST" });
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "worker_unauthorized" });
    } finally {
      await Promise.all([runtime.repository.close(), runtime.readiness.close()]);
    }
  });
  it("registers the transport dispatch route only with credentials distinct from job workers", async () => {
    const resolveGrants = () => ({ projectIds: [], permissions: [] });
    const env = { GEFI_MODE: "demo", DATABASE_URL: "postgres://fixture.invalid/isolated_test",
      GEFI_ORGANIZATION_ID: "00000000-0000-4000-8000-000000000010" };
    const security = { mode: "authenticated" as const, audience: "fixture", verifyIdentity: async () => null };
    const jobs = { credentials: [{ subject: "github|1", token: "a".repeat(64) }],
      jobs: { resolveGrants, capacity: { cpuSlots: 1, memoryBytes: 1048576, gpuCount: 0 },
        approveRun: () => false, executionStopped: () => false, exposureReceiptIds: () => [] },
      artifacts: { resolveGrants, checkBindings: () => false, readPermittedArtifact: async () => new Uint8Array() } };
    expect(() => createRuntime(env, security, undefined, undefined, undefined, undefined, jobs, undefined,
      { credentials: [{ subject: "github|2", token: "a".repeat(64) }] })).toThrow("transport_dispatch_credentials_must_be_distinct");
    const runtime = createRuntime(env, security, undefined, undefined, undefined, undefined, jobs, undefined,
      { credentials: [{ subject: "github|2", token: "b".repeat(64) }] });
    try {
      const grant = "/internal/v1/transport-grants/00000000-0000-4000-8000-000000000020";
      const unauthorized = await runtime.app.request(grant, { method: "POST", headers: { authorization: `Bearer ${"a".repeat(64)}` } });
      expect(unauthorized.status).toBe(401);
      expect(await unauthorized.json()).toEqual({ error: "transport_unauthorized" });
      expect(unauthorized.headers.get("Cache-Control")).toBe("private, no-store");
      const invalid = await runtime.app.request(grant, { method: "POST", headers: { authorization: `Bearer ${"b".repeat(64)}` },
        body: JSON.stringify({ command: "record_outcome", attemptNumber: 1, attemptNonce: "c".repeat(64), outcome: "lease_expired_unknown", detailCode: "x" }) });
      expect(invalid.status).toBe(422);
    } finally {
      await Promise.all([runtime.repository.close(), runtime.readiness.close()]);
    }
  });
  it("allows memory only through an explicit demo configuration", async () => {
    const runtime = createRuntime({ GEFI_MODE: "demo" });
    expect(runtime.repository.kind).toBe("memory");
    expect((await runtime.app.request("/live")).status).toBe(200);
    await runtime.repository.close();
  });
  it("leaves the agent interface off, and refuses a value that is neither on nor off", () => {
    const env = { GEFI_MODE: "demo", DATABASE_URL: "postgres://fixture.invalid/isolated_test", GEFI_ORGANIZATION_ID: "00000000-0000-4000-8000-000000000010" };
    const security = { mode: "authenticated" as const, audience: "fixture", verifyIdentity: async () => ({}) };
    expect(() => createRuntime({ ...env, GEFI_AGENT_INTERFACE: "true" }, security)).toThrow("GEFI_AGENT_INTERFACE");
    for (const value of [undefined, "", "disabled", "enabled"]) expect(() => createRuntime({ ...env, GEFI_AGENT_INTERFACE: value }, security)).not.toThrow();
  });
});
