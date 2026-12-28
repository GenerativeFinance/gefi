import { describe, expect, it } from "vitest";
import { createRuntime } from "./runtime.js";

/**
 * #63 service credential route isolation, on the existing authenticated runtime composition.
 *
 * Three credential audiences exist: user bearer credentials (checked by the trusted identity adapter), participant
 * contributions (an enrolled Ed25519 signature, located by `Participant <id>`), and service bearer tokens for the job
 * worker and transport coordinator routes. None may be accepted on another audience's routes.
 *
 * The identity adapter below accepts every call as a valid user: if a service token or a participant locator ever
 * reached it, the request would authenticate. It must never be called. The repository points at an unreachable
 * database, so every refusal here happens before any read or write.
 */
const jobToken = "a".repeat(64), transportToken = "b".repeat(64);
const roundId = "00000000-0000-4000-8000-000000000030";
const participantId = "00000000-0000-4000-8000-000000000031";
const grant = "/internal/v1/transport-grants/00000000-0000-4000-8000-000000000020";
const job = "/internal/v1/jobs/project/00000000-0000-4000-8000-000000000021";

function runtime() {
  const calls: string[] = [];
  const now = () => Math.floor(Date.now() / 1000);
  const security = { mode: "authenticated" as const, identityEnvironment: "dev", audience: "fixture", verifyIdentity: async (request: Request) => {
    calls.push(request.headers.get("authorization") ?? "");
    return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: "github|1", aud: "fixture", iat: now() - 1, exp: now() + 60 } };
  } };
  const resolveGrants = () => ({ projectIds: [], permissions: [] });
  const jobs = { credentials: [{ subject: "github|1", token: jobToken }],
    jobs: { resolveGrants, capacity: { cpuSlots: 1, memoryBytes: 1048576, gpuCount: 0 },
      approveRun: () => false, executionStopped: () => false, exposureReceiptIds: () => [] },
    artifacts: { resolveGrants, checkBindings: () => false, readPermittedArtifact: async () => new Uint8Array() } };
  const value = createRuntime({ GEFI_MODE: "demo", DATABASE_URL: "postgres://fixture.invalid/isolated_test",
    GEFI_ORGANIZATION_ID: "00000000-0000-4000-8000-000000000010" }, security, undefined, undefined, undefined, undefined,
    jobs, undefined, { credentials: [{ subject: "github|2", token: transportToken }] });
  return { ...value, calls };
}
const post = (app: ReturnType<typeof runtime>["app"], path: string, authorization: string, body: unknown = {}) =>
  app.request(path, { method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(body) });

describe("#63 service credential route isolation", () => {
  it("refuses job-worker and transport service tokens on participant and federation user routes before identity or storage", async () => {
    const service = runtime();
    try {
      // A contribution-shaped body: a service token must not reach contribution admission whatever the body says.
      const contribution = { participantId, roundId, signature: "A".repeat(86) + "==" };
      for (const token of [jobToken, transportToken]) {
        for (const [method, path, body] of [
          ["POST", `/v1/federation/rounds/${roundId}/updates`, contribution],
          ["POST", "/v1/federation/rounds", { modelId: roundId, modelVersionHash: "a".repeat(64), approvedParticipantIds: [] }],
          ["POST", `/v1/federation/rounds/${roundId}/aggregate`, {}],
          ["POST", `/v1/federation/rounds/${roundId}/proofs/verify`, {}],
          ["GET", `/v1/federation/rounds/${roundId}`, undefined],
        ] as const) {
          const response = await service.app.request(path, { method, headers: { authorization: `Bearer ${token}`,
            "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
          expect(response.status, `${method} ${path}`).toBe(401);
          expect(await response.json()).toEqual({ error: "unauthorized" });
        }
      }
      expect(service.calls).toEqual([]);
    } finally {
      await Promise.all([service.repository.close(), service.readiness.close()]);
    }
  });

  it("accepts a participant locator only on contribution submission, never as a user or service credential", async () => {
    const service = runtime();
    try {
      const locator = `Participant ${participantId}`;
      for (const [method, path] of [
        ["POST", "/v1/federation/rounds"], ["POST", `/v1/federation/rounds/${roundId}/aggregate`],
        ["POST", `/v1/federation/rounds/${roundId}/proofs/verify`], ["GET", `/v1/federation/rounds/${roundId}`],
        ["GET", `/v1/federation/rounds/${roundId}/updates`], ["POST", "/v1/models"],
      ] as const) {
        const response = await service.app.request(path, { method, headers: { authorization: locator, "content-type": "application/json" },
          ...(method === "POST" ? { body: "{}" } : {}) });
        expect(response.status, `${method} ${path}`).toBe(401);
      }
      expect(service.calls).toEqual([]);
      const worker = await post(service.app, job, locator, { command: "heartbeat", fence: 1 });
      expect(worker.status).toBe(401);
      expect(await worker.json()).toEqual({ error: "worker_unauthorized" });
      const transport = await post(service.app, grant, locator, { command: "read" });
      expect(transport.status).toBe(401);
      expect(await transport.json()).toEqual({ error: "transport_unauthorized" });
    } finally {
      await Promise.all([service.repository.close(), service.readiness.close()]);
    }
  });

  it("keeps user bearer credentials and each service token off the other service routes", async () => {
    const service = runtime();
    try {
      for (const authorization of ["Bearer gho_owner", `Bearer ${transportToken}`]) {
        const response = await post(service.app, job, authorization, { command: "heartbeat", fence: 1 });
        expect(response.status, authorization).toBe(401);
        expect(await response.json()).toEqual({ error: "worker_unauthorized" });
      }
      for (const authorization of ["Bearer gho_owner", `Bearer ${jobToken}`]) {
        const response = await post(service.app, grant, authorization, { command: "read" });
        expect(response.status, authorization).toBe(401);
        expect(await response.json()).toEqual({ error: "transport_unauthorized" });
      }
      expect(service.calls).toEqual([]);
    } finally {
      await Promise.all([service.repository.close(), service.readiness.close()]);
    }
  });
});
