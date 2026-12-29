import type postgres from "postgres";
import { createMemoryStore, type MemoryStore } from "./index";
import type { Admission, TenantTurns } from "./admission";

/** Reads of one request that load only the rows they need (#2307). There is no way to pass SQL or a table name in. */
export interface TenantReads {
  /** The model's current revision, when the project has this model, this catalogue version and, if named, this scenario. */
  valuationModel(query: { projectId: string; modelId: string; versionId: string; scenarioId?: string }): Promise<{ version: number; contentHash: string | null } | null>;
  /** The next root attempts of one model and catalogue version, newest first, then by run id. Null when `after` is not one of them. */
  valuationAttempts(query: ValuationAttemptQuery): Promise<ValuationAttemptRow[] | null>;
}
export type ValuationAttemptQuery = { projectId: string; modelId: string; versionId: string; execution: string; scenarioId?: string; after?: string; limit: number;
  /** Also read the stored result, whose status only some callers may see. */ withResult: boolean };
export type ValuationAttemptRow = { id: string; runId: string; manifestId: string; manifest: unknown; attempt: unknown; result: unknown };

/** The access rows of one caller: enough to resolve who they are, their session and their project grants. */
export type ReadAs = <T>(tenantId: string | null, subject: string, work: (state: MemoryStore, reads: TenantReads) => Promise<T>, admission?: Admission) => Promise<T>;

/** One consistent, read-only snapshot. It takes the tenant's turn like every unit of work, so that readers cannot use up the pool.
 * It does not take the tenant's lock: it writes nothing, and a snapshot never shows half of another transaction. */
export function tenantReads(client: postgres.Sql, turn: TenantTurns): ReadAs {
  return async <T>(tenantId: string | null, subject: string, work: (state: MemoryStore, reads: TenantReads) => Promise<T>, admission?: Admission): Promise<T> => {
    if (!tenantId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId)) throw new Error("tenant_required");
    return await turn(tenantId, () => client.begin("isolation level repeatable read read only", async sql => {
      await sql`select set_config('gefi.organization_id', ${tenantId}, true)`;
      const caller = sql`select u.id from users u join memberships m on m.user_id = u.id
        where u.identity_subject = ${subject} and m.organization_id = ${tenantId} and m.removed_at is null`;
      const loaded = {
        organizations: [...await sql`select * from organizations where id = ${tenantId}`],
        users: [...await sql`select * from users where id in (${caller})`],
        memberships: [...await sql`select * from memberships where organization_id = ${tenantId} and removed_at is null and user_id in (${caller}) order by created_at, id`],
        browserSessions: [...await sql`select * from browser_sessions where organization_id = ${tenantId} and identity_subject = ${subject} and expires_at > now() order by created_at, id`],
        projectGrants: [...await sql`select * from domain_project_grants where organization_id = ${tenantId} and user_id in (${caller}) order by created_at, id`],
        domainProjects: [...await sql`select * from domain_projects where organization_id = ${tenantId}
          and id in (select project_id from domain_project_grants where organization_id = ${tenantId} and user_id in (${caller})) order by created_at, id`],
      };
      if (loaded.organizations.length !== 1) throw new Error("tenant_not_provisioned");
      // A table that was not loaded must not look empty.
      const state = createMemoryStore();
      for (const key of Object.keys(state)) Object.defineProperty(state, key, key in loaded
        ? { value: loaded[key as keyof typeof loaded] } : { get() { throw new Error(`state_not_loaded:${key}`); } });
      return await work(state, {
        async valuationModel({ projectId, modelId, versionId, scenarioId }) {
          const [row] = await sql<{ version: number; contentHash: string | null }[]>`select m.version, m.content_hash from models m
            where m.organization_id = ${tenantId} and m.project_id = ${projectId} and m.id = ${modelId}
              and exists (select 1 from domain_model_versions v where v.organization_id = ${tenantId} and v.project_id = ${projectId} and v.id = ${`${projectId}:${versionId}`})
              and (${scenarioId ?? null}::uuid is null or exists (select 1 from scenarios s where s.id = ${scenarioId ?? null}::uuid and s.model_id = m.id))`;
          return row ?? null;
        },
        async valuationAttempts({ projectId, modelId, versionId, execution, scenarioId, after, limit, withResult }) {
          // One root attempt per run is a unique index (domain_attempt_one_root), so a run cannot appear twice.
          const matching = sql`domain_run_attempts a join domain_run_manifests m on m.organization_id = a.organization_id and m.project_id = a.project_id and m.id = a.manifest_id
            where a.organization_id = ${tenantId} and a.project_id = ${projectId} and a.parent_attempt_id is null
              and m.manifest #>> '{body,modelVersionId}' = ${versionId} and m.manifest #>> '{body,parameters,execution}' = ${execution}
              and m.manifest #>> '{body,parameters,modelId}' = ${modelId}
              ${scenarioId ? sql`and m.manifest #>> '{body,parameters,scenario,scenarioId}' = ${scenarioId}` : sql``}`;
          // Milliseconds, as the application sees them. The database can hold more.
          const at = sql`date_trunc('milliseconds', a.created_at)`;
          const [cursor] = after === undefined ? [] : await sql<{ at: Date }[]>`select ${at} as at from ${matching} and a.run_id = ${after}`;
          if (after !== undefined && !cursor) return null;
          return [...await sql<ValuationAttemptRow[]>`
            with page as materialized (select a.id, a.run_id, a.manifest_id, a.attempt, ${at} as at from ${matching}
              ${cursor ? sql`and (${at} < ${cursor.at.toISOString()}::timestamptz or ${at} = ${cursor.at.toISOString()}::timestamptz and a.run_id collate "C" > ${after!})` : sql``}
              order by at desc, a.run_id collate "C" limit ${limit})
            select page.id, page.run_id, page.manifest_id, page.attempt, m.manifest, ${withResult ? sql`r.result` : sql`null::jsonb as result`}
            from page join domain_run_manifests m on m.organization_id = ${tenantId} and m.id = page.manifest_id
            ${withResult ? sql`left join domain_experiment_results r on r.organization_id = ${tenantId} and r.project_id = ${projectId}
              and r.attempt_id = page.id and r.run_id = page.run_id and r.manifest_id = page.manifest_id` : sql``}
            order by page.at desc, page.run_id collate "C"`];
        },
      });
    }), admission) as T;
  };
}
