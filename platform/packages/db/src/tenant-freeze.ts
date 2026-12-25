// Stops new work of a leaving organisation at a recorded cutoff (#1518). Work already accepted may finish or be cancelled, and
// reading stays possible. Migration 0053 enforces it. docs/operations/customer-exit.md says how to use it.
import { appendAuditEvent } from "@gefi/audit-events";
import type { Repository } from "./repository";

/** `requestedBy` is the owner who asked, and `reference` names the request, such as a ticket. Repeating a freeze keeps the first cutoff. */
export async function setTenantFreeze(repository: Repository, options: { organizationId: string; frozen: boolean; requestedBy: string; reference: string }) {
  const { organizationId, frozen, requestedBy, reference } = options;
  if (!/^[\w.:/#-]{1,200}$/.test(reference)) throw new Error("freeze_reference_invalid");
  return repository.transaction(organizationId, async state => {
    const organization = state.organizations[0];
    if (!state.memberships.some(row => row.userId === requestedBy && row.organizationId === organizationId && row.role === "owner")) throw new Error("freeze_needs_an_owner");
    if (Boolean(organization.frozenAt) === frozen) return { changed: false, frozenAt: organization.frozenAt ?? null };
    const previous = organization.frozenAt ?? null;
    organization.frozenAt = frozen ? new Date() : null;
    appendAuditEvent(state, { organizationId, actorId: requestedBy, kind: frozen ? "organization.frozen" : "organization.freeze_lifted",
      subjectType: "organization", subjectId: organizationId, payload: { reference, cutoff: (organization.frozenAt ?? previous)!.toISOString() } });
    return { changed: true, frozenAt: organization.frozenAt };
  });
}
