// What the funding scope reference rule (#1566) answers for each kind of funding and each action. The rule is the pure
// function on main in packages/schemas. This file only calls it while the page is built: nothing here is enforced by a
// server, stored, or tied to who is signed in. The product stores no funding policy, so the policy list is empty.
import { evaluateFundingScope, fundingInstruments, type FundingScopeEvidence } from "@gefi/schemas/domain/funding-scope-reference";

export type FundingKind = (typeof fundingInstruments)[number];
type Reason = FundingScopeEvidence["reason"];

export const FUNDING_KIND_LABELS: Record<FundingKind, string> = {
  grant: "Grant",
  research_sponsorship: "R&D sponsorship",
  task_bounty: "Task bounty",
  licensing: "Licensing",
  loan: "Loan",
  equity: "Equity",
};

/** The rule does not export its action list, so the names are kept here. The test proves the rule accepts every one. */
export const FUNDING_ACTIONS = [
  { id: "read", label: "Read" },
  { id: "change", label: "Change" },
  { id: "review", label: "Review" },
  { id: "download", label: "Download" },
  { id: "queue", label: "Queue work" },
  { id: "investor_introduction", label: "Introduce an investor" },
  { id: "lender_introduction", label: "Introduce a lender" },
  { id: "personalized_advice", label: "Give personal advice" },
  { id: "securities_placement", label: "Place securities" },
  { id: "transaction_fee", label: "Charge a fee on a transaction" },
  { id: "order_routing", label: "Route an order" },
  { id: "escrow", label: "Hold money in escrow" },
  { id: "payment", label: "Take a payment" },
  { id: "payout", label: "Pay out" },
  { id: "external_submission", label: "Submit to an outside body" },
  { id: "partner_referral", label: "Refer to a partner" },
] as const;
export type FundingAction = (typeof FUNDING_ACTIONS)[number]["id"];

/** Every answer the rule can give, in plain words. A missing entry is a type error, so a new reason cannot go unexplained. */
export const FUNDING_REASON_TEXT: Record<Reason, { word: "Blocked" | "Not offered" | "Review only"; text: string }> = {
  invalid_request: { word: "Blocked", text: "The request is not in a form the rule accepts." },
  activity_disabled: { word: "Blocked", text: "The rule refuses this activity for every kind of funding and every role." },
  outside_fixture_scope: { word: "Not offered", text: "The rule returns blocked: it covers only the review of an invented grant notice, kept apart from real records." },
  invalid_policy: { word: "Blocked", text: "The policy list is not in a form the rule accepts." },
  scope_not_reviewed: { word: "Blocked", text: "No reviewed policy covers this, and the product stores no funding policy." },
  scope_review_inactive: { word: "Blocked", text: "A policy exists but is not in force on the date evaluated." },
  scope_review_conflict: { word: "Blocked", text: "More than one policy is in force for the same case." },
  blocked_by_review: { word: "Blocked", text: "A reviewed policy blocks this." },
  isolated_review_only: { word: "Review only", text: "A reviewed policy permits review of an invented grant notice, and nothing else." },
};

/**
 * The rule needs these fields to accept a request. They are fixed placeholders, not a stored tenant, institution or
 * territory, and the date is fixed so the page is the same on every build. The test proves the answers do not depend on them.
 */
export const FUNDING_PLACEHOLDERS = {
  tenantId: "placeholder-tenant",
  sellerId: "placeholder-seller",
  institutionId: "placeholder-institution",
  territory: "placeholder-territory",
  projectRole: "placeholder-role",
  intendedUse: "placeholder-use",
  compensation: "none",
  evaluatedOn: "2026-12-25",
} as const;

export const FUNDING_CONTEXTS = [
  { id: "product", label: "The product as it runs", mode: "pilot", dataClass: "customer_financial" },
  { id: "fixture", label: "An invented notice kept apart from real records", mode: "isolated_fixture", dataClass: "synthetic" },
] as const;
export type FundingContext = (typeof FUNDING_CONTEXTS)[number];

export function fundingScopeAnswer(context: FundingContext, instrument: FundingKind, action: FundingAction, overrides: Record<string, string> = {}): FundingScopeEvidence {
  // The empty list is the product's stored policy: there is none.
  return evaluateFundingScope({ ...FUNDING_PLACEHOLDERS, ...overrides, mode: context.mode, dataClass: context.dataClass, instrument, action }, []);
}

export type FundingScopeRow = {
  kind: FundingKind; label: string;
  /** Count of actions per answer, and the action labels behind each count. */
  answers: { reason: Reason; word: string; text: string; actions: string[] }[];
};

function rows(context: FundingContext): FundingScopeRow[] {
  return fundingInstruments.map((kind) => {
    const byReason = new Map<Reason, string[]>();
    for (const action of FUNDING_ACTIONS) {
      const evidence = fundingScopeAnswer(context, kind, action.id);
      // Nothing on main stores a policy, so the rule can never permit anything from this page. If it ever did, the page
      // would be showing a permission no server gave: refuse to build instead.
      if (evidence.outcome !== "blocked") throw new Error("The funding scope rule returned a permission that no stored policy supports.");
      byReason.set(evidence.reason, [...(byReason.get(evidence.reason) ?? []), action.label]);
    }
    return { kind, label: FUNDING_KIND_LABELS[kind],
      answers: [...byReason].map(([reason, actions]) => ({ reason, ...FUNDING_REASON_TEXT[reason], actions })) };
  });
}

export function readFundingScope() {
  try {
    const contexts = FUNDING_CONTEXTS.map((context) => ({ ...context, rows: rows(context) }));
    const blocked = FUNDING_ACTIONS.filter((action) => fundingScopeAnswer(FUNDING_CONTEXTS[0], "grant", action.id).reason === "activity_disabled").map((action) => action.label);
    return { kind: "ready" as const, contexts, blocked, kinds: fundingInstruments.length, actions: FUNDING_ACTIONS.length, evaluatedOn: FUNDING_PLACEHOLDERS.evaluatedOn };
  } catch (error) {
    return { kind: "unavailable" as const, message: error instanceof Error ? error.message : "The funding scope rule could not be read." };
  }
}

/** What a partner referral would need first, from platform/docs/financial/funding-scope-reference.md. None exists. */
export const PARTNER_REFERRAL_NEEDS = [
  "A separately approved decision for that activity, institution and territory",
  "Evidence that the partner is authorised",
  "Fees and conflicts of interest on record",
  "Consent from the person whose details would be passed on",
  "A named party responsible for complaints",
  "The smallest set of data that may be passed on",
  "A way to suspend the route",
] as const;

/** Shown as text with a reason, never as a control. */
export const FUNDING_SCOPE_UNAVAILABLE = [
  { name: "Ask for a scope review", reason: "Unavailable. No route receives such a request, and who decides is not settled." },
  { name: "Refer to a partner", reason: "Closed. The rule refuses it for every role, and none of the things listed below exists." },
  { name: "Store or change a funding policy", reason: "Unavailable. No service stores a policy, a decision or an audit record for this rule." },
] as const;
