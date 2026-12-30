import type { AdmissionBundleOptions } from "./admission-bundle-adoption.js";
import type { CashRunOptions } from "./cash-runs.js";
import type { ValuationProducers } from "./valuation-producer.js";
import { createCalculationJobs, registerCalculationRoutes, type CalculationOptions } from "./calculation-jobs.js";
import { registerJobWorkerRoutes, type JobWorkerOptions } from "./job-worker-routes.js";
import { registerTransportDispatchRoutes, type TransportDispatchRouteOptions } from "./transport-dispatch-routes.js";
import type { BacktestProducer } from "./backtest-producer.js";
import { createMemoryStore, memoryRepository, postgresRepository, postgresTenantClient } from "@gefi/db";
import type { BillingOptions } from "./billing.js";
import type { GovernanceAdapter } from "./governance.js";
import { governanceOptionsFromEnvironment } from "./governance-authority.js";
import { createDurableGovernanceAdapter, type GovernanceEvidenceServices } from "./governance-evidence.js";
import type { AcceptanceOptions } from "./acceptance.js";
import type { ApiSecurity } from "./authorization.js";
import { createGenuineVerifier, registerVerifierAdmissionBroker, type NumericVerifierOptions } from "./genuine-verifier.js";
import { createApp } from "./index.js";
import { releaseExecutorFromEnvironment } from "./node-release-executor.js";
import { createReadiness } from "./readiness.js";
import { createRequestQuota } from "./request-quota.js";
import { readRuntimeConfig, requireSupportedRuntime } from "./runtime-config.js";
import type { SpendingOptions } from "./spend-routes.js";
import { groundedOptionsFromEnvironment } from "./generative/runtime.js";

/** The agent interface stays off until an operator sets GEFI_AGENT_INTERFACE to exactly `enabled`. */
function agentsEnabled(env: NodeJS.ProcessEnv) {
  if (![undefined, "", "disabled", "enabled"].includes(env.GEFI_AGENT_INTERFACE)) throw new Error("GEFI_AGENT_INTERFACE must be enabled or disabled");
  return env.GEFI_AGENT_INTERFACE === "enabled";
}

const workerTokens = (jobs: JobWorkerOptions) => jobs.credentials.flatMap(worker => [worker.token, ...(worker.supervisor ? [worker.supervisor.token] : [])]);

export function createRuntime(
  env: NodeJS.ProcessEnv = process.env,
  security?: ApiSecurity,
  acceptance?: AcceptanceOptions,
  governance?: GovernanceAdapter | GovernanceEvidenceServices,
  billing?: BillingOptions,
  numericVerifier?: NumericVerifierOptions,
  jobs?: JobWorkerOptions,
  cash?: CashRunOptions,
  transport?: TransportDispatchRouteOptions,
  bundles?: AdmissionBundleOptions,
  valuations?: ValuationProducers,
  spending?: SpendingOptions,
  calculations?: CalculationOptions,
  backtestProducer?: BacktestProducer,
) {
  const config = readRuntimeConfig(env);
  requireSupportedRuntime(config);
  if (security?.mode === "authenticated") security = { ...security, agents: security.agents ?? agentsEnabled(env) };
  const tenantId = env.GEFI_ORGANIZATION_ID?.toLowerCase() ?? null;
  if (tenantId !== null && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(tenantId)) {
    throw new Error("GEFI_ORGANIZATION_ID must be a provisioned organization UUID");
  }
  if (tenantId !== null && !config.databaseUrl) {
    throw new Error("DATABASE_URL is required for a configured GEFI_ORGANIZATION_ID");
  }
  if (tenantId !== null && security?.mode !== "authenticated") {
    throw new Error("A trusted private identity-verifier adapter is required for durable API startup (#61/#58)");
  }
  if (tenantId === null && security?.mode === "authenticated") {
    throw new Error("GEFI_ORGANIZATION_ID and DATABASE_URL are required with a private identity verifier");
  }
  if (numericVerifier && !tenantId) {
    throw new Error("Numeric verification requires authenticated PostgreSQL and a trusted model context resolver");
  }
  // Staging never falls back to memory storage or to an unauthenticated runtime (#1271).
  if (config.mode === "staging" && (!tenantId || !config.databaseUrl || security?.mode !== "authenticated")) {
    throw new Error("staging_requires_authenticated_postgres: staging never constructs a memory repository");
  }
  // In the existing container demo DATABASE_URL is a readiness probe.
  const repository = tenantId && config.databaseUrl
    ? postgresRepository(config.databaseUrl)
    : memoryRepository(createMemoryStore());
  const readiness = createReadiness(config, repository.kind, security?.mode === "authenticated" ? security.checkAvailability : undefined);
  if (cash && repository.kind !== "postgres") throw new Error("Exact cash requires authenticated PostgreSQL");
  if (valuations && repository.kind !== "postgres") throw new Error("Catalogue valuations require authenticated PostgreSQL");
  if (backtestProducer && repository.kind !== "postgres") throw new Error("Project backtests require authenticated PostgreSQL");
  const backtests = backtestProducer && { client: postgresTenantClient(config.databaseUrl!), producer: backtestProducer };
  const configuredGovernance = governance ?? governanceOptionsFromEnvironment(env);
  if (env.GEFI_GOVERNANCE_POLICIES !== undefined && repository.kind !== "postgres") {
    throw new Error("Configured governance requires authenticated PostgreSQL");
  }
  let governanceAdapter = configuredGovernance && "currentPolicy" in configuredGovernance
    ? createDurableGovernanceAdapter(configuredGovernance)
    : configuredGovernance;
  const releaseExecutor = releaseExecutorFromEnvironment(env);
  if (releaseExecutor) {
    if (repository.kind !== "postgres" || !governanceAdapter || governanceAdapter.deploy) {
      throw new Error("A private release executor requires authenticated PostgreSQL, governance policy and a single deployment adapter");
    }
    governanceAdapter = { ...governanceAdapter, deploy: releaseExecutor };
  }
  let calculationJobs: ReturnType<typeof createCalculationJobs> | undefined;
  const grounded = groundedOptionsFromEnvironment(env, repository);
  const limited = security?.mode === "authenticated" ? { ...security, quota: security.quota ?? createRequestQuota() } : security;
  const app = createApp(repository, tenantId, limited, acceptance, governanceAdapter, billing, readiness.check, cash, bundles, grounded, valuations, config.mode, spending, backtests);
  if (calculations) {
    if (!tenantId || !config.databaseUrl) throw new Error("Calculation jobs require authenticated PostgreSQL");
    if (jobs) throw new Error("job_workers_configured_twice");
    calculationJobs = createCalculationJobs(calculations, config.databaseUrl, tenantId);
    registerCalculationRoutes(app, repository, calculationJobs.services);
    jobs = calculationJobs.worker;
  }
  if (jobs) {
    if (!tenantId) throw new Error("Job workers require authenticated PostgreSQL");
    if (numericVerifier && workerTokens(jobs).some(token => token === numericVerifier.serviceToken ||
      token === numericVerifier.admissionToken)) throw new Error("job_worker_verifier_credentials_must_be_distinct");
    registerJobWorkerRoutes(app, repository, tenantId, jobs);
  }
  if (transport) {
    if (!tenantId) throw new Error("Transport dispatch requires authenticated PostgreSQL");
    const reserved = new Set([...(jobs ? workerTokens(jobs) : []),
      ...(numericVerifier ? [numericVerifier.serviceToken, numericVerifier.admissionToken] : [])]);
    if (transport.credentials.some(entry => reserved.has(entry.token))) throw new Error("transport_dispatch_credentials_must_be_distinct");
    registerTransportDispatchRoutes(app, repository, tenantId, transport);
  }
  const verifier = numericVerifier && tenantId ? createGenuineVerifier(repository, tenantId, numericVerifier) : undefined;
  if (verifier) registerVerifierAdmissionBroker(app, verifier);
  return { config, repository, tenantId, readiness, app, verifier, calculationJobs, closeBacktests: async () => { await backtests?.client.close(); } };
}
