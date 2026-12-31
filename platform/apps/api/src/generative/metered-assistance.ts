// #2262: joins the disabled gate of #1574 with the token ledger, so one request takes its tokens and cost once, whatever happens to
// its attempts. Nothing in the platform calls this: no provider is approved, and no route uses it.
import { z } from "zod";
import { Id } from "@gefi/schemas/domain/common";
import { attemptCostMicros, Quote, Usage, type createTokenAllowance } from "../token-allowance.js";
import { hash } from "./grounding.js";
import { ASSISTANT_OPERATIONS, assist, NotCalled, PROMPT_DIGEST, type AssistanceAccess, type AssistanceDependencies, type AssistanceRequest, type InferenceApproval } from "./inference-gate.js";

/** Chosen by the server. A person's request gives only its key. */
export const Metering = z.object({
  requestKey: Id, run: z.object({ runId: Id, modelVersion: z.string().min(1).max(128) }).strict(), attempts: z.number().int().min(1).max(5), tokensPerAttempt: z.number().int().min(1).max(1e9),
  // Null while nobody has quoted a price. Then the gate refuses the request, because its cost is unknown.
  quote: Quote.nullable(), timeoutMs: z.number().int().min(1).max(600_000),
}).strict();

/** A provider's failure that says what it used. Any other failure leaves the attempt unknown. */
export class CallFailed extends Error { constructor(readonly outcome: string, readonly usage: z.infer<typeof Usage>) { super(outcome); } }
export type MeteredDependencies = Omit<AssistanceDependencies, "infer" | "access"> & {
  access: () => Promise<Omit<AssistanceAccess, "spentMicros">>;
  ledger: ReturnType<typeof createTokenAllowance>; organizationId: string; subject: string;
  /** Calls the provider once and returns what it reported. It must not repeat a call itself. */
  call: (approval: InferenceApproval, prompt: { instructions: string; data: string }, maxTokens: number, signal: AbortSignal) => Promise<{ value: unknown; usage: unknown }>;
  /** Milliseconds that only go forward. */
  clock: () => number;
};

/** One key for one person. Two people who choose the same key never meet. */
export const operationKeyOf = (organizationId: string, subject: string, requestKey: string) => `ask-${hash({ organizationId, subject, requestKey })}`;

const REFUSED = new Set(["allowance_not_set", "tokens_exhausted", "cost_cap_reached", "operation_conflict", "not_found"]);
const reasonOf = (error: unknown) => { const { message } = error as Error; return REFUSED.has(message) ? message : "ledger_unavailable"; };

export async function meteredAssist(request: Omit<AssistanceRequest, "estimatedCostMicros">, rawMetering: unknown, use: MeteredDependencies, receivedAt = use.clock()) {
  const metering = Metering.parse(rawMetering), { ledger, subject, organizationId, clock } = use, { attempts, tokensPerAttempt, quote } = metering;
  const startedAt = clock(), operationKey = operationKeyOf(organizationId, subject, metering.requestKey);
  let held = false, closed = false, begun = 0, preparationMs = 0, inferenceMs = 0;
  const elapsed = (from: number) => Math.max(0, Math.round(clock() - from));

  const infer: AssistanceDependencies["infer"] = async (approval, prompt) => {
    if (!quote) throw new NotCalled("cost_unknown");
    const operation = Object.hasOwn(ASSISTANT_OPERATIONS, request.operation) ? ASSISTANT_OPERATIONS[request.operation as keyof typeof ASSISTANT_OPERATIONS] : undefined;
    if (!operation) throw new NotCalled("operation_unknown");
    // The evidence as the model will see it, and everything else that would make this another request.
    const digest = hash({ organizationId, subject, projectId: request.projectId, operation: request.operation, purpose: operation.purpose, run: metering.run, data: hash(prompt.data), template: PROMPT_DIGEST,
      modelId: approval.modelId, approvalId: approval.id, attempts, tokensPerAttempt, quote });
    let reserved: Awaited<ReturnType<typeof ledger.reserve>>;
    try {
      reserved = await ledger.reserve(subject, { operationKey, projectId: request.projectId, purpose: operation.purpose, modelId: approval.modelId, maxTokens: attempts * tokensPerAttempt,
        envelope: { request: digest, permission: operation.permission, attempts, tokensPerAttempt, quote, approvalId: approval.id, costCapMicros: approval.costCapMicros } });
    } catch (error) { throw new NotCalled(reasonOf(error)); }
    // Someone already began this request. Its answer is not stored here, and it is never asked for a second time.
    if (reserved !== "reserved") throw new NotCalled("request_already_used");
    held = true; preparationMs = elapsed(startedAt);
    const from = clock();
    try {
      for (;;) {
        let attempt: number;
        // The ledger decides if another attempt fits and if the person may still ask. No lock is held during the call.
        try { attempt = await ledger.begin(subject, operationKey); }
        catch (error) { if (!begun) throw new NotCalled(reasonOf(error)); throw new Error("no_attempt_left"); }
        begun = attempt;
        const answer = await once(attempt, approval, prompt);
        if (answer) return answer.value;
      }
    } finally { inferenceMs = elapsed(from); }
  };

  /** One call. Null when another attempt may follow. */
  async function once(attempt: number, approval: InferenceApproval, prompt: { instructions: string; data: string }) {
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const end = (outcome: string, reported: unknown) => {
      const usage = Usage.safeParse(reported);
      return ledger.end(operationKey, attempt, { outcome: usage.success || outcome === "failed" ? outcome : "usage_not_reported", usage: usage.success ? usage.data : null });
    };
    // Never rejects, so an error of the ledger is not taken for an error of the provider.
    const calling = (async () => use.call(approval, prompt, tokensPerAttempt, controller.signal))().then(
      reply => ({ reply: { value: reply.value }, outcome: "answered", usage: reply.usage }),
      (error: unknown) => error instanceof CallFailed ? { reply: null, outcome: error.outcome, usage: error.usage as unknown } : { reply: null, outcome: "failed", usage: null });
    const first = await Promise.race([calling, new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), metering.timeoutMs); })]);
    clearTimeout(timer);
    if (first) { await end(first.outcome, first.usage); return first.reply; }
    controller.abort();
    await ledger.end(operationKey, attempt, { outcome: "timed_out", usage: null });
    // The provider may still finish. Its report completes the attempt; the text is not used.
    void calling.then(async late => { if (late.usage) { await end(late.reply ? "answered_late" : late.outcome, late.usage); if (closed) await ledger.close(operationKey); } }).catch(() => undefined);
    return null;
  }

  const { ledger: _ledger, organizationId: _organization, subject: _subject, call: _call, clock: _clock, access, ...gate } = use;
  const result = await assist({ ...request, estimatedCostMicros: quote ? attempts * attemptCostMicros(tokensPerAttempt, quote) : 0 },
    // Nothing is counted as spent here: the ledger compares the cap with everything held, under its lock.
    { ...gate, infer, access: async () => ({ ...await access(), spentMicros: 0 }) });
  let settlement: "none" | "settled" | "released" | "unsettled" = "none";
  if (held) {
    // Also when the text is withheld: the tokens were used.
    if (begun) await ledger.answered(operationKey, { status: result.status, queueMs: Math.max(0, Math.round(startedAt - receivedAt)), preparationMs, inferenceMs });
    closed = true;
    settlement = await ledger.close(operationKey);
  }
  return { ...result, operationKey, attempts: begun, settlement };
}
