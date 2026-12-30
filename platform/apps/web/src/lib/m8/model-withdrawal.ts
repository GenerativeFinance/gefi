// #83: withdrawing the approval (activation) of one model version in one project.
//   POST /api/control/v1/projects/:projectId/model-registry/:versionId/activations/:activationId/revocations  { reason }
// The service decides who may do it, keeps the approval and the withdrawal on record, and stores only the first
// withdrawal: a repeat answers with what is already stored. So a request whose answer was lost can be sent again.
import { z } from "zod";
import { cashCall } from "./authorized-cash.ts";

export const REASON_LIMIT = 2048;

/** Who the page offers it to. The service also needs the permission to activate models, and has the last word. */
export const mayWithdraw = (roles: readonly string[]) => roles.some((role) => role === "owner" || role === "admin");

/** The reason as the service would store it, or what is wrong with it. */
export function checkReason(text: string): { ok: true; reason: string } | { ok: false; problem: string } {
  const reason = text.trim();
  if (!reason) return { ok: false, problem: "Write why the approval is withdrawn. Nothing was changed." };
  if (reason.length > REASON_LIMIT)
    return { ok: false, problem: `The reason has ${reason.length} characters. The limit is ${REASON_LIMIT}. Nothing was changed.` };
  return { ok: true, reason };
}

const Withdrawn = z.object({
  activationId: z.string(), status: z.literal("revoked"),
  revocation: z.object({ reason: z.string(), createdAt: z.string() }),
});

export type WithdrawalAnswer = {
  /** stored: withdrawn with this reason. earlier: it was withdrawn before, and this reason was not stored. */
  kind: "stored" | "earlier" | "signed_out" | "refused" | "gone" | "unknown";
  message: string;
};

const MESSAGES = {
  stored: "The approval is withdrawn. Your reason is stored with it.",
  earlier: "This approval had already been withdrawn, with another reason. Yours was not stored.",
  signed_out: "Your session ended. Nothing was withdrawn. Sign in, then send it again.",
  refused: "Nothing was withdrawn. It needs the role of owner or administrator, and permission to approve models in this project.",
  gone: "Nothing was withdrawn. This project no longer has this approval, or you can no longer open it.",
  invalid: "Nothing was withdrawn. The service did not accept the reason.",
  frozen: "Nothing was withdrawn. Your organization is frozen, so nothing in it can be changed now.",
  unknown: "No clear answer arrived, so the approval may or may not be withdrawn. Send it again: a second request changes nothing that is already stored.",
} as const;

export async function withdrawApproval(projectId: string, versionId: string, activationId: string, reason: string): Promise<WithdrawalAnswer> {
  const path = ["/v1/projects", encodeURIComponent(projectId), "model-registry", encodeURIComponent(versionId),
    "activations", encodeURIComponent(activationId), "revocations"].join("/");
  const answer = await cashCall(path, Withdrawn, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason }) });
  const as = (kind: WithdrawalAnswer["kind"], message: string = MESSAGES[kind]) => ({ kind, message });
  if (answer.ok) {
    if (answer.data.activationId !== activationId) return as("unknown");
    return as(answer.data.revocation.reason === reason ? "stored" : "earlier");
  }
  if (answer.status === 401) return as("signed_out");
  if (answer.status === 403) return as("refused");
  if (answer.status === 404) return as("gone");
  if (answer.status === 400) return as("refused", MESSAGES.invalid);
  if (answer.error === "organization_frozen") return as("refused", MESSAGES.frozen);
  // Two withdrawals at the same moment: the other one is stored, and sending again reads it back.
  return as("unknown");
}
