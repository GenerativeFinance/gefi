import { createServer, type Server } from "node:http";
import { Hono } from "hono";
import type { Repository } from "@gefi/db";
import type { AppEnv } from "../index.js";
import { registerTransportDispatchRoutes, type TransportDispatchRouteOptions } from "../transport-dispatch-routes.js";

/** Test-only: the transport dispatch route alone, served over real local HTTP for a separate process. */
export function transportDispatchApp(repository: Repository, tenant: string, options: TransportDispatchRouteOptions) {
  const app = new Hono<AppEnv>();
  registerTransportDispatchRoutes(app, repository, tenant, options);
  return app;
}

export async function serveTransportDispatch(app: Hono<AppEnv>): Promise<{ url: string; server: Server }> {
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) if (typeof value === "string") headers.set(name, value);
    const response = await app.fetch(new Request(`http://127.0.0.1${req.url}`, {
      method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined,
    }));
    res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("transport_fixture_listen_failed");
  return { url: `http://127.0.0.1:${address.port}`, server };
}
