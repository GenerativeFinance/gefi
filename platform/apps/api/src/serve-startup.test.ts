import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  assertMigrations: vi.fn(), transaction: vi.fn(), closeRepository: vi.fn(),
  closeReadiness: vi.fn(), closeBacktests: vi.fn(), serve: vi.fn(), identity: vi.fn(), kind: "postgres",
}));
vi.mock("@gefi/db", () => ({ assertPostgresMigrations: fixture.assertMigrations }));
vi.mock("./node-identity.js", () => ({ createNodeIdentity: () => ({ checkAvailability: fixture.identity }) }));
vi.mock("./runtime.js", () => ({ createRuntime: () => ({
  app: { fetch: vi.fn() }, config: { mode: "demo", port: 8787, databaseUrl: "postgres://fixture.invalid/isolated_test" },
  tenantId: "00000000-0000-4000-8000-000000000001",
  repository: { kind: fixture.kind, transaction: fixture.transaction, close: fixture.closeRepository },
  readiness: { close: fixture.closeReadiness }, closeBacktests: fixture.closeBacktests,
}) }));
vi.mock("@hono/node-server", () => ({ serve: fixture.serve }));

describe("durable Node startup prerequisites", () => {
  let signals: { sigterm: NodeJS.SignalsListener[]; sigint: NodeJS.SignalsListener[] };
  beforeEach(() => {
    vi.resetModules(); vi.clearAllMocks();
    fixture.kind = "postgres";
    fixture.assertMigrations.mockResolvedValue(undefined);
    fixture.transaction.mockResolvedValue(undefined);
    fixture.identity.mockResolvedValue(undefined);
    fixture.serve.mockReturnValue({ close: vi.fn() });
    signals = { sigterm: process.listeners("SIGTERM"), sigint: process.listeners("SIGINT") };
  });
  afterEach(() => {
    for (const fn of process.listeners("SIGTERM")) if (!signals.sigterm.includes(fn)) process.removeListener("SIGTERM", fn);
    for (const fn of process.listeners("SIGINT")) if (!signals.sigint.includes(fn)) process.removeListener("SIGINT", fn);
  });
  it("checks migration identity before tenant loading or listening", async () => {
    await import("./serve.js");
    expect(fixture.assertMigrations).toHaveBeenCalledWith("postgres://fixture.invalid/isolated_test");
    expect(fixture.assertMigrations.mock.invocationCallOrder[0]).toBeLessThan(fixture.transaction.mock.invocationCallOrder[0]);
    expect(fixture.transaction.mock.invocationCallOrder[0]).toBeLessThan(fixture.serve.mock.invocationCallOrder[0]);
  });
  it("does not listen or load a tenant when migration verification fails", async () => {
    fixture.assertMigrations.mockRejectedValueOnce(new Error("database_migration_history_mismatch"));
    await expect(import("./serve.js")).rejects.toThrow("the migrated schema");
    expect(fixture.transaction).not.toHaveBeenCalled();
    expect(fixture.serve).not.toHaveBeenCalled();
    expect(fixture.closeRepository).toHaveBeenCalledOnce();
    expect(fixture.closeReadiness).toHaveBeenCalledOnce();
    expect(fixture.closeBacktests).toHaveBeenCalledOnce();
  });
  it("still rejects a valid migration history with an unavailable tenant", async () => {
    fixture.transaction.mockRejectedValueOnce(new Error("tenant_not_provisioned"));
    await expect(import("./serve.js")).rejects.toThrow("the migrated schema");
    expect(fixture.assertMigrations).toHaveBeenCalledOnce();
    expect(fixture.serve).not.toHaveBeenCalled();
  });
  it("keeps explicit memory demos independent of PostgreSQL migration files", async () => {
    fixture.kind = "memory";
    await import("./serve.js");
    expect(fixture.assertMigrations).not.toHaveBeenCalled();
    expect(fixture.transaction).not.toHaveBeenCalled();
    expect(fixture.serve).toHaveBeenCalledOnce();
  });
});
