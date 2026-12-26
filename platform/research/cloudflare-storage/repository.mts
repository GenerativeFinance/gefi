// Disposable #1519 adapter: the canonical `Repository` contract over the candidate store in store.mjs.
import { randomUUID } from "node:crypto";
import { createMemoryStore, type MemoryStore, type Repository } from "../../packages/db/src/index.js";
import { repositoryRules } from "../../packages/db/src/repository.js";

type Key = keyof typeof repositoryRules.tables;
type Row = Record<string, unknown> & { id: string };
type Column = { type: string; nullable: boolean; fallback: "none" | "now" | "uuid" | "value"; value?: unknown };
/** Column rules read from the migrated reference database, so the adapter cannot drift from the schema. */
export type Reference = { columns: Record<string, Record<string, Column>>; immutable: Key[]; migration: string };
export type Send = (path: string, body: unknown) => Promise<{ status: number; body: any }>;

export class StoreError extends Error {
  constructor(public code: string, detail = "") { super(detail ? `${code}: ${detail}` : code); }
}
const keys = Object.keys(repositoryRules.tables) as Key[];

/** Shapes one written row as PostgreSQL would return it: every column present, defaults applied. */
function complete(reference: Reference, key: Key, row: Row): Row {
  const columns = reference.columns[key]!;
  const unknown = Object.keys(row).find(name => !columns[name]);
  if (unknown) throw new StoreError("store_column_unknown", `${key}.${unknown}`);
  return Object.fromEntries(Object.entries(columns).map(([name, column]) => {
    if (name in row && row[name] === undefined) throw new StoreError("store_value_undefined", `${key}.${name}`);
    let value = name in row ? row[name] : column.fallback === "now" ? new Date() : column.fallback === "uuid" ? randomUUID()
      : column.fallback === "value" ? column.value : null;
    if (value === null && !column.nullable) throw new StoreError("store_column_required", `${key}.${name}`);
    if (value !== null && column.type.startsWith("timestamp")) value = new Date(value as string).toISOString();
    return [name, value];
  })) as Row;
}
const revive = (reference: Reference, key: Key, body: Row) => Object.fromEntries(Object.entries(body).map(([name, value]) =>
  [name, value !== null && reference.columns[key]![name]!.type.startsWith("timestamp") ? new Date(value as string) : value])) as Row;

// PostgreSQL returns each table by created_at then id, with these exceptions.
const orderedBy: Partial<Record<Key, string>> = { privacyBudgets: "updatedAt", assumptions: "effectiveFrom" };
function order(key: Key, rows: Row[]) {
  const column = orderedBy[key] ?? "createdAt";
  const at = (row: Row) => (row[column] as Date | undefined)?.getTime() ?? 0;
  return rows.sort((a, b) => at(a) - at(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export type CandidateOptions = { leaseMs?: number; waitMs?: number };
export function candidateRepository(engine: "durable-object" | "d1", send: Send, reference: Reference, options: CandidateOptions = {}) {
  const { leaseMs = 30_000, waitMs = 30_000 } = options;
  const call = async (tenant: string, op: string, body: unknown) => {
    const result = await send(`/${engine}/${tenant}/${op}`, body);
    if (result.status >= 400) throw new StoreError(result.body.error, result.body.detail);
    return result.body;
  };
  const repository: Repository = {
    // The API accepts durable work only from a repository that calls itself "postgres". See README, "What the contract assumes".
    kind: "postgres",
    async transaction<T>(tenantId: string | null, work: (state: MemoryStore) => Promise<T>): Promise<T> {
      if (!tenantId || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(tenantId)) throw new Error("tenant_required");
      const tenant = tenantId.toLowerCase(), lease = randomUUID(), deadline = Date.now() + waitMs;
      let loaded: { revision: number; rows: { tbl: Key; id: string; body: string }[] };
      for (;;) {
        try { loaded = await call(tenant, "begin", { lease, leaseMs }); break; }
        catch (error) {
          if (!(error instanceof StoreError) || error.code !== "tenant_busy" || Date.now() >= deadline) throw error;
          await new Promise(resolve => setTimeout(resolve, 2 + Math.random() * 8));
        }
      }
      try {
        const state = createMemoryStore();
        const now = Date.now();
        for (const { tbl, body } of loaded.rows) {
          const row = revive(reference, tbl, JSON.parse(body));
          if (tbl === "browserSessions" && (row.expiresAt as Date).getTime() <= now) continue;
          (state[tbl] as unknown[]).push(row);
        }
        for (const key of keys) order(key, state[key] as unknown as Row[]);
        const before = structuredClone(state);
        const value = await work(state);
        const inserts: { tbl: Key; id: string; body: Row }[] = [], updates: typeof inserts = [];
        for (const key of keys) {
          const rows = state[key] as unknown as Row[], old = new Map((before[key] as unknown as Row[]).map(row => [row.id, JSON.stringify(row)]));
          if (repositoryRules.operatorOnly.has(key) && JSON.stringify(before[key]) !== JSON.stringify(state[key])) {
            throw new StoreError("store_operator_only", key);
          }
          const retained = new Set(rows.map(row => row.id));
          if ([...old.keys()].some(id => !retained.has(id))) throw new Error("repository_deletion_not_supported");
          for (const row of rows) {
            if (old.get(row.id) === JSON.stringify(row)) continue;
            if (old.has(row.id) && repositoryRules.appendOnly.has(key)) throw new StoreError("store_append_only", key);
            (old.has(row.id) ? updates : inserts).push({ tbl: key, id: row.id, body: complete(reference, key, row) });
          }
        }
        if (inserts.length || updates.length) await call(tenant, "commit", { lease, revision: loaded.revision, inserts, updates });
        else await call(tenant, "release", { lease });
        return value;
      } catch (error) {
        await call(tenant, "release", { lease }).catch(() => {});
        throw error;
      }
    },
    async close() {},
  };
  return {
    repository,
    /** Operator path: creates one tenant's store from rows read elsewhere. Also used to restore an export. */
    provision: (tenant: string, state: MemoryStore) => call(tenant, "provision", { immutable: reference.immutable, migration: reference.migration,
      rows: keys.flatMap(key => (key === "auditEvents" ? [...state.auditEvents].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0)) : state[key] as unknown[])
        .map(row => ({ tbl: key, id: (row as Row).id, body: complete(reference, key, row as Row) }))) }),
    /** The counterpart of assertPostgresMigrations: refuses a store built from another migration. */
    assertMigrated: async (tenant: string) => {
      const { migration } = await call(tenant, "status", {});
      if (migration !== reference.migration) throw new StoreError("store_migration_mismatch", `${migration} is not ${reference.migration}`);
    },
    size: async (tenant: string) => (await call(tenant, "size", {})).bytes as number,
    call,
  };
}
