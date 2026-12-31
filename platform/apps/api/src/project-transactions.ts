// One tenant transaction for one project: the actor and permissions come from the current grants inside it, never from the caller.
import { createMemoryStore, type MemoryStore, type TenantClient, type TenantSql } from "@gefi/db";
import { Id } from "@gefi/schemas/domain/common";
import { AccessError, currentPrincipal } from "./authorization.js";
import type { VerifiedDomainPrincipal } from "./domain-access.js";
import { resolveProjectGrants } from "./project-admission.js";

export type ProjectWork = { sql: TenantSql; organizationId: string; projectId: string; actorId: string; visibleProjects: ReadonlySet<string>;
  /** What the caller may do in this project now. */ permissions: ReadonlySet<string> };

/** A missing project, a missing grant and a removed member all call `refuse("not_found")`, so none can be told apart. */
export function projectTransactions(client: TenantClient, { organizationId, subject }: VerifiedDomainPrincipal, refuse: (code: "not_found") => never) {
  return async function transaction<T>(projectId: string, permission: string, work: (context: ProjectWork) => Promise<T>): Promise<T> {
    if (!Id.safeParse(projectId).success) refuse("not_found");
    // Every writer of a tenant is serialized by the client's lock, so each decision is made on settled history.
    return client.transaction(organizationId, async sql => {
      const state: MemoryStore = createMemoryStore();
      const rows = async (query: Promise<unknown>) => [...(await query as unknown[])] as never;
      state.users = await rows(sql`select u.* from users u join memberships m on m.user_id = u.id where m.organization_id = ${organizationId}`);
      state.memberships = await rows(sql`select * from memberships where organization_id = ${organizationId}`);
      state.domainProjects = await rows(sql`select * from domain_projects where organization_id = ${organizationId}`);
      state.projectGrants = await rows(sql`select * from domain_project_grants where organization_id = ${organizationId}`);
      let actor;
      try { actor = currentPrincipal(state, subject, organizationId); }
      catch (error) { if (error instanceof AccessError) return refuse("not_found"); throw error; }
      const grants = resolveProjectGrants(state, actor, projectId);
      if (!grants.projectIds.includes(projectId) || !grants.permissions.includes(permission)) refuse("not_found");
      const visible = state.domainProjects.map(project => project.id)
        .filter(id => { const other = resolveProjectGrants(state, actor, id); return other.projectIds.includes(id) && other.permissions.includes("evidence:read"); });
      return work({ sql, organizationId, projectId, actorId: actor.userId, visibleProjects: new Set(visible), permissions: new Set(grants.permissions) });
    });
  };
}
