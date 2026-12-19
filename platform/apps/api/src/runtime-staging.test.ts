// #1271: durable staging mode, named start preconditions, staging binding, readiness, and the production refusal
// that names the open P0 rows of platform/security/release-gates.json and needs a committed "go" review record.
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMemoryStore } from "@gefi/db";
import { createApp } from "./index.js";
import { createReadiness } from "./readiness.js";
import { P0_GATE_ROWS } from "./release-gate-rows.generated.js";
import {
  bindHostname, openP0Rows, PRODUCTION_GATE_RECORD, productionGate, readRuntimeConfig, requireSupportedRuntime,
  StagingPreconditionError,
} from "./runtime-config.js";

const staging: NodeJS.ProcessEnv = {
  GEFI_MODE: "staging", DATABASE_URL: "postgres://gefi@db.internal:5432/gefi",
  GEFI_ORGANIZATION_ID: "00000000-0000-4000-8000-000000000001",
  GEFI_IDENTITY_SOCKET: "/run/gefi/identity.sock", GEFI_IDENTITY_AUDIENCE: "gefi-api:user:staging",
  GEFI_IDENTITY_ENVIRONMENT: "staging", GEFI_BIND_HOST: "10.0.0.5",
  QUANT_ENGINE_URL: "http://quant.internal:8090", ZK_VERIFIER_URL: "http://verifier.internal:8092",
};
const without = (key: string, value?: string) => {
  const env = { ...staging };
  if (value === undefined) delete env[key]; else env[key] = value;
  return env;
};
const refusal = (env: NodeJS.ProcessEnv) => {
  try { readRuntimeConfig(env); } catch (error) { return error as StagingPreconditionError; }
  throw new Error("staging started");
};

describe("staging start preconditions", () => {
  it("starts with every precondition and records the bind address", () => {
    expect(readRuntimeConfig(staging)).toMatchObject({ mode: "staging", bindHost: "10.0.0.5", databaseUrl: staging.DATABASE_URL });
  });
  it.each([
    ["DATABASE_URL", undefined, "staging_database_required"],
    ["GEFI_ORGANIZATION_ID", undefined, "staging_organization_required"],
    ["GEFI_ORGANIZATION_ID", "not-a-uuid", "staging_organization_required"],
    ["GEFI_IDENTITY_SOCKET", undefined, "staging_identity_verifier_required"],
    ["GEFI_IDENTITY_AUDIENCE", " ", "staging_identity_verifier_required"],
    ["GEFI_IDENTITY_ENVIRONMENT", undefined, "staging_accepted_issuers_required"],
    ["GEFI_BIND_HOST", undefined, "staging_bind_host_required"],
    ["GEFI_BIND_HOST", "0.0.0.0", "staging_bind_host_required"],
    ["GEFI_BIND_HOST", "::", "staging_bind_host_required"],
    ["QUANT_ENGINE_URL", undefined, "staging_services_required"],
    ["ZK_VERIFIER_URL", undefined, "staging_services_required"],
  ])("refuses a missing or invalid %s (%s) as %s", (key, value, precondition) => {
    const error = refusal(without(key, value));
    expect(error).toBeInstanceOf(StagingPreconditionError);
    expect(error.precondition).toBe(precondition);
    expect(error.message.startsWith(precondition)).toBe(true);
  });
  it("binds only the configured staging address; demo binding is unchanged", () => {
    expect(bindHostname(readRuntimeConfig(staging), "postgres")).toBe("10.0.0.5");
    expect(() => bindHostname({ ...readRuntimeConfig(staging), bindHost: undefined }, "postgres")).toThrow("staging_bind_host_required");
    expect(() => bindHostname({ ...readRuntimeConfig(staging), bindHost: "0.0.0.0" }, "postgres")).toThrow("staging_bind_host_required");
    const demo = readRuntimeConfig({ GEFI_MODE: "demo" });
    expect(bindHostname(demo, "memory")).toBe("0.0.0.0");
    expect(bindHostname(demo, "postgres")).toBe("127.0.0.1");
  });
  it("never runs demo or simulated proof success under GEFI_MODE=staging", () => {
    const previous = process.env.GEFI_MODE;
    process.env.GEFI_MODE = "staging";
    try {
      expect(() => createApp(createMemoryStore(), null, { mode: "demo" })).toThrow("demo_mode_forbidden_in_staging");
      expect(() => createApp(createMemoryStore(), null)).toThrow("demo_mode_forbidden_in_staging");
    } finally {
      if (previous === undefined) delete process.env.GEFI_MODE; else process.env.GEFI_MODE = previous;
    }
  });
});

describe("staging never constructs a memory repository", () => {
  it("refuses a staging runtime without an authenticated verifier adapter", async () => {
    const { createRuntime } = await import("./runtime.js");
    expect(() => createRuntime(staging)).toThrow(/identity-verifier|staging_requires_authenticated_postgres/);
  });
  it("a staging runtime with the verifier adapter uses PostgreSQL storage", async () => {
    const { createRuntime } = await import("./runtime.js");
    const runtime = createRuntime(staging, { mode: "authenticated", audience: "gefi-api:user:staging", verifyIdentity: async () => ({}) });
    try { expect(runtime.repository.kind).toBe("postgres"); }
    finally { await runtime.readiness.close(); await runtime.repository.close(); }
  });
});

describe("readiness reports each precondition", () => {
  let server: Server; let origin: string;
  beforeAll(async () => {
    server = createServer((request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true, service: (request.url ?? "").includes("quant") ? "gefi-quant-engine" : "gefi-zk-verifier", mode: "demo" }));
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => { server.close(); });
  const config = (databaseUrl?: string) => ({ mode: "staging" as const, port: 8787, databaseUrl, quantUrl: origin, verifierUrl: origin, bindHost: "127.0.0.1" });

  it("in staging, a missing identity binding is not ready and is named", async () => {
    const readiness = createReadiness(config("postgres://gefi@127.0.0.1:1/unreachable"), "postgres");
    try {
      const report = await readiness.check();
      expect(report).toMatchObject({ ok: false, mode: "staging", proofVerification: "unavailable", productionReady: false });
      expect(report.dependencies.identity).toBe("not_configured");
    } finally { await readiness.close(); }
  });
  it("in staging, an unreachable identity relay or database is not ready", async () => {
    const readiness = createReadiness(config("postgres://gefi@127.0.0.1:1/unreachable"), "postgres", async () => { throw new Error("relay stopped"); });
    try {
      const report = await readiness.check();
      expect(report.ok).toBe(false);
      expect(report.dependencies).toMatchObject({ postgres: "unavailable", identity: "unavailable" });
    } finally { await readiness.close(); }
  });
  it("in staging, a missing database binding is reported as not_configured, never as a demo state", async () => {
    const readiness = createReadiness(config(undefined), "memory", async () => {});
    try {
      const report = await readiness.check();
      expect(report.ok).toBe(false);
      expect(report.dependencies.postgres).toBe("not_configured");
    } finally { await readiness.close(); }
  });
});

describe("production refusal and the gate review record", () => {
  const production = { mode: "production" as const, port: 8787, databaseUrl: "postgres://db/gefi", quantUrl: "http://q", verifierUrl: "http://v" };
  it("still refuses on main, lists the open P0 rows by id and no longer cites #59 or #75", () => {
    expect(PRODUCTION_GATE_RECORD).toBeNull();
    let message = "";
    try { requireSupportedRuntime(production); } catch (error) { message = (error as Error).message; }
    expect(message).toMatch(/^Production startup is unavailable: no security gate review record is referenced/);
    for (const id of openP0Rows()) expect(message).toContain(id);
    expect(message).not.toMatch(/#59|#75/);
  });
  it("the committed P0 row list matches platform/security/release-gates.json (drift test)", () => {
    const register = JSON.parse(readFileSync(new URL("../../../security/release-gates.json", import.meta.url), "utf8")) as {
      rows: { id: string; priority: string; result: string }[];
    };
    const expected = register.rows.filter(row => row.priority === "P0").map(({ id, result }) => ({ id, result }));
    expect(P0_GATE_ROWS).toEqual(expected);
    expect(P0_GATE_ROWS.length).toBe(11);
  });
  it("permits production only for an existing record whose decision is go", () => {
    const records: Record<string, string> = {
      "2027-01-15-go.md": "decision: go\nreviewers: (named by #1287)\n",
      "2027-01-10-no-go.md": "decision: no-go\n",
      "loose.md": "Decision: go is pending\n",
    };
    const read = (name: string) => records[name];
    expect(productionGate(null, read)).toMatchObject({ allowed: false, reason: expect.stringContaining("no security gate review") });
    expect(productionGate("2027-02-01-missing.md", read)).toMatchObject({ allowed: false, reason: expect.stringContaining("does not exist") });
    expect(productionGate("2027-01-10-no-go.md", read)).toMatchObject({ allowed: false });
    expect(productionGate("loose.md", read)).toMatchObject({ allowed: false });
    expect(productionGate("../../README.md", read)).toMatchObject({ allowed: false });
    expect(productionGate("README.md", read)).toMatchObject({ allowed: false });
    expect(productionGate("2027-01-15-go.md", read)).toEqual({ allowed: true, record: "2027-01-15-go.md" });
    expect(() => requireSupportedRuntime(production, productionGate("2027-01-10-no-go.md", read))).toThrow("Production startup is unavailable");
    expect(() => requireSupportedRuntime(production, productionGate("2027-01-15-go.md", read))).not.toThrow();
  });
  it("the committed gate-reviews directory holds no decision record", () => {
    expect(productionGate().allowed).toBe(false);
  });
});
