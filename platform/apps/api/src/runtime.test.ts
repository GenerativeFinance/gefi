import { describe, expect, it } from "vitest";
import { createRuntime } from "./runtime.js";

describe("persistence selection", () => {
  it("fails closed without durable configuration, even in production demo mode", () => {
    expect(() => createRuntime({})).toThrow("DATABASE_URL required");
    expect(() => createRuntime({NODE_ENV:"production",GEFI_DEMO_MODE:"true"})).toThrow("DATABASE_URL required");
    expect(() => createRuntime({DATABASE_URL:"postgres://configured",GEFI_DEMO_MODE:"true"})).toThrow("GEFI_ORGANIZATION_ID");
  });
  it("requires a trusted identity adapter before starting a durable API", () => {
    expect(() => createRuntime({DATABASE_URL:"postgres://configured",GEFI_ORGANIZATION_ID:"00000000-0000-4000-8000-000000000010"})).toThrow("trusted private identity-verifier");
  });
  it("allows memory only through an explicit demo configuration", async () => {
    const runtime = createRuntime({GEFI_DEMO_MODE:"true"});
    expect(runtime.repository.kind).toBe("memory");
    expect((await runtime.app.request("/health")).status).toBe(200);
    await runtime.repository.close();
  });
});
