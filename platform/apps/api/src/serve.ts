import { serve } from "@hono/node-server";
import { createApp } from "./index.js";
import { readRuntimeConfig, requireSupportedRuntime } from "./runtime-config.js";
import { createReadiness } from "./readiness.js";

const config = readRuntimeConfig(process.env);
requireSupportedRuntime(config);
const readiness = createReadiness(config);
const app = createApp(undefined, readiness.check);
const server = serve({ fetch: app.fetch, hostname: "0.0.0.0", port: config.port }, () => {
  console.log(`gefi-api listening on port ${config.port}; mode=demo storage=memory proofVerification=simulation`);
});
async function shutdown() {
  server.close();
  await readiness.close();
}
process.once("SIGTERM", () => { void shutdown(); });
process.once("SIGINT", () => { void shutdown(); });
