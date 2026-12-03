import { createMemoryStore, memoryRepository, postgresRepository } from "@gefi/db";
import { createApp } from "./index.js";
import { createReadiness } from "./readiness.js";
import { readRuntimeConfig, requireSupportedRuntime } from "./runtime-config.js";

export function createRuntime(env: NodeJS.ProcessEnv = process.env) {
  const config = readRuntimeConfig(env);
  requireSupportedRuntime(config);
  const tenantId = env.GEFI_ORGANIZATION_ID?.toLowerCase() ?? null;
  if (tenantId !== null && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(tenantId)) {
    throw new Error("GEFI_ORGANIZATION_ID must be a provisioned organization UUID");
  }
  if (tenantId !== null && !config.databaseUrl) {
    throw new Error("DATABASE_URL is required for a configured GEFI_ORGANIZATION_ID");
  }
  // In the existing container demo DATABASE_URL is a readiness probe.
  const repository = tenantId && config.databaseUrl
    ? postgresRepository(config.databaseUrl)
    : memoryRepository(createMemoryStore());
  const readiness = createReadiness(config, repository.kind);
  return { config, repository, tenantId, readiness, app: createApp(repository, tenantId, readiness.check) };
}
