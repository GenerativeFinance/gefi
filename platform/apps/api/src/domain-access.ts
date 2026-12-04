import type { MemoryStore, Repository } from "@gefi/db";
import type { Admission } from "@gefi/schemas/domain/common";
import { AccessError, currentPrincipal, type Principal } from "./authorization.js";

export type VerifiedDomainPrincipal = Pick<Principal, "organizationId" | "subject">;
export type DomainGrants = (state: MemoryStore, principal: Principal, projectId?: string) => Pick<Admission, "projectIds" | "permissions">;

export const scopedDomainId = (projectId: string, id: string) => `${projectId}:${id}`;

/** Resolve current membership and project grants inside the owner transaction. */
export function createDomainAccess(
  repository: Repository,
  { organizationId, subject }: VerifiedDomainPrincipal,
  resolveGrants: DomainGrants,
) {
  return <T>(work: (state: MemoryStore, access: Admission, principal: Principal) => Promise<T>, project?: string | ((state: MemoryStore) => string | undefined)) =>
    repository.transaction(organizationId, async state => {
      let principal: Principal;
      try {
        principal = currentPrincipal(state, subject, organizationId);
      } catch (error) {
        if (error instanceof AccessError) throw new Error("not_found");
        throw error;
      }
      const projectId = typeof project === "function" ? project(state) : project;
      const { projectIds, permissions } = resolveGrants(state, principal, projectId);
      return work(state, { subjectId: principal.userId, tenantId: organizationId, projectIds, permissions }, principal);
    });
}
