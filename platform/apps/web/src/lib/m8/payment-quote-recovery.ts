import selectionFixture from "./payment-quote-recovery-selection.json";

/**
 * #127 recovery from a retained expired quote to a fresh selection. Every decision and refusal is
 * a fixed synthetic GF-M14 conformance case read from the retained attempt-1 result; nothing is
 * requested from a provider, and no state of this journey can initiate a payment.
 */
export type Hop = {
  hopId: string; provider: string; fromCurrency: string; toCurrency: string;
  quoteId: string; quotedAt: string; expiresAt: string; startTime: string;
};
export type Route = { routeId: string; hops: Hop[]; rejections: string[]; landedAmountMinor?: string; arrivalTime?: string };
export type Decision = {
  kind: "decision"; caseId: string; inputSha256: string; result: string; paymentId: string;
  decisionAt: string; requestTime: string; sourceCurrency: string; destinationCurrency: string; amountMinor: string;
  minorDigits: { source: number; destination: number };
  paymentInitiation: "not_supported_recommendation_only"; executionStatus: "not_requested";
  fxStalenessPolicy: string; recommendedRoute: Route | null; rejectedRoutes: Route[]; limitations: string[];
};
export type Refusal = { kind: "refused"; caseId: string; inputSha256: string; code: string; field: string };
export type Reply = (Decision | Refusal) & { id: string; label: string };
export type ReplyOption = { id: string; label: string; caseId: string };

export const recovery = selectionFixture as unknown as {
  dataKind: "synthetic";
  source: { revision: string; protocolRevision: string; profile: string; modelVersion: string; result: string; resultSha256: string; resultCanonicalSha256: string };
  selection: Decision;
  replies: ReplyOption[];
};

/** Read the retained replies separately from the page, so reading one has a genuine pending state. */
export async function readRetainedReply(id: string): Promise<Reply> {
  const loaded = await import("./payment-quote-recovery-replies.json");
  const retained = loaded.default as unknown as { resultCanonicalSha256: string; replies: Reply[] };
  if (retained.resultCanonicalSha256 !== recovery.source.resultCanonicalSha256)
    throw new Error("The retained replies do not come from the same retained result.");
  const option = recovery.replies.find(reply => reply.id === id);
  const reply = retained.replies.find(candidate => candidate.id === id);
  if (!option || !reply || reply.caseId !== option.caseId)
    throw new Error("This reply is not one of the retained cases for this payment.");
  if (reply.kind === "decision" && (reply.paymentId !== recovery.selection.paymentId || reply.amountMinor !== recovery.selection.amountMinor))
    throw new Error("This reply is for a different payment.");
  return reply;
}

/** A quote is usable at the decision time only while every hop starts before its expiry (GF-M14 rule). */
export function routeUsableAt(route: Route | null, decisionAt: string) {
  return !!route && route.rejections.length === 0 &&
    route.hops.every(hop => Date.parse(hop.startTime) < Date.parse(hop.expiresAt) && Date.parse(decisionAt) < Date.parse(hop.expiresAt));
}

export type Selection = { origin: "retained" | string; decision: Decision };
export type Journey = {
  current: Selection;
  replaced: Selection[];
  phase: "idle" | "pending" | "refused" | "selected" | "no_route" | "unreadable";
  reply: Reply | null;
  message: string | null;
};

export const startJourney = (): Journey =>
  ({ current: { origin: "retained", decision: recovery.selection }, replaced: [], phase: "idle", reply: null, message: null });

export const pending = (journey: Journey): Journey => ({ ...journey, phase: "pending", reply: null, message: null });

/**
 * Apply one retained reply. A refusal or a reply without a usable route never replaces the current
 * selection; a usable route does, and the earlier selection is kept, unchanged, as replaced.
 */
export function applyReply(journey: Journey, reply: Reply): Journey {
  if (reply.kind === "refused")
    return { ...journey, phase: "refused", reply, message: `Refused (${reply.code} at ${reply.field}). Nothing was selected; the previous selection is unchanged.` };
  if (!routeUsableAt(reply.recommendedRoute, reply.decisionAt))
    return { ...journey, phase: "no_route", reply, message: "No usable route in this reply. The previous selection is unchanged." };
  return {
    current: { origin: reply.id, decision: reply },
    replaced: [journey.current, ...journey.replaced],
    phase: "selected",
    reply,
    message: `Fresh selection: route ${reply.recommendedRoute!.routeId}, recommendation only.`,
  };
}

export const unreadable = (journey: Journey, error: unknown): Journey =>
  ({ ...journey, phase: "unreadable", reply: null, message: error instanceof Error ? error.message : "The retained reply could not be read." });

/** What a selection may be used for. Only the recommendation text varies; execution is never offered. */
export function selectionStatus(selection: Selection, replaced = false) {
  const { decision } = selection;
  if (replaced) return { usable: false, executable: false as const, label: "Replaced · not the current selection" };
  const usable = routeUsableAt(decision.recommendedRoute, decision.decisionAt);
  return {
    usable,
    executable: false as const,
    label: usable ? "Fresh at its retained decision time · recommendation only" : decision.rejectedRoutes.some(route => route.rejections.includes("expired_quote"))
      ? "Expired quote · not usable" : "No usable route · not usable",
  };
}
