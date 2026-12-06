import { serve } from "@hono/node-server";
import { assertPostgresMigrations } from "@gefi/db";
import { createNodeIdentity } from "./node-identity.js";
import { cashOptionsFromEnvironment } from "./project-admission.js";
import { admissionBundleOptionsFromEnvironment } from "./admission-bundle-runtime.js";
import { valuationOptionsFromEnvironment } from "./valuation-producer.js";
import { createRuntime } from "./runtime.js";

const identity = createNodeIdentity(process.env);
const cash = await cashOptionsFromEnvironment(process.env);
const bundles = await admissionBundleOptionsFromEnvironment(process.env);
const valuations = await valuationOptionsFromEnvironment(process.env);
const { app, config, readiness, repository, tenantId } = createRuntime(
  process.env, identity, undefined, undefined, undefined, undefined, undefined, cash, undefined, bundles, valuations,
);
const closeResources = () => Promise.allSettled([readiness.close(), repository.close()]);

try {
  await identity?.checkAvailability?.();
} catch {
  await closeResources();
  throw new Error("The private identity verifier is required before startup");
}
if (repository.kind === "postgres") {
  try {
    await assertPostgresMigrations(config.databaseUrl!);
    await repository.transaction(tenantId, async () => {});
  } catch {
    await closeResources();
    throw new Error("PostgreSQL, the migrated schema and the configured organization are required before startup");
  }
}
// Durable state stays on loopback until the authenticated runtime is integrated.
const hostname = repository.kind === "postgres" ? "127.0.0.1" : "0.0.0.0";
const server = serve({ fetch: app.fetch, hostname, port: config.port }, () => {
  console.log(`gefi-api listening on port ${config.port}; mode=${config.mode} storage=${repository.kind}`);
});
let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  server.close(() => { void closeResources(); });
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
