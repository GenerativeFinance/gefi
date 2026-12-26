import postgres from "postgres";

/**
 * Bytes of run outputs in PostgreSQL (#1525, decision 1256-7), for one organisation. It implements `OutputObjects` of
 * the API's output store. The bytes are in the same database as the receipts, so one backup holds both.
 */
export function postgresOutputObjects(connectionString: string, organizationId: string) {
  const client = postgres(connectionString, { max: 4 });
  // Row-level security confines the application role to the organisation set here. The queries name it as well.
  const scoped = <T>(work: (sql: postgres.TransactionSql) => Promise<T>) => client.begin(async sql => {
    await sql`select set_config('gefi.organization_id', ${organizationId}, true)`;
    return work(sql);
  }) as Promise<T>;
  return {
    /** Stores the bytes unless the key exists. An existing object is never replaced. */
    create: (key: string, bytes: Uint8Array) => scoped(async sql => (await sql`
      insert into domain_run_output_objects(organization_id, key, bytes) values (${organizationId}, ${key}, ${Buffer.from(bytes)})
      on conflict do nothing returning key`).length === 1),
    read: (key: string) => scoped(async sql => {
      const [row] = await sql<{ bytes: Uint8Array }[]>`select bytes from domain_run_output_objects where organization_id = ${organizationId} and key = ${key}`;
      return row ? Uint8Array.from(row.bytes) : null;
    }),
    list: (prefix: string) => scoped(async sql => (await sql<{ key: string; createdAt: Date }[]>`
      select key, created_at as "createdAt" from domain_run_output_objects where organization_id = ${organizationId} and starts_with(key, ${prefix}) order by key`)
      .map(row => ({ key: row.key, createdAt: row.createdAt.getTime() }))),
    remove: (key: string) => scoped(async sql => { await sql`delete from domain_run_output_objects where organization_id = ${organizationId} and key = ${key}`; }),
    close: () => client.end({ timeout: 5 }),
  };
}
