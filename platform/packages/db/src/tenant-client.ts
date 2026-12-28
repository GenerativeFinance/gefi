import postgres from "postgres";
import { connectionLimits } from "./connection-limits";

export type TenantSql = postgres.TransactionSql;
/** For a tenant store that needs its own statements instead of the repository's whole-tenant snapshot. */
export interface TenantClient {
  transaction<T>(tenantId: string, work: (sql: TenantSql) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** The repository's tenant lock and transaction-local tenant setting (repository.ts), and nothing else. */
export function postgresTenantClient(connectionString: string): TenantClient {
  const client = postgres(connectionString, { max: 4, connection: connectionLimits(), transform: { column: postgres.camel.column } });
  return {
    async transaction<T>(tenantId: string, work: (sql: TenantSql) => Promise<T>) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId)) throw new Error("tenant_required");
      return await client.begin("isolation level read committed", async sql => {
        await sql`select pg_advisory_xact_lock(hashtextextended(${tenantId}::uuid::text, 59))`;
        await sql`select set_config('gefi.organization_id', ${tenantId}, true)`;
        return work(sql);
      }) as T;
    },
    async close() { await client.end(); },
  };
}
