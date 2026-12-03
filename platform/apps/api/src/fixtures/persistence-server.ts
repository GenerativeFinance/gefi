// Explicit isolated-test bootstrap, never the production entry point.
import { serve } from "@hono/node-server";
import { postgresRepository } from "@gefi/db";
import { createApp } from "../index";
if (process.env.NODE_ENV !== "test" || process.env.GEFI_PERSISTENCE_FIXTURE !== "1") throw new Error("test_fixture_only");
const repository = postgresRepository(process.env.DATABASE_URL!);
const app = createApp(repository, process.env.GEFI_ORGANIZATION_ID!, { mode: "demo" });
const server = serve({ fetch: app.fetch, hostname:"127.0.0.1", port:Number(process.env.PORT) });
process.once("SIGTERM", () => server.close(() => { void repository.close(); }));
