import * as artifactStorage from './handlers/federation/contribution-artifacts.js';
import type { Mock } from "vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "./index.js";
import identity from "../../auth/src/index.js";
import { FederationStore } from "@gefi/federation";
import { sha256Hex } from "../../../packages/federation/src/store.js";
import type { FederationParticipant, FederationRound } from "@gefi/federation";
import type { ApiEnv } from "@gefi/shared-types";

const ctx = { waitUntil: vi.fn(), passThroughOnException: vi.fn() } as unknown as ExecutionContext;
const path = "/v1/federation/rounds/r1";
const authEnv = { GITHUB_OAUTH_CLIENT_ID: "our-app", GITHUB_OAUTH_CLIENT_SECRET: "test-secret", AUTH_USER_AUDIENCE: "gefi-api:user:dev", AUTH_ENVIRONMENT: "dev" };
let tenantId: string;
let membership: boolean;
let tenantStatus: string;
let roles: string[];
let participant: FederationParticipant;
let round: FederationRound;
let put: Mock<() => Promise<undefined>>;
let env: ApiEnv;
let provider: Mock<() => Promise<Response>>;

beforeEach(async () => {
  tenantId = "tenant-a"; membership = true; tenantStatus = "active"; roles = ["admin"];
  round = { id: "r1", modelId: "m1", jurisdiction: "us", status: "collect", secureAggregation: false } as FederationRound;
  participant = { id: "p1", roundId: "r1", tenantId: "tenant-a", jurisdiction: "us", status: "accepted", nodeTokenHash: await sha256Hex("participant-secret") } as FederationParticipant;
  put = vi.fn(async () => undefined);
  // Identity tests mock storage; the artifact suite exercises real D1/R2.
  vi.spyOn(artifactStorage,'storeImmutableContribution').mockImplementation(async(_db,_bucket,input)=>{
    await put();return {status:201,update:{id:'u1',roundId:input.roundId,participantId:input.participantId,tenantId:input.tenantId,r2Key:'auth-fixture',payloadSha256:'a'.repeat(64),payloadSize:input.bytes.byteLength,maskSumSha256:null,dpNoiseApplied:0,sampleCount:input.sampleCount,createdAt:1}};
  });
  provider = vi.fn(async () => Response.json({ app: { client_id: "our-app" }, user: { id: 123, type: "User" } }));
  vi.stubGlobal("fetch", provider);
  vi.spyOn(FederationStore.prototype, "getRound").mockImplementation(async id => id === round.id ? round : null);
  vi.spyOn(FederationStore.prototype, "getParticipant").mockImplementation(async id => id === participant.id ? participant : null);
  vi.spyOn(FederationStore.prototype, "findParticipantByTenant").mockImplementation(async (id, tid) => id === participant.roundId && tid === participant.tenantId ? participant : null);
  vi.spyOn(FederationStore.prototype, "listParticipants").mockImplementation(async () => [participant]);
  vi.spyOn(FederationStore.prototype, "listUpdates").mockResolvedValue([]);
  vi.spyOn(FederationStore.prototype, "recordUpdate").mockImplementation(async input => ({ id: "u1", ...input, createdAt: 1 }));
  env = {
    FEDERATION_PUBLIC_REFERENCE_MODE:"true", WORKER_REGION: "us", ENVIRONMENT: "dev", API_PUBLIC_URL: "http://localhost:8787", SITE_PUBLIC_URL: "http://localhost:8788",
    AUTH_USER_AUDIENCE: authEnv.AUTH_USER_AUDIENCE, FEDERATION_INTERNAL_TOKEN: "service-secret",
    AUTH: { fetch: (req: Request) => identity.fetch(req, authEnv) },
    DB: { prepare: (sql: string) => ({ bind: () => ({ first: async () => {
      if (sql.includes("FROM users u")) return membership ? {
        tenant_id: tenantId, jurisdiction: "us", entity_type: "institutional", roles_json: JSON.stringify(roles), status: tenantStatus,
      } : null;
      if (sql.includes("FROM models")) return { developer_tenant_id: "owner", jurisdiction: "us" };
      if (sql.includes("FROM tenants")) return { status: tenantStatus, jurisdiction: "us" };
      throw new Error(`unexpected query: ${sql}`);
    } }) }) }, ARTIFACTS: { put },
  } as unknown as ApiEnv;
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const body = { participant_id: "p1", tenant_id: "tenant-a", vector: [1, 2], sample_count: 1 };
function call(route = path, token?: string, method = "GET", payload?: unknown, secret = "participant-secret") {
  return worker.fetch(new Request(`http://localhost:8787${route}`, {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), "X-Participant-Token": secret, "Content-Type": "application/json" },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  }), env, ctx);
}

describe("User/service authentication matrix through the API entrypoint", () => {
  it.each([
    [undefined, 401], ["bogus", 401], ["service-secret", 401], ["participant-secret", 401], ["gho_valid", 200],
  ])("round read with %s returns %s", async (token, status) => {
    expect((await call(path, token)).status).toBe(status);
  });
  it.each([[undefined, 401], ["gho_valid", 401], ["wrong-service", 401], ["service-secret", 201]])(
    "submission with %s returns %s", async (token, status) => {
      expect((await call(`${path}/updates`, token, "POST", body)).status).toBe(status);
      expect(provider).not.toHaveBeenCalled();
      expect(put).toHaveBeenCalledTimes(status === 201 ? 1 : 0);
    });
  it("rejects invalid/revoked GitHub tokens", async () => {
    provider.mockResolvedValue(new Response(null, { status: 404 }));
    expect((await call(path, "gho_revoked")).status).toBe(401);
  });
  it.each([401, 403, 429, 500, 503])("provider %s is explicit unavailable", async status => {
    provider.mockResolvedValue(new Response(null, { status }));
    const res = await call(path, "gho_valid");
    expect(res.status).toBe(503); expect(await res.json()).toMatchObject({ error: "auth_unavailable" });
  });
  it("provider timeout/network error stays closed", async () => {
    provider.mockRejectedValue(new Error("timeout"));
    expect((await call(path, "gho_valid")).status).toBe(503);
    expect(put).not.toHaveBeenCalled();
  });
  it("missing binding stays closed", async () => {
    delete env.AUTH;
    expect((await call(path, "gho_valid")).status).toBe(503);
  });
  it("service authentication works during identity outage", async () => {
    delete env.AUTH;
    expect((await call(`${path}/updates/`, "service-secret", "POST", body)).status).toBe(201);
  });
  it("service credential cannot access user or adjacent routes/methods", async () => {
    for (const [route, method] of [["/v1/auth/me", "GET"], [path, "GET"], [`${path}/updates/extra`, "POST"], [`${path}/updates`, "GET"]]) {
      expect((await call(route, "service-secret", method)).status).toBe(401);
    }
    expect(provider).not.toHaveBeenCalled();
  });
  it.each([
    { active: false }, { credential_type: "participant" },
    { claims: { iss: "https://other-provider" } },
    { claims: { aud: "gefi-api:participant" } },
    { claims: { exp: 1 } }, { claims: { sub: "service|123" } },
  ])("rejects invalid verification envelope %#", async override => {
    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: "https://github.com", sub: "github|123", aud: authEnv.AUTH_USER_AUDIENCE, exp: now + 60, iat: now };
    env.AUTH = { fetch: async () => Response.json({ active: true, credential_type: "user", ...override,
      claims: { ...claims, ...override.claims } }) } as unknown as Fetcher;
    expect((await call(path, "gho_valid")).status).toBe(401);
  });
  it("checks revocation on the next request instead of caching success", async () => {
    expect((await call(path, "gho_valid")).status).toBe(200);
    provider.mockResolvedValue(new Response(null, { status: 404 }));
    expect((await call(path, "gho_valid")).status).toBe(401);
    expect(provider).toHaveBeenCalledTimes(2);
  });
  it("removed membership cannot use protected workflows", async () => {
    membership = false;
    expect((await call(path, "gho_valid")).status).toBe(403);
  });
  it("suspended tenant is rejected", async () => {
    tenantStatus = "suspended";
    expect((await call(path, "gho_valid")).status).toBe(403);
  });
});

describe("Dashboard privacy readback from the Worker", () => {
  it.each(["/v1/datasets", "/v1/federation/rounds?limit=20"])(
    "has no live list for %s", async (route) => {
      const res = await call(route, "gho_valid");
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ ok: false, error: "not_found", path: route.split("?")[0] });
    },
  );

  it("returns declared round parameters and unavailable assurance without expenditure", async () => {
    round = { ...round, dpNoiseMultiplier: 1, dpL2Clip: 2 };
    const res = await call(path, "gho_valid");
    expect(res.status).toBe(200);
    const result = await res.json();
    expect(result).toMatchObject({
      ok: true, round: { dpNoiseMultiplier: 1, dpL2Clip: 2 },
      assurance: { differentialPrivacy: "unavailable" }, update_count: 0,
    });
    expect(JSON.stringify(result)).not.toMatch(/"(?:epsilon\w*|delta\w*|privacyBudget\w*)":/i);
  });

  it.each([
    [0, "public_reference_mode_required"],
    [1, "differentialPrivacy_unavailable"],
  ])("refuses unconfigured creation with dp_noise_multiplier=%s", async (multiplier, error) => {
    tenantId = "owner";
    delete env.FEDERATION_PUBLIC_REFERENCE_MODE;
    const create = vi.spyOn(FederationStore.prototype, "createRound");
    const res = await call("/v1/federation/rounds", "gho_valid", "POST", {
      model_id: "m1", jurisdiction: "us", round_number: 1, secure_aggregation: false,
      dp_noise_multiplier: multiplier,
    });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      ok: false, error, assurance: {
        protocol: "simulated", numericalVerification: "not_run", differentialPrivacy: "unavailable",
        hardwareAttestation: "unavailable", financialEvaluation: "not_evaluated",
      },
    });
    expect(create).not.toHaveBeenCalled();
  });
});

describe("Round tenant and participant boundaries", () => {
  it("same-region other-tenant admin cannot read, invite or aggregate", async () => {
    tenantId = "tenant-b";
    expect((await call(path, "gho_valid")).status).toBe(403);
    expect((await call(`${path}/invite`, "gho_valid", "POST", { tenant_id: "x", jurisdiction: "us" })).status).toBe(403);
    expect((await call(`${path}/aggregate`, "gho_valid", "POST", {})).status).toBe(403);
  });
  it("owner can read without participant enrollment", async () => {
    tenantId = "owner";
    expect((await call(path, "gho_valid")).status).toBe(200);
  });
  it("read does not expose token hash or attestation quote", async () => {
    const res = await call(path, "gho_valid");
    expect(JSON.stringify(await res.json())).not.toContain(participant.nodeTokenHash);
  });
  it.each(["dropped", "rejected"] as const)("%s participant cannot read or submit", async status => {
    participant.status = status;
    expect((await call(path, "gho_valid")).status).toBe(403);
    expect((await call(`${path}/updates`, "service-secret", "POST", body)).status).toBe(403);
    expect(put).not.toHaveBeenCalled();
  });
  it.each([
    ["foreign tenant", { ...body, tenant_id: "tenant-b" }, "participant-secret", 403],
    ["foreign participant", { ...body, participant_id: "p2" }, "participant-secret", 404],
    ["wrong secret", body, "stolen-other-participant-secret", 401],
  ])("blocks %s submission before writes", async (_label, payload, secret, status) => {
    expect((await call(`${path}/updates`, "service-secret", "POST", payload, secret)).status).toBe(status);
    expect(put).not.toHaveBeenCalled();
  });
  it("participant from another round cannot submit", async () => {
    participant.roundId = "r2";
    expect((await call(`${path}/updates`, "service-secret", "POST", body)).status).toBe(404);
    expect(put).not.toHaveBeenCalled();
  });
  it("cross-region round/participant cannot submit", async () => {
    round.jurisdiction = "eu";
    expect((await call(`${path}/updates`, "service-secret", "POST", body)).status).toBe(403);
    expect(put).not.toHaveBeenCalled();
  });
  it("inactive participant organization cannot submit", async () => {
    tenantStatus = "suspended";
    expect((await call(`${path}/updates`, "service-secret", "POST", body)).status).toBe(403);
    expect(put).not.toHaveBeenCalled();
  });
});

/**
 * Held federation activation and reward dispatch. Decision #1257 is unmade (its default, row 6 option (b), keeps #63,
 * #64 and #78 refusing) and federation feature work is frozen (#1250). These cases pin the existing production
 * controls: a deployed environment refuses round activation even if the public reference flag is mis-set, and a fully
 * configured payment rail still refuses dispatch without an independent reward approval.
 */
describe("Held federation activation and reward dispatch (#1257 undecided)", () => {
  const writes = ["createRound", "setRoundStatus", "setRoundAggregate", "invite", "accept", "recordUpdate", "writeContributions"] as const;
  const spies = () => writes.map(name => vi.spyOn(FederationStore.prototype, name));
  const deployedEnvironments = ["staging", "prod"] as const;

  it.each(deployedEnvironments)("%s refuses round creation, submission and aggregation even with the public reference flag set", async environment => {
    env.ENVIRONMENT = environment;
    env.FEDERATION_PUBLIC_REFERENCE_MODE = "true";
    tenantId = "owner";
    const stored = spies(), listed = vi.mocked(FederationStore.prototype.listUpdates);
    // No privacy capability is requested, so the only refusal left is the deployed-environment control.
    const created = await call("/v1/federation/rounds", "gho_valid", "POST", {
      model_id: "m1", jurisdiction: "us", round_number: 1, secure_aggregation: false, dp_noise_multiplier: 0,
    });
    const submitted = await call(`${path}/updates`, "service-secret", "POST", body);
    const aggregated = await call(`${path}/aggregate`, "gho_valid", "POST", {});
    for (const response of [created, submitted, aggregated]) {
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ ok: false, error: "public_reference_mode_required",
        assurance: { protocol: "simulated", differentialPrivacy: "unavailable", financialEvaluation: "not_evaluated" } });
    }
    for (const spy of stored) expect(spy, spy.getMockName()).not.toHaveBeenCalled();
    expect(listed).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it.each(["dev", ...deployedEnvironments] as const)("%s refuses reward dispatch on a configured rail, including forged approval fields", async environment => {
    env.ENVIRONMENT = environment;
    Object.assign(env, { BASE_RPC_URL: "https://rpc.fixture.invalid", BASE_CHAIN_ID: "84532",
      BASE_FEDERATION_REWARDS_ADDRESS: "0x" + "2".repeat(40), BASE_FEDERATION_KYC_ADDRESS: "0x" + "3".repeat(40),
      BASE_REWARD_PRIVATE_KEY: "0x" + "4".repeat(64) });
    round = { ...round, status: "distribute" };
    const stored = spies();
    const request = { round_id: "r1", total_pool_wei: "1000", recipients: [{ tenant_id: "tenant-a", recipient_address: "0x" + "1".repeat(40) }] };
    for (const payload of [request, { ...request, verified: true, payout_approved: true, decision: "1257", approval: "granted" }]) {
      const response = await call("/v1/federation/rewards/distribute", "gho_valid", "POST", payload);
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ ok: false, error: "reward_approval_unavailable", payments: "not_executed",
        approval: "independent_authorization_required", scoreEvidence: { payoutEligible: false } });
    }
    // Only the identity provider was called: no payment-rail RPC, no store write, no round closure.
    for (const [input] of provider.mock.calls as unknown as Array<[RequestInfo | URL]>) {
      expect(new URL(input instanceof Request ? input.url : String(input)).hostname).not.toBe("rpc.fixture.invalid");
    }
    for (const spy of stored) expect(spy, spy.getMockName()).not.toHaveBeenCalled();
    expect(round.status).toBe("distribute");
  });

  it("never enables the public reference mode or a payment rail in the deployed Worker configuration", () => {
    const node = (globalThis as unknown as { process: { getBuiltinModule(id: string): unknown } }).process;
    const { readFileSync } = node.getBuiltinModule("node:fs") as { readFileSync(path: URL, encoding: "utf8"): string };
    const text = readFileSync(new URL("../wrangler.jsonc", (import.meta as unknown as { url: string }).url), "utf8");
    const config = JSON.parse(text.split("\n").filter((line: string) => !/^\s*\/\//.test(line)).join("\n")) as {
      vars: Record<string, string>; env: Record<string, { vars: Record<string, string> }> };
    expect(Object.keys(config.env).sort()).toEqual(["eu", "prod", "staging", "us"]);
    for (const [name, { vars }] of Object.entries(config.env)) {
      expect(vars.ENVIRONMENT, name).not.toBe("dev");
      expect(Object.keys(vars).filter(key => key === "FEDERATION_PUBLIC_REFERENCE_MODE" || key.startsWith("BASE_")), name).toEqual([]);
    }
    expect(Object.keys(config.vars).filter(key => key === "FEDERATION_PUBLIC_REFERENCE_MODE" || key.startsWith("BASE_"))).toEqual([]);
  });
});
