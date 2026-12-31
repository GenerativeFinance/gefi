import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore, Repository } from "@gefi/db";
import { canonical, Digest, Id, immutable } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { AccessError, currentPrincipal } from "./authorization.js";
import { resolveProjectGrants } from "./project-admission.js";

const Month = z.string().regex(/^2[0-9]{3}-(0[1-9]|1[0-2])$/);
const Tokens = z.number().int().min(0).max(1e12);
/** What the operator agreed with the customer, for example an invoice number. Never a price. */
const Reference = z.string().trim().min(1).max(200);
export const Plan = z.object({ fromMonth: Month, tokensPerMonth: Tokens, reference: Reference }).strict();
export const Credit = z.object({ creditId: Id, tokens: Tokens.min(1), expiresAt: z.iso.datetime().nullable(), reference: Reference }).strict();
/** Millionths of a currency unit for a million tokens, as quoted on one date. */
const Rate = z.number().int().min(0).max(1e12);
export const Quote = z.object({ revision: Id, inputMicrosPerMillion: Rate, outputMicrosPerMillion: Rate }).strict();
/** One request to a model that may need several attempts. All of them are held before the first one, in tokens and in cost.
 * `request` is the digest of everything that the request depends on, so the same key never stands for another request. */
export const Envelope = z.object({ request: Digest, permission: z.string().regex(/^[a-z]+:[a-z]+$/), attempts: z.number().int().min(1).max(5), tokensPerAttempt: Tokens.min(1), quote: Quote,
  approvalId: Id, costCapMicros: z.number().int().min(1) }).strict();
export const Operation = z.object({ operationKey: Id, projectId: Id, purpose: Id, modelId: z.string().min(1).max(200), maxTokens: Tokens.min(1), envelope: Envelope.optional() }).strict();
export const Usage = z.object({ inputTokens: Tokens, outputTokens: Tokens }).strict();
type Plan = z.infer<typeof Plan>; type Credit = z.infer<typeof Credit>; type Operation = z.infer<typeof Operation>; type Usage = z.infer<typeof Usage>;
/** Where the tokens of one operation come from. */
type Draw = { allowance: number; credits: { creditId: string; tokens: number }[] };
/** Usage is null until the provider or its own record states it. */
type Attempt = { usage: Usage | null; outcome: string | null };
type Outcome = { status: string; queueMs: number; preparationMs: number; inferenceMs: number; at: Date };
type Held = Operation & { month: string; draw: Draw; userId: string; at: Date; usage: Usage | null; released: boolean; attempts: Attempt[]; outcome: Outcome | null; review: { accepted: boolean; at: Date } | null };
export type Quote = z.infer<typeof Quote>; export type Envelope = z.infer<typeof Envelope>;

const SUBJECT = "token_usage";
const monthOf = (at: number) => new Date(at).toISOString().slice(0, 7);
const total = (usage: Usage) => usage.inputTokens + usage.outputTokens;

/** Rounded up, so a price below one millionth is never shown as nothing. */
const micros = (parts: [number, number][]) => { const value = Number((parts.reduce((sum, [tokens, rate]) => sum + BigInt(tokens) * BigInt(rate), 0n) + 999_999n) / 1_000_000n); if (!Number.isSafeInteger(value)) throw new Error("cost_not_exact"); return value; };
export const costMicros = (usage: Usage, quote: Quote) => micros([[usage.inputTokens, quote.inputMicrosPerMillion], [usage.outputTokens, quote.outputMicrosPerMillion]]);
/** The most that one attempt may cost: every token at the higher of the two prices. */
export const attemptCostMicros = (tokens: number, quote: Quote) => micros([[tokens, Math.max(quote.inputMicrosPerMillion, quote.outputMicrosPerMillion)]]);

const add = (usages: Usage[]) => ({ inputTokens: usages.reduce((sum, row) => sum + row.inputTokens, 0), outputTokens: usages.reduce((sum, row) => sum + row.outputTokens, 0) });
const known = (held: Held) => held.attempts.flatMap(attempt => attempt.usage ? [attempt.usage] : []);
const unknown = (held: Held) => held.attempts.filter(attempt => !attempt.usage).length;
/** Tokens that the attempts used, and all that an attempt without a report may have used. */
const exposed = (held: Held) => total(add(known(held))) + unknown(held) * (held.envelope?.tokensPerAttempt ?? 0);
/** What an operation has cost, and what it still holds. Null when nobody quoted a price. */
function cost(held: Held): { knownMicros: number; heldMicros: number } | null {
  if (!held.envelope) return null;
  const { quote, attempts, tokensPerAttempt } = held.envelope, each = attemptCostMicros(tokensPerAttempt, quote);
  const knownMicros = known(held).reduce((sum, usage) => sum + costMicros(usage, quote), 0);
  return { knownMicros, heldMicros: held.usage || held.released ? 0 : Math.max(unknown(held) * each, attempts * each - knownMicros) };
}

/** What an operation takes: all that it holds until its usage is known, then only what it used, in the same order. Use beyond the hold
 * counts against its month, because it did happen. */
function taken(held: Held): Draw & { over: number } {
  if (!held.usage) {
    if (held.released) return { allowance: 0, credits: [], over: 0 };
    // An attempt may report more than its share while another is still unknown. That is counted at once.
    const over = Math.max(0, exposed(held) - held.maxTokens);
    return { ...held.draw, allowance: held.draw.allowance + over, over };
  }
  let left = total(held.usage);
  const take = (most: number) => { const tokens = Math.min(left, most); left -= tokens; return tokens; };
  const draw = held.released ? { allowance: 0, credits: [] } : held.draw;
  const allowance = take(draw.allowance), credits = draw.credits.map(row => ({ creditId: row.creditId, tokens: take(row.tokens) }));
  return { allowance: allowance + left, credits, over: left };
}

/** The whole ledger, read from the organisation's audit chain. Nothing in it is ever changed. */
function readLedger(state: MemoryStore, organizationId: string) {
  const plans: Plan[] = [], credits = new Map<string, Credit & { reversed: number }>(), operations = new Map<string, Held>();
  const events = state.auditEvents.filter(event => event.organizationId === organizationId && event.subjectType === SUBJECT)
    .sort((left, right) => (left.sequence ?? 0) - (right.sequence ?? 0));
  for (const event of events) {
    const body = event.payload as never, held = operations.get(event.subjectId);
    if (event.kind === "tokens.plan_set") plans.push(body);
    else if (event.kind === "tokens.credit_added") credits.set(event.subjectId, { ...(body as Credit), reversed: 0 });
    else if (event.kind === "tokens.credit_reversed") credits.get(event.subjectId)!.reversed = (body as { tokens: number }).tokens;
    else if (event.kind === "tokens.reserved") operations.set(event.subjectId, { ...(body as Held), userId: event.actorId!, at: new Date(event.createdAt), usage: null, released: false, attempts: [], outcome: null, review: null });
    else if (event.kind === "tokens.used" && held) held.usage = body;
    else if (event.kind === "tokens.released" && held) held.released = true;
    else if (event.kind === "tokens.attempt_started" && held) held.attempts.push({ usage: null, outcome: null });
    else if (event.kind === "tokens.attempt_ended" && held) { const { attempt, ...end } = body as Attempt & { attempt: number }; held.attempts[attempt - 1] = end; }
    else if (event.kind === "tokens.answered" && held) held.outcome = { ...(body as Outcome), at: new Date(event.createdAt) };
    else if (event.kind === "tokens.reviewed" && held) held.review = { ...(body as { accepted: boolean }), at: new Date(event.createdAt) };
  }
  const all = [...operations.values()].map(held => ({ held, taken: taken(held) }));
  return {
    credits, operations, all,
    /** The latest change for this month or an earlier one. Null when the operator has set nothing. */
    plan: (month: string) => plans.reduce<Plan | null>((found, plan) => plan.fromMonth <= month && (!found || plan.fromMonth >= found.fromMonth) ? plan : found, null),
    fromAllowance: (month: string) => all.reduce((sum, row) => sum + (row.held.month === month ? row.taken.allowance : 0), 0),
    creditLeft: (credit: Credit & { reversed: number }) => credit.tokens - credit.reversed
      - all.reduce((sum, row) => sum + row.taken.credits.filter(part => part.creditId === credit.creditId).reduce((part, { tokens }) => part + tokens, 0), 0),
  };
}

const expired = (credit: Credit, at: number) => credit.expiresAt !== null && Date.parse(credit.expiresAt) <= at;

export function tokenReport(state: MemoryStore, organizationId: string, input: unknown, now = Date.now()) {
  const month = Month.parse(input), ledger = readLedger(state, organizationId), plan = ledger.plan(month), used = ledger.fromAllowance(month);
  const rows = ledger.all.filter(row => row.held.month === month), open = ledger.all.filter(row => !row.held.usage && !row.held.released), known = rows.filter(row => row.held.usage);
  const sum = (list: typeof rows, value: (row: typeof rows[number]) => number) => list.reduce((all, row) => all + value(row), 0);
  const by = (key: (held: Held) => string) => [...new Set(known.map(row => key(row.held)))].sort().map(id => {
    const list = known.filter(row => key(row.held) === id);
    return { id, operations: list.length, inputTokens: sum(list, row => row.held.usage!.inputTokens), outputTokens: sum(list, row => row.held.usage!.outputTokens) };
  });
  return immutable({
    month, monthlyTokens: plan?.tokensPerMonth ?? null, remainingTokens: plan ? Math.max(0, plan.tokensPerMonth - used) : null,
    usedTokens: sum(known, row => total(row.held.usage!)), beyondReservedTokens: sum(known, row => row.taken.over),
    // From every month. Neither used nor free: the provider has not said what these used.
    unsettled: open.map(({ held }) => ({ operationKey: held.operationKey, tokens: held.maxTokens, since: held.at.toISOString() })),
    credits: [...ledger.credits.values()].map(credit => ({ creditId: credit.creditId, tokens: credit.tokens, reversedTokens: credit.reversed, remainingTokens: expired(credit, now) ? 0 : ledger.creditLeft(credit), expiresAt: credit.expiresAt })),
    byMember: by(held => held.userId), byProject: by(held => held.projectId), byModel: by(held => held.modelId),
  });
}

/** What assistance took in a month, failed work included. A part that nobody can state yet is null, never zero. */
export function assistanceReport(state: MemoryStore, organizationId: string, input: unknown) {
  const month = Month.parse(input), rows = readLedger(state, organizationId).all.map(row => row.held).filter(held => held.month === month && held.envelope);
  const sum = (value: (held: Held) => number) => rows.reduce((all, held) => all + value(held), 0);
  const accepted = rows.filter(held => held.review?.accepted).length, attempts = sum(held => held.attempts.length), unknownAttempts = sum(unknown);
  const tokens = sum(held => total(add(known(held)))), knownMicros = sum(held => cost(held)!.knownMicros), settled = unknownAttempts === 0;
  const time = (value: (held: Held) => number | null) => { const list = rows.map(value).filter(value => value !== null).sort((a, b) => a - b); return { count: list.length, medianMs: list.length ? list[Math.floor((list.length - 1) / 2)]! : null, maxMs: list.at(-1) ?? null }; };
  return immutable({
    month, requests: rows.length, notCalled: rows.filter(held => held.released).length, attempts, unknownAttempts, supported: rows.filter(held => held.outcome?.status === "supported").length, accepted,
    tokens, costMicros: knownMicros, heldMicros: sum(held => cost(held)!.heldMicros), beyondReservedTokens: sum(held => taken(held).over),
    // Of all requests, also those that failed or were refused after the call.
    tokensPerAccepted: settled && accepted ? Math.ceil(tokens / accepted) : null, costMicrosPerAccepted: settled && accepted ? Math.ceil(knownMicros / accepted) : null,
    queue: time(held => held.outcome?.queueMs ?? null), preparation: time(held => held.outcome?.preparationMs ?? null), inference: time(held => held.outcome?.inferenceMs ?? null),
    review: time(held => held.outcome && held.review ? held.review.at.getTime() - held.outcome.at.getTime() : null),
    // One line for each attempt, for the comparison with the provider's bill. No question, evidence or answer.
    receipts: rows.flatMap(held => held.attempts.map((attempt, index) => ({ operationKey: held.operationKey, attempt: index + 1, outcome: attempt.outcome, usage: attempt.usage, costMicros: attempt.usage ? costMicros(attempt.usage, held.envelope!.quote) : null }))),
  });
}

/** Monthly AI tokens, bought credits and what was used. It holds no price and charges nobody. Each step runs under the organisation's
 * lock, so two requests cannot take the same tokens. */
export function createTokenAllowance(repository: Repository, organizationId: string, options: { now?: () => number } = {}) {
  const now = options.now ?? Date.now;
  const record = (state: MemoryStore, actorId: string | null, kind: string, subjectId: string, payload: Record<string, unknown>) =>
    appendAuditEvent(state, { organizationId, actorId, kind: `tokens.${kind}`, subjectType: SUBJECT, subjectId, createdAt: new Date(now()), payload });
  const step = <T>(work: (state: MemoryStore, ledger: ReturnType<typeof readLedger>) => T) =>
    repository.transaction(organizationId, async state => work(state, readLedger(state, organizationId)));
  const held = (ledger: ReturnType<typeof readLedger>, key: string) => { const found = ledger.operations.get(key); if (!found) throw new Error("operation_unknown"); return found; };
  const attempted = (ledger: ReturnType<typeof readLedger>, key: string) => { const found = held(ledger, key); if (!found.envelope) throw new Error("operation_not_metered"); return { ...found, envelope: found.envelope }; };
  const committed = (ledger: ReturnType<typeof readLedger>, approvalId: string) => ledger.all.reduce((sum, { held }) => {
    const part = held.envelope?.approvalId === approvalId ? cost(held) : null;
    return sum + (part ? part.knownMicros + part.heldMicros : 0);
  }, 0);
  const allowed = (state: MemoryStore, subject: string, projectId: string, permission: string) => {
    const actor = currentPrincipal(state, subject, organizationId);
    const granted = resolveProjectGrants(state, actor, projectId);
    if (!granted.projectIds.includes(projectId) || !granted.permissions.includes(permission)) throw new AccessError(404, "not_found");
    return actor;
  };

  return {
    /** The caller must not call a model unless this answers "reserved": any other answer means that the operation already began. */
    reserve(subject: string, input: unknown) {
      const operation = Operation.parse(input);
      return step<"reserved" | "already_reserved" | "settled" | "released">((state, ledger) => {
        const actor = currentPrincipal(state, subject, organizationId);
        if (!resolveProjectGrants(state, actor, operation.projectId).projectIds.includes(operation.projectId)) throw new AccessError(404, "not_found");
        const known = ledger.operations.get(operation.operationKey);
        if (known) {
          if (known.userId !== actor.userId || canonical(Operation.strip().parse(known)) !== canonical(operation)) throw new Error("operation_conflict");
          return known.usage ? "settled" : known.released ? "released" : "already_reserved";
        }
        const { envelope } = operation;
        if (envelope) {
          allowed(state, subject, operation.projectId, envelope.permission);
          if (operation.maxTokens !== envelope.attempts * envelope.tokensPerAttempt) throw new Error("envelope_mismatch");
          if (committed(ledger, envelope.approvalId) + envelope.attempts * attemptCostMicros(envelope.tokensPerAttempt, envelope.quote) > envelope.costCapMicros) throw new Error("cost_cap_reached");
        }
        const month = monthOf(now()), plan = ledger.plan(month);
        if (!plan) throw new Error("allowance_not_set");
        let left = operation.maxTokens;
        const take = (most: number) => { const tokens = Math.min(left, Math.max(0, most)); left -= tokens; return tokens; };
        const allowance = take(plan.tokensPerMonth - ledger.fromAllowance(month));
        // Then bought credits, the one that expires first at the front.
        const credits = [...ledger.credits.values()].filter(credit => !expired(credit, now()))
          .sort((a, b) => (a.expiresAt ? Date.parse(a.expiresAt) : Infinity) - (b.expiresAt ? Date.parse(b.expiresAt) : Infinity) || (a.creditId < b.creditId ? -1 : 1))
          .map(credit => ({ creditId: credit.creditId, tokens: take(ledger.creditLeft(credit)) })).filter(part => part.tokens > 0);
        if (left > 0) throw new Error("tokens_exhausted");
        record(state, actor.userId, "reserved", operation.operationKey, { ...operation, month, draw: { allowance, credits } });
        return "reserved";
      });
    },
    /** What the provider reported. Repeating it adds nothing. It counts even after a release: the tokens were used. */
    settle(operationKey: string, input: unknown) {
      const usage = Usage.parse(input);
      return step((state, ledger) => {
        const operation = held(ledger, operationKey);
        if (operation.usage) { if (canonical(operation.usage) !== canonical(usage)) throw new Error("usage_conflict"); return; }
        // The total of several attempts is the sum of their reports, never another figure.
        if (operation.envelope) throw new Error("attempts_decide");
        record(state, operation.userId, "used", operationKey, usage);
      });
    },
    /** Only when the provider was never called. A failed or unanswered call may have used tokens and stays unsettled. */
    release(operationKey: string) {
      return step((state, ledger) => {
        const operation = held(ledger, operationKey);
        if (operation.usage) throw new Error("operation_settled");
        if (operation.attempts.length) throw new Error("attempt_started");
        if (!operation.released) record(state, operation.userId, "released", operationKey, {});
      });
    },
    /** Records an attempt before the provider is called, and gives its number. The person's access is read again here. */
    begin(subject: string, operationKey: string) {
      return step((state, ledger) => {
        const operation = attempted(ledger, operationKey), { envelope } = operation;
        if (operation.usage || operation.released || operation.outcome) throw new Error("operation_closed");
        if (allowed(state, subject, operation.projectId, envelope.permission).userId !== operation.userId) throw new AccessError(404, "not_found");
        // An attempt that used more than its share leaves less for the next one.
        if (operation.attempts.length >= envelope.attempts || exposed(operation) + envelope.tokensPerAttempt > operation.maxTokens) throw new Error("attempts_used_up");
        record(state, operation.userId, "attempt_started", operationKey, { attempt: operation.attempts.length + 1 });
        return operation.attempts.length + 1;
      });
    },
    /** How an attempt ended. Without usage it stays unknown and held. A later report completes it, once; another figure is refused. */
    end(operationKey: string, attempt: number, input: unknown) {
      const end = z.object({ outcome: Id, usage: Usage.nullable() }).strict().parse(input);
      return step((state, ledger) => {
        const operation = attempted(ledger, operationKey), current = operation.attempts[attempt - 1];
        if (!current) throw new Error("attempt_unknown");
        if (current.usage) { if (end.usage && canonical(current.usage) !== canonical(end.usage)) throw new Error("usage_conflict"); return; }
        if (current.outcome && !end.usage) return;
        record(state, operation.userId, "attempt_ended", operationKey, { attempt, ...end });
      });
    },
    /** Settles once, when no attempt is left to begin and all have reported. Says if anything is still unknown. */
    close(operationKey: string) {
      return step<"settled" | "released" | "unsettled">((state, ledger) => {
        const operation = attempted(ledger, operationKey);
        if (operation.usage) return "settled";
        if (operation.released) return "released";
        if (!operation.attempts.length) { record(state, operation.userId, "released", operationKey, {}); return "released"; }
        if (unknown(operation)) return "unsettled";
        record(state, operation.userId, "used", operationKey, add(known(operation)));
        return "settled";
      });
    },
    /** What the person was shown and how long each stage took, once. No attempt can begin after it. Never the answer itself. */
    answered(operationKey: string, input: unknown) {
      const ms = z.number().int().min(0).max(1e9), outcome = z.object({ status: Id, queueMs: ms, preparationMs: ms, inferenceMs: ms }).strict().parse(input);
      return step((state, ledger) => { const operation = attempted(ledger, operationKey); if (!operation.outcome) record(state, operation.userId, "answered", operationKey, outcome); });
    },
    /** A person's decision about an answer. The person who asked cannot take it. */
    review(subject: string, operationKey: string, accepted: boolean) {
      return step((state, ledger) => {
        const operation = attempted(ledger, operationKey), actor = allowed(state, subject, operation.projectId, "results:review");
        if (actor.userId === operation.userId) throw new Error("own_request");
        if (operation.outcome?.status !== "supported") throw new Error("nothing_to_review");
        if (operation.review) { if (operation.review.accepted !== accepted) throw new Error("review_conflict"); return; }
        record(state, actor.userId, "reviewed", operationKey, { accepted });
      });
    },
    assistance: (month: string) => step(state => assistanceReport(state, organizationId, month)),
    /** For the operator. A past month never changes. */
    setPlan(input: unknown) {
      const plan = Plan.parse(input);
      return step((state, ledger) => {
        if (plan.fromMonth < monthOf(now())) throw new Error("month_is_past");
        const current = ledger.plan(plan.fromMonth);
        if (!current || canonical(current) !== canonical(plan)) record(state, null, "plan_set", `plan-${plan.fromMonth}`, plan);
      });
    },
    /** For the operator, after the sale was agreed outside the platform. The same credit is never added twice. */
    addCredit(input: unknown) {
      const credit = Credit.parse(input);
      return step((state, ledger) => {
        const known = ledger.credits.get(credit.creditId);
        if (known) { if (canonical(Credit.strip().parse(known)) !== canonical(credit)) throw new Error("credit_conflict"); return; }
        if (expired(credit, now())) throw new Error("credit_expired");
        record(state, null, "credit_added", credit.creditId, credit);
      });
    },
    /** For the operator, after a refund. Takes back what nobody has used or holds, once, and says how much that was. */
    reverseCredit(creditId: string, reference: string) {
      return step((state, ledger) => {
        const credit = ledger.credits.get(creditId);
        if (!credit) throw new Error("credit_unknown");
        if (credit.reversed > 0) return credit.reversed;
        const tokens = ledger.creditLeft(credit);
        if (tokens <= 0) throw new Error("credit_used_up");
        record(state, null, "credit_reversed", creditId, { tokens, reference: Reference.parse(reference) });
        return tokens;
      });
    },
    report: (month: string) => step(state => tokenReport(state, organizationId, month, now())),
    /** Reserves, calls once, and stores what the provider reported. Without a report the tokens stay held. */
    async metered<T>(subject: string, operation: unknown, call: () => Promise<{ value: T; usage: unknown }>): Promise<T> {
      const parsed = Operation.parse(operation);
      if (await this.reserve(subject, parsed) !== "reserved") throw new Error("operation_already_started");
      const { value, usage } = await call();
      const reported = Usage.safeParse(usage);
      if (!reported.success) throw new Error("usage_not_reported");
      await this.settle(parsed.operationKey, reported.data);
      return value;
    },
  };
}
