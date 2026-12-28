import postgres from "postgres";
import { postgresRepository, type Repository } from "./repository";

/** For operator reports about every organisation. PostgreSQL itself refuses writes on these connections, whatever the caller does. */
export async function openForReport(url: string): Promise<{ organizationIds: string[]; repository: Repository }> {
  const readOnly = new URL(url);
  readOnly.searchParams.set("default_transaction_read_only", "on");
  const client = postgres(readOnly.href, { max: 1, onnotice: () => undefined });
  try {
    const [state] = await client`select current_setting('transaction_read_only') = 'on' as read_only, row_security_active('organizations') as hidden`;
    if (!state!.read_only) throw new Error("report_connection_must_be_read_only");
    // A role bound by row-level security would see no organisations, and an empty report would look complete.
    if (state!.hidden) throw new Error("report_role_must_bypass_row_security");
    const rows = await client<{ id: string }[]>`select id from organizations order by id`;
    return { organizationIds: rows.map(row => row.id), repository: postgresRepository(readOnly.href) };
  } finally {
    await client.end();
  }
}
