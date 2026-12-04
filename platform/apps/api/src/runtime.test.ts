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
  it("allows memory only through an explicit demo configuration", async () => {
    const runtime = createRuntime({ GEFI_MODE: "demo" });
    expect(runtime.repository.kind).toBe("memory");
    expect((await runtime.app.request("/live")).status).toBe(200);
    await runtime.repository.close();
  });
});
