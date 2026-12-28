// What GET /v1/agent/receipts returns for the signed-in person: one receipt per tool call an agent made as them over
// the agent interface (#2196). The server returns only the caller's own receipts, newest first. This module shows them
// as returned and never fills in a field the server did not send.
import { z } from "zod";
import { NO_ANSWER, SIGNED_OUT } from "./service-state-copy.ts";

export const RECEIPT_LIMIT = 100;
const sha = z.string().regex(/^[0-9a-f]{64}$/);

export const agentReceipt = z.object({
  auditId: z.string().min(1),
  createdAt: z.string().min(1),
  schema: z.literal("gefi.agent.tool-receipt.v1"),
  tool: z.string().min(1),
  effect: z.enum(["read", "change"]),
  method: z.enum(["GET", "POST"]),
  path: z.string().min(1),
  httpStatus: z.number().int(),
  inputSha256: sha,
  resultSha256: sha,
});
export type AgentReceipt = z.infer<typeof agentReceipt>;
const count = z.object({ limit: z.number().int().min(0), used: z.number().int().min(0) });
/** Today's agent budget for this person, in UTC, as the server counts it from the stored receipts. */
export const agentBudget = z.object({ resetsAt: z.string().min(1), calls: count, changes: count });
export type AgentBudget = z.infer<typeof agentBudget>;
const receiptsResponse = z.object({ items: z.array(agentReceipt).max(RECEIPT_LIMIT), limit: z.number().int(), truncated: z.boolean(), budget: agentBudget });

/** One sentence per limit, with what is left. Nothing is rounded or estimated. */
export function budgetText(budget: AgentBudget): string[] {
  const left = (c: { limit: number; used: number }) => Math.max(0, c.limit - c.used);
  return [
    `Tool calls today: ${budget.calls.used} of ${budget.calls.limit}, ${left(budget.calls)} left.`,
    `Changes today: ${budget.changes.used} of ${budget.changes.limit}, ${left(budget.changes)} left. A change also counts as a tool call.`,
    `Both reset at ${budget.resetsAt} (UTC). A call refused for the budget runs nothing and leaves no receipt.`,
  ];
}

export type ReceiptsView =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "loaded"; items: readonly AgentReceipt[]; truncated: boolean; budget: AgentBudget }
  | { phase: "empty"; budget: AgentBudget }
  | { phase: "refused"; status: 401 | 403; error: string; title: string; detail: string }
  | { phase: "unavailable"; status: number; title: string; detail: string };

/** How one call ended, in words. A 4xx is a refusal by the route, not a failure of the agent interface. */
export function outcome(receipt: Pick<AgentReceipt, "httpStatus">): { label: string; tone: "ok" | "refused" | "failed" } {
  if (receipt.httpStatus < 400) return { label: "Answered", tone: "ok" };
  if (receipt.httpStatus === 429) return { label: "Refused: request limit reached", tone: "refused" };
  if (receipt.httpStatus < 500) return { label: "Refused by the route", tone: "refused" };
  return { label: "Service failed", tone: "failed" };
}

/** The effect, stated so that a change is never read as more than it is: no tool approves, applies or publishes. */
export function effectText(receipt: Pick<AgentReceipt, "effect" | "tool">): string {
  if (receipt.effect === "read") return "Read only";
  return receipt.tool.startsWith("propose_") ? "Stored a proposal; another person must approve it" : "Ran an active model and stored the result";
}

/** Map one HTTP response to a view. Anything but a well-formed 200 shows no receipts. */
export function receiptsView(status: number, body: unknown): ReceiptsView {
  if (status === 200) {
    const parsed = receiptsResponse.safeParse(body);
    if (!parsed.success)
      return { phase: "unavailable", status, title: "Agent activity unavailable", detail: "The answer did not have the expected form, so none of it is shown." };
    return parsed.data.items.length ? { phase: "loaded", items: parsed.data.items, truncated: parsed.data.truncated, budget: parsed.data.budget } : { phase: "empty", budget: parsed.data.budget };
  }
  const error = typeof (body as { error?: unknown } | null)?.error === "string" ? (body as { error: string }).error : "";
  if (status === 401) return { phase: "refused", status, error: error || "unauthorized", title: "Sign in to read your agent activity", detail: SIGNED_OUT.text };
  if (status === 403)
    return { phase: "refused", status, error: error || "forbidden", title: error === "membership_required" ? "You are not a member of this organization" : "Agent activity was refused",
      detail: "This is an access refusal, not an empty history." };
  if (status === 404)
    return { phase: "unavailable", status, title: "Agent activity is not offered here", detail: "This service has no agent receipts route. Nothing is shown in its place." };
  return { phase: "unavailable", status, title: "Agent activity unavailable", detail: `${NO_ANSWER.readText} No earlier receipts are shown meanwhile.` };
}
