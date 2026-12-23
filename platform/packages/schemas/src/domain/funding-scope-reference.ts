/** Offline decision reference for #1566. A fixture decision carries no product authority. */
import { z } from "zod";

export const fundingInstruments = ["grant", "research_sponsorship", "task_bounty", "licensing", "loan", "equity"] as const;
const blockedActions = [
  "investor_introduction", "lender_introduction", "personalized_advice", "securities_placement",
  "transaction_fee", "order_routing", "escrow", "payment", "payout", "external_submission", "partner_referral",
] as const;
const actions = ["read", "change", "review", "download", "queue", ...blockedActions] as const;
const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/);
const scope = z.strictObject({
  tenantId: identifier,
  sellerId: identifier,
  institutionId: identifier,
  territory: identifier,
  projectRole: identifier,
  intendedUse: identifier,
  compensation: z.enum(["none", "fixed_service_fee", "transaction_fee"]),
  instrument: z.enum(fundingInstruments),
  action: z.enum(actions),
});
type Scope = z.infer<typeof scope>;

const request = scope.extend({
  mode: z.enum(["isolated_fixture", "pilot", "institutional"]),
  dataClass: z.enum(["synthetic", "customer_financial", "other"]),
  evaluatedOn: z.iso.date(),
});

const decision = z.strictObject({
  revision: identifier,
  context: scope,
  effectiveFrom: z.iso.date(),
  effectiveUntilExclusive: z.iso.date(),
  reviewRef: identifier,
  disposition: z.enum(["allow_fixture_review", "block"]),
}).refine(row => row.effectiveFrom < row.effectiveUntilExclusive);

export type FundingScopeRequest = z.input<typeof request>;
export type FundingScopeRule = z.input<typeof decision>;
type Reason = "invalid_request" | "activity_disabled" | "outside_fixture_scope" | "invalid_policy" |
  "scope_not_reviewed" | "scope_review_inactive" | "scope_review_conflict" | "blocked_by_review" |
  "isolated_review_only";

export type FundingScopeEvidence = {
  outcome: "blocked" | "fixture_review_permitted";
  reason: Reason;
  tenantId: string | null;
  instrument: Scope["instrument"] | null;
  action: Scope["action"] | null;
  evaluatedOn: string | null;
  policyRevision: string | null;
  reviewRef: string | null;
};

function matchingScope(expected: Scope, actual: Scope) {
  return (Object.keys(scope.shape) as (keyof Scope)[]).every(key => expected[key] === actual[key]);
}

/** Use the owner-provided context in a future consumer. Caller-provided context cannot authorize a route. */
export function evaluateFundingScope(input: unknown, policy: unknown): FundingScopeEvidence {
  const parsed = request.safeParse(input);
  const current = parsed.success ? parsed.data : null;
  const evidence = (
    reason: Reason,
    rule?: FundingScopeRule,
  ): FundingScopeEvidence => ({
    outcome: reason === "isolated_review_only" ? "fixture_review_permitted" : "blocked",
    reason,
    tenantId: current?.tenantId ?? null,
    instrument: current?.instrument ?? null,
    action: current?.action ?? null,
    evaluatedOn: current?.evaluatedOn ?? null,
    policyRevision: rule?.revision ?? null,
    reviewRef: rule?.reviewRef ?? null,
  });

  if (!current) return evidence("invalid_request");
  if ((blockedActions as readonly string[]).includes(current.action) || current.compensation === "transaction_fee") {
    return evidence("activity_disabled");
  }
  if (current.mode !== "isolated_fixture" || current.dataClass !== "synthetic" ||
      current.instrument !== "grant" || current.action !== "review" || current.compensation !== "none") {
    return evidence("outside_fixture_scope");
  }

  const rules = z.array(decision).max(1000).safeParse(policy);
  if (!rules.success) return evidence("invalid_policy");
  const matching = rules.data.filter(row => matchingScope(row.context, current));
  if (matching.length === 0) return evidence("scope_not_reviewed");
  const active = matching.filter(row =>
    row.effectiveFrom <= current.evaluatedOn && current.evaluatedOn < row.effectiveUntilExclusive);
  if (active.length === 0) return evidence("scope_review_inactive");
  if (active.length > 1) return evidence("scope_review_conflict");

  const rule = active[0]!;
  return evidence(rule.disposition === "block" ? "blocked_by_review" : "isolated_review_only", rule);
}
