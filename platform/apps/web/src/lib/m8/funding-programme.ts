/**
 * Funding instruments, fixtures and a simulated bounty lifecycle (#110).
 *
 * Every amount is integer cents and every total is derived from the fixture
 * rows below, never typed in. Nothing here moves, escrows, collects or pays
 * money: "committed" means demo pledges with a draft agreement, and available
 * and paid stay at zero because collection and payout are not implemented.
 */
import { formatUsdCents } from "./funding-brief";

export const DEMO_TODAY = "2026-12-01";

export type InstrumentKey = "rd_sponsorship" | "task_bounty" | "licence_revenue" | "investment";
export type InstrumentView = Readonly<{
  key: InstrumentKey;
  label: string;
  status: string;
  pays: string;
  notThis: string;
  unavailable: readonly string[];
}>;

export const INSTRUMENT_VIEWS: readonly InstrumentView[] = [
  {
    key: "rd_sponsorship",
    label: "R&D sponsorship or grant",
    status: "Demo fixtures",
    pays: "A sponsor funds a project's research milestones, released per milestone after review.",
    notThis: "Not an investment: no equity, no interest and no expected return.",
    unavailable: ["Collecting pledges", "Escrow", "Milestone payouts", "Refunds"],
  },
  {
    key: "task_bounty",
    label: "Task bounty",
    status: "Demo fixtures and a simulated journey",
    pays: "A fixed reward for one defined deliverable that passes review.",
    notThis: "Not employment or an investment. A completed task gets a review outcome before any reward state.",
    unavailable: ["Escrowing the reward", "Paying the contributor", "Sending notifications"],
  },
  {
    key: "licence_revenue",
    label: "Licence revenue",
    status: "Planned",
    pays: "Earned when others license a published model or dataset under its terms.",
    notThis: "Not a sponsorship: nobody funds work in advance.",
    unavailable: ["Usage metering", "Revenue statements", "Payouts"],
  },
  {
    key: "investment",
    label: "Investment product",
    status: "Planned · undefined",
    pays: "Undefined. No instrument, legal framework, payment flow or backend exists.",
    notThis: "GeFi offers no investment and no return of any kind.",
    unavailable: ["Any contribution", "Any return figure", "Wallets or blockchain transactions"],
  },
];

/** What must be defined before an investment branch can be designed. Shown verbatim. */
export const INVESTMENT_PREREQUISITES = [
  "The legal instrument and who issues it",
  "The regulatory framework and eligible investors",
  "Risk disclosures and a supported, scoped return methodology",
  "Payment, custody and refund flow",
  "An authorized backend service with audit records",
] as const;

// ---------------------------------------------------------------- sponsorship

export type Milestone = Readonly<{ id: string; title: string; budgetCents: number; due: string; state: "delivered" | "in_progress" | "planned" }>;
export type Pledge = Readonly<{ id: string; sponsor: string; amountCents: number; agreement: "draft" | "none" }>;
export type Sponsorship = Readonly<{
  id: string;
  title: string;
  owner: string;
  useOfFunds: string;
  milestones: readonly Milestone[];
  pledges: readonly Pledge[];
  collectedCents: number;
  paidCents: number;
  reporting: string;
  refunds: string;
}>;

export const SPONSORSHIP: Sponsorship = {
  id: "FND-0003",
  title: "Open runway templates",
  owner: "Ana Ribeiro (demo)",
  useOfFunds: "Three template families: DCF, three-statement and loan schedule",
  milestones: [
    { id: "M1", title: "DCF template", budgetCents: 1_000_000, due: "2026-11-18", state: "delivered" },
    { id: "M2", title: "Three-statement template", budgetCents: 1_000_000, due: "2026-12-20", state: "in_progress" },
    { id: "M3", title: "Loan schedule template", budgetCents: 1_000_000, due: "2027-02-26", state: "planned" },
  ],
  pledges: [
    { id: "PLG-01", sponsor: "Northwind Analytics (demo)", amountCents: 500_000, agreement: "draft" },
    { id: "PLG-02", sponsor: "Harbor Credit Union (demo)", amountCents: 500_000, agreement: "draft" },
    { id: "PLG-03", sponsor: "Individual sponsor (demo)", amountCents: 250_000, agreement: "draft" },
    { id: "PLG-04", sponsor: "Atlas Ventures (demo)", amountCents: 750_000, agreement: "none" },
  ],
  collectedCents: 0,
  paidCents: 0,
  reporting: "Owner posts a milestone report with linked runs before each review",
  refunds: "Not defined yet",
};

export type AmountRow = Readonly<{ key: "target" | "committed" | "available" | "paid"; label: string; cents: number; definition: string }>;

export function sponsorshipAmounts(project: Sponsorship) {
  const target = project.milestones.reduce((sum, m) => sum + m.budgetCents, 0);
  const signed = project.pledges.filter((p) => p.agreement === "draft");
  const committed = signed.reduce((sum, p) => sum + p.amountCents, 0);
  const unsigned = project.pledges.filter((p) => p.agreement === "none");
  const available = project.collectedCents - project.paidCents;
  const rows: AmountRow[] = [
    { key: "target", label: "Target", cents: target, definition: `Sum of the ${project.milestones.length} milestone budgets.` },
    { key: "committed", label: "Committed", cents: committed, definition: `${signed.length} demo pledges with a draft agreement. Not collected.` },
    { key: "available", label: "Available", cents: available, definition: "Collected and not yet paid out. Collection is not implemented." },
    { key: "paid", label: "Paid", cents: project.paidCents, definition: "Paid out against delivered milestones. Payouts are not implemented." },
  ];
  const checks = [
    {
      label: "Every pledge is counted once: committed plus pledges without an agreement equals all pledges",
      holds: new Set(project.pledges.map((pledge) => pledge.id)).size === project.pledges.length &&
        committed + unsigned.reduce((sum, p) => sum + p.amountCents, 0) === project.pledges.reduce((sum, p) => sum + p.amountCents, 0),
    },
    { label: "Committed does not exceed target", holds: committed <= target },
    { label: "Available plus paid does not exceed committed", holds: available + project.paidCents <= committed },
    { label: "Nothing is available or paid while collection and payouts are unavailable", holds: available === 0 && project.paidCents === 0 },
  ];
  return {
    rows,
    checks,
    committedShare: target ? Math.round((committed / target) * 100) : 0,
    excluded: unsigned.map((p) => ({ id: p.id, sponsor: p.sponsor, cents: p.amountCents })),
  };
}

// ---------------------------------------------------------------- bounties

export type BountyStatus =
  | "draft" | "open" | "claimed" | "submitted" | "changes_requested"
  | "accepted" | "rejected" | "disputed" | "withdrawn" | "deadline_passed";

export const STATUS_LABEL: Record<BountyStatus, string> = {
  draft: "Draft · not posted",
  open: "Open for claims",
  claimed: "Claimed",
  submitted: "Submission in review",
  changes_requested: "Changes requested",
  accepted: "Accepted",
  rejected: "Rejected",
  disputed: "Disputed",
  withdrawn: "Withdrawn",
  deadline_passed: "Deadline passed",
};

export type Bounty = Readonly<{
  id: string;
  title: string;
  sponsor: string;
  budgetCents: number;
  deadline: string;
  claim: "exclusive" | "competitive";
  eligibility: string;
  deliverables: string;
  evaluation: string;
  acceptance: string;
  rights: string;
  disputes: string;
  status: BountyStatus;
  claimant?: string;
  note?: string;
}>;

const NORTHWIND = "Northwind Analytics (demo)";
// Fixed simulation policy from the shared fixture terms below, not a service authorization.
const MAX_CHANGE_REQUESTS = 1;
const SHARED = {
  sponsor: NORTHWIND,
  claim: "exclusive" as const,
  eligibility: "Members of Northwind Analytics",
  rights: "Contributor licenses the code under Apache-2.0; Northwind keeps its data",
  disputes: "One change request, then a second reviewer within 5 business days",
};

export const BOUNTIES: readonly Bounty[] = [
  {
    ...SHARED,
    id: "BNT-0004",
    title: "FX revaluation step for DS-0102",
    budgetCents: 250_000,
    deadline: "2026-11-01",
    deliverables: "Revaluation node with a reconciliation test",
    evaluation: "Public test set",
    acceptance: "C-01 passes on a reproduced run",
    status: "deadline_passed",
    note: "Closed unclaimed on 1 Nov 2026.",
  },
  {
    ...SHARED,
    id: "BNT-0005",
    title: "Seasonality presets for the cash-flow template",
    budgetCents: 150_000,
    deadline: "2026-12-20",
    deliverables: "Three preset files with documentation",
    evaluation: "Public test set",
    acceptance: "Presets load and reproduce the published example",
    status: "withdrawn",
    note: "Sponsor withdrew it before any claim; reason recorded. No money was involved.",
  },
  {
    ...SHARED,
    id: "BNT-0007",
    title: "Receivables-lag step for the cash-flow template",
    budgetCents: 400_000,
    deadline: "2026-12-15",
    deliverables: "Pull request to gefi-models, formula spec and reconciliation test",
    evaluation: "Private test set held by the sponsor",
    acceptance: "Re-running RUN-2291 inputs reproduces lag-adjusted closing cash within USD 1; C-01 passes",
    status: "submitted",
    claimant: "Mateo Silva (demo)",
  },
  {
    ...SHARED,
    id: "BNT-0008",
    title: "Covenant test for the loan schedule",
    budgetCents: 300_000,
    deadline: "2026-12-15",
    deliverables: "Covenant check with failing and passing examples",
    evaluation: "Public test set",
    acceptance: "All four covenant examples classify correctly",
    status: "claimed",
    claimant: "Priya Nair (demo)",
    note: "Exclusively claimed by another contributor. It reopens if the claim lapses on 15 Dec.",
  },
  {
    ...SHARED,
    id: "BNT-0009",
    title: "EUR account mapping for DS-0111",
    budgetCents: 200_000,
    deadline: "2027-01-31",
    deliverables: "Mapping table, migration note and a reconciliation test",
    evaluation: "Private test set held by the sponsor",
    acceptance: "DS-0111 v2 maps every EUR account and C-01 passes on a reproduced run",
    status: "open",
  },
];

export type BountyFilter = "all" | "open" | "active" | "closed" | "disputed";
export const BOUNTY_FILTERS: Record<BountyFilter, { label: string; statuses: readonly BountyStatus[] | null }> = {
  all: { label: "All bounties", statuses: null },
  open: { label: "Open for claims", statuses: ["open"] },
  active: { label: "Claimed or in review", statuses: ["claimed", "submitted", "changes_requested"] },
  closed: { label: "Closed", statuses: ["accepted", "rejected", "withdrawn", "deadline_passed"] },
  disputed: { label: "Disputed", statuses: ["disputed"] },
};

/** Platform totals are always over every bounty; the filter only narrows the list. */
export function bountyTotals(bounties: readonly Bounty[], filter: BountyFilter) {
  const statuses = BOUNTY_FILTERS[filter].statuses;
  const shown = statuses ? bounties.filter((b) => statuses.includes(b.status)) : [...bounties];
  const live = bounties.filter((b) => ["open", "claimed", "submitted", "changes_requested"].includes(b.status));
  return {
    shown,
    platformCount: bounties.length,
    hiddenCount: bounties.length - shown.length,
    liveCount: live.length,
    livePledgedCents: live.reduce((sum, b) => sum + b.budgetCents, 0),
    shownPledgedCents: shown.reduce((sum, b) => sum + b.budgetCents, 0),
  };
}

// ---------------------------------------------------------------- simulated journey

export type Role = "sponsor" | "contributor" | "reviewer";
export type Participant = Readonly<{ id: string; name: string; role: Role; eligible: boolean; detail: string }>;

export const PARTICIPANTS: readonly Participant[] = [
  { id: "sponsor", name: NORTHWIND, role: "sponsor", eligible: true, detail: "Sponsor · posts and withdraws the bounty" },
  { id: "mateo", name: "Mateo Silva (demo)", role: "contributor", eligible: true, detail: "Contributor · Northwind member" },
  { id: "lena", name: "Lena Park (demo)", role: "contributor", eligible: false, detail: "Contributor · not a Northwind member" },
  { id: "tomas", name: "Tomás Weber (demo)", role: "reviewer", eligible: true, detail: "Reviewer · model owner for MDL-0007" },
  { id: "second", name: "Second reviewer (demo)", role: "reviewer", eligible: true, detail: "Reviewer · assigned for disputes" },
];

export type Artifact = Readonly<{ id: string; label: string; reachable: boolean }>;
export const ARTIFACTS: readonly Artifact[] = [
  { id: "pr-unreachable", label: "PR #214 in a private fork GeFi cannot read", reachable: false },
  { id: "pr-reachable", label: "PR #212 @ 5be0d14 · MDL-0007 v1.4-draft · RUN-2296", reachable: true },
];

export type Action =
  | { type: "post" }
  | { type: "withdraw" }
  | { type: "claim" }
  | { type: "submit"; artifact: string }
  | { type: "request_changes" }
  | { type: "accept" }
  | { type: "reject" }
  | { type: "dispute" }
  | { type: "uphold" };

export const ACTION_LABEL: Record<Action["type"], string> = {
  post: "Post the bounty",
  withdraw: "Withdraw the bounty",
  claim: "Claim it",
  submit: "Submit the deliverable",
  request_changes: "Request changes",
  accept: "Accept the submission",
  reject: "Reject the submission",
  dispute: "Dispute the rejection",
  uphold: "Overturn: accept on second review",
};

/** Which role may take each action, and in which statuses it applies. */
const RULES: Record<Action["type"], { role: Role; from: readonly BountyStatus[] }> = {
  post: { role: "sponsor", from: ["draft"] },
  withdraw: { role: "sponsor", from: ["draft", "open"] },
  claim: { role: "contributor", from: ["open"] },
  submit: { role: "contributor", from: ["claimed", "changes_requested"] },
  request_changes: { role: "reviewer", from: ["submitted"] },
  accept: { role: "reviewer", from: ["submitted"] },
  reject: { role: "reviewer", from: ["submitted"] },
  dispute: { role: "contributor", from: ["rejected"] },
  uphold: { role: "reviewer", from: ["disputed"] },
};

export type Refusal = "no_permission" | "ineligible" | "deadline_passed" | "already_claimed" | "not_now" | "submission_failed";
export type LogEntry = Readonly<{
  seq: number;
  actor: string;
  action: Action["type"];
  outcome: "done" | Refusal;
  message: string;
  status: BountyStatus;
}>;
export type Journey = Readonly<{
  bounty: Bounty;
  status: BountyStatus;
  claimant?: string;
  submissions: readonly { round: number; artifact: string }[];
  reviewer?: string;
  log: readonly LogEntry[];
}>;

export function startJourney(bounty: Bounty, status: BountyStatus = bounty.status): Journey {
  return { bounty, status, claimant: bounty.claimant, submissions: [], log: [] };
}

/** Actions that apply to the current status, whoever is acting. Role is checked when one is taken. */
export function availableActions(journey: Journey): Action["type"][] {
  return (Object.keys(RULES) as Action["type"][]).filter((type) => RULES[type].from.includes(journey.status));
}

/** Reward wording never says "paid": payment is not implemented. */
export function rewardState(journey: Journey) {
  if (journey.status !== "accepted") return null;
  return `Reward ${formatUsdCents(journey.bounty.budgetCents)}: payment integration unavailable. Nothing was escrowed or paid.`;
}

/**
 * Applies one simulated action. A refused action leaves the status unchanged
 * and records why, so the participant can recover.
 */
export function act(journey: Journey, actorId: string, action: Action, today = DEMO_TODAY): Journey {
  const actor = PARTICIPANTS.find((p) => p.id === actorId);
  const rule = RULES[action.type];
  const seq = journey.log.length + 1;
  const name = actor?.name ?? actorId;
  const refuse = (outcome: Refusal, message: string): Journey => ({
    ...journey,
    log: [...journey.log, { seq, actor: name, action: action.type, outcome, message, status: journey.status }],
  });
  const done = (next: Partial<Journey> & { status: BountyStatus }, message: string): Journey => {
    const merged = { ...journey, ...next };
    return { ...merged, log: [...journey.log, { seq, actor: name, action: action.type, outcome: "done", message, status: next.status }] };
  };

  if (!actor || actor.role !== rule.role)
    return refuse("no_permission", `${name} cannot ${ACTION_LABEL[action.type].toLowerCase()}: only the ${rule.role} can.`);
  if (!rule.from.includes(journey.status)) {
    if (action.type === "claim" && journey.claimant)
      return refuse("already_claimed", `Already claimed exclusively by ${journey.claimant}.`);
    return refuse("not_now", `Not possible while the bounty is "${STATUS_LABEL[journey.status]}".`);
  }
  const claimantOnly = ["submit", "dispute"].includes(action.type);
  if (claimantOnly && journey.claimant !== actor.name)
    return refuse("no_permission", `Only the claimant, ${journey.claimant}, can do this.`);

  switch (action.type) {
    case "post":
      return done({ status: "open" }, `Posted. Members of Northwind Analytics can claim it until ${journey.bounty.deadline}.`);
    case "withdraw":
      return done({ status: "withdrawn" }, "Withdrawn before any claim. No money was involved.");
    case "claim":
      if (today > journey.bounty.deadline)
        return refuse("deadline_passed", `The deadline, ${journey.bounty.deadline}, has passed. Nothing can be claimed.`);
      if (!actor.eligible)
        return refuse("ineligible", `${actor.name} is not eligible: ${journey.bounty.eligibility.toLowerCase()} only.`);
      return done({ status: "claimed", claimant: actor.name }, `Claimed exclusively by ${actor.name}.`);
    case "submit": {
      const artifact = ARTIFACTS.find((a) => a.id === action.artifact);
      if (!artifact) return refuse("submission_failed", "Choose the artifact to submit.");
      if (!artifact.reachable)
        return refuse("submission_failed", `Submission failed: GeFi cannot read ${artifact.label}. Link a reachable artifact and submit again; your claim is kept.`);
      const round = journey.submissions.length + 1;
      return done(
        { status: "submitted", submissions: [...journey.submissions, { round, artifact: artifact.label }] },
        `Submission ${round} linked to ${artifact.label}. Waiting for review.`,
      );
    }
    case "request_changes":
      if (journey.log.filter((entry) => entry.action === "request_changes" && entry.outcome === "done").length >= MAX_CHANGE_REQUESTS)
        return refuse("not_now", "The one change request allowed by these demo terms has been used. Accept or reject this submission; a rejection can be disputed before a different reviewer.");
      return done({ status: "changes_requested", reviewer: actor.name }, `Changes requested for ${journey.bounty.id}: address the acceptance criteria — ${journey.bounty.acceptance}. Then resubmit.`);
    case "accept":
      return done({ status: "accepted", reviewer: actor.name }, `Accepted in review round ${journey.submissions.length}.`);
    case "reject":
      return done({ status: "rejected", reviewer: actor.name }, "Rejected. The contributor may dispute within 5 business days.");
    case "dispute":
      return done({ status: "disputed" }, "Disputed. A second reviewer is assigned.");
    case "uphold":
      if (actor.name === journey.reviewer)
        return refuse("no_permission", `${actor.name} made the original decision; a different reviewer must decide the dispute.`);
      return done({ status: "accepted", reviewer: actor.name }, "Accepted on second review.");
  }
}
