import { describe, expect, it } from "vitest";
import { readRuntimeConfig, requireSupportedRuntime } from "./runtime-config.js";

const production = {
  GEFI_MODE: "production", NODE_ENV: "production",
  DATABASE_URL: "postgres://gefi:secret@postgres:5432/gefi",
  QUANT_ENGINE_URL: "http://quant:8090", ZK_VERIFIER_URL: "http://verifier:8092",
};

describe("runtime configuration", () => {
  it("has no implicit demo mode, and validates every production setting", () => {
    expect(() => readRuntimeConfig({})).toThrow("GEFI_MODE");
    expect(() => readRuntimeConfig({ GEFI_MODE: "typo" })).toThrow("GEFI_MODE");
    for (const key of ["DATABASE_URL", "QUANT_ENGINE_URL", "ZK_VERIFIER_URL"]) {
      const env: NodeJS.ProcessEnv = { ...production };
      delete env[key];
      expect(() => readRuntimeConfig(env)).toThrow(key);
    }
    expect(() => readRuntimeConfig({ ...production, NODE_ENV: "development" })).toThrow("NODE_ENV");
  });

  it("rejects invalid ports, database URLs and service destinations without logging secrets", () => {
    for (const PORT of ["0", "-1", "65536", "NaN", "1e3", "80.5", ""]) {
      expect(() => readRuntimeConfig({ ...production, PORT })).toThrow("PORT");
    }
    for (const DATABASE_URL of ["memory://demo", "bad", "https://db/gefi", "postgres://db/"]) {
      expect(() => readRuntimeConfig({ ...production, DATABASE_URL })).toThrow("DATABASE_URL");
    }
    for (const url of ["http://localhost:8092", "http://127.0.0.1:8092", "http://[::1]:8092", "http://0.0.0.0:8092", "file:///tmp/proof", "http://user:secret@verifier", "http://verifier/path", "http://verifier/?token=secret"]) {
      expect(() => readRuntimeConfig({ ...production, ZK_VERIFIER_URL: url })).toThrow("ZK_VERIFIER_URL");
    }
  });

  it("requires explicit demo opt-in and exposes demo-local defaults", () => {
    const demo = readRuntimeConfig({ GEFI_MODE: "demo" });
    expect(demo).toEqual({ mode: "demo", port: 8787, databaseUrl: undefined, quantUrl: "http://127.0.0.1:8090", verifierUrl: "http://127.0.0.1:8092" });
    expect(() => requireSupportedRuntime(demo)).not.toThrow();
  });

  it("cannot turn configured URLs into production memory storage or proof success", () => {
    const config = readRuntimeConfig(production);
    expect(config.verifierUrl).toBe("http://verifier:8092");
    expect(() => requireSupportedRuntime(config)).toThrow("Production startup is unavailable");
    expect(() => requireSupportedRuntime(config)).toThrow("P0-tenant-isolation");
  });
});
