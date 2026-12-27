import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore, Repository } from "@gefi/db";
import { Digest, Id } from "@gefi/schemas/domain/common";
import { Usage, type RateCard } from "@gefi/schemas/domain/compute-quote";
import { JobSpec } from "@gefi/schemas/domain/jobs";
import { z } from "zod";
import type { Principal } from "./authorization.js";
import { createDomainAccess, type VerifiedDomainPrincipal } from "./domain-access.js";
import type { AppEnv } from "./index.js";
import { resolveProjectGrants } from "./project-admission.js";
import { committedMinor, CostEntry, createSpendCap, spendEvents, type SpendCapServices } from "./spend-cap.js";

export type SpendingOptions = {
  /** The card in force, or null. Only a synthetic card is accepted until the owner decides on prices (#1255). */
  rateCard(): RateCard | null;
  quoteValidMs?: number;
  now?: () => number;
};

const Minor = z.string().max(18).regex(/^(0|[1-9][0-9]*)$/), Currency = z.string().regex(/^[A-Z]{3}$/);
/** `expectedLimitMinor` is the limit the caller last saw, or null for none, so that nobody overwrites a change they have not seen. */
export const BudgetChange = z.object({ limitMinor: Minor, expectedLimitMinor: Minor.nullable() }).strict();
const CapApproval = z.object({ quoteDigest: Digest, amountMinor: Minor, currency: Currency }).strict();
const QuoteRequest = z.object({ job: JobSpec, purpose: Id, expected: Usage }).strict();
const Invoice = z.object({ lines: z.array(z.object({ reference: Id, currency: Currency, amountMinor: z.string().max(19).regex(/^(0|-?[1-9][0-9]*)$/) }).strict()).max(500) }).strict();

const isBudgetOwner = (principal: Pick<Principal, "role">) => principal.role === "owner" || principal.role === "admin";
const budgets = (state: MemoryStore, organizationId: string, currency?: string) => spendEvents<{ limitMinor: string }>(state, organizationId, "budget_set", currency);

/** What `createSpendCap` needs, from the stored budget and the project's grants. A job coordinator that takes its `approveRun`
 * from a spend cap with these services spends from the same budget as the routes below. */
export const storedSpendServices = (organizationId: string, options: SpendingOptions): SpendCapServices => ({
  resolveGrants: resolveProjectGrants, isBudgetOwner: (_state, principal) => isBudgetOwner(principal),
  budgetMinor: (state, currency) => budgets(state, organizationId, currency).at(-1)?.limitMinor ?? null,
  rateCard: options.rateCard, quoteValidMs: options.quoteValidMs ?? 15 * 60_000, now: options.now,
});

/** What an organisation may commit in each currency. Every change is an event in its audit chain, and nothing is overwritten. */
export function createSpendingBudgets(repository: Repository, verified: VerifiedDomainPrincipal, now: () => number = Date.now) {
  if (repository.kind !== "postgres") throw new Error("job_storage_required");
  const { organizationId } = verified, access = createDomainAccess(repository, verified, resolveProjectGrants);
  const transaction = <T>(work: (state: MemoryStore, principal: Principal) => T) => access(async (state, _access, principal) => {
    if (!isBudgetOwner(principal)) throw new Error("budget_owner_required");
    return work(state, principal);
  });
  const view = (state: MemoryStore, currency: string) => {
    const last = budgets(state, organizationId, currency).at(-1)!, committed = committedMinor(state, organizationId, currency), left = BigInt(last.limitMinor) - committed;
    return { currency, limitMinor: last.limitMinor, committedMinor: String(committed), availableMinor: String(left > 0n ? left : 0n), setBy: last.actorId, setAt: last.at };
  };
  return {
    list: () => transaction(state => ({ budgets: [...new Set(budgets(state, organizationId).map(row => row.jobId))].sort().map(currency => view(state, currency)) })),
    /** A limit under what is already committed is allowed: running jobs keep their funds, and no new job gets any. */
    set: (currency: string, change: z.infer<typeof BudgetChange>) => transaction((state, principal) => {
      const current = budgets(state, organizationId, currency).at(-1)?.limitMinor ?? null;
      if (current !== change.limitMinor) { // Repeating a change that was made adds nothing.
        if (current !== change.expectedLimitMinor) throw new Error("budget_changed");
        appendAuditEvent(state, { organizationId, actorId: principal.userId, kind: "spend.budget_set", subjectType: "spending_budget", subjectId: currency, createdAt: new Date(now()),
          payload: { limitMinor: change.limitMinor, previousMinor: current } });
      }
      return view(state, currency);
    }),
  };
}

const CONFLICTS = new Set(["budget_changed", "quote_expired", "cap_mismatch", "cost_conflict", "currency_mismatch", "amended_cost_unknown", "negative_cost", "worker_stop_unconfirmed", "cost_unknown",
  "duplicate_invoice_line", "rate_unavailable", "estimate_exceeds_ceiling", "estimate_exceeds_cap", "cap_not_in_minor_units"]);

/** Budgets, quotes, caps and costs over HTTP (#1523). It records what work may cost and did cost. It never charges anybody. */
export function registerSpendRoutes(app: Hono<AppEnv>, repository: Repository, options: SpendingOptions = { rateCard: () => null }) {
  type Spend = ReturnType<typeof createSpendCap>;
  type Target = { scope: { tenantId: string; projectId: string }; id: string };
  const answer = async (c: Context<AppEnv>, work: (principal: Principal) => Promise<object | void>, status: 200 | 201 = 200) => {
    c.header("Cache-Control", "private, no-store");
    const principal = c.get("principal");
    if (!principal || repository.kind !== "postgres") return c.json({ error: "spending_unavailable" }, 503);
    try {
      return c.json(await work(principal) ?? { recorded: true }, status);
    } catch (error) {
      if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: "invalid_spending_request" }, 400);
      const code = error instanceof Error ? error.message : "";
      if (code === "not_found") return c.json({ error: code }, 404);
      if (code === "budget_owner_required") return c.json({ error: code }, 403);
      if (CONFLICTS.has(code)) return c.json({ error: code }, 409);
      return c.json({ error: code === "rate_card_unavailable" ? code : "spending_unavailable" }, 503);
    }
  };
  const job = (c: Context<AppEnv>, work: (spend: Spend, target: Target) => Promise<object | void>, status?: 200 | 201) => answer(c, principal => {
    const target = { scope: { tenantId: principal.organizationId, projectId: Id.parse(c.req.param("projectId")) }, id: Id.parse(c.req.param("jobId")) };
    return work(createSpendCap(repository, principal, storedSpendServices(principal.organizationId, options)), target);
  }, status);

  app.use("/v1/spending-budgets/*", bodyLimit({ maxSize: 4 * 1024, onError: c => c.json({ error: "spending_payload_too_large" }, 413) }));
  app.use("/v1/projects/:projectId/jobs/:jobId/spending/*", bodyLimit({ maxSize: 128 * 1024, onError: c => c.json({ error: "spending_payload_too_large" }, 413) }));
  app.get("/v1/spending-budgets", c => answer(c, principal => createSpendingBudgets(repository, principal, options.now).list()));
  app.put("/v1/spending-budgets/:currency", c => answer(c, async principal =>
    createSpendingBudgets(repository, principal, options.now).set(Currency.parse(c.req.param("currency")), BudgetChange.parse(await c.req.json()))));

  const path = "/v1/projects/:projectId/jobs/:jobId/spending";
  app.get(path, c => job(c, (spend, { scope, id }) => spend.summary(scope, id)));
  app.post(`${path}/quotes`, c => job(c, async (spend, { scope, id }) => {
    const { job: spec, purpose, expected } = QuoteRequest.parse(await c.req.json());
    if (spec.id !== id || spec.scope.projectId !== scope.projectId || spec.scope.tenantId !== scope.tenantId) throw new Error("not_found");
    return spend.quote(spec, purpose, expected);
  }, 201));
  app.post(`${path}/approvals`, c => job(c, async (spend, { scope, id }) => {
    const { quoteDigest, ...cap } = CapApproval.parse(await c.req.json());
    await spend.approve(scope, id, quoteDigest, cap);
  }));
  app.post(`${path}/costs`, c => job(c, async (spend, { scope, id }) => spend.recordCost(scope, id, CostEntry.parse(await c.req.json()))));
  app.post(`${path}/settlement`, c => job(c, (spend, { scope, id }) => spend.settle(scope, id)));
  app.post(`${path}/invoice-comparisons`, c => job(c, async (spend, { scope, id }) => spend.compareInvoice(scope, id, Invoice.parse(await c.req.json()).lines)));
}
