import { createMemoryStore } from "@gefi/db";
import { afterEach, describe, expect, it } from "vitest";
import { serve } from "@hono/node-server";
import type { ServerType } from "@hono/node-server";
import { createApp } from "./index";

let server: ServerType | undefined;
afterEach(async () => {
  if (server) await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
  server = undefined;
});

describe("upgraded Hono adapter and Zod validation", () => {
  it("serves HTTP, retains CORS, and rejects invalid calculations", async () => {
    const app = createApp(createMemoryStore());
    await new Promise<void>((resolve) => { server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }, () => resolve()); });
    const address = server!.address();
    if (!address || typeof address === "string") throw new Error("Missing HTTP listener");
    const base = `http://127.0.0.1:${address.port}`;
    const health = await fetch(`${base}/health`, { headers: { origin: "http://localhost:3000" } });
    expect(health.status).toBe(200);
    expect(health.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
    expect((await health.json()).ok).toBe(true);
    const invalid = await fetch(`${base}/v1/models/00000000-0000-4000-8000-000000000001/calculations`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ scenarioId: "invalid", assumptions: [{ key: "cash", value: {}, unit: "currency" }] }),
    });
    expect(invalid.status).toBe(400);
    const body = await invalid.json();
    expect(body.error).toBe("validation_failed");
    expect(body.details.fieldErrors).toHaveProperty("scenarioId");
    expect(body.details.fieldErrors).toHaveProperty("assumptions");
  });
});
