import { createServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { createReadiness } from "./readiness.js";
import { createApp } from "./index.js";
import { readRuntimeConfig } from "./runtime-config.js";
import { createMemoryStore } from "@gefi/db";

const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => { while (cleanup.length) await cleanup.pop()!(); });

async function dependency(service: string) {
  const state = { ok: true, service, mode: "demo" };
  const server = createServer((_request, response) => {
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(state));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing_listener");
  let closed = false;
  const close = async () => {
    if (!closed) {
      closed = true;
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  };
  cleanup.push(close);
  return { url: `http://127.0.0.1:${address.port}`, state, close };
}

describe("dependency readiness", () => {
  it("checks real HTTP dependencies and distinguishes readiness from liveness", async () => {
    const quant = await dependency("gefi-quant-engine");
    const verifier = await dependency("gefi-zk-verifier");
    const readiness = createReadiness(readRuntimeConfig({ GEFI_MODE: "demo", QUANT_ENGINE_URL: quant.url, ZK_VERIFIER_URL: verifier.url }));
    cleanup.push(readiness.close);
    const app = createApp(createMemoryStore(), null, undefined, undefined, undefined, undefined, readiness.check);
    const ready = await app.request("/ready");
    expect(ready.status).toBe(200);
    expect(await ready.json()).toMatchObject({ mode: "demo", storage: "memory", proofVerification: "simulation", productionReady: false, dependencies: { postgres: "not_configured_demo", quant: "ready", verifier: "ready" } });
    await quant.close();
    expect((await app.request("/ready")).status).toBe(503);
    expect((await app.request("/health")).status).toBe(503);
    expect((await app.request("/live")).status).toBe(200);
  });

  it("rejects a successful HTTP response with the wrong service identity", async () => {
    const quant = await dependency("not-the-quant-service");
    const verifier = await dependency("gefi-zk-verifier");
    const readiness = createReadiness(readRuntimeConfig({ GEFI_MODE: "demo", QUANT_ENGINE_URL: quant.url, ZK_VERIFIER_URL: verifier.url }));
    cleanup.push(readiness.close);
    expect(await readiness.check()).toMatchObject({ ok: false, dependencies: { quant: "unavailable" } });
  });

  it("does not report a configured but unavailable PostgreSQL database as ready", async () => {
    const quant = await dependency("gefi-quant-engine");
    const verifier = await dependency("gefi-zk-verifier");
    const readiness = createReadiness(readRuntimeConfig({ GEFI_MODE: "demo", DATABASE_URL: "postgres://demo:demo@127.0.0.1:1/demo", QUANT_ENGINE_URL: quant.url, ZK_VERIFIER_URL: verifier.url }));
    cleanup.push(readiness.close);
    expect(await readiness.check()).toMatchObject({ ok: false, dependencies: { postgres: "unavailable" } });
  });
});
