// #112 / #83: read GET /v1/audit exactly as the server returns it. The server decides which events the caller may
// see (Session 02 contract, #1085). This module never filters, re-orders or supplements the items it is given.
import { z } from "zod";

export const AUDIT_FEED_LIMIT = 100;

export const auditEvent = z.object({
  id: z.string().min(1),
  organizationId: z.string().min(1),
  actorId: z.string().min(1).nullable(),
  kind: z.string().min(1),
  subjectType: z.string().min(1),
  subjectId: z.string().min(1),
  payload: z.unknown(),
  createdAt: z.string().min(1),
});
export type AuditEvent = z.infer<typeof auditEvent>;
const auditResponse = z.object({ items: z.array(auditEvent).max(AUDIT_FEED_LIMIT) });

export type AuditView =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "loaded"; items: readonly AuditEvent[] }
  | { phase: "empty" }
  | { phase: "refused"; status: 401 | 403; error: string; title: string; detail: string; next?: RefusalNext }
  | { phase: "unavailable"; status: number; title: string; detail: string };

/** A permitted next step for a refused caller. Only routes that do not depend on the refused permission are named. */
export type RefusalNext = { label: string; href: string; detail: string };

const REFUSAL: Record<string, { title: string; detail: string; next?: RefusalNext }> = {
  unauthorized: {
    title: "Sign in to read activity",
    detail: "The request carried no valid credential. Nothing about this organization's activity was returned.",
  },
  membership_required: {
    title: "You are not a member of this organization",
    detail: "Activity is only available to members. This is an access refusal, not a missing record.",
  },
  permission_denied: {
    title: "Your role cannot read the activity feed",
    detail: "The server refused this role. This is an access refusal, not a missing record or an empty feed.",
    // #112: reviewers and support receive 403 by design (#1085). Governance records they are assigned to are read
    // through the review reader, which applies its own per-record authorization.
    next: {
      label: "Read a review record you are assigned to",
      href: "/reviews/record",
      detail: "Reviewers read assigned governance records there. To read this feed, ask an organization owner or admin for a role that includes it.",
    },
  },
};

/** Map one HTTP response to a view. Any non-200 shows no events, and nothing cached or from another role is reused. */
export function auditView(status: number, body: unknown): AuditView {
  if (status === 200) {
    const parsed = auditResponse.safeParse(body);
    if (!parsed.success)
      return { phase: "unavailable", status, title: "Activity unavailable",
        detail: "The server's answer did not match the activity contract, so none of it is shown." };
    return parsed.data.items.length ? { phase: "loaded", items: parsed.data.items } : { phase: "empty" };
  }
  const error = typeof (body as { error?: unknown } | null)?.error === "string" ? (body as { error: string }).error : "";
  if (status === 401 || status === 403) {
    const known = REFUSAL[error] ?? REFUSAL[status === 401 ? "unauthorized" : "permission_denied"];
    return { phase: "refused", status, error: error || (status === 401 ? "unauthorized" : "forbidden"), ...known };
  }
  return {
    phase: "unavailable", status, title: "Activity unavailable",
    detail: error === "identity_verifier_unavailable"
      ? "The identity service did not answer, so the server could not check your access. Try again shortly."
      : "The activity service did not answer. Try again; no earlier or other-role activity is shown meanwhile.",
  };
}
