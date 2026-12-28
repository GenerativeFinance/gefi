import { serve } from "@hono/node-server";
import { Hono, type HonoRequest } from "hono";
import { bodyLimit } from "hono/body-limit";
import { once } from "node:events";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAX_REQUEST_BYTES, receiveBody } from "./request-body.js";

describe("receiving a request body on a real server", () => {
  let server: Server, url: string, aborted: Promise<void>, entered: Promise<void>, enter: () => void;
  beforeAll(async () => {
    const app = new Hono();
    let abort!: () => void;
    aborted = new Promise(resolve => { abort = resolve; });
    entered = new Promise(resolve => { enter = resolve; });
    app.use("*", async (c, next) => { if (!await receiveBody(c.req)) return c.json({ error: "request_too_large" }, 413); await next(); });
    app.post("/echo", async c => c.json({ bytes: (await c.req.arrayBuffer()).byteLength, type: c.req.header("content-type") }));
    app.post("/limited", bodyLimit({ maxSize: 10, onError: c => c.json({ error: "route_limit" }, 413) }), async c => c.json(await c.req.json()));
    app.post("/wait", async c => { c.req.raw.signal.addEventListener("abort", () => abort()); enter(); await aborted; return c.body(null, 204); });
    app.get("/read", c => c.text("ok"));
    server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }) as Server;
    if (!server.listening) await once(server, "listening");
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const post = (path: string, body: BodyInit | null) => fetch(url + path, { method: "POST", headers: { "content-type": "application/test" }, body, duplex: "half" } as RequestInit);
  const stream = (chunks: number, size: number) => new ReadableStream<Uint8Array>({ start(controller) { for (let n = 0; n < chunks; n++) controller.enqueue(new Uint8Array(size)); controller.close(); } });

  it("hands the handler the same bytes and headers, with and without a declared length, and an empty body", async () => {
    for (const [body, bytes] of [[new Uint8Array(MAX_REQUEST_BYTES), MAX_REQUEST_BYTES], [stream(16, 65_536), MAX_REQUEST_BYTES], ["", 0], [null, 0]] as const) {
      expect(await (await post("/echo", body)).json()).toEqual({ bytes, type: "application/test" });
    }
    expect(await (await fetch(`${url}/read`)).text()).toBe("ok");
  });
  it("refuses one byte more than the limit, declared or not", async () => {
    expect((await post("/echo", new Uint8Array(MAX_REQUEST_BYTES + 1))).status).toBe(413);
    // The server may close the connection while the sender is still sending, which fetch reports as a network error.
    expect(await post("/echo", stream(17, 65_536)).then(response => response.status, () => "closed")).toSatisfy(value => value === 413 || value === "closed");
  });
  it("refuses a declared length without waiting for the body", async () => {
    for (const declared of [String(MAX_REQUEST_BYTES + 1), "not-a-number"]) {
      const raw = new Request("http://api.test/", { method: "POST", headers: { "content-length": declared }, body: new ReadableStream(), duplex: "half" } as RequestInit);
      expect(await receiveBody({ raw } as HonoRequest)).toBe(false);
    }
  }, 1_000);
  it("leaves a route's own lower limit in force for both kinds of body", async () => {
    expect(await (await post("/limited", '{"a":1}')).json()).toEqual({ a: 1 });
    for (const body of ["x".repeat(11), stream(1, 11)]) expect(await (await post("/limited", body)).json()).toEqual({ error: "route_limit" });
  });
  it("still tells the handler when the caller goes away", async () => {
    const caller = request(`${url}/wait`, { method: "POST" });
    caller.on("error", () => undefined);
    caller.end("{}");
    await entered;
    caller.destroy();
    await aborted;
  }, 5_000);
});
