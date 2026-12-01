import { serve } from "@hono/node-server";
import { createRuntime } from "./runtime.js";

const port = Number(process.env.PORT ?? 8787);
const { app, repository } = createRuntime();
// Verify the database, schema, and provisioned tenant before accepting traffic.
if (repository.kind === "postgres") {
  await repository.transaction(process.env.GEFI_ORGANIZATION_ID!, async () => {});
}
const server = serve({ fetch: app.fetch, port });
console.log(`gefi-api listening on port ${port}; persistence=${repository.kind}`);
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => server.close(() => { void repository.close(); }));
}
