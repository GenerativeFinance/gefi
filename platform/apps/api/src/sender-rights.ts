// #1517, #1536: the right to send a provider's data rests on `datasets:write` in the same project. When a change of access takes that
// away, the right ends with it. It stays ended when the person comes back, until somebody decides again.
import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore } from "@gefi/db";
import { currentPrincipal } from "./authorization.js";
import { resolveProjectGrants } from "./project-admission.js";

type Right = MemoryStore["datasetProviderGrants"][number];
type Actor = { organizationId: string; userId: string };

/** Whether somebody may write data in this project now. */
export function mayWriteData(state: MemoryStore, organizationId: string, projectId: string, userId: string) {
  const identity = state.users.find(user => user.id === userId)?.identitySubject;
  if (!identity) return false;
  try {
    const held = resolveProjectGrants(state, currentPrincipal(state, identity, organizationId), projectId);
    return held.projectIds.includes(projectId) && held.permissions.includes("datasets:write");
  } catch { return false; }
}

const unended = (state: MemoryStore, organizationId: string, userId: string, now: Date) => state.datasetProviderGrants.filter(row =>
  row.organizationId === organizationId && row.userId === userId && !row.revokedAt && (!row.expiresAt || row.expiresAt > now));

/** The rights this person can use now. */
export const sendingRights = (state: MemoryStore, organizationId: string, userId: string, now: Date) =>
  unended(state, organizationId, userId, now).filter(row => mayWriteData(state, organizationId, row.projectId, userId));

function end(state: MemoryStore, actor: Actor, rows: Right[], now: Date) {
  for (const row of rows) {
    row.revokedAt = now;
    appendAuditEvent(state, { organizationId: actor.organizationId, actorId: actor.userId, kind: "dataset_setup.sender_ended", subjectType: "dataset_setup", subjectId: row.projectId,
      payload: { userId: row.userId, providerId: row.providerId, because: "access_ended" }, createdAt: now });
  }
}

/** Makes a change of one person's access, and ends the rights to send data that it took the ground from. */
export function endingLostSending<T>(state: MemoryStore, actor: Actor, userId: string, now: Date, change: () => T): T {
  const before = sendingRights(state, actor.organizationId, userId, now), result = change();
  end(state, actor, before.filter(row => !mayWriteData(state, actor.organizationId, row.projectId, userId)), now);
  return result;
}

/** Before a grant that had ended or run out is given again: the rights from its time do not come back with it. */
export function endSendingFromLapsedGrant(state: MemoryStore, actor: Actor, grant: MemoryStore["projectGrants"][number], now: Date) {
  const lapsed = [grant.revokedAt, grant.expiresAt].filter(at => at !== null && at <= now).map(at => at!.getTime());
  if (lapsed.length) end(state, actor, unended(state, actor.organizationId, grant.userId, now).filter(row => row.projectId === grant.projectId && row.createdAt.getTime() <= Math.min(...lapsed)), now);
}
