import { createHash } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore, Repository } from "@gefi/db";
import { authorize, canonical, Id, immutable, type Scope } from "@gefi/schemas/domain/common";
import { ComputeQuote, quoteJob, type RateCard, type Usage } from "@gefi/schemas/domain/compute-quote";
import { JobSpec, type JobStage } from "@gefi/schemas/domain/jobs";
import { RunManifest } from "@gefi/schemas/domain/manifests";
import { z } from "zod";
import type { Principal } from "./authorization.js";
import { createDomainAccess, scopedDomainId, type DomainGrants, type VerifiedDomainPrincipal } from "./domain-access.js";
import type { JobServices } from "./durable-jobs.js";

export type SpendCapServices = {
  resolveGrants: DomainGrants;
  /** The person who may approve a cap for this project. */
  isBudgetOwner(state: MemoryStore, principal: Principal, scope: Scope): boolean;
  /** What the organisation may commit in one currency, in minor units. Null when nobody has set it. */
  budgetMinor(state: MemoryStore, currency: string): string | null;
  /** The card in force, or null. */
  rateCard(): RateCard | null;
  quoteValidMs: number;
  now?: () => number;
};
/** One cost that a provider reported for one attempt. A correction names the entry that it amends and may be negative. */
export const CostEntry = z.object({ reference: Id, attemptId: Id, currency: z.string().regex(/^[A-Z]{3}$/), amountMinor: z.string().max(30).regex(/^(0|-?[1-9][0-9]*)$/), amends: Id.nullable() }).strict()
  .refine(entry => entry.amends !== null || !entry.amountMinor.startsWith("-"), "negative_cost");
export type CostEntry = z.infer<typeof CostEntry>;
type Reservation = { quoteDigest: string; capMinor: string; currency: string };
type Settlement = { costMinor: string; releasedMinor: string; overCapMinor: string; currency: string };
export type SpendSummary = { currency: string; estimateMinor: string; capMinor: string | null; reservedMinor: string; costMinor: string | null; adjustmentsMinor: string | null };

const sha = (domain: string, value: unknown) => createHash("sha256").update(`gefi/domain/v1/${domain}\0${canonical(value)}`).digest("hex");
const sum = (values: readonly string[]) => values.reduce((total, value) => total + BigInt(value), 0n);

/** The organisation's `spend.*` audit events of one kind, oldest first. */
export const spendEvents = <T>(state: MemoryStore, organizationId: string, kind: string, subjectId?: string) => state.auditEvents
  .filter(event => event.organizationId === organizationId && event.kind === `spend.${kind}` && (subjectId === undefined || event.subjectId === subjectId))
  .sort((left, right) => (left.sequence ?? 0) - (right.sequence ?? 0)).map(event => ({ jobId: event.subjectId, at: event.createdAt, actorId: event.actorId, ...(event.payload as T) }));
/** What the organisation has committed in one currency: the cap of a job until it is settled, and what it really cost after that. */
export function committedMinor(state: MemoryStore, organizationId: string, currency: string) {
  return spendEvents<Reservation>(state, organizationId, "reserved").filter(row => row.currency === currency).reduce((total, row) => {
    const settled = spendEvents<Settlement>(state, organizationId, "settled", row.jobId)[0];
    const late = sum(spendEvents<{ entry: CostEntry }>(state, organizationId, "adjusted", row.jobId).map(event => event.entry.amountMinor));
    return total + (settled ? BigInt(settled.costMinor) + late : BigInt(row.capMinor));
  }, 0n);
}

/** Quote, approved cap, reservation and cost of a job (#1523). The record is the organisation's audit chain, so nothing here is
 * ever changed, and every step runs under the tenant lock that the job coordinator uses. It records costs. It never charges. */
export function createSpendCap(repository: Repository, verified: VerifiedDomainPrincipal, services: SpendCapServices) {
  if (repository.kind !== "postgres") throw new Error("job_storage_required");
  const { organizationId } = verified, now = services.now ?? Date.now, transaction = createDomainAccess(repository, verified, services.resolveGrants);
  const find = <T>(state: MemoryStore, kind: string, jobId?: string) => spendEvents<T>(state, organizationId, kind, jobId);
  const record = (state: MemoryStore, principal: Principal, kind: string, jobId: string, payload: Record<string, unknown>) =>
    appendAuditEvent(state, { organizationId, actorId: principal.userId, kind: `spend.${kind}`, subjectType: "job", subjectId: jobId, createdAt: new Date(now()), payload });

  const quotes = (state: MemoryStore, jobId: string) => find<{ quote: ComputeQuote; quoteDigest: string }>(state, "quoted", jobId);
  const reservation = (state: MemoryStore, jobId: string) => find<Reservation>(state, "reserved", jobId)[0];
  const settlement = (state: MemoryStore, jobId: string) => find<Settlement>(state, "settled", jobId)[0];
  const costs = (state: MemoryStore, jobId: string) => find<{ entry: CostEntry }>(state, "cost_recorded", jobId).map(event => event.entry);
  const adjustments = (state: MemoryStore, jobId: string) => find<{ entry: CostEntry }>(state, "adjusted", jobId).map(event => event.entry);
  /** A quote for exactly this job, with a cap that the budget owner approved and that has not expired. */
  function approved(state: MemoryStore, jobId: string, specDigest: string) {
    const approvals = new Set(find<{ quoteDigest: string }>(state, "cap_approved", jobId).map(row => row.quoteDigest));
    return quotes(state, jobId).find(({ quote, quoteDigest }) => quote.specDigest === specDigest && approvals.has(quoteDigest) && now() < Date.parse(quote.expiresAt));
  }

  /** For `JobServices`. The coordinator calls it before it takes a slot, in the same transaction, so a job gets both its funds
   * and its slot or neither. */
  const approveRun: JobServices["approveRun"] = (state, spec, principal) => {
    if (spec.scope.tenantId !== organizationId || principal.organizationId !== organizationId) return false;
    const jobId = scopedDomainId(spec.scope.projectId, spec.id), row = state.durableJobs.find(row => row.id === jobId);
    if (reservation(state, jobId)) return !settlement(state, jobId); // A retry uses the funds that its job already holds.
    if (row && (row.body as { stage: JobStage }).stage !== "queued") return false;
    const found = approved(state, jobId, sha("job-spec", spec));
    if (!found) return false;
    const { capMinor, currency } = found.quote, budget = services.budgetMinor(state, currency);
    if (budget === null || committedMinor(state, organizationId, currency) + BigInt(capMinor) > BigInt(budget)) return false;
    if (row) record(state, principal, "reserved", jobId, { quoteDigest: found.quoteDigest, capMinor, currency } satisfies Reservation);
    return true;
  };

  return {
    approveRun,
    /** Prices a job that has not been submitted yet. Each call adds a quote, and none replaces an earlier one. */
    async quote(input: unknown, purpose: string, expected: Usage) {
      const spec = immutable(JobSpec.parse(input)), { projectId } = spec.scope;
      return transaction(async (state, access, principal) => {
        authorize(access, spec.scope, "jobs:write");
        const row = state.runManifests.find(row => row.projectId === projectId && row.id === spec.manifestId);
        if (!row) throw new Error("not_found");
        const { modelVersionId, datasets } = RunManifest.parse(row.manifest).body, card = services.rateCard();
        const quote = quoteJob({ spec, specDigest: sha("job-spec", spec), modelVersionId, datasets, purpose, card, cardDigest: sha("rate-card", card), expected, now: now(), validForMs: services.quoteValidMs });
        const quoteDigest = sha("compute-quote", quote);
        record(state, principal, "quoted", scopedDomainId(projectId, spec.id), { quoteDigest, quote });
        return { quote, quoteDigest };
      }, projectId);
    },
    /** The budget owner repeats the cap, so an approval cannot be given for an amount that was not seen. */
    approve(scope: Scope, id: string, quoteDigest: string, cap: { amountMinor: string; currency: string }) {
      return transaction(async (state, access, principal) => {
        authorize(access, scope, "runs:read");
        const jobId = scopedDomainId(scope.projectId, Id.parse(id)), found = quotes(state, jobId).find(row => row.quoteDigest === quoteDigest);
        if (!found) throw new Error("not_found");
        if (services.isBudgetOwner(state, principal, scope) !== true) throw new Error("budget_owner_required");
        const { quote } = found;
        if (now() >= Date.parse(quote.expiresAt)) throw new Error("quote_expired");
        if (cap.amountMinor !== quote.capMinor || cap.currency !== quote.currency) throw new Error("cap_mismatch");
        if (!find<{ quoteDigest: string }>(state, "cap_approved", jobId).some(row => row.quoteDigest === quoteDigest)) {
          record(state, principal, "cap_approved", jobId, { quoteDigest, capMinor: quote.capMinor, currency: quote.currency, expiresAt: quote.expiresAt });
        }
      }, scope.projectId);
    },
    /** Keeps every cost of every attempt. A repeated report adds nothing. After the settlement it becomes a separate adjustment. */
    async recordCost(scope: Scope, id: string, input: unknown) {
      const entry = CostEntry.parse(input);
      return transaction(async (state, access, principal) => {
        authorize(access, scope, "jobs:recover");
        const jobId = scopedDomainId(scope.projectId, Id.parse(id)), held = reservation(state, jobId);
        if (!held || !state.jobAttemptBindings.some(row => row.jobId === jobId && row.id === scopedDomainId(scope.projectId, entry.attemptId))) throw new Error("not_found");
        const known = [...costs(state, jobId), ...adjustments(state, jobId)], same = known.find(other => other.reference === entry.reference);
        if (same) {
          if (canonical(same) !== canonical(entry)) throw new Error("cost_conflict");
          return;
        }
        if (entry.currency !== held.currency) throw new Error("currency_mismatch");
        if (entry.amends !== null) {
          if (!known.some(other => other.reference === entry.amends && other.amends === null && other.attemptId === entry.attemptId)) throw new Error("amended_cost_unknown");
          const left = sum(known.filter(other => other.reference === entry.amends || other.amends === entry.amends).map(other => other.amountMinor));
          if (left + BigInt(entry.amountMinor) < 0n) throw new Error("negative_cost");
        }
        record(state, principal, settlement(state, jobId) ? "adjusted" : "cost_recorded", jobId, { entry });
      }, scope.projectId);
    },
    /** One settlement per job, after its last attempt has stopped and every attempt has a cost. The rest of the cap is released. */
    settle(scope: Scope, id: string): Promise<Settlement> {
      return transaction(async (state, access, principal) => {
        authorize(access, scope, "jobs:recover");
        const jobId = scopedDomainId(scope.projectId, Id.parse(id)), row = state.durableJobs.find(row => row.id === jobId), held = reservation(state, jobId);
        if (!row || !held) throw new Error("not_found");
        const previous = settlement(state, jobId);
        if (previous) return immutable({ costMinor: previous.costMinor, releasedMinor: previous.releasedMinor, overCapMinor: previous.overCapMinor, currency: previous.currency });
        const { stage, leaseUntil } = row.body as { stage: JobStage; leaseUntil: string | null };
        if (!["completed", "failed", "canceled"].includes(stage) || leaseUntil !== null) throw new Error("worker_stop_unconfirmed");
        const entries = costs(state, jobId), attempts = state.jobAttemptBindings.filter(row => row.jobId === jobId);
        if (attempts.some(attempt => !entries.some(entry => scopedDomainId(scope.projectId, entry.attemptId) === attempt.id))) throw new Error("cost_unknown");
        const cost = sum(entries.map(entry => entry.amountMinor)), cap = BigInt(held.capMinor), over = cost > cap ? cost - cap : 0n;
        const settled: Settlement = { costMinor: String(cost), releasedMinor: String(over > 0n ? 0n : cap - cost), overCapMinor: String(over), currency: held.currency };
        record(state, principal, "settled", jobId, settled);
        return immutable(settled);
      }, scope.projectId);
    },
    /** Each amount on its own. `costMinor` is null until the job is settled. */
    summary(scope: Scope, id: string): Promise<SpendSummary> {
      return transaction(async (state, access) => {
        authorize(access, scope, "runs:read");
        const jobId = scopedDomainId(scope.projectId, Id.parse(id)), held = reservation(state, jobId), settled = settlement(state, jobId), all = quotes(state, jobId);
        const approvals = new Set(find<{ quoteDigest: string }>(state, "cap_approved", jobId).map(row => row.quoteDigest));
        const shown = all.find(row => row.quoteDigest === held?.quoteDigest) ?? all.filter(row => approvals.has(row.quoteDigest)).at(-1) ?? all.at(-1);
        if (!shown) throw new Error("not_found");
        return immutable({ currency: shown.quote.currency, estimateMinor: shown.quote.estimateMinor, capMinor: approvals.has(shown.quoteDigest) ? shown.quote.capMinor : null,
          reservedMinor: held && !settled ? held.capMinor : "0", costMinor: settled?.costMinor ?? null, adjustmentsMinor: settled ? String(sum(adjustments(state, jobId).map(entry => entry.amountMinor))) : null });
      }, scope.projectId);
    },
    /** Compares a provider's invoice with the recorded costs. It changes nothing and pays nothing. */
    compareInvoice(scope: Scope, id: string, lines: readonly { reference: string; currency: string; amountMinor: string }[]) {
      return transaction(async (state, access) => {
        authorize(access, scope, "jobs:recover");
        const jobId = scopedDomainId(scope.projectId, Id.parse(id)), known = [...costs(state, jobId), ...adjustments(state, jobId)];
        if (!reservation(state, jobId)) throw new Error("not_found"); // An empty invoice must not match a job that never ran.
        const recorded = (reference: string) => {
          const entries = known.filter(entry => entry.reference === reference || entry.amends === reference);
          return entries.length === 0 ? null : { amountMinor: String(sum(entries.map(entry => entry.amountMinor))), currency: entries[0]!.currency };
        };
        if (new Set(lines.map(line => line.reference)).size !== lines.length) throw new Error("duplicate_invoice_line");
        const originals = known.filter(entry => entry.amends === null).map(entry => entry.reference);
        const differences = [...new Set([...lines.map(line => line.reference), ...originals])].flatMap(reference => {
          const line = lines.find(line => line.reference === reference), ours = recorded(reference);
          return line && ours && line.currency === ours.currency && BigInt(line.amountMinor) === BigInt(ours.amountMinor) ? []
            : [{ reference, invoiced: line ? { amountMinor: line.amountMinor, currency: line.currency } : null, recorded: ours }];
        });
        return immutable({ matches: differences.length === 0, differences });
      }, scope.projectId);
    },
  };
}
