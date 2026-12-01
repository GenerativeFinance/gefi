import { createMemoryStore, memoryRepository, postgresRepository } from "@gefi/db";
import { createApp } from "./index.js";

/** DATABASE_URL always wins; never silently downgrade a configured database. */
export function createRuntime(env: NodeJS.ProcessEnv = process.env) {
  if (env.DATABASE_URL) {
    const tenantId = env.GEFI_ORGANIZATION_ID;
    if (!tenantId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId)) {
      throw new Error("GEFI_ORGANIZATION_ID must identify a provisioned tenant; authenticated multi-tenant resolution is tracked in #58");
    }
    const repository = postgresRepository(env.DATABASE_URL);
    return { repository, app: createApp(repository, tenantId) };
  }
  if (env.GEFI_DEMO_MODE !== "true" || env.NODE_ENV === "production") {
    throw new Error("DATABASE_URL required; memory persistence requires GEFI_DEMO_MODE=true outside production");
  }
  const repository = memoryRepository(createMemoryStore());
  return { repository, app: createApp(repository) };
}
