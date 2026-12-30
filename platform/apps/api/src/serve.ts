import { serve } from "@hono/node-server";
import { assertPostgresMigrations, refusalLine } from "@gefi/db";
import { createNodeIdentity, IdentityVerifierNotConfigured } from "./node-identity.js";
import { cashOptionsFromEnvironment } from "./project-admission.js";
import { admissionBundleOptionsFromEnvironment } from "./admission-bundle-runtime.js";
import { valuationOptionsFromEnvironment } from "./valuation-producer.js";
import { backtestProducerFromEnvironment } from "./backtest-producer.js";
import { calculationOptionsFromEnvironment } from "./calculation-jobs.js";
import { recoveryReportFromEnvironment } from "./recovery-checkpoint.js";
import { createRuntime } from "./runtime.js";
import { bindHostname } from "./runtime-config.js";

const identity = createNodeIdentity(process.env);
const cash = await cashOptionsFromEnvironment(process.env);
const bundles = await admissionBundleOptionsFromEnvironment(process.env);
const valuations = await valuationOptionsFromEnvironment(process.env);
const backtests = await backtestProducerFromEnvironment(process.env);
const recovery = recoveryReportFromEnvironment(process.env);
const calculations = calculationOptionsFromEnvironment(process.env);
if (calculations) calculations.recovery = recovery;
const { app, config, readiness, repository, tenantId, calculationJobs, closeBacktests } = createRuntime(
  process.env, identity, undefined, undefined, undefined, undefined, undefined, cash, undefined, bundles, valuations, undefined, calculations, backtests,
);
const closeResources = () => Promise.allSettled([readiness.close(), repository.close(), calculationJobs?.close(), closeBacktests()]);

try {
  await identity?.checkAvailability?.();
} catch (error) {
  await closeResources();
  if (error instanceof IdentityVerifierNotConfigured) {
    throw new Error("The private identity verifier is missing its OAuth app or audience configuration");
  }
  throw new Error("The private identity verifier relay is unavailable or returned an invalid startup response");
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
// Demo durable state stays on loopback; staging binds only its configured private address (#1271).
const hostname = bindHostname(config, repository.kind);
const server = serve({ fetch: app.fetch, hostname, port: config.port }, () => {
  console.log(`gefi-api listening on port ${config.port}; mode=${config.mode} storage=${repository.kind}`);
});
// Says once a minute how many units of work were refused, and why. It names no organisation.
let seen = repository.queueCounts?.();
if (seen) setInterval(() => {
  const now = repository.queueCounts!(), line = refusalLine(seen!, now);
  seen = now;
  if (line) console.warn(line);
}, 60_000).unref();
let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  server.close(() => { void closeResources(); });
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
