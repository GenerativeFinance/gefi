import { createMemoryStore } from "@gefi/db";
import { describe, expect, it } from "vitest";
import { serve } from "@hono/node-server";
import type { AddressInfo } from "node:net";
import { createApp } from "./index.js";

describe("Node HTTP adapter", () => {
  it("serves the application's JSON and CORS responses with the v2 adapter", async () => {
    const app = createApp(createMemoryStore());
    const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });

    try {
      if (!server.listening) {
        await new Promise<void>((resolve, reject) => {
          server.once("listening", resolve);
          server.once("error", reject);
        });
      }
      const { port } = server.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${port}/health`, {
        headers: { origin: "http://localhost:3000" },
      });

      expect(response.status).toBe(200);
      expect(response.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
      expect(await response.json()).toMatchObject({ ok: true, service: "gefi-api" });

      const rejected = await fetch(`http://127.0.0.1:${port}/v1/models/invalid/calculations`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assumptions: [] }),
      });
      expect(rejected.status).toBe(400);
      expect(await rejected.json()).toMatchObject({ error: "validation_failed" });
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });
});
