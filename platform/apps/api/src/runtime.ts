import type { CashRunOptions } from "./cash-runs.js";
import { registerJobWorkerRoutes, type JobWorkerOptions } from "./job-worker-routes.js";
import { createMemoryStore, memoryRepository, postgresRepository } from "@gefi/db";
import type { BillingOptions } from "./billing.js";
import { governanceOptionsFromEnvironment } from "./governance-authority.js";
import type { GovernanceAdapter } from "./governance.js";
import { createDurableGovernanceAdapter, type GovernanceEvidenceServices } from "./governance-evidence.js";
import type { AcceptanceOptions } from "./acceptance.js";
import type { ApiSecurity } from "./authorization.js";
import { createGenuineVerifier, registerVerifierAdmissionBroker, type NumericVerifierOptions } from "./genuine-verifier.js";
import { createApp } from "./index.js";
import { createReadiness } from "./readiness.js";
import { readRuntimeConfig, requireSupportedRuntime } from "./runtime-config.js";

export function createRuntime(
  env: NodeJS.ProcessEnv = process.env,
  security?: ApiSecurity,
  acceptance?: AcceptanceOptions,
  governance?: GovernanceAdapter | GovernanceEvidenceServices,
  billing?: BillingOptions,
  numericVerifier?: NumericVerifierOptions,
  cash?: CashRunOptions,
  jobs?: JobWorkerOptions,
) {
  const config = readRuntimeConfig(env);
  requireSupportedRuntime(config);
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
  // In the existing container demo DATABASE_URL is a readiness probe.
  const repository = tenantId && config.databaseUrl
    ? postgresRepository(config.databaseUrl)
    : memoryRepository(createMemoryStore());
  const readiness = createReadiness(config, repository.kind, security?.mode === "authenticated" ? security.checkAvailability : undefined);
  if (cash && repository.kind !== "postgres") throw new Error("Exact cash requires authenticated PostgreSQL");
  const configuredGovernance = governance ?? governanceOptionsFromEnvironment(env);
  if (configuredGovernance && !tenantId && env.GEFI_GOVERNANCE_POLICIES !== undefined) {
    throw new Error("Configured governance requires authenticated PostgreSQL");
  }
  const governanceAdapter = configuredGovernance && "currentPolicy" in configuredGovernance
    ? createDurableGovernanceAdapter(configuredGovernance)
    : configuredGovernance;
  const app = createApp(repository, tenantId, security, acceptance, governanceAdapter, billing, readiness.check, cash);
  if (jobs) {
    if (!tenantId) throw new Error("Job workers require authenticated PostgreSQL");
    if (numericVerifier && jobs.credentials.some(worker => worker.token === numericVerifier.serviceToken ||
      worker.token === numericVerifier.admissionToken)) throw new Error("job_worker_verifier_credentials_must_be_distinct");
    registerJobWorkerRoutes(app, repository, tenantId, jobs);
  }
  const verifier = numericVerifier && tenantId ? createGenuineVerifier(repository, tenantId, numericVerifier) : undefined;
  if (verifier) registerVerifierAdmissionBroker(app, verifier);
  return { config, repository, tenantId, readiness, app, verifier };
}
